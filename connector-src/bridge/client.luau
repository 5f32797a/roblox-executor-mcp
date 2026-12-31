return function(context)
local request = context.Request or request
local ConnectWebSocket = context.ConnectWebSocket
local HttpService = context.HttpService
local BridgeURL = context.BridgeURL
local WebSocketAvailable = context.WebSocketAvailable
local GetRegistrationInfo = context.GetRegistrationInfo
local SanitizeForOutput = context.SanitizeForOutput
local LuaEncode = context.LuaEncode

local function EncodeQueryComponent(value)
    local text = tostring(value or "")
    local ok, encoded = pcall(function()
        return HttpService:UrlEncode(text)
    end)
    if ok and type(encoded) == "string" then
        return encoded
    end
    return (string.gsub(text, "([^%w%-_%.~])", function(ch)
        return string.format("%%%02X", string.byte(ch))
    end))
end

local function EmitWarning(message)
    local output = if type(warn) == "function" then warn else print
    output(message)
end

local function DecodeJsonSafe(raw)
    return pcall(function()
        return HttpService:JSONDecode(raw)
    end)
end

--// Base Bridge Class \\--
local BaseBridge = {}; do
    BaseBridge.__index = BaseBridge
    
    function BaseBridge:BindToType(type, callback)
        self.Callbacks[type] = callback
    end

    function BaseBridge:BindToTypeRaw(type, callback)
        self.Callbacks[type] = callback
        self.RawCallbacks = self.RawCallbacks or {}
        self.RawCallbacks[type] = true
    end

    function BaseBridge:CreateAlias(type, aliases)
        for _, alias in aliases do
            self.Callbacks[alias] = self.Callbacks[type]
            if self.RawCallbacks and self.RawCallbacks[type] then
                self.RawCallbacks[alias] = true
            end
        end
    end

    function BaseBridge:TrackThread(callback)
        local thread
        thread = task.spawn(function()
            callback()
            if thread and self.CommandThreads then
                self.CommandThreads[thread] = nil
            end
        end)
        -- task.spawn resumes immediately, so a command that never yields is already dead here.
        if self.CommandThreads and coroutine.status(thread) ~= "dead" then
            self.CommandThreads[thread] = true
        end
        return thread
    end

    -- The server sends "replaced" when another connector registers for the same Roblox
    -- session. Stop for good so the two do not keep kicking each other off.
    function BaseBridge:MarkReplaced(data)
        self.Replaced = true
        self.DisconnectReason = "replaced: " .. tostring(data and data.reason or "another connector took over")
        self.Connected = false
    end

    function BaseBridge:Destroy()
        self.Connected = false
        local current = coroutine.running()
        for _, field in { "AliveThread", "PollThread", "ProbeThread" } do
            local thread = self[field]
            self[field] = nil
            if thread and thread ~= current then pcall(task.cancel, thread) end
        end
        if self.CommandThreads then
            local threads = self.CommandThreads
            self.CommandThreads = {}
            for thread in threads do
                if thread ~= current then pcall(task.cancel, thread) end
            end
        end
        for _, field in { "MessageConnection", "CloseConnection" } do
            local connection = self[field]
            self[field] = nil
            if connection then pcall(function() connection:Disconnect() end) end
        end
        if self.WebSocket then
            local socket = self.WebSocket
            self.WebSocket = nil
            pcall(function() socket:Close() end)
        end
        if self.Callbacks then table.clear(self.Callbacks) end
        if self.RawCallbacks then table.clear(self.RawCallbacks) end
    end

    function BaseBridge:HandleMessage(data)
        if self.Callbacks[data.type] then
            local success, result = pcall(function()
                return self.Callbacks[data.type](data)
            end)

            if success and result == nil then
                return nil
            end

            if not success then
                return self:FormatResponse(result, data.id, true)
            end

            if self.RawCallbacks and self.RawCallbacks[data.type] then
                return {
                    output = tostring(result),
                    success = true,
                    id = data.id
                }
            end

            return self:FormatResponse(result, data.id, false)
        end
        return nil
    end
    
    function BaseBridge:FormatResponse(message, id, isError)
        if isError then
            return {
                error = tostring(message),
                success = false,
                id = id
            }
        end
        
        local output = SanitizeForOutput(message)
        if typeof(output) ~= "table" then
            output = { output }
        end
    
        return {
            output = LuaEncode(output, {
                Prettify = false
            }),
            success = true,
            id = id
        }
    end
    
    function BaseBridge:IsAlive()
        local success, result = pcall(function()
            local response
            local done = false
            local thread = task.spawn(function()
                local success, data = pcall(request, {
                    Url = "http://" .. BridgeURL,
                    Method = "GET"
                })

                if success then
                    response = data
                else
                    self.LastProbeError = "request failed: " .. tostring(data)
                end
                done = true
            end)
            self.ProbeThread = thread

            local start = os.clock()
            repeat task.wait(0.05) until done or os.clock() - start > 5
            self.ProbeThread = nil

            if not done then
                task.cancel(thread)
                self.LastProbeError = self.LastProbeError or ("no response from http://" .. BridgeURL .. " within 5 seconds")
                return false
            end
            if response == nil then
                self.LastProbeError = self.LastProbeError or ("request returned no response from http://" .. BridgeURL)
                return false
            end
    
            -- 426 = Upgrade Required (WebSocket), 200 = HTTP mode
            if response.StatusCode == 426 or response.StatusCode == 200 then
                self.LastProbeError = nil
                return true
            end
    
            self.LastProbeError = "unexpected HTTP status " .. tostring(response.StatusCode) .. " from http://" .. BridgeURL .. " (is this the MCP server?)"
            return false
        end)
    
        if not success then
            return false
        end
    
        return result
    end
end

--// WebSocket Bridge \\--
local WebSocketBridge = setmetatable({}, {__index = BaseBridge}); do
    WebSocketBridge.__index = WebSocketBridge
    
    function WebSocketBridge.new(onAliveOk)
        local self = setmetatable({}, WebSocketBridge)
    
        --// Yield until the server is alive with exponential backoff \\--
        local retryDelay = 0.5
        local maxRetryDelay = 5
        local maxAttempts = 10
        local attempts = 0
        
        while not self:IsAlive() do
            attempts += 1
            if attempts >= maxAttempts then
                error("Failed to reach the MCP server at " .. BridgeURL .. " after " .. maxAttempts .. " attempts: " .. tostring(self.LastProbeError or "unknown error"))
            end
            task.wait(retryDelay)
            retryDelay = math.min(retryDelay * 1.5, maxRetryDelay)
        end
        if onAliveOk then onAliveOk() end
    
        --// Connect to the server with timeout \\--
        local wsConnection = nil
        local wsError = nil
        local wsDone = false
        local connectionThread = task.spawn(function()
            local success, result = pcall(function()
                return ConnectWebSocket("ws://" .. BridgeURL)
            end)
            if success then
                wsConnection = result
            else
                wsError = result
            end
            wsDone = true
        end)
        
        local connectionStart = os.clock()
        repeat task.wait(0.05) until wsDone or os.clock() - connectionStart > 5
        
        if not wsDone then
            task.cancel(connectionThread)
            error("WebSocket connection timed out after 5 seconds")
        end
        if wsConnection == nil then
            error("WebSocket connection failed: " .. tostring(wsError or "connector returned nil"))
        end
        
        self.WebSocket = wsConnection
        self.Connected = true
        self.Callbacks = {}
        self.ClientId = nil
        self.CommandThreads = {}

        self.AliveThread = task.spawn(function()
            local consecutiveFailures = 0
            while self.Connected do
                task.wait(1)
                if not self.Connected then
                    break
                end

                if self:IsAlive() then
                    consecutiveFailures = 0
                    continue
                end

                consecutiveFailures += 1
                if consecutiveFailures < 3 then
                    continue
                end
                
                self.DisconnectReason = "3 heartbeat checks failed in a row: " .. tostring(self.LastProbeError or "unknown error")
                self.Connected = false
                break
            end
    
            local socket = self.WebSocket
            if socket then
                pcall(function()
                    socket:Close()
                end)
            end
        end)

        --// On Message \\--
        -- Listeners go in before registration so a fast "registered" reply is not dropped.
        self.MessageConnection = self.WebSocket.OnMessage:Connect(function(message)
            local decodedOk, data = DecodeJsonSafe(message)
            if not decodedOk or typeof(data) ~= "table" then
                EmitWarning("[roblox-mcp] ignoring malformed WebSocket message: " .. tostring(data))
                return
            end

            --// Handle registration response \\--
            if data.type == "registered" then
                self.ClientId = data.clientId
                return
            end
            if data.type == "replaced" then
                self:MarkReplaced(data)
                return
            end

            self:TrackThread(function()
                local response = self:HandleMessage(data)
                local socket = self.WebSocket
                if response and socket and self.Connected then
                    local encodeOk, encoded = pcall(function()
                        return HttpService:JSONEncode(response)
                    end)
                    if encodeOk then
                        pcall(function() socket:Send(encoded) end)
                    else
                        EmitWarning("[roblox-mcp] failed to encode WebSocket response: " .. tostring(encoded))
                    end
                end
            end)
        end)

        --// On Close \\--
        self.CloseConnection = self.WebSocket.OnClose:Connect(function()
            self.DisconnectReason = self.DisconnectReason or "the WebSocket was closed"
            self.Connected = false
        end)

        --// Send registration \\--
        local registered, registrationError = pcall(function()
            self.WebSocket:Send(HttpService:JSONEncode(GetRegistrationInfo()))
        end)
        if not registered then
            self:Destroy()
            error(registrationError)
        end

        return self
    end
    
    function WebSocketBridge:WaitForDisconnect()
        while self.Connected do
            task.wait(0.1)
        end
    end
end

--// HTTP Polling Bridge \\--
local HTTPBridge = setmetatable({}, {__index = BaseBridge}); do
    HTTPBridge.__index = HTTPBridge
    
    local function RegisterHTTPClient(self)
        local lastRegisterWarning
        local ok, regError = pcall(function()
            local regResponse = request({
                Url = "http://" .. BridgeURL .. "/register",
                Method = "POST",
                Headers = { ["Content-Type"] = "application/json" },
                Body = HttpService:JSONEncode(GetRegistrationInfo()),
            })
            if not regResponse or regResponse.StatusCode ~= 200 then
                lastRegisterWarning = "HTTP /register returned status " .. tostring(regResponse and regResponse.StatusCode)
                return
            end
            if regResponse.Body and regResponse.Body ~= "" then
                local decodedOk, regData = DecodeJsonSafe(regResponse.Body)
                if decodedOk and typeof(regData) == "table" and regData.clientId ~= nil then
                    self.ClientId = regData.clientId
                else
                    lastRegisterWarning = "HTTP /register returned invalid body: " .. tostring(regData)
                end
            end
        end)
        if not ok then
            lastRegisterWarning = "HTTP /register failed: " .. tostring(regError)
        end
        if lastRegisterWarning and self.LastRegisterError ~= lastRegisterWarning then
            self.LastRegisterError = lastRegisterWarning
            EmitWarning("[roblox-mcp] " .. lastRegisterWarning)
        elseif self.ClientId then
            self.LastRegisterError = nil
        end
        return self.ClientId ~= nil
    end

    function HTTPBridge.new(skipAliveCheck)
        local self = setmetatable({}, HTTPBridge)
    
        --// Yield until the server is alive with exponential backoff \\--
        if not skipAliveCheck then
            local retryDelay = 0.5
            local maxRetryDelay = 5
            local maxAttempts = 10
            local attempts = 0
            
            while not self:IsAlive() do
                attempts += 1
                if attempts >= maxAttempts then
                    error("Failed to reach the MCP server at " .. BridgeURL .. " after " .. maxAttempts .. " attempts: " .. tostring(self.LastProbeError or "unknown error"))
                end
                task.wait(retryDelay)
                retryDelay = math.min(retryDelay * 1.5, maxRetryDelay)
            end
        end
    
        self.Connected = true
        self.Callbacks = {}
        self.PollInterval = 0.1
        self.ClientId = nil
        self.CommandThreads = {}

        --// Register with the server \\--
        RegisterHTTPClient(self)
        local nextRegisterRetryAt = os.clock() + 1
    
        --// Start polling thread \\--
        self.PollThread = task.spawn(function()
            local consecutiveFailures = 0
            
            while self.Connected do
                if not self.ClientId and os.clock() >= nextRegisterRetryAt then
                    RegisterHTTPClient(self)
                    nextRegisterRetryAt = os.clock() + 1
                end
                local gotCommands = false
                local success, pollError = pcall(function()
                    local pollUrl = "http://" .. BridgeURL .. "/poll"
                    if self.ClientId then
                        pollUrl = pollUrl .. "?clientId=" .. EncodeQueryComponent(self.ClientId)
                    end
                    local response = request({
                        Url = pollUrl,
                        Method = "GET"
                    })

                    --// Server might be down \\--
                    if response.StatusCode ~= 204 and response.StatusCode ~= 200 then
                        consecutiveFailures += 1
                        if consecutiveFailures >= 3 then
                            self.DisconnectReason = "3 polls in a row returned HTTP " .. tostring(response.StatusCode)
                            self.Connected = false
                        end

                        return
                    end
                    
                    consecutiveFailures = 0
    
                    --// Handle response \\--
                    if response.Body and response.Body ~= "" then
                        local decodedOk, data = DecodeJsonSafe(response.Body)
                        if not decodedOk or typeof(data) ~= "table" then
                            EmitWarning("[roblox-mcp] ignoring malformed HTTP poll body: " .. tostring(data))
                            return
                        end
                        local commands = {}
                        if data.type == nil and #data > 0 then
                            commands = data
                        elseif data.type ~= nil then
                            commands = { data }
                        end

                        for _, command in ipairs(commands) do
                            if command.type == "replaced" then
                                self:MarkReplaced(command)
                                break
                            end
                            gotCommands = true
                            self:TrackThread(function()
                                local result = self:HandleMessage(command)
                                if result == nil or not self.Connected then return end

                                --// Send response back \\--
                                request({
                                    Url = "http://" .. BridgeURL .. "/respond",
                                    Method = "POST",
                                    Headers = {
                                        ["Content-Type"] = "application/json"
                                    },
                                    Body = HttpService:JSONEncode(result)
                                })
                            end)
                        end
                    end
                end)
    
                if not success then
                    consecutiveFailures += 1
                    if consecutiveFailures >= 3 then
                        self.DisconnectReason = "3 polls in a row failed: " .. tostring(pollError)
                        self.Connected = false
                    end
                end
    
                if not gotCommands then
                    task.wait(self.PollInterval)
                end
            end
        end)
    
        return self
    end
    
    function HTTPBridge:WaitForDisconnect()
        while self.Connected do
            task.wait(0.1)
        end
    end
end

--// Create Bridge \\--
local function CreateBridge()
    if WebSocketAvailable then
        local reachedServer = false
        local success, bridge = pcall(function()
            return WebSocketBridge.new(function()
                reachedServer = true
            end)
        end)
        
        if success then
            return bridge
        end
        if not reachedServer then
            error(bridge, 0)
        end
        EmitWarning("[roblox-mcp] WebSocket failed, falling back to HTTP polling: " .. tostring(bridge))
        return HTTPBridge.new(true)
    end

    return HTTPBridge.new(false)
end

return {
    CreateBridge = CreateBridge,
}
end
