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

    Bridge:BindToType("ensure-scanX", function(data)
        if Environment.scanX then
            return { status = "already_loaded", version = Environment.scanX.version }
        end
        local loadStringFn = lookup("loadstring")
        if type(loadStringFn) ~= "function" then
            return { status = "error", error = "loadstring is unavailable on this executor" }
        end

        local url = data.url or "https://gitlab.com/DexCodeSX/scanX/-/raw/main/scanX.lua"
        -- Headless so loading scanX does not pop an interactive window on the user's screen.
        Environment.scanX_headless = true
        local ok, err = pcall(function()
            local body = httpGet(url)
            local chunk, compileErr = loadStringFn(body, "scanX")
            assert(chunk, compileErr)
            chunk()
        end)
        if not ok then
            return { status = "error", error = tostring(err) }
        end

        local deadline = os.clock() + 6
        while not Environment.scanX and os.clock() < deadline do
            task.wait(0.05)
        end
        if not Environment.scanX then
            return { status = "no-global", url = url }
        end
        return { status = "loaded", version = Environment.scanX.version, url = url }
    end)

    Bridge:BindToType("scanX-memory", function(data)
        if not Environment.scanX then
            return { status = "not-loaded" }
        end
        local sx = Environment.scanX
        local limit = tonumber(data.limit) or 50
        pcall(sx.scanMemory)
        local ok, rows = pcall(sx.searchMemory, data.query or "", data.regex == true)
        if not ok then
            return { status = "error", error = tostring(rows) }
        end
        local out = {}
        for i, r in ipairs(rows) do
            out[i] = r
            if i >= limit then break end
        end
        return { count = #out, results = out }
    end)

    Bridge:BindToType("scanX-remotes", function(data)
        if not Environment.scanX then
            return { status = "not-loaded" }
        end
        local sx = Environment.scanX
        local limit = tonumber(data.limit) or 50
        pcall(sx.scanRemotes)
        local ok, rows = pcall(sx.searchRemotes, data.query or "", data.regex == true)
        if not ok then
            return { status = "error", error = tostring(rows) }
        end
        local out = {}
        for i, r in ipairs(rows) do
            out[i] = r
            if i >= limit then break end
        end
        return { count = #out, results = out }
    end)

    Bridge:BindToType("scanX-scripts", function(data)
        if not Environment.scanX then
            return { status = "not-loaded" }
        end
        local sx = Environment.scanX
        local limit = tonumber(data.limit) or 50
        pcall(sx.scanScripts)
        local ok, rows = pcall(sx.searchScripts, data.query or "", data.regex == true)
        if not ok then
            return { status = "error", error = tostring(rows) }
        end
        local out = {}
        for i, r in ipairs(rows) do
            out[i] = r
            if i >= limit then break end
        end
        return { count = #out, results = out }
    end)

    Bridge:BindToType("scanX-callers", function(data)
        if not Environment.scanX then
            return { status = "not-loaded" }
        end
        local sx = Environment.scanX
        local name = data.name or ""
        if name == "" then
            return { status = "missing-name" }
        end
        pcall(sx.scanScripts)
        local ok, rows = pcall(sx.findCallers, name)
        if not ok then
            return { status = "error", error = tostring(rows) }
        end
        local limit = tonumber(data.limit) or 60
        local out = {}
        for i, r in ipairs(rows) do
            out[i] = r
            if i >= limit then break end
        end
        return { count = #out, results = out }
    end)
end
