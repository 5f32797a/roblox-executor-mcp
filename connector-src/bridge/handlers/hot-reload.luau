return function(context, Bridge)
    local Environment = context.Environment or (type(getgenv) == "function" and getgenv()) or _G
    local Compatibility = context.Compatibility
    local lookup = if Compatibility and type(Compatibility.Lookup) == "function"
        then Compatibility.Lookup
        else function(name)
            return Environment[name] or _G[name]
        end

    Environment.__mcp_hr_state = Environment.__mcp_hr_state or {}

    Bridge:BindToType("hot-reload", function(data)
        local source = data.source or ""
        local label = data.label or "live"
        local stateKey = data.stateKey or label

        -- Expose a stable state slot user scripts can keep config in across reloads.
        Environment.__mcp_hr_state[stateKey] = Environment.__mcp_hr_state[stateKey] or {}
        Environment.STATE = Environment.__mcp_hr_state[stateKey]

        local loadStringFn = lookup("loadstring")
        if type(loadStringFn) ~= "function" then
            return { status = "compile-error", error = "loadstring is unavailable on this executor" }
        end

        local chunk, err = loadStringFn(source, "@" .. label)
        if not chunk then
            if type(Bridge.PushEvent) == "function" then
                Bridge:PushEvent("hot-reload-applied", { label = label, ok = false, error = err })
            end
            return { status = "compile-error", error = err }
        end

        local ok, runErr = pcall(chunk)
        if type(Bridge.PushEvent) == "function" then
            Bridge:PushEvent("hot-reload-applied", {
                label = label,
                ok = ok,
                error = ok and nil or tostring(runErr),
                stateKey = stateKey,
            })
        end

        if not ok then
            return { status = "runtime-error", error = tostring(runErr) }
        end
        return { status = "applied", label = label }
    end)
end
