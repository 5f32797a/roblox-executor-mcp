return function(context, Bridge)
    local Compatibility = context.Compatibility
    local Environment = context.Environment or (type(getgenv) == "function" and getgenv()) or _G
    local lookup = if Compatibility and type(Compatibility.Lookup) == "function"
        then Compatibility.Lookup
        else function(name)
            return Environment[name] or _G[name]
        end

    local function httpGet(url)
        if Compatibility and type(Compatibility.HttpGet) == "function" then
            return Compatibility.HttpGet(url)
        end
        return game:HttpGet(url)
    end

    local function setThreadIdentity(identity)
        if Compatibility and type(Compatibility.SetThreadIdentity) == "function" then
            return Compatibility.SetThreadIdentity(identity)
        end
        return false
    end

    Bridge:BindToType("ensure-hydroxide", function(data)
        if Environment.oh then
            return { status = "already_loaded" }
        end
        local loadStringFn = lookup("loadstring")
        if type(loadStringFn) ~= "function" then
            return { status = "error", error = "loadstring is unavailable on this executor" }
        end

        local url = data.url or "https://gitlab.com/DexCodeSX/MC-Hydroxide/-/raw/release/hydroxide.lua"
        local ok, err = pcall(function()
            local body = httpGet(url)
            local chunk, compileErr = loadStringFn(body, "hydroxide")
            assert(chunk, compileErr)
            chunk()
        end)
        if not ok then
            return { status = "error", error = tostring(err) }
        end

        local deadline = os.clock() + 5
        while not Environment.oh and os.clock() < deadline do
            task.wait(0.05)
        end
        return { status = Environment.oh and "loaded" or "no-oh-global", url = url }
    end)

    Bridge:BindToType("hydroxide-scan-upvalues", function(data)
        if not Environment.oh then
            return { status = "not-loaded" }
        end
        local getgcFn = lookup("getgc")
        local getupvaluesFn = lookup("getupvalues")
        local checkclosureFn = lookup("checkclosure") or lookup("isexecutorclosure")
        if type(getgcFn) ~= "function" or type(getupvaluesFn) ~= "function" then
            return { status = "unsupported", error = "getgc/getupvalues unavailable on this executor" }
        end

        local query = (data.query or ""):lower()
        local limit = tonumber(data.limit) or 25
        local out = {}
        for _, fn in getgcFn() do
            if typeof(fn) == "function" and (type(checkclosureFn) ~= "function" or not checkclosureFn(fn)) then
                local ok, ups = pcall(getupvaluesFn, fn)
                if ok and ups then
                    for i, v in pairs(ups) do
                        local typ = typeof(v)
                        local repr = typ == "string" and v or tostring(v)
                        if query == "" or repr:lower():find(query, 1, true) or typ:lower():find(query, 1, true) then
                            local info = (debug and debug.getinfo and debug.getinfo(fn)) or {}
                            table.insert(out, {
                                index = i,
                                type = typ,
                                value = repr:sub(1, 120),
                                source = info.source,
                                line = info.currentline,
                                name = info.name,
                            })
                            if #out >= limit then break end
                        end
                    end
                end
            end
            if #out >= limit then break end
        end
        return { count = #out, results = out }
    end)

    Bridge:BindToType("hydroxide-scan-constants", function(data)
        if not Environment.oh then
            return { status = "not-loaded" }
        end
        local getgcFn = lookup("getgc")
        local getconstantsFn = lookup("getconstants")
        local checkclosureFn = lookup("checkclosure") or lookup("isexecutorclosure")
        if type(getgcFn) ~= "function" or type(getconstantsFn) ~= "function" then
            return { status = "unsupported", error = "getgc/getconstants unavailable on this executor" }
        end

        local query = (data.query or ""):lower()
        local limit = tonumber(data.limit) or 25
        local out = {}
        for _, fn in getgcFn() do
            if typeof(fn) == "function" and (type(checkclosureFn) ~= "function" or not checkclosureFn(fn)) then
                local ok, consts = pcall(getconstantsFn, fn)
                if ok and consts then
                    for i, v in pairs(consts) do
                        local typ = typeof(v)
                        local repr = tostring(v)
                        if query == "" or repr:lower():find(query, 1, true) then
                            local info = (debug and debug.getinfo and debug.getinfo(fn)) or {}
                            table.insert(out, {
                                index = i,
                                type = typ,
                                value = repr:sub(1, 120),
                                source = info.source,
                                line = info.currentline,
                            })
                            if #out >= limit then break end
                        end
                    end
                end
            end
            if #out >= limit then break end
        end
        return { count = #out, results = out }
    end)

    Bridge:BindToType("hydroxide-list-modules", function(data)
        local getloadedmodulesFn = lookup("getloadedmodules")
        if type(getloadedmodulesFn) ~= "function" then
            return { status = "unsupported", error = "getloadedmodules unavailable on this executor" }
        end

        local query = (data.query or ""):lower()
        local limit = tonumber(data.limit) or 50
        local out = {}
        for _, m in getloadedmodulesFn() do
            local full = m:GetFullName()
            if query == "" or full:lower():find(query, 1, true) then
                table.insert(out, { path = full, name = m.Name, debugId = m:GetDebugId() })
                if #out >= limit then break end
            end
        end
        return { count = #out, results = out }
    end)

    if not Environment.__mcpClosureSpies then
        Environment.__mcpClosureSpies = {}
    end

    Bridge:BindToType("hydroxide-spy-closure", function(data)
        local action = data.action or "list"
        local spies = Environment.__mcpClosureSpies
        if action == "list" then
            local out = {}
            for id, s in pairs(spies) do
                table.insert(out, { id = id, calls = s.calls, hooked = s.hooked })
            end
            return { count = #out, results = out }
        end

        -- spyId avoids clobbering the bridge transport correlation id (data.id).
        local spyId = data.spyId
        if action == "stop" and spyId then
            local s = spies[spyId]
            local restoreFn = lookup("restorefunction")
            if s and s.original and type(restoreFn) == "function" then
                pcall(restoreFn, s.fn)
            end
            spies[spyId] = nil
            return { status = "stopped", id = spyId }
        end

        if action == "logs" and spyId then
            local s = spies[spyId]
            if not s then
                return { status = "not-found" }
            end
            return { count = #s.log, results = s.log }
        end

        if action == "start" then
            local source = data.getter
            if not source then
                return { status = "missing-getter" }
            end

            local loadStringFn = lookup("loadstring")
            local hookfunctionFn = lookup("hookfunction")
            local newcclosureFn = lookup("newcclosure")
            local checkcallerFn = lookup("checkcaller")
            if
                type(loadStringFn) ~= "function"
                or type(hookfunctionFn) ~= "function"
                or type(newcclosureFn) ~= "function"
                or type(checkcallerFn) ~= "function"
            then
                return {
                    status = "unsupported",
                    error = "hookfunction/newcclosure/checkcaller/loadstring required for closure spying",
                }
            end

            local hotBlocklist = {
                [print] = "print",
                [warn] = "warn",
                [error] = "error",
                [pcall] = "pcall",
                [xpcall] = "xpcall",
                [tostring] = "tostring",
                [tonumber] = "tonumber",
                [type] = "type",
                [typeof] = "typeof",
                [require] = "require",
                [task.wait] = "task.wait",
                [task.spawn] = "task.spawn",
                [task.defer] = "task.defer",
            }

            setThreadIdentity(8)
            local getterFn, gerr = loadStringFn("return " .. source, "spy-getter")
            if not getterFn then
                return { status = "compile-error", error = gerr }
            end

            local ok, target = pcall(getterFn)
            if not ok or typeof(target) ~= "function" then
                return { status = "bad-target", error = tostring(target) }
            end

            if hotBlocklist[target] then
                return {
                    status = "blocked",
                    reason = "refusing to hook hot global '" .. hotBlocklist[target] .. "', would deadlock the connector",
                }
            end

            local id = tostring(target):gsub("function: ", "")
            if spies[id] then
                return { status = "already-hooked", id = id }
            end

            local spy = { fn = target, calls = 0, log = {}, hooked = true }
            local maxLog = 50
            spy.original = hookfunctionFn(target, newcclosureFn(function(...)
                spy.calls = spy.calls + 1
                if #spy.log < maxLog and not checkcallerFn() then
                    local args = { ... }
                    local snap = {}
                    for i, v in ipairs(args) do
                        snap[i] = tostring(v):sub(1, 80)
                    end
                    table.insert(spy.log, { t = os.clock(), args = snap })
                end
                return spy.original(...)
            end))
            spies[id] = spy
            return { status = "hooked", id = id }
        end

        return { status = "unknown-action", action = action }
    end)
end
