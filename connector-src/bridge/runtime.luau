return function(context)
local CreateBridge = context.CreateBridge
local Environment = context.Environment
local WaitForBridgeClientId = context.WaitForBridgeClientId
local ScriptMappingPipeline = context.ScriptMappingPipeline
local StartUploadQueue = context.StartUploadQueue
local PublishScriptMappingStatus = context.PublishScriptMappingStatus
local ResetScriptMappingState = context.ResetScriptMappingState
local StartScriptMapping = context.StartScriptMapping
local StartFailedScriptResync = context.StartFailedScriptResync
local ResumeDeferredScriptMappings = context.ResumeDeferredScriptMappings
local IsCurrentConnector = context.IsCurrentConnector or function() return true end
--// Main Loop \\--
-- Report state changes so a connector that cannot reach the server is not silent.
-- Repeats of the same message are suppressed.
local lastStatus
local function Report(level, message)
    if message == lastStatus then return end
    lastStatus = message
    local output = if level == "warn" and type(warn) == "function" then warn else print
    output("[roblox-mcp] " .. message)
end

Report("print", "connector loaded, connecting to " .. tostring(Environment.BridgeURL))

while IsCurrentConnector() do
    local success, Bridge = pcall(CreateBridge)

    if not IsCurrentConnector() then
        if success then Bridge:Destroy() end
        break
    end

    if not success then
        Report("warn", "cannot connect: " .. tostring(Bridge) .. " (retrying)")
        task.wait(3)
        continue
    end

    local function ActivateMappingForClient(activeClientId)
        Report("print", "connected to " .. tostring(Environment.BridgeURL)
            .. " via " .. (if Bridge.WebSocket then "WebSocket" else "HTTP polling")
            .. " as " .. tostring(activeClientId))
        ScriptMappingPipeline.bridge = Bridge
        StartUploadQueue()

        if ScriptMappingPipeline.clientId ~= activeClientId then
            ResetScriptMappingState(activeClientId)
        end

        -- Script mapping runs automatically by default. Set Environment.EnableScriptMapping = false to opt out.
        if Environment.EnableScriptMapping ~= false or Environment.MCP_ScriptMappingStarted == true then
            StartScriptMapping(activeClientId)
            StartFailedScriptResync()
            ResumeDeferredScriptMappings()
            PublishScriptMappingStatus()
        else
            ScriptMappingPipeline.clientId = activeClientId
            ScriptMappingPipeline.disabled = true
            ScriptMappingPipeline.stateVersion += 1
            PublishScriptMappingStatus()
        end

        if type(context.StartPlaceSnapshot) == "function" then
            context.StartPlaceSnapshot(activeClientId)
        end
    end

    local activatedClientId = nil
    local clientId = WaitForBridgeClientId(Bridge)
    if clientId then
        activatedClientId = clientId
        ActivateMappingForClient(clientId)
    end

    local registrars = {
        require("./handlers/core"),
        require("./handlers/scripts"),
        require("./handlers/instances"),
        require("./handlers/remote-spy/logs"),
        require("./handlers/remote-spy/control"),
        require("./handlers/input"),
        require("./handlers/hot-reload"),
        require("./handlers/hydroxide"),
        require("./handlers/scanx"),
    }
    for _, registerHandlers in registrars do
        registerHandlers(context, Bridge)
    end

    if not clientId then
        Report("warn", "connected, but the server never confirmed registration (will activate when registered)")
    end

    -- Also stop waiting when a newer connector takes over this session.
    while Bridge.Connected and IsCurrentConnector() do
        if Bridge.ClientId and Bridge.ClientId ~= activatedClientId then
            activatedClientId = Bridge.ClientId
            ActivateMappingForClient(Bridge.ClientId)
        end
        task.wait(0.25)
    end
    local replaced = Bridge.Replaced == true
    if replaced then
        Report("warn", "another connector took over this session, stopping this one")
    elseif IsCurrentConnector() then
        Report("warn", "disconnected: " .. tostring(Bridge.DisconnectReason or "unknown reason") .. ", reconnecting")
    end
    Bridge:Destroy()

    if ScriptMappingPipeline.bridge == Bridge then
        ScriptMappingPipeline.bridge = nil
    end
    if replaced then
        return
    end
    task.wait(1)
end

print("[roblox-mcp] previous connector stopped, a newer one took over")
end
