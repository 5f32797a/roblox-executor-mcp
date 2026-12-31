local ScriptMappingState = require("../connector-src/mapping/state")
local UploadSession = require("../connector-src/mapping/upload-session")
local DecompilerAttemptState = require("../connector-src/decompiler/attempt-state")
local PreparedScript = require("../connector-src/decompiler/prepared-script")
local WorkerPool = require("../connector-src/utils/worker")
local Concurrency = require("../connector-src/mapping/concurrency")
local JobStatus = require("../connector-src/mapping/job-status")
local FailedResync = require("../connector-src/mapping/failed-resync")
local DecompilerClientFactory = require("../connector-src/decompiler/client")
local BridgeClientFactory = require("../connector-src/bridge/client")

local state = ScriptMappingState.new()
state.configuredWorkers = 24
local firstSession = UploadSession.new("first", 100, 1)
local equalTimestampSession = UploadSession.new("same-time", 100, 2)
assert(equalTimestampSession.startedAt > firstSession.startedAt, "session epochs must be strictly monotonic")
state:Reset("client", firstSession)

local firstJob = state:TrackJob("script-a")
assert(firstJob ~= nil and firstJob.state == "queued")
assert(state:TryStartMapping(firstJob))
assert(not state:TryStartMapping(firstJob), "only one worker may claim a queued job")
assert(not state:CanDeferScanJob(firstJob, state.generation), "active mapping work must survive scan recovery")
state:SetJobState(firstJob, "awaiting_upload")
state:SetJobState(firstJob, "mapped")
assert(state.total == 1 and state.processed == 1 and state.skipped == 0)

local invalidTransitionOk = pcall(function()
    state:SetJobState(firstJob, "queued")
end)
assert(not invalidTransitionOk, "mapped jobs must not transition back to queued")

local capturedSession = state.session
local capturedGeneration = state.generation
local secondSession = UploadSession.new("second", 200, 2)
state:Reset("client", secondSession)
assert(not state:IsActiveSession(capturedSession, capturedGeneration, "client"))
assert(state:IsActiveSession(secondSession, state.generation, "client"))
assert(capturedSession:NextRevision() == 1)
capturedSession:MarkStarted()
assert(not secondSession.started, "an old upload response must not start the new session")
local recoveryJob = state:TrackJob("recovery")
assert(not state:IsFinished(), "mapping cannot finish before the initial scan")
assert(state:CanDeferScanJob(recoveryJob, state.generation))
state:SetJobState(recoveryJob, "awaiting_upload")
assert(not state:CanDeferScanJob(recoveryJob, state.generation))
state.initialScanFinished = true
assert(state:IsFinished(state.total), "projected uploaded sources complete the scan")

local ownerState = ScriptMappingState.new()
local ownerSession = UploadSession.new("owners", 300, 1)
ownerState:Reset("client", ownerSession)
local statusOwner = JobStatus.new(ownerState)
local ownerJob = ownerState:TrackJob("owned-job")
ownerState:SetJobState(ownerJob, "mapping")
ownerState:SetJobState(ownerJob, "awaiting_upload")
assert(statusOwner:MarkMapped("owned-job"))
assert(ownerState.processed == 1 and ownerState.statusDirty)

local concurrencyWorkerLimit
ownerState.workers = {
    SetMaxConcurrent = function(_, limit)
        concurrencyWorkerLimit = limit
    end,
}
local concurrency = Concurrency.new(ownerState, 24)
concurrency:Reduce()
assert(ownerState.currentWorkers == 12 and concurrencyWorkerLimit == 12)
ownerState.successesSinceWorkerAdjustment = 99
concurrency:RecordSuccess()
assert(ownerState.currentWorkers == 13 and concurrencyWorkerLimit == 13)

local retryNow = 100
local retryState = ScriptMappingState.new()
retryState.configuredWorkers = 4
retryState:Reset("retry-client", UploadSession.new("retry", 400, 1))
local failedResync = FailedResync.new(retryState, {
    Clock = function() return retryNow end,
    IntervalSeconds = 30,
    MaxDelaySeconds = 120,
    BatchSize = 1,
})
local retryStatus = JobStatus.new(retryState, failedResync)
local retryJob = retryState:TrackJob("retry-script")
retryJob.initialProviderId = "luaexpert"
retryState:SetJobState(retryJob, "mapping")
assert(retryStatus:MarkFailed("retry-script", "first failure"))
assert(retryJob.nextResyncAt == 130 and retryState.skipped == 1)
assert(#failedResync:GetDue(129) == 0 and failedResync:GetDue(130)[1] == retryJob)

retryNow = 130
assert(failedResync:Claim(retryJob, retryNow))
assert(retryJob.state == "queued" and retryState.skipped == 0)
assert(retryJob.resyncRounds == 1 and retryJob.initialProviderId == "luaexpert")
retryState:SetJobState(retryJob, "mapping")
assert(retryStatus:MarkFailed("retry-script", "second failure"))
assert(retryJob.nextResyncAt == 190, "failed resyncs should back off exponentially")
retryNow = 190
assert(failedResync:Claim(retryJob, retryNow))
retryState:SetJobState(retryJob, "mapping")
retryState:SetJobState(retryJob, "awaiting_upload")
assert(retryStatus:MarkMapped("retry-script"))
assert(retryJob.nextResyncAt == nil and retryJob.resyncRounds == nil)

local cronThread
local cronWaits = {}
local cronTicks = 0
local fakeCronTask = {
    spawn = function(callback)
        cronThread = coroutine.create(callback)
        assert(coroutine.resume(cronThread))
        return cronThread
    end,
    wait = function(seconds)
        table.insert(cronWaits, seconds)
        coroutine.yield()
    end,
}
local cronResync = FailedResync.new(retryState, {
    TaskLibrary = fakeCronTask,
    IntervalSeconds = 15,
})
cronResync:Start(function()
    cronTicks += 1
end)
cronResync:Start(function()
    error("a second cron must not start")
end)
assert(#cronWaits == 1 and cronTicks == 0)
assert(coroutine.resume(cronThread))
assert(#cronWaits == 2 and cronTicks == 1, "the cron should run once per interval")

local batchState = ScriptMappingState.new()
batchState.configuredWorkers = 2
batchState:Reset("batch-client", UploadSession.new("batch", 450, 1))
local batchNow = 500
local batchResync = FailedResync.new(batchState, {
    Clock = function() return batchNow end,
    IntervalSeconds = 30,
    BatchSize = 2,
})
local firstBatchJob = batchState:TrackJob("a-broken")
local secondBatchJob = batchState:TrackJob("b-healthy")
batchState:SetJobState(firstBatchJob, "mapping")
batchState:SetJobState(secondBatchJob, "mapping")
batchState:SetJobState(firstBatchJob, "failed")
batchState:SetJobState(secondBatchJob, "failed")
batchResync:Schedule(firstBatchJob)
batchResync:Schedule(secondBatchJob)
batchNow = 530
local processedBatchJobs = {}
batchResync:ProcessDue(function(job)
    if job == firstBatchJob then error("unreadable script") end
    table.insert(processedBatchJobs, job.debugId)
end, function(job)
    batchResync:Defer(job)
end)
assert(processedBatchJobs[1] == "b-healthy", "one bad script must not starve later failed retries")
assert(firstBatchJob.nextResyncAt == 560)

local RetryOptions = DecompilerClientFactory({})
local ordinaryPrepared = {}
assert(RetryOptions.TakeRetryServerOptions(ordinaryPrepared) == nil)
local retryPrepared = { retryProviderId = "oracle" }
local firstRetryOptions = RetryOptions.TakeRetryServerOptions(retryPrepared)
assert(firstRetryOptions.requestedProvider == "oracle")
assert(retryPrepared.retryProviderId == nil)
assert(RetryOptions.TakeRetryServerOptions(retryPrepared) == nil, "retry preference must be one-shot")

local prepared = { useDirectBuiltin = true }
assert(DecompilerAttemptState.CanAttemptBuiltIn(prepared, 0, 1))
DecompilerAttemptState.MarkBuiltInAttempted(prepared)
assert(not DecompilerAttemptState.CanAttemptBuiltIn(prepared, 0, 1))
DecompilerAttemptState.DisableBuiltIn(prepared)
assert(prepared.builtinDisabled == true and prepared.useDirectBuiltin == false)

local invalidatedDirect = { useDirectBuiltin = true }
assert(not DecompilerAttemptState.CanAttemptBuiltIn(invalidatedDirect, 10, 1))
local bytecodeReads = 0
local fallbackReady = PreparedScript.MaterializeServerFallback(invalidatedDirect, function()
    bytecodeReads += 1
    return true, "server-bytecode"
end)
assert(fallbackReady and bytecodeReads == 1)
assert(invalidatedDirect.bytecode == "server-bytecode")
assert(invalidatedDirect.builtinDisabled == true and invalidatedDirect.useDirectBuiltin == false)
assert(PreparedScript.MaterializeServerFallback(invalidatedDirect, function()
    bytecodeReads += 1
    return false, "must not re-read"
end))
assert(bytecodeReads == 1, "retries must retain materialized bytecode")

local scheduled = {}
local fakeTask = {
    defer = function(callback)
        table.insert(scheduled, callback)
    end,
}
local ran = {}
local pool = WorkerPool.new({
    MaxConcurrent = 1,
    TaskLibrary = fakeTask,
    MainCallback = function(value)
        table.insert(ran, value)
    end,
})
pool:QueueOperation("old")
assert(pool.ActiveWorkers == 1 and #scheduled == 1)
pool:Reset()
pool:QueueOperation("new")
assert(pool.ActiveWorkers == 1 and #scheduled == 1, "reset must retain active capacity")
table.remove(scheduled, 1)()
assert(pool.ActiveWorkers == 1 and #scheduled == 1, "new work starts only after stale work releases capacity")
table.remove(scheduled, 1)()
assert(pool.ActiveWorkers == 0 and ran[1] == "new" and ran[2] == nil)

--// Bridge lifecycle \--
local cancelledThreads = {}
setfenv(BridgeClientFactory, setmetatable({
    task = {
        spawn = function(callback)
            local thread = coroutine.create(callback)
            assert(coroutine.resume(thread))
            return thread
        end,
        wait = function()
            coroutine.yield()
        end,
        cancel = function(thread)
            cancelledThreads[thread] = true
        end,
    },
}, { __index = getfenv(BridgeClientFactory) }))

local function NewSignal()
    local signal = { connections = {} }
    function signal:Connect(callback)
        local connection = { callback = callback }
        function connection:Disconnect()
            self.callback = nil
        end
        table.insert(self.connections, connection)
        return connection
    end
    function signal:Fire(value)
        for _, connection in self.connections do
            if connection.callback then connection.callback(value) end
        end
    end
    function signal:ActiveCount()
        local count = 0
        for _, connection in self.connections do
            if connection.callback then count += 1 end
        end
        return count
    end
    return signal
end

local sockets = {}
local failRegistration = false
local blockProbe = false
local serveCommand = false
local respondCalls = 0

local function MockRequest(options)
    if blockProbe then coroutine.yield() end
    local url = options.Url
    if string.sub(url, -5) == "/poll" or string.find(url, "/poll?", 1, true) then
        if serveCommand then
            serveCommand = false
            return { StatusCode = 200, Body = { type = "slow", id = "cmd" } }
        end
        return { StatusCode = 204 }
    end
    if string.find(url, "/respond", 1, true) then
        respondCalls += 1
    end
    return { StatusCode = 200 }
end

local function MockConnectWebSocket()
    local socket = { OnMessage = NewSignal(), OnClose = NewSignal(), closes = 0 }
    function socket:Send(_message)
        if failRegistration then error("registration failed") end
        self.OnMessage:Fire({ type = "registered", clientId = "client" })
    end
    function socket:Close()
        self.closes += 1
        self.OnClose:Fire()
    end
    table.insert(sockets, socket)
    return socket
end

local function NewBridgeClient(webSocketAvailable)
    return BridgeClientFactory({
        Request = MockRequest,
        ConnectWebSocket = MockConnectWebSocket,
        HttpService = {
            JSONEncode = function(_, value) return value end,
            JSONDecode = function(_, value) return value end,
        },
        BridgeURL = "test",
        WebSocketAvailable = webSocketAvailable,
        GetRegistrationInfo = function() return { type = "register" } end,
        SanitizeForOutput = function(value) return value end,
        LuaEncode = function(value) return tostring(value) end,
    })
end

local wsBridgeClient = NewBridgeClient(true)
local httpBridgeClient = NewBridgeClient(false)

local function ConnectBridge(client)
    local bridge
    local constructor = coroutine.create(function()
        bridge = client.CreateBridge()
    end)
    for _ = 1, 10 do
        if coroutine.status(constructor) == "dead" then break end
        assert(coroutine.resume(constructor))
    end
    assert(bridge ~= nil, "bridge constructor must finish")
    return bridge
end

for _ = 1, 20 do
    local bridge = ConnectBridge(wsBridgeClient)
    local socket = bridge.WebSocket
    local aliveThread = bridge.AliveThread
    assert(bridge.ClientId == "client", "registration listeners must be installed before sending")
    bridge:BindToTypeRaw("test", function() return "test" end)
    socket.OnClose:Fire()
    assert(coroutine.resume(aliveThread))
    assert(coroutine.status(aliveThread) == "dead", "disconnected heartbeat must exit")
    bridge:Destroy()
    bridge:Destroy()
    assert(cancelledThreads[aliveThread], "cleanup must cancel the old heartbeat")
    assert(socket.OnMessage:ActiveCount() == 0 and socket.OnClose:ActiveCount() == 0)
    assert(bridge.WebSocket == nil and bridge.AliveThread == nil)
    assert(next(bridge.Callbacks) == nil and next(bridge.RawCallbacks) == nil)
end

local probingBridge = ConnectBridge(wsBridgeClient)
blockProbe = true
assert(coroutine.resume(probingBridge.AliveThread))
local probeThread = probingBridge.ProbeThread
assert(probeThread ~= nil, "pending heartbeat requests must be tracked")
probingBridge:Destroy()
assert(cancelledThreads[probeThread] and probingBridge.ProbeThread == nil)
blockProbe = false

failRegistration = true
local fallbackBridge = ConnectBridge(wsBridgeClient)
local failedSocket = sockets[#sockets]
assert(failedSocket.closes > 0, "failed registration must close the abandoned socket")
assert(failedSocket.OnMessage:ActiveCount() == 0 and failedSocket.OnClose:ActiveCount() == 0)
assert(fallbackBridge.WebSocket == nil and fallbackBridge.PollThread ~= nil, "failed registration falls back to HTTP")
local fallbackPoll = fallbackBridge.PollThread
fallbackBridge:Destroy()
assert(cancelledThreads[fallbackPoll], "HTTP cleanup must cancel polling")
failRegistration = false

-- A "replaced" notice from the server stops the bridge for good.
local replacedBridge = ConnectBridge(wsBridgeClient)
replacedBridge.WebSocket.OnMessage:Fire({ type = "replaced", reason = "another connector" })
assert(replacedBridge.Replaced == true and replacedBridge.Connected == false, "replaced notice marks the bridge")
assert(string.find(replacedBridge.DisconnectReason, "another connector", 1, true), "reason is kept")
replacedBridge:Destroy()

-- In-flight HTTP commands are tracked and cancelled with the bridge.
local httpBridge = ConnectBridge(httpBridgeClient)
local slowStarted = false
httpBridge:BindToType("slow", function()
    slowStarted = true
    coroutine.yield()
    return "done"
end)
httpBridge:BindToType("fast", function() return "fast" end)
serveCommand = true
assert(coroutine.resume(httpBridge.PollThread))
assert(slowStarted, "poll must dispatch the queued command")
local inFlight = next(httpBridge.CommandThreads)
assert(inFlight ~= nil, "yielding command threads must be tracked")
local pollThread = httpBridge.PollThread
httpBridge:Destroy()
assert(cancelledThreads[inFlight], "destroy must cancel in-flight command threads")
assert(cancelledThreads[pollThread], "destroy must cancel the poll loop")
assert(next(httpBridge.CommandThreads) == nil)

-- A late resume of a cancelled-but-still-running command must not post to /respond.
local respondBefore = respondCalls
coroutine.resume(inFlight)
assert(respondCalls == respondBefore, "a destroyed bridge must not send late responses")

-- Commands that finish without yielding never enter the tracking set.
local quickBridge = ConnectBridge(httpBridgeClient)
quickBridge:TrackThread(function() end)
assert(next(quickBridge.CommandThreads) == nil, "finished commands must not be tracked")
quickBridge:Destroy()

-- Disabled mapping must NOT report finished, and GetSyncState distinguishes all outcomes.
local syncState = ScriptMappingState.new()
syncState:Reset("sync-client", UploadSession.new("sync-disabled", 600, 1))
syncState.disabled = true
assert(not syncState:IsFinished(), "disabled mapping must not report finished")
assert(syncState:GetSyncState() == "disabled")

syncState.disabled = false
assert(syncState:GetSyncState() == "syncing")
syncState.initialScanFinished = true
assert(syncState:IsFinished() and syncState:GetSyncState() == "empty")
syncState.scanErrors = 1
assert(syncState:GetSyncState() == "error")

syncState:Reset("sync-client", UploadSession.new("sync-outcomes", 601, 2))
local s1 = syncState:TrackJob("s1")
local s2 = syncState:TrackJob("s2")
syncState.initialScanFinished = true
assert(syncState:GetSyncState() == "syncing")
syncState:SetJobState(s1, "mapping")
syncState:SetJobState(s1, "awaiting_upload")
syncState:SetJobState(s1, "mapped")
syncState:SetJobState(s2, "mapping")
syncState:SetJobState(s2, "failed")
assert(syncState:GetSyncState() == "incomplete")
syncState:SetJobState(s2, "queued")
syncState:SetJobState(s2, "mapping")
syncState:SetJobState(s2, "awaiting_upload")
syncState:SetJobState(s2, "mapped")
assert(syncState:GetSyncState() == "complete")

syncState:Reset("sync-client", UploadSession.new("sync-all-failed", 602, 3))
local sf = syncState:TrackJob("sf")
syncState.initialScanFinished = true
syncState:SetJobState(sf, "mapping")
syncState:SetJobState(sf, "failed")
assert(syncState:GetSyncState() == "error")

-- Concurrency can reduce below 4 down to floor 1 on severe failures.
local lowConcurrencyState = ScriptMappingState.new()
local lowConcurrency = Concurrency.new(lowConcurrencyState, 4)
lowConcurrency:Reduce()
assert(lowConcurrencyState.currentWorkers == 2)
lowConcurrency:Reduce()
assert(lowConcurrencyState.currentWorkers == 1)
lowConcurrency:Reduce()
assert(lowConcurrencyState.currentWorkers == 1)

-- JobStatus:Reset clears accumulated failure count.
local resetStatus = JobStatus.new(syncState)
resetStatus.failureCount = 10
resetStatus.pendingFailures = 5
resetStatus.lastFailure = "boom"
resetStatus.summaryScheduled = true
resetStatus:Reset()
assert(resetStatus.failureCount == 0 and resetStatus.pendingFailures == 0 and resetStatus.lastFailure == nil and not resetStatus.summaryScheduled)

-- FailedResync loop stops when IsCurrentConnector flips false.
local connectorActive = true
local stoppableThread
local stoppableResync = FailedResync.new(retryState, {
    IsCurrentConnector = function() return connectorActive end,
    TaskLibrary = {
        spawn = function(callback)
            stoppableThread = coroutine.create(callback)
            assert(coroutine.resume(stoppableThread))
            return stoppableThread
        end,
        wait = function()
            coroutine.yield()
        end,
    },
    IntervalSeconds = 10,
})
stoppableResync:Start(function() end)
assert(stoppableResync.thread == stoppableThread)
connectorActive = false
assert(coroutine.resume(stoppableThread))
assert(coroutine.status(stoppableThread) == "dead" and stoppableResync.thread == nil)

-- WebSocket malformed JSON must be ignored without throwing.
local strictWsClient = BridgeClientFactory({
    Request = MockRequest,
    ConnectWebSocket = MockConnectWebSocket,
    HttpService = {
        JSONEncode = function(_, value) return value end,
        JSONDecode = function(_, value)
            if value == "{bad-json" then error("unexpected token") end
            return value
        end,
    },
    BridgeURL = "test",
    WebSocketAvailable = true,
    GetRegistrationInfo = function() return { type = "register" } end,
    SanitizeForOutput = function(value) return value end,
    LuaEncode = function(value) return tostring(value) end,
})
local strictBridge = ConnectBridge(strictWsClient)
local okMalformed = pcall(function()
    strictBridge.WebSocket.OnMessage:Fire("{bad-json")
end)
assert(okMalformed, "malformed WS frame must not throw")
strictBridge:Destroy()

-- Phase 2: runtime defaults script mapping ON unless EnableScriptMapping == false explicitly.
local RuntimeFactory = require("../connector-src/bridge/runtime")
local function RunRuntimeOnce(envSettings)
    local calls = { started = 0, snapshot = 0, published = 0 }
    local pipeline = ScriptMappingState.new()
    local fakeBridge = {
        Connected = false,
        ClientId = "rt-client",
        WebSocket = true,
        BindToType = function() end,
        BindToTypeRaw = function() end,
        Destroy = function() end,
    }
    -- Temporarily stub require for handler modules inside runtime.luau by running it in an isolated env.
    local runtimeEnv = setmetatable({
        require = function() return function() end end,
        task = { wait = function() end },
        print = function() end,
        warn = function() end,
    }, { __index = getfenv(RuntimeFactory) })
    local isolatedRuntime = setfenv(RuntimeFactory, runtimeEnv)
    local checks = 0
    isolatedRuntime({
        Environment = envSettings,
        CreateBridge = function() return fakeBridge end,
        WaitForBridgeClientId = function() return "rt-client" end,
        IsCurrentConnector = function()
            checks += 1
            return checks <= 2
        end,
        ScriptMappingPipeline = pipeline,
        StartUploadQueue = function() end,
        PublishScriptMappingStatus = function() calls.published += 1 end,
        ResetScriptMappingState = function(id) pipeline:Reset(id, UploadSession.new("rt", 700, 1)) end,
        StartScriptMapping = function() calls.started += 1 end,
        StartFailedScriptResync = function() end,
        StartPlaceSnapshot = function() calls.snapshot += 1 end,
        ResumeDeferredScriptMappings = function() end,
    })
    return pipeline, calls
end

local defaultPipeline, defaultCalls = RunRuntimeOnce({ BridgeURL = "test" })
assert(defaultCalls.started == 1 and not defaultPipeline.disabled, "mapping must auto-start by default")
assert(defaultCalls.snapshot == 1, "place snapshot must start on connect")

local optOutPipeline, optOutCalls = RunRuntimeOnce({ BridgeURL = "test", EnableScriptMapping = false })
assert(optOutCalls.started == 0 and optOutPipeline.disabled, "explicit EnableScriptMapping=false must opt out")
assert(optOutCalls.snapshot == 1, "place snapshot still starts when mapping is opted out")

local resumedPipeline, resumedCalls = RunRuntimeOnce({ BridgeURL = "test", EnableScriptMapping = false, MCP_ScriptMappingStarted = true })
assert(resumedCalls.started == 1 and not resumedPipeline.disabled, "MCP_ScriptMappingStarted resumes mapping even when default opted out")

-- Phase 2: place-snapshot collects cached gameInfo, cumulative sorted remotes, and bounded hierarchy.
local PlaceSnapshotFactory = require("../connector-src/mapping/place-snapshot")
local function MakeInstance(name, className, fullName, children)
    local inst = { Name = name, ClassName = className, _children = children or {}, _full = fullName }
    function inst:GetChildren() return self._children end
    function inst:GetFullName() return self._full end
    function inst:IsDescendantOf() return false end
    function inst:GetDescendants()
        local out = {}
        local function walk(node)
            for _, child in node._children do
                table.insert(out, child)
                walk(child)
            end
        end
        walk(self)
        return out
    end
    return inst
end

local remoteA = MakeInstance("RemoteA", "RemoteEvent", "ReplicatedStorage.RemoteA")
local remoteB = MakeInstance("RemoteB", "RemoteFunction", "ReplicatedStorage.Folder.RemoteB")
local folder = MakeInstance("Folder", "Folder", "ReplicatedStorage.Folder", { remoteB })
local extraChild1 = MakeInstance("Extra1", "Part", "Workspace.Extra1")
local extraChild2 = MakeInstance("Extra2", "Part", "Workspace.Extra2")
local repStorage = MakeInstance("ReplicatedStorage", "ReplicatedStorage", "ReplicatedStorage", { remoteA, folder })
local workspaceSvc = MakeInstance("Workspace", "Workspace", "Workspace", { extraChild1, extraChild2 })
local services = { ReplicatedStorage = repStorage, Workspace = workspaceSvc }
local mockGame = {
    GameId = 1001,
    PlaceId = 2002,
    PlaceVersion = 9,
    JobId = "job-1",
    GetService = function(_, name) return services[name] end,
}
local productInfoCalls = 0
local snapshotPosts = {}
local snapActive = true
local snapThread
local snapshot = PlaceSnapshotFactory({
    Game = mockGame,
    Request = function(options)
        table.insert(snapshotPosts, options)
        return { StatusCode = 200 }
    end,
    HttpService = {
        JSONEncode = function(_, value) return value end,
    },
    BridgeURL = "127.0.0.1:16384",
    MarketplaceService = {
        GetProductInfo = function(_, placeId)
            productInfoCalls += 1
            assert(placeId == 2002)
            return { Name = "Test Place", Creator = { Name = "Dev", CreatorTargetId = 42 } }
        end,
    },
    Compatibility = { Info = { name = "Potassium", version = "2.7.6", environment = "getgenv", available = {} } },
    IsCurrentConnector = function() return snapActive end,
    MaxDepth = 1,
    MaxChildren = 1,
    MaxNodes = 10,
    TaskLibrary = {
        spawn = function(cb)
            snapThread = coroutine.create(cb)
            assert(coroutine.resume(snapThread))
            return snapThread
        end,
        wait = function() coroutine.yield() end,
    },
    IntervalSeconds = 30,
})

assert(snapshot.SendSnapshot("snap-client", true))
assert(#snapshotPosts == 1 and snapshotPosts[1].Url == "http://127.0.0.1:16384/place-snapshot")
local snapBody = snapshotPosts[1].Body
assert(snapBody.gameId == 1001 and snapBody.placeId == 2002 and snapBody.placeVersion == 9 and snapBody.placeName == "Test Place")
assert(snapBody.gameInfo.executor.name == "Potassium" and productInfoCalls == 1)
assert(#snapBody.remotes == 2 and snapBody.remotes[1].path == "ReplicatedStorage.Folder.RemoteB")
assert(snapBody.hierarchy.Workspace.truncatedAt == 1, "hierarchy must enforce MaxChildren")

-- Unchanged snapshot is deduplicated; removing a remote from live tree still retains it cumulatively.
local sentUnchanged, reason = snapshot.SendSnapshot("snap-client", false)
assert(sentUnchanged and reason == "unchanged", "unchanged snapshot must be deduplicated")
assert(productInfoCalls == 1, "GetProductInfo must be cached per placeId")
repStorage._children = { folder }
local payloadAfterDestroy = snapshot.BuildSnapshotPayload("snap-client")
assert(#payloadAfterDestroy.remotes == 2, "cumulative remotes must retain destroyed instances")

snapshot.Start("snap-client")
assert(#snapshotPosts == 2)
snapActive = false
assert(coroutine.resume(snapThread))
assert(coroutine.status(snapThread) == "dead")

-- Phase 2: upload-client sends place metadata and treats HTTP 409 quietly without setting lastError.
local UploadClientFactory = require("../connector-src/mapping/upload-client")
local uploadPipeline = ScriptMappingState.new()
uploadPipeline:Reset("up-client", UploadSession.new("up-session", 800, 1))
uploadPipeline.bridge = { Connected = true, ClientId = "up-client" }
local uploadJob = uploadPipeline:TrackJob("dbg-1")
uploadPipeline:SetJobState(uploadJob, "awaiting_upload")
local uploadPosts = {}
local tickActive = true
local uploadWarnings = 0
local uploadEnv = setmetatable({
    warn = function() uploadWarnings += 1 end,
    task = {
        spawn = function(cb) cb() end,
        wait = function() tickActive = false end,
    },
}, { __index = getfenv(UploadClientFactory) })
local tickClient = setfenv(UploadClientFactory, uploadEnv)({
    Request = function(options)
        table.insert(uploadPosts, options)
        return { StatusCode = 409, Body = { error = "stale_revision" } }
    end,
    ScriptMappingPipeline = uploadPipeline,
    HttpService = {
        JSONEncode = function(_, v) return v end,
        JSONDecode = function(_, v) return v end,
    },
    BridgeURL = "127.0.0.1:16384",
    JobStatus = JobStatus.new(uploadPipeline),
    GetPlaceMetadata = function()
        return { gameId = 1001, placeId = 2002, placeVersion = 9, placeName = "Test Place", jobId = "job-1" }
    end,
    IsCurrentConnector = function() return tickActive end,
})
tickClient.EnqueueScriptSourceUpload({ kind = "source", debugId = "dbg-1", path = "ReplicatedStorage.S", source = "return 1", generation = uploadPipeline.generation, attempts = 0 })
tickClient.StartUploadQueue()
assert(#uploadPosts == 1 and uploadPosts[1].Body.gameId == 1001 and uploadPosts[1].Body.placeId == 2002 and uploadPosts[1].Body.placeVersion == 9 and uploadPosts[1].Body.placeName == "Test Place" and uploadPosts[1].Body.jobId == "job-1")
assert(uploadWarnings == 0 and uploadPipeline.lastError == nil, "HTTP 409 must not spam warnings or set lastError")
assert(uploadPipeline.statusDirty == true, "HTTP 409 must trigger status refresh")

print("connector module lifecycle tests passed")
