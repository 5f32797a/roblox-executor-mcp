-- roblox-executor-mcp autoexec
-- Roblox Executor MCP loader. Set BridgeURL to the host:port of the MCP server.
local env = (type(getgenv) == "function" and getgenv()) or _G
local BridgeURL = (type(env) == "table" and (env.BridgeURL or env.bridgeurl)) or "localhost:16384"

local function fetchUrl(url)
    local ok, body = pcall(function()
        return game:HttpGet(url)
    end)
    if ok and type(body) == "string" and #body > 0 then
        return body
    end
    local send = request or http_request or (type(syn) == "table" and syn.request) or (type(http) == "table" and http.request)
    if type(send) == "function" then
        local resOk, res = pcall(send, { Url = url, Method = "GET" })
        local status = type(res) == "table" and tonumber(res.StatusCode or res.Status or res.status_code or res.status)
        local resBody = type(res) == "table" and (res.Body or res.body)
        if resOk and status == 200 and type(resBody) == "string" and #resBody > 0 then
            return resBody
        end
    end
    return nil
end

local source = fetchUrl("http://" .. BridgeURL .. "/script.luau")
    or fetchUrl("https://raw.githubusercontent.com/5f32797a/roblox-executor-mcp/main/connector.luau")
assert(type(source) == "string" and #source > 0, "[roblox-mcp] Failed to download connector from local server or GitHub fallback.")
local enableScriptMapping = not (type(env) == "table" and env.EnableScriptMapping == false)
loadstring(source)({ BridgeURL = BridgeURL, EnableScriptMapping = enableScriptMapping })
