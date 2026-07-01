-- MCP Connector UI
-- v3.0.0
-- handles: bridge url storage, version + platform check against server,
-- settings drawer (websocket / decomp toggles), live event log, animated open/close.
-- icons are rbxassetid (Lucide pack).

local CONNECTOR_VERSION = "3.8.4"
local CONNECTOR_LOADER  = "https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/connector.luau"

local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")

-- ====== icons (Lucide rbxasset ids) ======
local IC = {
    logo      = "rbxassetid://130551565616516", -- zap (clean lightning, brand mark)
    link      = "rbxassetid://131607023382430", -- link
    plug      = "rbxassetid://99782373064495",  -- plug
    plugZap   = "rbxassetid://74506269884055",  -- plug-zap
    settings  = "rbxassetid://80758916183665",  -- settings
    close     = "rbxassetid://110786993356448", -- x
    clear     = "rbxassetid://110786993356448", -- x
    check     = "rbxassetid://93898873302694",  -- check
    chevronUp = "rbxassetid://122444883127455", -- chevron-up
    chevronDn = "rbxassetid://134243273101015", -- chevron-down
    chevronR  = "rbxassetid://92473583511724",  -- chevron-right
    info      = "rbxassetid://124560466474914", -- info
    alert     = "rbxassetid://83898160590116",  -- circle-alert
    ok        = "rbxassetid://85262178816537",  -- circle-check
    err       = "rbxassetid://76821953846248",  -- circle-x
    wifi      = "rbxassetid://104669375183960", -- wifi
    wifiOff   = "rbxassetid://74113634330106",  -- wifi-off
    server    = "rbxassetid://92188766517878",  -- server
    cable     = "rbxassetid://128449944504901", -- cable
    signal    = "rbxassetid://78424889355261",  -- signal
    globe     = "rbxassetid://114238209622913", -- globe
    terminal  = "rbxassetid://106783148545356", -- terminal
    laptop    = "rbxassetid://111387063244975", -- laptop
    monitor   = "rbxassetid://72664649203050",  -- monitor
    phone     = "rbxassetid://96623008834511",  -- smartphone
    refresh   = "rbxassetid://138133190015277", -- refresh-cw
    loader    = "rbxassetid://116535712789945", -- loader-circle
    gauge     = "rbxassetid://110273524101447", -- gauge
    sparkles  = "rbxassetid://138635884129147", -- sparkles
    activity  = "rbxassetid://94212016861936",  -- activity
    gamepad   = "rbxassetid://92483947987410",  -- gamepad-2
    ban       = "rbxassetid://90767043015246",  -- ban, the deliberate hard block (not generic err)
    copy      = "rbxassetid://78979572434545",  -- copy
}

-- ====== storage ======
local STORAGE_KEY  = "mcp_bridge_url.txt"
local SETTINGS_KEY = "mcp_settings.json"

local function saveURL(url)
    pcall(function() writefile(STORAGE_KEY, url) end)
end
local function loadURL()
    local ok, d = pcall(function() return readfile(STORAGE_KEY) end)
    if ok and d and #d > 3 then return d end
    return ""
end

local defaultSettings = {
    disableWebSocket = true,
    disableInitialDecomp = true,
    autoConnect = true,
}

local function loadSettings()
    local ok, d = pcall(function() return readfile(SETTINGS_KEY) end)
    if ok and d then
        local ok2, parsed = pcall(function() return HttpService:JSONDecode(d) end)
        if ok2 and type(parsed) == "table" then
            for k, v in defaultSettings do
                if parsed[k] == nil then parsed[k] = v end
            end
            return parsed
        end
    end
    return table.clone(defaultSettings)
end
local function saveSettings(s)
    pcall(function() writefile(SETTINGS_KEY, HttpService:JSONEncode(s)) end)
end

local settings = loadSettings()

-- ====== auto detect executor + device ======
local function detectExecutor()
    -- ask the executor for its own name, never assume one
    if identifyexecutor then
        local ok, n, ver = pcall(identifyexecutor)
        if ok and n and n ~= "" then
            return ver and (n .. " " .. ver) or n
        end
    end
    if getexecutorname then
        local ok, n = pcall(getexecutorname)
        if ok and n then return n end
    end
    return "unknown executor"
end

local function detectDevice()
    -- client side device shape. server has the real host OS, this is the player's box.
    local UIS = UserInputService
    if UIS.TouchEnabled and not UIS.KeyboardEnabled then
        return "mobile", IC.phone
    elseif UIS.GamepadEnabled and not UIS.KeyboardEnabled then
        return "console", IC.gamepad -- was monitor, that reads as a pc display
    end
    return "desktop", IC.laptop
end

local execName = detectExecutor()
local deviceKind, deviceIcon = detectDevice()

-- respect the players accessibility setting. if they asked for less motion, kill the
-- ambient loops (orb drift, status pulse) and leave everything static
local reduceMotion = false
pcall(function() reduceMotion = game:GetService("GuiService").ReducedMotionEnabled end)

-- server side host info comes from /api/version. start unknown, fill in on probe.
local serverHost = nil

-- ====== net helpers ======
-- request global isnt named the same everywhere. some have request, others use http_request/syn.request/etc
local httpReq = request or http_request or (syn and syn.request) or (http and http.request) or (fluxus and fluxus.request)
local function tryRequest(url, method, body, headers)
    if not httpReq then return nil end
    local ok, res = pcall(httpReq, {
        Url = url,
        Method = method or "GET",
        Headers = headers or {},
        Body = body,
    })
    if ok then return res end
    return nil
end

local function checkBridgeOnline(url)
    -- strip any pasted scheme/trailing slash or we build http://https://foo and both probes die
    local host = url:gsub("^%s+", ""):gsub("%s+$", ""):gsub("^https?://", ""):gsub("/+$", "")
    -- local / explicit-port bridges are usually http, cloudflare/ngrok tunnels are https.
    -- order the likely one first so mobile tunnels dont eat a guaranteed-failed http round trip
    local httpFirst = host:match("^localhost") or host:match("^%d+%.%d+%.%d+%.%d+") or host:match(":%d+$")
    local hosts = httpFirst and { "http://" .. host, "https://" .. host } or { "https://" .. host, "http://" .. host }
    for _, h in hosts do
        local r = tryRequest(h, "GET")
        if r and (r.StatusCode == 200 or r.StatusCode == 426 or r.StatusCode == 101) then
            return true, h
        end
    end
    return false, nil
end

local function queryVersion(base)
    -- platform left blank, let the server tell us where it lives instead of asserting
    local q = "/api/version?connector=" .. CONNECTOR_VERSION
    local r = tryRequest(base .. q, "GET")
    if not r or r.StatusCode ~= 200 then return nil end
    local ok, parsed = pcall(function() return HttpService:JSONDecode(r.Body) end)
    if ok then return parsed end
    return nil
end

-- ====== nuke previous instance ======
pcall(function()
    local hui = (gethui and gethui()) or game:GetService("CoreGui")
    local old = hui:FindFirstChild("MCPConnectorUI")
    if old then old:Destroy() end
end)

-- ====== root ======
local ScreenGui = Instance.new("ScreenGui")
ScreenGui.Name = "MCPConnectorUI"
ScreenGui.ResetOnSpawn = false
ScreenGui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
ScreenGui.IgnoreGuiInset = true
ScreenGui.DisplayOrder = 999

local parented = false
if gethui then pcall(function() ScreenGui.Parent = gethui() parented = true end) end
if not parented then pcall(function() ScreenGui.Parent = game:GetService("CoreGui") parented = true end) end
if not parented then ScreenGui.Parent = game.Players.LocalPlayer:WaitForChild("PlayerGui") end

-- ====== palette ======
local C = {
    bg       = Color3.fromRGB(10, 10, 14),
    bgGlass  = Color3.fromRGB(16, 16, 22),
    card     = Color3.fromRGB(20, 20, 28),
    cardAlt  = Color3.fromRGB(26, 26, 36),
    cardHi   = Color3.fromRGB(32, 32, 44),
    line     = Color3.fromRGB(50, 50, 72),
    lineHi   = Color3.fromRGB(80, 80, 110),
    accent   = Color3.fromRGB(130, 100, 255),
    accent2  = Color3.fromRGB(80, 200, 255),
    text     = Color3.fromRGB(235, 235, 245),
    textDim  = Color3.fromRGB(145, 145, 170),
    textMute = Color3.fromRGB(90, 90, 115),
    ok       = Color3.fromRGB(80, 220, 130),
    warn     = Color3.fromRGB(255, 180, 60),
    err      = Color3.fromRGB(255, 90, 100),
    white    = Color3.fromRGB(255, 255, 255),
}

-- ====== icon helper ======
local function ic(parent, id, sizePx, color, posUDim2)
    local img = Instance.new("ImageLabel")
    img.BackgroundTransparency = 1
    img.Image = id
    img.ImageColor3 = color or C.text
    img.Size = UDim2.fromOffset(sizePx, sizePx)
    if posUDim2 then img.Position = posUDim2 end
    img.ZIndex = (parent.ZIndex or 1) + 1
    img.Parent = parent
    return img
end

-- ====== overlay with drifting orbs ======
local Overlay = Instance.new("Frame")
Overlay.Name = "Overlay"
Overlay.Size = UDim2.fromScale(1, 1)
Overlay.BackgroundColor3 = Color3.fromRGB(0, 0, 0)
Overlay.BackgroundTransparency = 1
Overlay.BorderSizePixel = 0
Overlay.Parent = ScreenGui

local function makeOrb(color, sizePx, parent)
    local f = Instance.new("Frame")
    f.Size = UDim2.fromOffset(sizePx, sizePx)
    f.BackgroundColor3 = color
    f.BackgroundTransparency = 0.78
    f.BorderSizePixel = 0
    f.Parent = parent
    Instance.new("UICorner", f).CornerRadius = UDim.new(1, 0)
    local grad = Instance.new("UIGradient", f)
    grad.Transparency = NumberSequence.new({
        NumberSequenceKeypoint.new(0, 0.4),
        NumberSequenceKeypoint.new(1, 1),
    })
    return f
end

local orb1 = makeOrb(C.accent, 380, Overlay)
local orb2 = makeOrb(C.accent2, 300, Overlay)
orb1.Position = UDim2.new(0.3, 0, 0.2, 0)
orb2.Position = UDim2.new(0.7, 0, 0.7, 0)

-- ====== main window ======
local WIDTH, HEIGHT = 420, 380
local Main = Instance.new("Frame")
Main.Name = "Main"
Main.AnchorPoint = Vector2.new(0.5, 0.5)
Main.Size = UDim2.fromOffset(WIDTH, HEIGHT)
Main.Position = UDim2.fromScale(0.5, 0.5)
Main.BackgroundColor3 = C.bg
Main.BorderSizePixel = 0
Main.ClipsDescendants = true
Main.Parent = ScreenGui

-- shrink to fit small screens. anchored center so one scale keeps it put.
-- leave a little breathing room (0.92) so it never kisses the screen edge
local uiScale = Instance.new("UIScale")
uiScale.Parent = Main
local function fitScale()
    local vp = workspace.CurrentCamera and workspace.CurrentCamera.ViewportSize or Vector2.new(WIDTH, HEIGHT)
    local s = math.min(vp.X / WIDTH, vp.Y / HEIGHT) * 0.92
    if s > 1 then s = 1 end
    if s < 0.6 then s = 0.6 end
    uiScale.Scale = s
end
fitScale()
if workspace.CurrentCamera then
    workspace.CurrentCamera:GetPropertyChangedSignal("ViewportSize"):Connect(fitScale)
end

Instance.new("UICorner", Main).CornerRadius = UDim.new(0, 18)

local MainStroke = Instance.new("UIStroke", Main)
MainStroke.Color = C.lineHi
MainStroke.Thickness = 1
MainStroke.Transparency = 0.55

local Glass = Instance.new("Frame")
Glass.Size = UDim2.fromScale(1, 1)
Glass.BackgroundColor3 = C.bgGlass
Glass.BackgroundTransparency = 0.1
Glass.BorderSizePixel = 0
Glass.Parent = Main
Instance.new("UICorner", Glass).CornerRadius = UDim.new(0, 18)

-- thin gradient hairline at the top
local Accent = Instance.new("Frame")
Accent.Size = UDim2.new(1, 0, 0, 2)
Accent.BackgroundColor3 = C.accent
Accent.BorderSizePixel = 0
Accent.ZIndex = 5
Accent.Parent = Main
local AccentGrad = Instance.new("UIGradient", Accent)
AccentGrad.Color = ColorSequence.new({
    ColorSequenceKeypoint.new(0, C.accent2),
    ColorSequenceKeypoint.new(0.5, C.accent),
    ColorSequenceKeypoint.new(1, C.accent2),
})

-- ====== header ======
local Header = Instance.new("Frame")
Header.Size = UDim2.new(1, 0, 0, 60)
Header.BackgroundTransparency = 1
Header.ZIndex = 3
Header.Parent = Main

-- logo tile
local Logo = Instance.new("Frame")
Logo.Size = UDim2.fromOffset(32, 32)
Logo.Position = UDim2.new(0, 18, 0.5, -16)
Logo.BackgroundColor3 = C.accent
Logo.BorderSizePixel = 0
Logo.ZIndex = 4
Logo.Parent = Header
Instance.new("UICorner", Logo).CornerRadius = UDim.new(0, 10)
local LogoGrad = Instance.new("UIGradient", Logo)
LogoGrad.Color = ColorSequence.new({
    ColorSequenceKeypoint.new(0, C.accent),
    ColorSequenceKeypoint.new(1, C.accent2),
})
LogoGrad.Rotation = 135
ic(Logo, IC.logo, 18, C.white, UDim2.new(0.5, -9, 0.5, -9))

local Title = Instance.new("TextLabel")
Title.Size = UDim2.new(1, -180, 0, 18)
Title.Position = UDim2.new(0, 60, 0, 12)
Title.BackgroundTransparency = 1
Title.Text = "MCP Connector"
Title.TextColor3 = C.text
Title.TextSize = 15
Title.Font = Enum.Font.GothamBold
Title.TextXAlignment = Enum.TextXAlignment.Left
Title.ZIndex = 4
Title.Parent = Header

local Sub = Instance.new("TextLabel")
Sub.Size = UDim2.new(1, -180, 0, 14)
Sub.Position = UDim2.new(0, 60, 0, 32)
Sub.BackgroundTransparency = 1
Sub.Text = "Roblox executor bridge"
Sub.TextColor3 = C.textDim
Sub.TextSize = 11
Sub.Font = Enum.Font.Gotham
Sub.TextXAlignment = Enum.TextXAlignment.Left
Sub.ZIndex = 4
Sub.Parent = Header

-- version pill (right side). starts neutral, recolors after probe
local VersionPill = Instance.new("Frame")
VersionPill.Size = UDim2.fromOffset(66, 22)
VersionPill.Position = UDim2.new(1, -158, 0.5, -11)
VersionPill.BackgroundColor3 = C.cardAlt
VersionPill.BorderSizePixel = 0
VersionPill.ZIndex = 5
VersionPill.Parent = Header
Instance.new("UICorner", VersionPill).CornerRadius = UDim.new(1, 0)
local VersionStroke = Instance.new("UIStroke", VersionPill)
VersionStroke.Color = C.line
VersionStroke.Thickness = 1
VersionStroke.Transparency = 0.4

local VPIcon = ic(VersionPill, IC.sparkles, 11, C.textDim, UDim2.new(0, 7, 0.5, -5))
local VPLabel = Instance.new("TextLabel")
VPLabel.Size = UDim2.new(1, -22, 1, 0)
VPLabel.Position = UDim2.new(0, 20, 0, 0)
VPLabel.BackgroundTransparency = 1
VPLabel.Text = "v" .. CONNECTOR_VERSION
VPLabel.TextColor3 = C.textDim
VPLabel.TextSize = 11
VPLabel.Font = Enum.Font.GothamMedium
VPLabel.TextXAlignment = Enum.TextXAlignment.Left
VPLabel.ZIndex = 6
VPLabel.Parent = VersionPill

-- icon button factory
local function makeIconButton(name, iconId, posX, accent)
    local b = Instance.new("TextButton")
    b.Name = name
    b.Size = UDim2.fromOffset(36, 36) -- 30 was too small for thumbs
    b.Position = UDim2.new(1, posX, 0.5, -18)
    b.BackgroundColor3 = C.cardAlt
    b.BackgroundTransparency = 0.35
    b.Text = ""
    b.AutoButtonColor = false
    b.BorderSizePixel = 0
    b.ZIndex = 5
    b.Parent = Header
    Instance.new("UICorner", b).CornerRadius = UDim.new(0, 9)
    local img = ic(b, iconId, 16, accent or C.textDim, UDim2.new(0.5, -8, 0.5, -8))
    b.MouseEnter:Connect(function()
        TweenService:Create(b, TweenInfo.new(0.12), {BackgroundTransparency = 0}):Play()
        TweenService:Create(img, TweenInfo.new(0.12), {ImageColor3 = accent or C.text}):Play()
    end)
    b.MouseLeave:Connect(function()
        TweenService:Create(b, TweenInfo.new(0.12), {BackgroundTransparency = 0.35}):Play()
        TweenService:Create(img, TweenInfo.new(0.12), {ImageColor3 = accent or C.textDim}):Play()
    end)
    -- MouseEnter/Leave never fire on touch, so add Down/Up which do. down snappier than up
    b.MouseButton1Down:Connect(function()
        TweenService:Create(b, TweenInfo.new(0.07), {BackgroundTransparency = 0}):Play()
        TweenService:Create(img, TweenInfo.new(0.07), {ImageColor3 = accent or C.text}):Play()
    end)
    b.MouseButton1Up:Connect(function()
        TweenService:Create(b, TweenInfo.new(0.16), {BackgroundTransparency = 0.35}):Play()
        TweenService:Create(img, TweenInfo.new(0.16), {ImageColor3 = accent or C.textDim}):Play()
    end)
    return b, img
end

local SettingsBtn = makeIconButton("Settings", IC.settings, -86)
local CloseBtn = makeIconButton("Close", IC.close, -44, Color3.fromRGB(255, 130, 130))

-- ====== content ======
local Content = Instance.new("Frame")
Content.Size = UDim2.new(1, -36, 1, -76)
Content.Position = UDim2.new(0, 18, 0, 64)
Content.BackgroundTransparency = 1
Content.ClipsDescendants = true
Content.ZIndex = 3
Content.Parent = Main

-- main page
local PageMain = Instance.new("Frame")
PageMain.Size = UDim2.fromScale(1, 1)
PageMain.BackgroundTransparency = 1
PageMain.ZIndex = 3
PageMain.Parent = Content

-- section label helper
local function sectionLabel(parent, iconId, text, y)
    local row = Instance.new("Frame")
    row.Size = UDim2.new(1, 0, 0, 14)
    row.Position = UDim2.new(0, 0, 0, y)
    row.BackgroundTransparency = 1
    row.ZIndex = 4
    row.Parent = parent
    ic(row, iconId, 11, C.accent, UDim2.new(0, 0, 0.5, -6))
    local l = Instance.new("TextLabel")
    l.Size = UDim2.new(1, -18, 1, 0)
    l.Position = UDim2.new(0, 16, 0, 0)
    l.BackgroundTransparency = 1
    l.Text = string.upper(text)
    l.TextColor3 = C.accent
    l.TextSize = 10
    l.Font = Enum.Font.GothamBold
    l.TextXAlignment = Enum.TextXAlignment.Left
    l.ZIndex = 5
    l.Parent = row
    return row
end

sectionLabel(PageMain, IC.link, "Bridge URL", 0)

local InputBox = Instance.new("Frame")
InputBox.Size = UDim2.new(1, 0, 0, 44)
InputBox.Position = UDim2.new(0, 0, 0, 22)
InputBox.BackgroundColor3 = C.card
InputBox.BorderSizePixel = 0
InputBox.ZIndex = 4
InputBox.Parent = PageMain
Instance.new("UICorner", InputBox).CornerRadius = UDim.new(0, 12)
local InputStroke = Instance.new("UIStroke", InputBox)
InputStroke.Color = C.line
InputStroke.Thickness = 1

ic(InputBox, IC.globe, 14, C.textMute, UDim2.new(0, 14, 0.5, -7))

local TextInput = Instance.new("TextBox")
TextInput.Size = UDim2.new(1, -78, 1, 0)
TextInput.Position = UDim2.new(0, 36, 0, 0)
TextInput.BackgroundTransparency = 1
TextInput.Text = loadURL()
TextInput.PlaceholderText = "your-tunnel.trycloudflare.com"
TextInput.TextColor3 = C.text
TextInput.PlaceholderColor3 = C.textMute
TextInput.TextSize = 12
TextInput.Font = Enum.Font.Code
TextInput.TextXAlignment = Enum.TextXAlignment.Left
TextInput.ClearTextOnFocus = false
TextInput.ZIndex = 5
TextInput.Parent = InputBox

local ClearBtn = Instance.new("TextButton")
ClearBtn.Size = UDim2.fromOffset(34, 34) -- thumb size, was 28
ClearBtn.Position = UDim2.new(1, -39, 0.5, -17)
ClearBtn.BackgroundColor3 = C.cardAlt
ClearBtn.BackgroundTransparency = 0.3
ClearBtn.Text = ""
ClearBtn.BorderSizePixel = 0
ClearBtn.AutoButtonColor = false
ClearBtn.ZIndex = 6
ClearBtn.Parent = InputBox
Instance.new("UICorner", ClearBtn).CornerRadius = UDim.new(0, 8)
local clearIcon = ic(ClearBtn, IC.clear, 12, C.textDim, UDim2.new(0.5, -6, 0.5, -6))
ClearBtn.MouseEnter:Connect(function()
    TweenService:Create(clearIcon, TweenInfo.new(0.1), {ImageColor3 = C.err}):Play()
end)
ClearBtn.MouseLeave:Connect(function()
    TweenService:Create(clearIcon, TweenInfo.new(0.1), {ImageColor3 = C.textDim}):Play()
end)
ClearBtn.MouseButton1Click:Connect(function()
    TextInput.Text = ""
    saveURL("")
end)

TextInput.Focused:Connect(function()
    TweenService:Create(InputStroke, TweenInfo.new(0.18), {Color = C.accent, Transparency = 0}):Play()
end)
TextInput.FocusLost:Connect(function()
    TweenService:Create(InputStroke, TweenInfo.new(0.18), {Color = C.line, Transparency = 0}):Play()
    saveURL(TextInput.Text)
end)

-- ====== status row ======
local StatusRow = Instance.new("Frame")
StatusRow.Size = UDim2.new(1, 0, 0, 38)
StatusRow.Position = UDim2.new(0, 0, 0, 78)
StatusRow.BackgroundColor3 = C.card
StatusRow.BorderSizePixel = 0
StatusRow.ZIndex = 4
StatusRow.Parent = PageMain
Instance.new("UICorner", StatusRow).CornerRadius = UDim.new(0, 12)

local StatusIcon = ic(StatusRow, IC.wifiOff, 14, C.textMute, UDim2.new(0, 14, 0.5, -7))

-- soft glow halo behind icon
local DotGlow = Instance.new("Frame")
DotGlow.Size = UDim2.fromOffset(24, 24)
DotGlow.Position = UDim2.new(0, 9, 0.5, -12)
DotGlow.BackgroundColor3 = C.textMute
DotGlow.BackgroundTransparency = 0.92
DotGlow.BorderSizePixel = 0
DotGlow.ZIndex = 3
DotGlow.Parent = StatusRow
Instance.new("UICorner", DotGlow).CornerRadius = UDim.new(1, 0)

local StatusText = Instance.new("TextLabel")
StatusText.Size = UDim2.new(1, -40, 1, 0)
StatusText.Position = UDim2.new(0, 36, 0, 0)
StatusText.BackgroundTransparency = 1
StatusText.Text = "Not connected"
StatusText.TextColor3 = C.textDim
StatusText.TextSize = 12
StatusText.Font = Enum.Font.GothamMedium
StatusText.TextXAlignment = Enum.TextXAlignment.Left
StatusText.ZIndex = 5
StatusText.Parent = StatusRow

local pulseConn
local function setStatus(state, msg)
    local cmap = { online = C.ok, offline = C.err, pending = C.warn, idle = C.textMute, blocked = C.err }
    local icmap = { online = IC.wifi, offline = IC.wifiOff, pending = IC.loader, idle = IC.wifiOff, blocked = IC.err }
    local c = cmap[state] or C.textMute
    StatusIcon.Image = icmap[state] or IC.wifiOff
    TweenService:Create(StatusIcon, TweenInfo.new(0.2), {ImageColor3 = c}):Play()
    TweenService:Create(DotGlow, TweenInfo.new(0.2), {BackgroundColor3 = c, BackgroundTransparency = 0.85}):Play()
    StatusText.Text = msg or state

    if pulseConn then pulseConn:Disconnect() pulseConn = nil end
    if state == "online" and not reduceMotion then
        pulseConn = RunService.Heartbeat:Connect(function()
            if not DotGlow.Parent then pulseConn:Disconnect() return end
            local t = (tick() * 1.6) % 1
            DotGlow.Size = UDim2.fromOffset(24 + t * 14, 24 + t * 14)
            DotGlow.Position = UDim2.new(0, 9 - t * 7, 0.5, -12 - t * 7)
            DotGlow.BackgroundTransparency = 0.6 + t * 0.4
        end)
    elseif state == "pending" then
        -- spin the loader icon
        pulseConn = RunService.Heartbeat:Connect(function()
            if not StatusIcon.Parent then pulseConn:Disconnect() return end
            StatusIcon.Rotation = (StatusIcon.Rotation + 4) % 360
        end)
    else
        StatusIcon.Rotation = 0
    end
end

-- ====== log strip ======
sectionLabel(PageMain, IC.activity, "Activity", 128)

local LogBox = Instance.new("ScrollingFrame")
LogBox.Size = UDim2.new(1, 0, 0, 66)
LogBox.Position = UDim2.new(0, 0, 0, 150)
LogBox.BackgroundColor3 = C.card
LogBox.BorderSizePixel = 0
LogBox.ScrollBarThickness = 2
LogBox.ScrollBarImageColor3 = C.line
LogBox.CanvasSize = UDim2.new(0, 0, 0, 0)
LogBox.AutomaticCanvasSize = Enum.AutomaticSize.Y
LogBox.ZIndex = 4
LogBox.Parent = PageMain
Instance.new("UICorner", LogBox).CornerRadius = UDim.new(0, 12)
local LogList = Instance.new("UIListLayout", LogBox)
LogList.SortOrder = Enum.SortOrder.LayoutOrder
LogList.Padding = UDim.new(0, 2)
local LogPad = Instance.new("UIPadding", LogBox)
LogPad.PaddingTop = UDim.new(0, 8)
LogPad.PaddingLeft = UDim.new(0, 12)
LogPad.PaddingRight = UDim.new(0, 8)
LogPad.PaddingBottom = UDim.new(0, 8)

local logCounter = 0
local function pushLog(text, color)
    logCounter += 1
    local l = Instance.new("TextLabel")
    l.Size = UDim2.new(1, -8, 0, 14)
    l.BackgroundTransparency = 1
    l.Text = "› " .. text
    l.TextColor3 = color or C.textDim
    l.TextSize = 11
    l.Font = Enum.Font.Code
    l.TextXAlignment = Enum.TextXAlignment.Left
    l.LayoutOrder = logCounter
    l.ZIndex = 5
    l.TextTransparency = 1
    l.Parent = LogBox
    TweenService:Create(l, TweenInfo.new(0.25), {TextTransparency = 0}):Play()
    task.defer(function()
        LogBox.CanvasPosition = Vector2.new(0, LogBox.AbsoluteCanvasSize.Y)
    end)
end

-- ====== connect button ======
local ConnectBtn = Instance.new("TextButton")
ConnectBtn.Size = UDim2.new(1, 0, 0, 46)
ConnectBtn.Position = UDim2.new(0, 0, 0, 230)
ConnectBtn.BackgroundColor3 = C.accent
ConnectBtn.Text = ""
ConnectBtn.BorderSizePixel = 0
ConnectBtn.AutoButtonColor = false
ConnectBtn.ZIndex = 4
ConnectBtn.Parent = PageMain
Instance.new("UICorner", ConnectBtn).CornerRadius = UDim.new(0, 12)

local BtnGrad = Instance.new("UIGradient", ConnectBtn)
BtnGrad.Color = ColorSequence.new({
    ColorSequenceKeypoint.new(0, C.accent2),
    ColorSequenceKeypoint.new(1, C.accent),
})
BtnGrad.Rotation = 30

-- inner row for icon + label
local BtnInner = Instance.new("Frame")
BtnInner.Size = UDim2.fromScale(1, 1)
BtnInner.BackgroundTransparency = 1
BtnInner.ZIndex = 5
BtnInner.Parent = ConnectBtn

local BtnIcon = ic(BtnInner, IC.plugZap, 16, C.white)
local BtnLabel = Instance.new("TextLabel")
BtnLabel.BackgroundTransparency = 1
BtnLabel.Text = "Connect"
BtnLabel.TextColor3 = C.white
BtnLabel.TextSize = 14
BtnLabel.Font = Enum.Font.GothamBold
BtnLabel.ZIndex = 6
BtnLabel.Parent = BtnInner

-- center icon + label as a pair
local function layoutBtn()
    local labelW = math.ceil(BtnLabel.TextBounds.X) + 0
    if labelW < 1 then labelW = 60 end
    local total = 16 + 10 + labelW
    local startX = math.floor((BtnInner.AbsoluteSize.X - total) / 2)
    BtnIcon.Position = UDim2.new(0, startX, 0.5, -8)
    BtnLabel.Size = UDim2.fromOffset(labelW + 4, 18)
    BtnLabel.Position = UDim2.new(0, startX + 16 + 10, 0.5, -9)
    BtnLabel.TextXAlignment = Enum.TextXAlignment.Left
end
BtnInner:GetPropertyChangedSignal("AbsoluteSize"):Connect(layoutBtn)
BtnLabel:GetPropertyChangedSignal("Text"):Connect(layoutBtn)
task.defer(layoutBtn)

local function ripple(parent, x, y)
    local r = Instance.new("Frame")
    r.Size = UDim2.fromOffset(0, 0)
    r.Position = UDim2.new(0, x - parent.AbsolutePosition.X, 0, y - parent.AbsolutePosition.Y)
    r.AnchorPoint = Vector2.new(0.5, 0.5)
    r.BackgroundColor3 = C.white
    r.BackgroundTransparency = 0.55
    r.BorderSizePixel = 0
    r.ZIndex = 7
    r.Parent = parent
    Instance.new("UICorner", r).CornerRadius = UDim.new(1, 0)
    TweenService:Create(r, TweenInfo.new(0.5, Enum.EasingStyle.Quad), {
        Size = UDim2.fromOffset(420, 420),
        BackgroundTransparency = 1,
    }):Play()
    task.delay(0.5, function() r:Destroy() end)
end

-- hover grow is the desktop affordance, keep it
ConnectBtn.MouseEnter:Connect(function()
    TweenService:Create(ConnectBtn, TweenInfo.new(0.15), {Size = UDim2.new(1, 0, 0, 48), Position = UDim2.new(0, 0, 0, 229)}):Play()
end)
ConnectBtn.MouseLeave:Connect(function()
    TweenService:Create(ConnectBtn, TweenInfo.new(0.15), {Size = UDim2.new(1, 0, 0, 46), Position = UDim2.new(0, 0, 0, 230)}):Play()
end)
-- press squish so touch gets feedback too (hover never fires on a touchscreen)
ConnectBtn.MouseButton1Down:Connect(function()
    TweenService:Create(ConnectBtn, TweenInfo.new(0.08), {Size = UDim2.new(1, 0, 0, 43), Position = UDim2.new(0, 0, 0, 231)}):Play()
end)
ConnectBtn.MouseButton1Up:Connect(function()
    TweenService:Create(ConnectBtn, TweenInfo.new(0.17, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {Size = UDim2.new(1, 0, 0, 46), Position = UDim2.new(0, 0, 0, 230)}):Play()
end)

-- ====== footer (auto detected, no hardcoded names) ======
local Footer = Instance.new("Frame")
Footer.Size = UDim2.new(1, 0, 0, 16)
Footer.Position = UDim2.new(0, 0, 1, -18)
Footer.BackgroundTransparency = 1
Footer.ZIndex = 4
Footer.Parent = PageMain

ic(Footer, deviceIcon, 13, C.textMute, UDim2.new(0, 0, 0.5, -7))
local FootText = Instance.new("TextLabel")
FootText.Size = UDim2.new(1, -20, 1, 0)
FootText.Position = UDim2.new(0, 20, 0, 0)
FootText.BackgroundTransparency = 1
FootText.Text = "v" .. CONNECTOR_VERSION .. "  ·  " .. execName .. "  ·  " .. deviceKind
FootText.TextColor3 = C.textMute
FootText.TextSize = 10
FootText.Font = Enum.Font.Code
FootText.TextXAlignment = Enum.TextXAlignment.Left
FootText.ZIndex = 5
FootText.Parent = Footer

local function updateFooter()
    local hostPart = serverHost and ("  ·  host " .. serverHost) or ""
    FootText.Text = "v" .. CONNECTOR_VERSION .. "  ·  " .. execName .. "  ·  " .. deviceKind .. hostPart
end

-- ====== settings drawer ======
local PageSettings = Instance.new("Frame")
PageSettings.Size = UDim2.fromScale(1, 1)
PageSettings.Position = UDim2.new(1, 0, 0, 0)
PageSettings.BackgroundColor3 = C.bg
PageSettings.BackgroundTransparency = 0.04
PageSettings.BorderSizePixel = 0
PageSettings.ZIndex = 10
PageSettings.Parent = Content
Instance.new("UICorner", PageSettings).CornerRadius = UDim.new(0, 14)

sectionLabel(PageSettings, IC.settings, "Settings", 4)

local function makeToggle(parent, iconId, label, hint, key, y)
    local row = Instance.new("Frame")
    row.Size = UDim2.new(1, 0, 0, 58)
    row.Position = UDim2.new(0, 0, 0, y)
    row.BackgroundColor3 = C.card
    row.BorderSizePixel = 0
    row.ZIndex = 11
    row.Parent = parent
    Instance.new("UICorner", row).CornerRadius = UDim.new(0, 12)

    ic(row, iconId, 14, C.accent2, UDim2.new(0, 14, 0, 12))

    local l = Instance.new("TextLabel")
    l.Size = UDim2.new(1, -86, 0, 16)
    l.Position = UDim2.new(0, 36, 0, 10)
    l.BackgroundTransparency = 1
    l.Text = label
    l.TextColor3 = C.text
    l.TextSize = 12
    l.Font = Enum.Font.GothamMedium
    l.TextXAlignment = Enum.TextXAlignment.Left
    l.ZIndex = 12
    l.Parent = row

    local h = Instance.new("TextLabel")
    h.Size = UDim2.new(1, -70, 0, 16)
    h.Position = UDim2.new(0, 14, 0, 30)
    h.BackgroundTransparency = 1
    h.Text = hint
    h.TextColor3 = C.textDim
    h.TextSize = 10
    h.Font = Enum.Font.Gotham
    h.TextXAlignment = Enum.TextXAlignment.Left
    h.TextWrapped = true
    h.ZIndex = 12
    h.Parent = row

    local sw = Instance.new("TextButton")
    sw.Size = UDim2.fromOffset(40, 22)
    sw.Position = UDim2.new(1, -54, 0.5, -11)
    sw.BackgroundColor3 = settings[key] and C.accent or C.cardAlt
    sw.Text = ""
    sw.BorderSizePixel = 0
    sw.AutoButtonColor = false
    sw.ZIndex = 12
    sw.Parent = row
    Instance.new("UICorner", sw).CornerRadius = UDim.new(1, 0)

    local knob = Instance.new("Frame")
    knob.Size = UDim2.fromOffset(16, 16)
    knob.Position = settings[key] and UDim2.new(1, -19, 0.5, -8) or UDim2.new(0, 3, 0.5, -8)
    knob.BackgroundColor3 = C.white
    knob.BorderSizePixel = 0
    knob.ZIndex = 13
    knob.Parent = sw
    Instance.new("UICorner", knob).CornerRadius = UDim.new(1, 0)

    local function flip()
        settings[key] = not settings[key]
        saveSettings(settings)
        TweenService:Create(sw, TweenInfo.new(0.18), {BackgroundColor3 = settings[key] and C.accent or C.cardAlt}):Play()
        TweenService:Create(knob, TweenInfo.new(0.18, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
            Position = settings[key] and UDim2.new(1, -19, 0.5, -8) or UDim2.new(0, 3, 0.5, -8)
        }):Play()
    end
    sw.MouseButton1Click:Connect(flip)
    -- whole 58px row tappable, way easier on thumbs than hitting just the 40px switch.
    -- sits under sw via zindex so the switch still owns its own taps
    local hit = Instance.new("TextButton")
    hit.Size = UDim2.fromScale(1, 1)
    hit.BackgroundTransparency = 1
    hit.Text = ""
    hit.AutoButtonColor = false
    hit.ZIndex = 11
    hit.Parent = row
    hit.MouseButton1Click:Connect(flip)
end

makeToggle(PageSettings, IC.signal,   "Disable WebSocket",  "Use HTTP polling instead. Steadier on flaky links.",   "disableWebSocket",      28)
makeToggle(PageSettings, IC.gauge,    "Lazy decompile",     "Skip initial mapping, start on first grep call.",       "disableInitialDecomp",  94)
makeToggle(PageSettings, IC.plugZap,  "Auto connect",       "Reconnect to the saved URL automatically on open.",     "autoConnect",          160)

local DoneBtn = Instance.new("TextButton")
DoneBtn.Size = UDim2.new(1, 0, 0, 44)
DoneBtn.Position = UDim2.new(0, 0, 1, -56)
DoneBtn.BackgroundColor3 = C.card
DoneBtn.Text = ""
DoneBtn.BorderSizePixel = 0
DoneBtn.AutoButtonColor = false
DoneBtn.ZIndex = 11
DoneBtn.Parent = PageSettings
Instance.new("UICorner", DoneBtn).CornerRadius = UDim.new(0, 12)
local DBLbl = Instance.new("TextLabel")
DBLbl.Size = UDim2.fromScale(1, 1)
DBLbl.BackgroundTransparency = 1
DBLbl.Text = "Back"
DBLbl.TextColor3 = C.text
DBLbl.TextSize = 12
DBLbl.Font = Enum.Font.GothamBold
DBLbl.ZIndex = 12
DBLbl.Parent = DoneBtn

local function showSettings(open)
    TweenService:Create(PageSettings, TweenInfo.new(0.3, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), {
        Position = open and UDim2.new(0, 0, 0, 0) or UDim2.new(1, 0, 0, 0),
    }):Play()
end
SettingsBtn.MouseButton1Click:Connect(function() showSettings(true) end)
DoneBtn.MouseButton1Click:Connect(function() showSettings(false) end)

-- ====== version banner ======
local VersionBanner = Instance.new("Frame")
VersionBanner.Size = UDim2.new(1, 0, 0, 0)
VersionBanner.Position = UDim2.new(0, 0, 0, 0)
VersionBanner.BackgroundColor3 = C.warn
VersionBanner.BackgroundTransparency = 0.82
VersionBanner.BorderSizePixel = 0
VersionBanner.ClipsDescendants = true
VersionBanner.ZIndex = 6
VersionBanner.Parent = PageMain
Instance.new("UICorner", VersionBanner).CornerRadius = UDim.new(0, 12)
local VBStroke = Instance.new("UIStroke", VersionBanner)
VBStroke.Color = C.warn
VBStroke.Thickness = 1
VBStroke.Transparency = 0.55

local VBIcon = ic(VersionBanner, IC.alert, 16, C.warn, UDim2.new(0, 14, 0, 14))
local VBText = Instance.new("TextLabel")
VBText.Size = UDim2.new(1, -44, 1, 0)
VBText.Position = UDim2.new(0, 38, 0, 0)
VBText.BackgroundTransparency = 1
VBText.Text = ""
VBText.TextColor3 = C.warn
VBText.TextSize = 11
VBText.Font = Enum.Font.GothamMedium
VBText.TextXAlignment = Enum.TextXAlignment.Left
VBText.TextYAlignment = Enum.TextYAlignment.Top
VBText.TextWrapped = true
VBText.RichText = true
VBText.ZIndex = 7
VBText.Parent = VersionBanner

local bannerVisible = false
local function showBanner(severity, html)
    -- outdated is benign here so it gets info-blue, not alarm-orange. blocked is the only red one
    local color, iconId = C.warn, IC.alert
    if severity == "blocked" then
        color, iconId = C.err, IC.ban
    elseif severity == "outdated" then
        color, iconId = C.accent2, IC.info
    end
    VBText.Text = html
    VBText.TextColor3 = color
    VBIcon.Image = iconId -- old code never set the image so blocked/outdated shared whatever was last
    VBIcon.ImageColor3 = color
    VersionBanner.BackgroundColor3 = color
    VBStroke.Color = color
    if not bannerVisible then
        bannerVisible = true
        TweenService:Create(VersionBanner, TweenInfo.new(0.35, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), {
            Size = UDim2.new(1, 0, 0, 58),
        }):Play()
        TweenService:Create(StatusRow, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Position = UDim2.new(0, 0, 0, 144)}):Play()
        TweenService:Create(LogBox, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Position = UDim2.new(0, 0, 0, 216), Size = UDim2.new(1, 0, 0, 26)}):Play()
        TweenService:Create(ConnectBtn, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Position = UDim2.new(0, 0, 0, 256)}):Play()
        TweenService:Create(Main, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Size = UDim2.fromOffset(WIDTH, HEIGHT + 36)}):Play()
    end
end

local function paintVersionPill(status)
    if status == "current" then
        VPLabel.TextColor3 = C.ok
        VPIcon.ImageColor3 = C.ok
        VersionStroke.Color = C.ok
        VPIcon.Image = IC.ok
        VPLabel.Text = "v" .. CONNECTOR_VERSION
    elseif status == "outdated" then
        VPLabel.TextColor3 = C.accent2
        VPIcon.ImageColor3 = C.accent2
        VersionStroke.Color = C.accent2
        VPIcon.Image = IC.chevronUp
        VPLabel.Text = "v" .. CONNECTOR_VERSION
    elseif status == "blocked" then
        VPLabel.TextColor3 = C.err
        VPIcon.ImageColor3 = C.err
        VersionStroke.Color = C.err
        VPIcon.Image = IC.ban
        VPLabel.Text = "v" .. CONNECTOR_VERSION
    end
end

-- one spot that turns a /api/version body into pill+footer+banner+log.
-- returns "current"|"outdated"|"blocked"|nil (probe failed). only blocked stops the boot.
-- tryConnect and the autoconnect path both used to inline this and read v.server.version
-- unguarded inside a task.spawn, so a 200 with a half payload silently killed the thread
local function applyVersionInfo(v)
    if not (v and v.compare) then
        pushLog("version probe failed (server too old?)", C.warn)
        return nil
    end
    local status = v.compare.status
    paintVersionPill(status)
    if v.server and v.server.platform then
        serverHost = (type(v.server.platform) == "table" and v.server.platform.display) or tostring(v.server.platform)
        updateFooter()
    end
    local latest = (v.connector and v.connector.latest) or "?"
    local srvVer = (v.server and v.server.version) or "?"
    if status == "current" then
        pushLog("version current · " .. srvVer, C.ok)
    elseif status == "blocked" then
        local fix = (v.compare.fix and v.compare.fix ~= "") and v.compare.fix or "re-grab the launcher loadstring to continue"
        showBanner("blocked", string.format('<b>Update required</b>  launcher v%s is too old for this bridge.\n<font color="rgb(200,200,220)">%s</font>', CONNECTOR_VERSION, fix))
        pushLog("version blocked", C.err)
        if not v.compare.fix or v.compare.fix == "" then
            pushLog('update: loadstring(game:HttpGet("' .. CONNECTOR_LOADER .. '"))()', C.textMute)
        end
    else
        -- outdated is fine, the bridge hands us its current connector at boot anyway
        showBanner("outdated", string.format('<b>Heads up</b>  launcher is v%s, bridge ships v%s. it boots the bridge\'s current connector for you so you\'re good.\n<font color="rgb(170,170,200)">re-grab the launcher when you get a sec to hide this</font>', CONNECTOR_VERSION, latest))
        pushLog("launcher behind bridge, booting fresh connector", C.accent2)
    end
    return status
end

-- ====== close ======
local function closeUI()
    if pulseConn then pulseConn:Disconnect() end
    TweenService:Create(Main, TweenInfo.new(0.28, Enum.EasingStyle.Back, Enum.EasingDirection.In), {
        Size = UDim2.fromOffset(WIDTH, 0),
    }):Play()
    TweenService:Create(Overlay, TweenInfo.new(0.3), {BackgroundTransparency = 1}):Play()
    task.delay(0.32, function() ScreenGui:Destroy() end)
end
CloseBtn.MouseButton1Click:Connect(closeUI)

-- ====== connect flow ======
local connecting = false

local function bootConnector(base)
    -- dont print the launcher version here, it boots base/script.luau which is the bridge's current one
    pushLog("loading current connector from bridge", C.ok)
    getgenv().BridgeURL = TextInput.Text
    getgenv().DisableWebSocket = settings.disableWebSocket
    getgenv().DisableInitialScriptDecompMapping = settings.disableInitialDecomp

    task.wait(0.5)
    local connectorUrl = base .. "/script.luau"
    local r = tryRequest(connectorUrl, "GET")
    local source
    if r and r.StatusCode == 200 and r.Body and #r.Body > 200 then
        source = r.Body
        pushLog("got connector from bridge", C.textDim)
    else
        pushLog("fallback to github connector", C.warn)
        local g = tryRequest(CONNECTOR_LOADER, "GET")
        if g and g.StatusCode == 200 then source = g.Body end
    end

    if not source then
        -- both fetches died, dont leave the button stuck green on Booting forever
        pushLog("failed to fetch connector", C.err)
        setStatus("offline", "Connector fetch failed")
        BtnLabel.Text = "Retry"
        BtnIcon.Image = IC.refresh
        TweenService:Create(ConnectBtn, TweenInfo.new(0.2), {BackgroundColor3 = C.accent}):Play()
        BtnGrad.Color = ColorSequence.new({ColorSequenceKeypoint.new(0, C.accent2), ColorSequenceKeypoint.new(1, C.accent)})
        connecting = false
        return
    end

    closeUI()
    task.wait(0.4)
    local fn = loadstring(source, "connector.luau")
    if fn then fn() else warn("[MCP] connector failed to compile") end
end

local function tryConnect()
    if connecting then return end
    connecting = true

    local url = TextInput.Text
    if not url or #url < 4 then
        setStatus("offline", "Enter a valid URL")
        connecting = false
        return
    end
    saveURL(url)

    -- roblox app + termux/proot sit in separate net namespaces here so localhost wont route.
    -- catch it before the user eats a 30s timeout. desktop loops back fine so dont block there.
    local stripped = url:gsub("^https?://", ""):gsub("/.*$", "")
    local looksLocal = stripped:match("^localhost") or stripped:match("^127%.0%.0%.1") or stripped:match("^0%.0%.0%.0") or stripped:match("^10%.") or stripped:match("^192%.168%.") or stripped:match("^172%.1[6-9]%.") or stripped:match("^172%.2%d%.") or stripped:match("^172%.3[01]%.")
    if deviceKind == "mobile" and looksLocal then
        setStatus("offline", "Localhost won't route from here")
        pushLog("this device can't reach localhost, the app is sandboxed off it", C.err)
        pushLog("use a tunnel: cloudflared tunnel --url http://localhost:16384", C.warn)
        BtnLabel.Text = "Need tunnel"
        BtnIcon.Image = IC.alert
        connecting = false
        return
    end

    BtnLabel.Text = "Checking bridge"
    BtnIcon.Image = IC.loader
    setStatus("pending", "Verifying")
    pushLog("ping " .. url, C.textDim)

    task.spawn(function()
        local alive, base = checkBridgeOnline(url)
        if not alive then
            setStatus("offline", "Bridge unreachable")
            pushLog("no response from bridge", C.err)
            BtnLabel.Text = "Retry"
            BtnIcon.Image = IC.refresh
            connecting = false
            return
        end
        pushLog("bridge alive · " .. base, C.ok)

        local status = applyVersionInfo(queryVersion(base))
        if status == "blocked" then
            setStatus("blocked", "Update required")
            BtnLabel.Text = "Cannot boot"
            BtnIcon.Image = IC.ban
            TweenService:Create(ConnectBtn, TweenInfo.new(0.2), {BackgroundColor3 = C.err}):Play()
            BtnGrad.Color = ColorSequence.new(C.err, Color3.fromRGB(160, 40, 60))
            connecting = false
            return
        end

        setStatus("online", "Connected · " .. url)
        BtnLabel.Text = "Booting"
        BtnIcon.Image = IC.check
        TweenService:Create(ConnectBtn, TweenInfo.new(0.2), {BackgroundColor3 = C.ok}):Play()
        BtnGrad.Color = ColorSequence.new(C.ok, Color3.fromRGB(40, 160, 100))

        task.wait(0.6)
        bootConnector(base)
    end)
end

ConnectBtn.MouseButton1Click:Connect(function()
    local mx, my = UserInputService:GetMouseLocation().X, UserInputService:GetMouseLocation().Y
    ripple(ConnectBtn, mx, my)
    tryConnect()
end)

-- clear the scary failure labels (Need tunnel / Retry / Cannot boot) the moment they start fixing the url
local function resetConnectBtn()
    BtnLabel.Text = "Connect"
    BtnIcon.Image = IC.plugZap
    TweenService:Create(ConnectBtn, TweenInfo.new(0.15), {BackgroundColor3 = C.accent}):Play()
    BtnGrad.Color = ColorSequence.new({ColorSequenceKeypoint.new(0, C.accent2), ColorSequenceKeypoint.new(1, C.accent)})
end
TextInput:GetPropertyChangedSignal("Text"):Connect(function()
    if not connecting then resetConnectBtn() end
end)

-- ====== drag (mouse + touch) ======
local dragging, dragStart, startPos
Header.InputBegan:Connect(function(inp)
    if inp.UserInputType == Enum.UserInputType.MouseButton1 or inp.UserInputType == Enum.UserInputType.Touch then
        dragging = true
        dragStart = inp.Position
        startPos = Main.Position
    end
end)
UserInputService.InputChanged:Connect(function(inp)
    if dragging and (inp.UserInputType == Enum.UserInputType.MouseMovement or inp.UserInputType == Enum.UserInputType.Touch) then
        local d = inp.Position - dragStart
        -- offset is inside the UIScale so it renders scaled. divide the raw pixel move
        -- by the scale or the window lags behind your finger on a shrunk screen
        local s = uiScale.Scale
        if s <= 0 then s = 1 end
        Main.Position = UDim2.new(startPos.X.Scale, startPos.X.Offset + d.X / s, startPos.Y.Scale, startPos.Y.Offset + d.Y / s)
    end
end)
UserInputService.InputEnded:Connect(function(inp)
    if inp.UserInputType == Enum.UserInputType.MouseButton1 or inp.UserInputType == Enum.UserInputType.Touch then
        dragging = false
    end
end)

-- ====== orb drift ======
-- skip the whole loop when reduced motion is on, orbs just sit where they were placed
local orbConn
if not reduceMotion then
    orbConn = RunService.Heartbeat:Connect(function()
        if not Overlay.Parent then orbConn:Disconnect() return end
        local t = tick() * 0.15
        orb1.Position = UDim2.new(0.3 + math.sin(t) * 0.15, 0, 0.2 + math.cos(t * 1.3) * 0.1, 0)
        orb2.Position = UDim2.new(0.7 + math.cos(t * 0.8) * 0.12, 0, 0.7 + math.sin(t * 1.1) * 0.1, 0)
    end)
end

-- ====== open ======
Main.Size = UDim2.fromOffset(WIDTH, 0)
TweenService:Create(Overlay, TweenInfo.new(0.4), {BackgroundTransparency = 0.4}):Play()
TweenService:Create(Main, TweenInfo.new(0.5, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
    Size = UDim2.fromOffset(WIDTH, HEIGHT),
}):Play()

pushLog("ui ready · " .. execName .. " on " .. deviceKind, C.accent)

-- auto check saved url
local saved = loadURL()
if saved and #saved > 4 then
    TextInput.Text = saved
    task.delay(0.9, function()
        if not ScreenGui.Parent then return end
        pushLog("auto checking saved url", C.textDim)
        local alive, base = checkBridgeOnline(saved)
        if alive then
            setStatus("online", "Online · " .. saved)
            pushLog("saved bridge alive", C.ok)
            local status = applyVersionInfo(queryVersion(base))
            -- outdated still autoconnects, it self heals at boot. only blocked sits and waits
            if status ~= "blocked" and settings.autoConnect then
                task.wait(0.6)
                pushLog("auto connecting", C.accent)
                tryConnect()
            end
        else
            setStatus("offline", "Saved URL is dead")
            pushLog("saved url unreachable", C.err)
        end
    end)
end
