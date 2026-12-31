return function(dependencies)
local request = dependencies.Request or request
local ScriptMappingPipeline = dependencies.ScriptMappingPipeline
local HttpService = dependencies.HttpService
local BridgeURL = dependencies.BridgeURL
local JobStatus = dependencies.JobStatus
local GetPlaceMetadata = dependencies.GetPlaceMetadata
local IsCurrentConnector = dependencies.IsCurrentConnector or function() return true end
local UploadBatchMax = 64
local UploadBatchMaxBytes = 8 * 1024 * 1024
local UploadFlushInterval = 0.5
local UploadMaxAttempts = 5
local UploadRetryMaxSeconds = 8

local function EmitWarning(message)
    local output = if type(warn) == "function" then warn else print
    output(message)
end

local function IsScriptMappingTransportReady(clientId)
    return (
        ScriptMappingPipeline.bridge ~= nil and
        ScriptMappingPipeline.bridge.Connected == true and
        ScriptMappingPipeline.bridge.ClientId ~= nil and
        ScriptMappingPipeline.bridge.ClientId == clientId
    )
end

local function UploadScriptSourceBatch(clientId, items)
    if not clientId then return false end
    if not IsScriptMappingTransportReady(clientId) then return false end
    local generation = ScriptMappingPipeline.generation
    local session = ScriptMappingPipeline.session
    if not session then return false end

    local scripts = {}
    local removedScriptIds = {}
    for _, item in items or {} do
        if item.kind == "remove" then
            table.insert(removedScriptIds, item.debugId)
        else
            table.insert(scripts, {
                debugId = item.debugId,
                path = item.path,
                source = item.source,
                scriptHash = item.scriptHash,
            })
        end
    end

    local scriptCount = #scripts
    local projectedProcessedSources = math.min(ScriptMappingPipeline.total, ScriptMappingPipeline.processed + scriptCount)
    local projectedFinished = ScriptMappingPipeline:IsFinished(projectedProcessedSources)
    local projectedState = if type(ScriptMappingPipeline.GetSyncState) == "function"
        then ScriptMappingPipeline:GetSyncState(projectedProcessedSources)
        else (ScriptMappingPipeline.disabled and "disabled" or (projectedFinished and "complete" or "syncing"))
    local revision = session:NextRevision()
    local placeMetadata = nil
    if type(GetPlaceMetadata) == "function" then
        local metaOk, meta = pcall(GetPlaceMetadata)
        if metaOk and type(meta) == "table" then
            placeMetadata = meta
        end
    end
    local payload = {
        clientId = clientId,
        scripts = scripts,
        removedScriptIds = removedScriptIds,
        hasFinishedMapping = projectedFinished,
        mappingDisabled = ScriptMappingPipeline.disabled == true,
        mappingState = projectedState,
        scanErrors = ScriptMappingPipeline.scanErrors or 0,
        lastError = ScriptMappingPipeline.lastError,
        sourcesToMap = ScriptMappingPipeline.total,
        processedSources = projectedProcessedSources,
        skippedSources = ScriptMappingPipeline.skipped,
        mappingSessionId = session.id,
        mappingSessionStartedAt = session.startedAt,
        mappingRevision = revision,
        beginMappingSession = not session.started,
        gameId = placeMetadata and placeMetadata.gameId or nil,
        placeId = placeMetadata and placeMetadata.placeId or nil,
        placeVersion = placeMetadata and placeMetadata.placeVersion or nil,
        placeName = placeMetadata and placeMetadata.placeName or nil,
        jobId = placeMetadata and placeMetadata.jobId or nil,
    }
    local encodeOk, encodedBody = pcall(function()
        return HttpService:JSONEncode(payload)
    end)
    if not encodeOk then
        local encodeError = "Failed to JSON-encode script upload batch: " .. tostring(encodedBody)
        ScriptMappingPipeline.lastError = encodeError
        EmitWarning("[roblox-mcp] " .. encodeError)
        return false, revision, "encode_error"
    end

    local ok, response = pcall(request, {
        Url = "http://" .. BridgeURL .. "/script-sources",
        Method = "POST",
        Headers = {
            ["Content-Type"] = "application/json"
        },
        Body = encodedBody,
    })

    if not ok or not response or response.StatusCode ~= 200 then
        local statusCode = ok and type(response) == "table" and tonumber(response.StatusCode) or nil
        if statusCode == 409 then
            return false, revision, "stale_revision", 409
        end
        return false, revision, not ok and tostring(response) or ("HTTP " .. tostring(statusCode)), statusCode
    end

    if (
        not ScriptMappingPipeline:IsActiveSession(session, generation, clientId)
    ) then
        return false, revision, "stale_session"
    end

    local acceptedRevision = revision
    if type(response.Body) == "string" and response.Body ~= "" then
        local decodedOk, decoded = pcall(function()
            return HttpService:JSONDecode(response.Body)
        end)
        if decodedOk and type(decoded) == "table" and type(decoded.acceptedMappingRevision) == "number" then
            acceptedRevision = decoded.acceptedMappingRevision
        end
    end
    if acceptedRevision ~= revision then return false, revision end

    session:MarkStarted()
    return true, revision
end

local function EnqueueScriptSourceUpload(item)
    item.queuedBytes = if type(item.source) == "string" then #item.source else 0
    ScriptMappingPipeline.upload.tail += 1
    ScriptMappingPipeline.upload.queue[ScriptMappingPipeline.upload.tail] = item
    ScriptMappingPipeline.upload.bytes += item.queuedBytes
end

local function DequeueScriptSourceUpload()
    if ScriptMappingPipeline.upload.head > ScriptMappingPipeline.upload.tail then return nil end
    local item = ScriptMappingPipeline.upload.queue[ScriptMappingPipeline.upload.head]
    ScriptMappingPipeline.upload.queue[ScriptMappingPipeline.upload.head] = nil
    ScriptMappingPipeline.upload.head += 1
    if item then ScriptMappingPipeline.upload.bytes = math.max(0, ScriptMappingPipeline.upload.bytes - (item.queuedBytes or 0)) end
    return item
end

local function ResetScriptSourceUploadQueue()
    ScriptMappingPipeline.upload.queue = {}
    ScriptMappingPipeline.upload.head = 1
    ScriptMappingPipeline.upload.tail = 0
    ScriptMappingPipeline.upload.bytes = 0
end

local function ProcessUploadTick()
    if not IsScriptMappingTransportReady(ScriptMappingPipeline.clientId) then
        task.wait(UploadFlushInterval)
        return
    end
    if ScriptMappingPipeline.upload.head > ScriptMappingPipeline.upload.tail then
        if ScriptMappingPipeline.statusDirty then
            local stateVersion = ScriptMappingPipeline.stateVersion
            local uploaded = UploadScriptSourceBatch(
                ScriptMappingPipeline.clientId,
                {}
            )
            if uploaded and ScriptMappingPipeline.stateVersion == stateVersion then
                ScriptMappingPipeline.statusDirty = false
            end
        end
        task.wait(UploadFlushInterval)
        return
    end

    local batch = {}
    local batchBytes = 0
    while ScriptMappingPipeline.upload.head <= ScriptMappingPipeline.upload.tail and #batch < UploadBatchMax do
        local nextItem = ScriptMappingPipeline.upload.queue[ScriptMappingPipeline.upload.head]
        local nextBytes = if nextItem and type(nextItem.source) == "string" then #nextItem.source else 0
        if #batch > 0 and batchBytes + nextBytes > UploadBatchMaxBytes then break end

        local item = DequeueScriptSourceUpload()
        if not item then continue end
        local job = ScriptMappingPipeline.jobs[item.debugId]
        local itemIsCurrent = item.generation == ScriptMappingPipeline.generation and job ~= nil
        local itemIsReady = itemIsCurrent and (
            (item.kind == "source" and job.state == "awaiting_upload") or
            (item.kind == "remove" and job.state == "removed")
        )
        if itemIsReady then
            table.insert(batch, item)
            batchBytes += nextBytes
        end
    end
    if #batch == 0 then
        task.wait()
        return
    end

    local stateVersion = ScriptMappingPipeline.stateVersion
    local uploaded, _, uploadError, uploadStatusCode = UploadScriptSourceBatch(ScriptMappingPipeline.clientId, batch)
    if uploaded then
        local changedCount = 0
        for _, item in batch do
            if item.kind == "source" and item.generation == ScriptMappingPipeline.generation then
                if JobStatus:MarkMapped(item.debugId, false) then
                    changedCount += 1
                end
            end
        end
        ScriptMappingPipeline.statusDirty =
            ScriptMappingPipeline.stateVersion ~= stateVersion + changedCount
    elseif uploadStatusCode == 409 then
        -- Server rejected a stale revision; trigger a quiet status refresh without error spam.
        ScriptMappingPipeline.statusDirty = true
        for idx = #batch, 1, -1 do
            local item = batch[idx]
            if item.generation ~= ScriptMappingPipeline.generation then
                continue
            end
            item.attempts = (item.attempts or 0) + 1
            if item.attempts >= UploadMaxAttempts then
                if item.kind == "source" then
                    JobStatus:MarkFailed(
                        item.debugId,
                        "Source upload superseded by stale revision after " .. tostring(item.attempts) .. " attempts.",
                        false
                    )
                end
            else
                EnqueueScriptSourceUpload(item)
            end
        end
        task.wait(UploadFlushInterval)
    elseif uploadError == "encode_error" then
        local mappingStateChanged = false
        local failedAnyItem = false
        for idx = #batch, 1, -1 do
            local item = batch[idx]
            if item.generation ~= ScriptMappingPipeline.generation then
                continue
            end
            if item.kind == "source" then
                local itemOk = (#batch > 1) and pcall(function()
                    return HttpService:JSONEncode({
                        debugId = item.debugId,
                        path = item.path,
                        source = item.source,
                        scriptHash = item.scriptHash,
                    })
                end)
                if itemOk then
                    EnqueueScriptSourceUpload(item)
                else
                    failedAnyItem = true
                    mappingStateChanged = JobStatus:MarkFailed(
                        item.debugId,
                        "Source could not be JSON-encoded (invalid UTF-8 or payload).",
                        false
                    ) or mappingStateChanged
                end
            else
                item.attempts = (item.attempts or 0) + 1
                if item.attempts < UploadMaxAttempts then
                    EnqueueScriptSourceUpload(item)
                else
                    failedAnyItem = true
                    EmitWarning("[roblox-mcp] dropping unencodable script removal for " .. tostring(item.debugId))
                end
            end
        end
        if not failedAnyItem and #batch > 1 then
            -- Envelope encode failed even though every source item encoded alone; avoid infinite retry loops.
            ScriptMappingPipeline.lastError = nil
            for _, item in batch do
                if item.generation == ScriptMappingPipeline.generation and item.kind == "source" then
                    item.attempts = (item.attempts or 0) + 1
                    if item.attempts >= UploadMaxAttempts then
                        mappingStateChanged = JobStatus:MarkFailed(
                            item.debugId,
                            "Batch could not be JSON-encoded after " .. tostring(item.attempts) .. " attempts.",
                            false
                        ) or mappingStateChanged
                    end
                end
            end
        end
        if mappingStateChanged then JobStatus:Publish() end
    else
        local mappingStateChanged = false
        for idx = #batch, 1, -1 do
            local item = batch[idx]
            if item.generation ~= ScriptMappingPipeline.generation then
                continue
            end

            item.attempts = (item.attempts or 0) + 1
            if item.attempts >= UploadMaxAttempts then
                if item.kind == "source" then
                    mappingStateChanged = JobStatus:MarkFailed(
                        item.debugId,
                        "Source upload failed after " .. tostring(item.attempts) .. " attempts: " .. tostring(uploadError or "unknown error"),
                        false
                    ) or mappingStateChanged
                else
                    ScriptMappingPipeline.lastError = "Script removal upload failed after " .. tostring(item.attempts) .. " attempts."
                    EmitWarning("[roblox-mcp] dropping script removal for " .. tostring(item.debugId) .. " after " .. tostring(item.attempts) .. " failed attempts")
                end
            else
                EnqueueScriptSourceUpload(item)
            end
        end
        if mappingStateChanged then JobStatus:Publish() end
        local attempts = batch[1] and batch[1].attempts or 1
        task.wait(math.min(2 ^ math.max(0, attempts - 1), UploadRetryMaxSeconds))
    end

    task.wait()
end

local function StartUploadQueue()
    if ScriptMappingPipeline.upload.thread then return end

    ScriptMappingPipeline.upload.thread = task.spawn(function()
        while IsCurrentConnector() do
            local tickOk, tickError = pcall(ProcessUploadTick)
            if not tickOk then
                local message = "Upload queue tick failed: " .. tostring(tickError)
                ScriptMappingPipeline.lastError = message
                EmitWarning("[roblox-mcp] " .. message)
                task.wait(UploadFlushInterval)
            end
        end
        ScriptMappingPipeline.upload.thread = nil
    end)
end

return {
    EnqueueScriptSourceUpload = EnqueueScriptSourceUpload,
    IsScriptMappingTransportReady = IsScriptMappingTransportReady,
    ResetScriptSourceUploadQueue = ResetScriptSourceUploadQueue,
    StartUploadQueue = StartUploadQueue,
    UploadQueueMaxBytes = 32 * 1024 * 1024,
}
end
