local DEFAULT_INTERVAL_SECONDS = 30
local DEFAULT_MAX_DEPTH = 4
local DEFAULT_MAX_CHILDREN = 40
local DEFAULT_MAX_NODES = 1200
local DEFAULT_MAX_REMOTES = 2000

local HIERARCHY_SERVICES = {
    "ReplicatedStorage",
    "Workspace",
    "ReplicatedFirst",
    "StarterGui",
    "StarterPlayer",
    "StarterPack",
    "Lighting",
    "Teams",
}

local REMOTE_CLASSES = {
    RemoteEvent = true,
    UnreliableRemoteEvent = true,
    RemoteFunction = true,
    BindableEvent = true,
    BindableFunction = true,
}

return function(dependencies)
    local request = dependencies.Request or request
    local HttpService = dependencies.HttpService
    local BridgeURL = dependencies.BridgeURL
    local MarketplaceService = dependencies.MarketplaceService
    local RobloxReplicatedStorage = dependencies.RobloxReplicatedStorage
    local Compatibility = dependencies.Compatibility
    local ScriptMappingPipeline = dependencies.ScriptMappingPipeline
    local CoreGui = dependencies.CoreGui
    local CorePackages = dependencies.CorePackages
    local targetGame = dependencies.Game or game
    local taskLibrary = dependencies.TaskLibrary or task
    local clock = dependencies.Clock or os.clock
    local IsCurrentConnector = dependencies.IsCurrentConnector or function() return true end
    local intervalSeconds = tonumber(dependencies.IntervalSeconds) or DEFAULT_INTERVAL_SECONDS
    local maxDepth = math.max(0, math.min(math.floor(tonumber(dependencies.MaxDepth) or DEFAULT_MAX_DEPTH), 8))
    local maxChildren = math.max(1, math.min(math.floor(tonumber(dependencies.MaxChildren) or DEFAULT_MAX_CHILDREN), 200))
    local maxNodes = math.max(1, math.min(math.floor(tonumber(dependencies.MaxNodes) or DEFAULT_MAX_NODES), 5000))
    local maxRemotes = math.max(1, math.min(math.floor(tonumber(dependencies.MaxRemotes) or DEFAULT_MAX_REMOTES), 10000))
    local getCachedProductInfo = dependencies.GetCachedProductInfo

    local localProductInfoCache = {}
    local serverTypeCacheByJob = {}
    local seenRemotesByPath = {}
    local activeClientId = nil
    local activePlaceKey = nil
    local lastSentFingerprint = nil
    local lastObservedScanFinished = false
    local lastWarning = nil
    local snapshotThread = nil

    local function EmitWarning(message)
        local output = if type(warn) == "function" then warn else print
        output(message)
    end

    local function WarnOnce(message)
        if lastWarning == message then return end
        lastWarning = message
        EmitWarning("[roblox-mcp] " .. message)
    end

    local function SafeProp(object, propName, fallback)
        if object == nil then return fallback end
        local ok, value = pcall(function() return object[propName] end)
        if ok and value ~= nil then return value end
        return fallback
    end

    local function LookupProductInfo(placeId)
        if type(placeId) ~= "number" or placeId <= 0 then
            return nil
        end
        if type(getCachedProductInfo) == "function" then
            return getCachedProductInfo(placeId)
        end
        if localProductInfoCache[placeId] ~= nil then
            return localProductInfoCache[placeId]
        end
        if not MarketplaceService then
            return nil
        end
        local ok, info = pcall(function()
            return MarketplaceService:GetProductInfo(placeId)
        end)
        if ok and type(info) == "table" then
            localProductInfoCache[placeId] = info
            return info
        end
        return nil
    end

    local function GetServerType(jobId)
        local key = tostring(jobId or "")
        if serverTypeCacheByJob[key] ~= nil then
            return serverTypeCacheByJob[key]
        end
        local serverType = "Unknown"
        if RobloxReplicatedStorage then
            local ok, result = pcall(function()
                return RobloxReplicatedStorage.GetServerType:InvokeServer()
            end)
            if ok and result ~= nil then
                serverType = tostring(result)
            end
        end
        serverTypeCacheByJob[key] = serverType
        return serverType
    end

    local function IsRobloxInternal(instance)
        local lockedOk, isLocked = pcall(function() return instance.RobloxLocked end)
        if lockedOk and isLocked == true then return true end
        if CoreGui then
            local ok, desc = pcall(function() return instance:IsDescendantOf(CoreGui) end)
            if ok and desc then return true end
        end
        if CorePackages then
            local ok, desc = pcall(function() return instance:IsDescendantOf(CorePackages) end)
            if ok and desc then return true end
        end
        return false
    end

    local function GetServiceSafe(serviceName)
        local ok, service = pcall(function()
            return targetGame:GetService(serviceName)
        end)
        if ok and service ~= nil then return service end
        return nil
    end

    local function ResetIfTargetChanged(clientId)
        local gameId = tonumber(SafeProp(targetGame, "GameId", 0)) or 0
        local placeId = tonumber(SafeProp(targetGame, "PlaceId", 0)) or 0
        local placeKey = tostring(gameId) .. ":" .. tostring(placeId)
        if activeClientId ~= clientId or activePlaceKey ~= placeKey then
            activeClientId = clientId
            activePlaceKey = placeKey
            seenRemotesByPath = {}
            lastSentFingerprint = nil
            lastObservedScanFinished = false
            lastWarning = nil
        end
    end

    local function CollectGameInfo()
        local gameId = tonumber(SafeProp(targetGame, "GameId", 0)) or 0
        local placeId = tonumber(SafeProp(targetGame, "PlaceId", 0)) or 0
        local placeVersion = tonumber(SafeProp(targetGame, "PlaceVersion", 0)) or 0
        local jobId = tostring(SafeProp(targetGame, "JobId", ""))
        local productInfo = LookupProductInfo(placeId)
        local placeName = (productInfo and type(productInfo.Name) == "string" and productInfo.Name ~= "")
            and productInfo.Name
            or "Unknown"
        local creator = (productInfo and type(productInfo.Creator) == "table") and productInfo.Creator or nil
        local executorInfo = nil
        if Compatibility and type(Compatibility.Info) == "table" then
            executorInfo = {
                name = Compatibility.Info.name,
                version = Compatibility.Info.version,
                environment = Compatibility.Info.environment,
                available = Compatibility.Info.available,
            }
        end
        return {
            gameId = gameId,
            gameName = placeName,
            placeId = placeId,
            placeName = placeName,
            placeVersion = placeVersion,
            jobId = jobId,
            serverType = GetServerType(jobId),
            creator = creator and creator.Name or nil,
            creatorId = creator and creator.CreatorTargetId or nil,
            executor = executorInfo,
        }
    end

    local function CollectRemotes()
        local remoteCount = 0
        for _ in seenRemotesByPath do
            remoteCount += 1
        end

        for _, serviceName in HIERARCHY_SERVICES do
            if remoteCount >= maxRemotes then break end
            local service = GetServiceSafe(serviceName)
            if not service then continue end
            local ok, descendants = pcall(function()
                return service:GetDescendants()
            end)
            if not ok or type(descendants) ~= "table" then continue end
            for _, instance in descendants do
                if remoteCount >= maxRemotes then break end
                local classOk, className = pcall(function() return instance.ClassName end)
                if not classOk or not REMOTE_CLASSES[className] then continue end
                if IsRobloxInternal(instance) then continue end
                local pathOk, fullName = pcall(function() return instance:GetFullName() end)
                if not pathOk or type(fullName) ~= "string" or fullName == "" then continue end
                if seenRemotesByPath[fullName] == nil then
                    remoteCount += 1
                end
                seenRemotesByPath[fullName] = className
            end
        end

        local list = {}
        for path, className in seenRemotesByPath do
            table.insert(list, { path = path, className = className })
        end
        table.sort(list, function(a, b)
            if a.path == b.path then
                return a.className < b.className
            end
            return a.path < b.path
        end)
        return list
    end

    local function CollectHierarchy()
        local nodeBudget = maxNodes
        local hierarchy = {}

        local function buildNode(instance, depth)
            if depth > maxDepth or nodeBudget <= 0 then
                return nil
            end
            if IsRobloxInternal(instance) then
                return nil
            end
            local childrenOk, children = pcall(function()
                return instance:GetChildren()
            end)
            if not childrenOk or type(children) ~= "table" then
                children = {}
            end
            local totalChildren = #children
            nodeBudget -= 1

            local node = {
                name = tostring(SafeProp(instance, "Name", "")),
                className = tostring(SafeProp(instance, "ClassName", "Instance")),
                childCount = totalChildren,
            }
            if depth < maxDepth and totalChildren > 0 and nodeBudget > 0 then
                local childNodes = {}
                local shown = 0
                for _, child in children do
                    if shown >= maxChildren or nodeBudget <= 0 then break end
                    local childNode = buildNode(child, depth + 1)
                    if childNode then
                        table.insert(childNodes, childNode)
                        shown += 1
                    end
                end
                if #childNodes > 0 then
                    node.children = childNodes
                end
                if shown < totalChildren then
                    node.truncatedAt = shown
                end
            elseif totalChildren > 0 then
                node.truncatedAt = 0
            end
            return node
        end

        for _, serviceName in HIERARCHY_SERVICES do
            if nodeBudget <= 0 then break end
            local service = GetServiceSafe(serviceName)
            if not service then continue end
            local node = buildNode(service, 0)
            if node then
                hierarchy[serviceName] = node
            end
        end

        return hierarchy, maxNodes - nodeBudget
    end

    local function BuildSnapshotPayload(clientId)
        ResetIfTargetChanged(clientId)
        local gameInfo = CollectGameInfo()
        local remotes = CollectRemotes()
        local hierarchy, nodeCount = CollectHierarchy()
        local payload = {
            clientId = clientId,
            gameId = gameInfo.gameId,
            gameName = gameInfo.gameName,
            placeId = gameInfo.placeId,
            placeName = gameInfo.placeName,
            placeVersion = gameInfo.placeVersion,
            jobId = gameInfo.jobId,
            gameInfo = gameInfo,
            remotes = remotes,
            hierarchy = hierarchy,
        }
        local remoteHead = remotes[1] and remotes[1].path or ""
        local remoteTail = remotes[#remotes] and remotes[#remotes].path or ""
        local fingerprint = table.concat({
            tostring(clientId),
            tostring(gameInfo.gameId),
            tostring(gameInfo.placeId),
            tostring(gameInfo.placeVersion),
            tostring(gameInfo.jobId),
            tostring(gameInfo.placeName),
            tostring(#remotes),
            remoteHead,
            remoteTail,
            tostring(nodeCount),
        }, "|")
        return payload, fingerprint
    end

    local function IsTransportReady(clientId)
        if not clientId or not IsCurrentConnector() then return false end
        if ScriptMappingPipeline and ScriptMappingPipeline.bridge ~= nil then
            return ScriptMappingPipeline.bridge.Connected == true
                and (ScriptMappingPipeline.bridge.ClientId == nil or ScriptMappingPipeline.bridge.ClientId == clientId)
        end
        return true
    end

    local function SendSnapshot(clientId, force)
        if not IsTransportReady(clientId) then return false end
        local ok, payload, fingerprint = pcall(BuildSnapshotPayload, clientId)
        if not ok then
            WarnOnce("place snapshot collect failed: " .. tostring(payload))
            return false
        end
        if not force and fingerprint == lastSentFingerprint then
            return true, "unchanged"
        end
        local encodeOk, body = pcall(function()
            return HttpService:JSONEncode(payload)
        end)
        if not encodeOk then
            WarnOnce("place snapshot encode failed: " .. tostring(body))
            return false
        end
        local reqOk, response = pcall(request, {
            Url = "http://" .. BridgeURL .. "/place-snapshot",
            Method = "POST",
            Headers = { ["Content-Type"] = "application/json" },
            Body = body,
        })
        if not reqOk then
            WarnOnce("place snapshot upload failed: " .. tostring(response))
            return false
        end
        local statusCode = type(response) == "table" and tonumber(response.StatusCode) or nil
        if statusCode ~= 200 then
            WarnOnce("place snapshot upload returned HTTP " .. tostring(statusCode))
            return false
        end
        lastSentFingerprint = fingerprint
        lastWarning = nil
        return true
    end

    local function Start(clientId)
        if not clientId or not IsCurrentConnector() then return end
        ResetIfTargetChanged(clientId)
        if snapshotThread then return end

        snapshotThread = taskLibrary.spawn(function()
            pcall(SendSnapshot, activeClientId, true)
            while IsCurrentConnector() do
                taskLibrary.wait(intervalSeconds)
                if not IsCurrentConnector() then break end
                local scanFinishedNow = ScriptMappingPipeline ~= nil
                    and ScriptMappingPipeline.initialScanFinished == true
                local shouldForce = scanFinishedNow and not lastObservedScanFinished
                if scanFinishedNow then
                    lastObservedScanFinished = true
                end
                if activeClientId then
                    pcall(SendSnapshot, activeClientId, shouldForce)
                end
            end
            snapshotThread = nil
        end)
    end

    return {
        BuildSnapshotPayload = BuildSnapshotPayload,
        CollectGameInfo = CollectGameInfo,
        CollectHierarchy = CollectHierarchy,
        CollectRemotes = CollectRemotes,
        SendSnapshot = SendSnapshot,
        Start = Start,
    }
end
