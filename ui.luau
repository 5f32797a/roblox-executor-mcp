-- MCP Connector UI
-- v3.0.0 ui surface for: notpoiu/roblox-executor-mcp (DexCodeSX fork)
-- handles: bridge url storage, version check vs server, platform aware update msg,
-- settings drawer (websocket / decomp toggles), live event log, animated open/close

local CONNECTOR_VERSION = "3.0.0"
local CONNECTOR_LOADER  = "https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/connector.luau"

local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")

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
    disableWebSocket = true,            -- http is steadier on mobile / ngrok
    disableInitialDecomp = true,        -- start mapping on first /grep call instead of boot
    autoConnect = true,                 -- try the saved url automatically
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

-- ====== platform detection from delta ======
local function detectPlatform()
    -- delta runs on android, but executor api may sniff host. cheap guess via getexecutorname
    -- or device os. we just hand it to the server, server makes the suggestion text.
    local exec = (identifyexecutor and identifyexecutor()) or "unknown"
    local plat = "termux"
    -- best signal: UserInputService.TouchEnabled + KeyboardEnabled
    local UIS = UserInputService
    if UIS.TouchEnabled and not UIS.KeyboardEnabled then plat = "termux"
    elseif UIS.KeyboardEnabled and not UIS.TouchEnabled then plat = "linux"
    else plat = "linux" end
    return plat, exec
end

local platformGuess, execName = detectPlatform()

-- ====== net helpers ======
local function tryRequest(url, method, body, headers)
    local ok, res = pcall(request, {
        Url = url,
        Method = method or "GET",
        Headers = headers or {},
        Body = body,
    })
    if ok then return res end
    return nil
end

local function checkBridgeOnline(url)
    -- bridge gives 200 on /, 426 if hit with no Upgrade. either is a live signal.
    local hosts = { "http://" .. url, "https://" .. url }
    for _, h in hosts do
        local r = tryRequest(h, "GET")
        if r and (r.StatusCode == 200 or r.StatusCode == 426 or r.StatusCode == 101) then
            return true, h
        end
    end
    return false, nil
end

local function queryVersion(base)
    -- base already has scheme. add the version compare params
    local q = "/api/version?connector=" .. CONNECTOR_VERSION .. "&platform=" .. platformGuess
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

-- shared palette
local C = {
    bg       = Color3.fromRGB(8, 8, 12),
    bgGlass  = Color3.fromRGB(18, 18, 26),
    card     = Color3.fromRGB(22, 22, 32),
    cardAlt  = Color3.fromRGB(28, 28, 40),
    line     = Color3.fromRGB(60, 60, 90),
    accent   = Color3.fromRGB(130, 100, 255),
    accent2  = Color3.fromRGB(80, 200, 255),
    text     = Color3.fromRGB(232, 232, 245),
    textDim  = Color3.fromRGB(140, 140, 165),
    textMute = Color3.fromRGB(85, 85, 110),
    ok       = Color3.fromRGB(80, 220, 130),
    warn     = Color3.fromRGB(255, 180, 60),
    err      = Color3.fromRGB(255, 90, 100),
}

-- ====== overlay with animated orbs ======
local Overlay = Instance.new("Frame")
Overlay.Name = "Overlay"
Overlay.Size = UDim2.fromScale(1, 1)
Overlay.BackgroundColor3 = Color3.fromRGB(0, 0, 0)
Overlay.BackgroundTransparency = 1
Overlay.BorderSizePixel = 0
Overlay.Parent = ScreenGui

-- two soft gradient orbs that drift around behind the window
local function makeOrb(color, sizePx, parent)
    local f = Instance.new("Frame")
    f.Size = UDim2.fromOffset(sizePx, sizePx)
    f.BackgroundColor3 = color
    f.BackgroundTransparency = 0.75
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

local orb1 = makeOrb(C.accent, 360, Overlay)
local orb2 = makeOrb(C.accent2, 280, Overlay)
orb1.Position = UDim2.new(0.3, 0, 0.2, 0)
orb2.Position = UDim2.new(0.7, 0, 0.7, 0)

-- ====== main window ======
local WIDTH, HEIGHT = 400, 360
local Main = Instance.new("Frame")
Main.Name = "Main"
Main.Size = UDim2.fromOffset(WIDTH, HEIGHT)
Main.Position = UDim2.new(0.5, -WIDTH/2, 0.5, -HEIGHT/2)
Main.BackgroundColor3 = C.bg
Main.BorderSizePixel = 0
Main.ClipsDescendants = true
Main.Parent = ScreenGui

Instance.new("UICorner", Main).CornerRadius = UDim.new(0, 16)

local MainStroke = Instance.new("UIStroke", Main)
MainStroke.Color = C.line
MainStroke.Thickness = 1
MainStroke.Transparency = 0.5

-- glass layer
local Glass = Instance.new("Frame")
Glass.Size = UDim2.fromScale(1, 1)
Glass.BackgroundColor3 = C.bgGlass
Glass.BackgroundTransparency = 0.15
Glass.BorderSizePixel = 0
Glass.Parent = Main
Instance.new("UICorner", Glass).CornerRadius = UDim.new(0, 16)

-- top accent gradient line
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
Header.Size = UDim2.new(1, 0, 0, 56)
Header.BackgroundTransparency = 1
Header.ZIndex = 3
Header.Parent = Main

-- logo
local Logo = Instance.new("Frame")
Logo.Size = UDim2.fromOffset(28, 28)
Logo.Position = UDim2.new(0, 18, 0.5, -14)
Logo.BackgroundColor3 = C.accent
Logo.BorderSizePixel = 0
Logo.ZIndex = 4
Logo.Parent = Header
Instance.new("UICorner", Logo).CornerRadius = UDim.new(0, 9)
local LogoGrad = Instance.new("UIGradient", Logo)
LogoGrad.Color = ColorSequence.new({
    ColorSequenceKeypoint.new(0, C.accent),
    ColorSequenceKeypoint.new(1, C.accent2),
})
LogoGrad.Rotation = 135

local LogoMark = Instance.new("TextLabel")
LogoMark.Size = UDim2.fromScale(1, 1)
LogoMark.BackgroundTransparency = 1
LogoMark.Text = "M"
LogoMark.Font = Enum.Font.GothamBlack
LogoMark.TextSize = 16
LogoMark.TextColor3 = Color3.fromRGB(255, 255, 255)
LogoMark.ZIndex = 5
LogoMark.Parent = Logo

local Title = Instance.new("TextLabel")
Title.Size = UDim2.new(1, -200, 0, 18)
Title.Position = UDim2.new(0, 56, 0, 12)
Title.BackgroundTransparency = 1
Title.Text = "MCP Connector"
Title.TextColor3 = C.text
Title.TextSize = 15
Title.Font = Enum.Font.GothamBold
Title.TextXAlignment = Enum.TextXAlignment.Left
Title.ZIndex = 4
Title.Parent = Header

local Sub = Instance.new("TextLabel")
Sub.Size = UDim2.new(1, -200, 0, 14)
Sub.Position = UDim2.new(0, 56, 0, 30)
Sub.BackgroundTransparency = 1
Sub.Text = "Roblox Executor Bridge"
Sub.TextColor3 = C.textDim
Sub.TextSize = 11
Sub.Font = Enum.Font.Gotham
Sub.TextXAlignment = Enum.TextXAlignment.Left
Sub.ZIndex = 4
Sub.Parent = Header

-- version pill (right side of header). starts neutral, recolors after version check
local VersionPill = Instance.new("TextButton")
VersionPill.Size = UDim2.fromOffset(70, 22)
VersionPill.Position = UDim2.new(1, -120, 0.5, -11)
VersionPill.BackgroundColor3 = C.cardAlt
VersionPill.Text = "v" .. CONNECTOR_VERSION
VersionPill.TextColor3 = C.textDim
VersionPill.TextSize = 11
VersionPill.Font = Enum.Font.GothamMedium
VersionPill.BorderSizePixel = 0
VersionPill.AutoButtonColor = false
VersionPill.ZIndex = 5
VersionPill.Parent = Header
Instance.new("UICorner", VersionPill).CornerRadius = UDim.new(1, 0)
local VersionStroke = Instance.new("UIStroke", VersionPill)
VersionStroke.Color = C.line
VersionStroke.Thickness = 1
VersionStroke.Transparency = 0.4

-- settings cog
local function makeIconButton(name, glyph, posX)
    local b = Instance.new("TextButton")
    b.Name = name
    b.Size = UDim2.fromOffset(28, 28)
    b.Position = UDim2.new(1, posX, 0.5, -14)
    b.BackgroundColor3 = C.cardAlt
    b.BackgroundTransparency = 0.4
    b.Text = glyph
    b.TextColor3 = C.textDim
    b.TextSize = 14
    b.Font = Enum.Font.GothamBold
    b.BorderSizePixel = 0
    b.AutoButtonColor = false
    b.ZIndex = 5
    b.Parent = Header
    Instance.new("UICorner", b).CornerRadius = UDim.new(0, 8)
    b.MouseEnter:Connect(function()
        TweenService:Create(b, TweenInfo.new(0.12), {BackgroundTransparency = 0, TextColor3 = C.text}):Play()
    end)
    b.MouseLeave:Connect(function()
        TweenService:Create(b, TweenInfo.new(0.12), {BackgroundTransparency = 0.4, TextColor3 = C.textDim}):Play()
    end)
    return b
end

local SettingsBtn = makeIconButton("Settings", "⚙", -44)
local CloseBtn = makeIconButton("Close", "✕", -14)
CloseBtn.TextColor3 = Color3.fromRGB(255, 130, 130)

-- ====== content (page stack) ======
local Content = Instance.new("Frame")
Content.Size = UDim2.new(1, -36, 1, -72)
Content.Position = UDim2.new(0, 18, 0, 60)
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

-- url label
local URLLabel = Instance.new("TextLabel")
URLLabel.Size = UDim2.new(1, 0, 0, 14)
URLLabel.Position = UDim2.new(0, 0, 0, 0)
URLLabel.BackgroundTransparency = 1
URLLabel.Text = "BRIDGE URL"
URLLabel.TextColor3 = C.accent
URLLabel.TextSize = 10
URLLabel.Font = Enum.Font.GothamBold
URLLabel.TextXAlignment = Enum.TextXAlignment.Left
URLLabel.ZIndex = 4
URLLabel.Parent = PageMain

local InputBox = Instance.new("Frame")
InputBox.Size = UDim2.new(1, 0, 0, 44)
InputBox.Position = UDim2.new(0, 0, 0, 20)
InputBox.BackgroundColor3 = C.card
InputBox.BorderSizePixel = 0
InputBox.ZIndex = 4
InputBox.Parent = PageMain
Instance.new("UICorner", InputBox).CornerRadius = UDim.new(0, 10)
local InputStroke = Instance.new("UIStroke", InputBox)
InputStroke.Color = C.line
InputStroke.Thickness = 1

local TextInput = Instance.new("TextBox")
TextInput.Size = UDim2.new(1, -52, 1, 0)
TextInput.Position = UDim2.new(0, 14, 0, 0)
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

-- paste/clear button in input
local ClearBtn = Instance.new("TextButton")
ClearBtn.Size = UDim2.fromOffset(28, 28)
ClearBtn.Position = UDim2.new(1, -36, 0.5, -14)
ClearBtn.BackgroundColor3 = C.cardAlt
ClearBtn.Text = "✕"
ClearBtn.TextColor3 = C.textDim
ClearBtn.TextSize = 11
ClearBtn.Font = Enum.Font.GothamBold
ClearBtn.BorderSizePixel = 0
ClearBtn.AutoButtonColor = false
ClearBtn.ZIndex = 6
ClearBtn.Parent = InputBox
Instance.new("UICorner", ClearBtn).CornerRadius = UDim.new(0, 7)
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

-- ====== status row + version badge ======
local StatusRow = Instance.new("Frame")
StatusRow.Size = UDim2.new(1, 0, 0, 36)
StatusRow.Position = UDim2.new(0, 0, 0, 76)
StatusRow.BackgroundColor3 = C.card
StatusRow.BorderSizePixel = 0
StatusRow.ZIndex = 4
StatusRow.Parent = PageMain
Instance.new("UICorner", StatusRow).CornerRadius = UDim.new(0, 10)

local StatusDot = Instance.new("Frame")
StatusDot.Size = UDim2.fromOffset(8, 8)
StatusDot.Position = UDim2.new(0, 14, 0.5, -4)
StatusDot.BackgroundColor3 = C.textMute
StatusDot.BorderSizePixel = 0
StatusDot.ZIndex = 5
StatusDot.Parent = StatusRow
Instance.new("UICorner", StatusDot).CornerRadius = UDim.new(1, 0)

-- a glow halo around the dot
local DotGlow = Instance.new("Frame")
DotGlow.Size = UDim2.fromOffset(20, 20)
DotGlow.Position = UDim2.new(0, 8, 0.5, -10)
DotGlow.BackgroundColor3 = C.textMute
DotGlow.BackgroundTransparency = 0.85
DotGlow.BorderSizePixel = 0
DotGlow.ZIndex = 4
DotGlow.Parent = StatusRow
Instance.new("UICorner", DotGlow).CornerRadius = UDim.new(1, 0)

local StatusText = Instance.new("TextLabel")
StatusText.Size = UDim2.new(1, -36, 1, 0)
StatusText.Position = UDim2.new(0, 32, 0, 0)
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
    local colors = {
        online = C.ok, offline = C.err, pending = C.warn,
        idle = C.textMute, blocked = C.err,
    }
    local c = colors[state] or C.textMute
    TweenService:Create(StatusDot, TweenInfo.new(0.2), {BackgroundColor3 = c}):Play()
    TweenService:Create(DotGlow, TweenInfo.new(0.2), {BackgroundColor3 = c, BackgroundTransparency = 0.85}):Play()
    StatusText.Text = msg or state

    if pulseConn then pulseConn:Disconnect() pulseConn = nil end
    if state == "online" then
        pulseConn = RunService.Heartbeat:Connect(function()
            if not DotGlow.Parent then pulseConn:Disconnect() return end
            local t = (tick() * 1.6) % 1
            DotGlow.Size = UDim2.fromOffset(20 + t * 14, 20 + t * 14)
            DotGlow.Position = UDim2.new(0, 8 - t * 7, 0.5, -10 - t * 7)
            DotGlow.BackgroundTransparency = 0.55 + t * 0.45
        end)
    end
end

-- ====== live log strip ======
local LogLabel = Instance.new("TextLabel")
LogLabel.Size = UDim2.new(1, 0, 0, 14)
LogLabel.Position = UDim2.new(0, 0, 0, 124)
LogLabel.BackgroundTransparency = 1
LogLabel.Text = "ACTIVITY"
LogLabel.TextColor3 = C.accent
LogLabel.TextSize = 10
LogLabel.Font = Enum.Font.GothamBold
LogLabel.TextXAlignment = Enum.TextXAlignment.Left
LogLabel.ZIndex = 4
LogLabel.Parent = PageMain

local LogBox = Instance.new("ScrollingFrame")
LogBox.Size = UDim2.new(1, 0, 0, 64)
LogBox.Position = UDim2.new(0, 0, 0, 144)
LogBox.BackgroundColor3 = C.card
LogBox.BorderSizePixel = 0
LogBox.ScrollBarThickness = 2
LogBox.ScrollBarImageColor3 = C.line
LogBox.CanvasSize = UDim2.new(0, 0, 0, 0)
LogBox.AutomaticCanvasSize = Enum.AutomaticSize.Y
LogBox.ZIndex = 4
LogBox.Parent = PageMain
Instance.new("UICorner", LogBox).CornerRadius = UDim.new(0, 10)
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
ConnectBtn.Position = UDim2.new(0, 0, 0, 220)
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

local BtnLabel = Instance.new("TextLabel")
BtnLabel.Size = UDim2.fromScale(1, 1)
BtnLabel.BackgroundTransparency = 1
BtnLabel.Text = "Connect"
BtnLabel.TextColor3 = Color3.fromRGB(255, 255, 255)
BtnLabel.TextSize = 14
BtnLabel.Font = Enum.Font.GothamBold
BtnLabel.ZIndex = 5
BtnLabel.Parent = ConnectBtn

-- ripple on tap
local function ripple(parent, x, y)
    local r = Instance.new("Frame")
    r.Size = UDim2.fromOffset(0, 0)
    r.Position = UDim2.new(0, x - parent.AbsolutePosition.X, 0, y - parent.AbsolutePosition.Y)
    r.AnchorPoint = Vector2.new(0.5, 0.5)
    r.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
    r.BackgroundTransparency = 0.5
    r.BorderSizePixel = 0
    r.ZIndex = 6
    r.Parent = parent
    Instance.new("UICorner", r).CornerRadius = UDim.new(1, 0)
    TweenService:Create(r, TweenInfo.new(0.5, Enum.EasingStyle.Quad), {
        Size = UDim2.fromOffset(400, 400),
        BackgroundTransparency = 1,
    }):Play()
    task.delay(0.5, function() r:Destroy() end)
end

ConnectBtn.MouseEnter:Connect(function()
    TweenService:Create(ConnectBtn, TweenInfo.new(0.15), {Size = UDim2.new(1, 0, 0, 48), Position = UDim2.new(0, 0, 0, 219)}):Play()
end)
ConnectBtn.MouseLeave:Connect(function()
    TweenService:Create(ConnectBtn, TweenInfo.new(0.15), {Size = UDim2.new(1, 0, 0, 46), Position = UDim2.new(0, 0, 0, 220)}):Play()
end)

-- footer
local Footer = Instance.new("TextLabel")
Footer.Size = UDim2.new(1, 0, 0, 14)
Footer.Position = UDim2.new(0, 0, 1, -16)
Footer.BackgroundTransparency = 1
Footer.Text = "v" .. CONNECTOR_VERSION .. " · " .. execName .. " · " .. platformGuess
Footer.TextColor3 = C.textMute
Footer.TextSize = 10
Footer.Font = Enum.Font.Code
Footer.TextXAlignment = Enum.TextXAlignment.Left
Footer.ZIndex = 4
Footer.Parent = PageMain

-- ====== settings drawer (slides over main page) ======
local PageSettings = Instance.new("Frame")
PageSettings.Size = UDim2.fromScale(1, 1)
PageSettings.Position = UDim2.new(1, 0, 0, 0)
PageSettings.BackgroundColor3 = C.bg
PageSettings.BackgroundTransparency = 0.05
PageSettings.BorderSizePixel = 0
PageSettings.ZIndex = 10
PageSettings.Parent = Content
Instance.new("UICorner", PageSettings).CornerRadius = UDim.new(0, 12)

local SetTitle = Instance.new("TextLabel")
SetTitle.Size = UDim2.new(1, 0, 0, 18)
SetTitle.BackgroundTransparency = 1
SetTitle.Text = "SETTINGS"
SetTitle.TextColor3 = C.accent
SetTitle.TextSize = 10
SetTitle.Font = Enum.Font.GothamBold
SetTitle.TextXAlignment = Enum.TextXAlignment.Left
SetTitle.ZIndex = 11
SetTitle.Parent = PageSettings

local function makeToggle(parent, label, hint, key, y)
    local row = Instance.new("Frame")
    row.Size = UDim2.new(1, 0, 0, 56)
    row.Position = UDim2.new(0, 0, 0, y)
    row.BackgroundColor3 = C.card
    row.BorderSizePixel = 0
    row.ZIndex = 11
    row.Parent = parent
    Instance.new("UICorner", row).CornerRadius = UDim.new(0, 10)

    local l = Instance.new("TextLabel")
    l.Size = UDim2.new(1, -68, 0, 16)
    l.Position = UDim2.new(0, 14, 0, 10)
    l.BackgroundTransparency = 1
    l.Text = label
    l.TextColor3 = C.text
    l.TextSize = 12
    l.Font = Enum.Font.GothamMedium
    l.TextXAlignment = Enum.TextXAlignment.Left
    l.ZIndex = 12
    l.Parent = row

    local h = Instance.new("TextLabel")
    h.Size = UDim2.new(1, -68, 0, 14)
    h.Position = UDim2.new(0, 14, 0, 28)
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
    knob.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
    knob.BorderSizePixel = 0
    knob.ZIndex = 13
    knob.Parent = sw
    Instance.new("UICorner", knob).CornerRadius = UDim.new(1, 0)

    sw.MouseButton1Click:Connect(function()
        settings[key] = not settings[key]
        saveSettings(settings)
        TweenService:Create(sw, TweenInfo.new(0.18), {BackgroundColor3 = settings[key] and C.accent or C.cardAlt}):Play()
        TweenService:Create(knob, TweenInfo.new(0.18, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
            Position = settings[key] and UDim2.new(1, -19, 0.5, -8) or UDim2.new(0, 3, 0.5, -8)
        }):Play()
    end)
end

makeToggle(PageSettings, "Disable WebSocket", "Use HTTP polling instead. Steadier on mobile / ngrok.", "disableWebSocket", 28)
makeToggle(PageSettings, "Lazy decompile", "Skip initial script mapping, start on first grep call.", "disableInitialDecomp", 92)
makeToggle(PageSettings, "Auto connect", "Try the saved URL automatically on UI open.", "autoConnect", 156)

local DoneBtn = Instance.new("TextButton")
DoneBtn.Size = UDim2.new(1, 0, 0, 38)
DoneBtn.Position = UDim2.new(0, 0, 1, -52)
DoneBtn.BackgroundColor3 = C.card
DoneBtn.Text = "Back"
DoneBtn.TextColor3 = C.text
DoneBtn.TextSize = 12
DoneBtn.Font = Enum.Font.GothamBold
DoneBtn.BorderSizePixel = 0
DoneBtn.AutoButtonColor = false
DoneBtn.ZIndex = 11
DoneBtn.Parent = PageSettings
Instance.new("UICorner", DoneBtn).CornerRadius = UDim.new(0, 10)

local function showSettings(open)
    TweenService:Create(PageSettings, TweenInfo.new(0.3, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), {
        Position = open and UDim2.new(0, 0, 0, 0) or UDim2.new(1, 0, 0, 0),
    }):Play()
end
SettingsBtn.MouseButton1Click:Connect(function() showSettings(true) end)
DoneBtn.MouseButton1Click:Connect(function() showSettings(false) end)

-- ====== version banner (shows above status when outdated) ======
local VersionBanner = Instance.new("Frame")
VersionBanner.Size = UDim2.new(1, 0, 0, 0)  -- starts collapsed
VersionBanner.Position = UDim2.new(0, 0, 0, 0)
VersionBanner.BackgroundColor3 = C.warn
VersionBanner.BackgroundTransparency = 0.8
VersionBanner.BorderSizePixel = 0
VersionBanner.ClipsDescendants = true
VersionBanner.ZIndex = 6
VersionBanner.Parent = PageMain
Instance.new("UICorner", VersionBanner).CornerRadius = UDim.new(0, 10)
local VBStroke = Instance.new("UIStroke", VersionBanner)
VBStroke.Color = C.warn
VBStroke.Thickness = 1
VBStroke.Transparency = 0.6

local VBText = Instance.new("TextLabel")
VBText.Size = UDim2.new(1, -28, 1, 0)
VBText.Position = UDim2.new(0, 14, 0, 0)
VBText.BackgroundTransparency = 1
VBText.Text = ""
VBText.TextColor3 = C.warn
VBText.TextSize = 11
VBText.Font = Enum.Font.GothamMedium
VBText.TextXAlignment = Enum.TextXAlignment.Left
VBText.TextWrapped = true
VBText.RichText = true
VBText.ZIndex = 7
VBText.Parent = VersionBanner

local bannerVisible = false
local function showBanner(severity, html)
    local color = (severity == "blocked") and C.err or C.warn
    VBText.Text = html
    VBText.TextColor3 = color
    VersionBanner.BackgroundColor3 = color
    VBStroke.Color = color
    if not bannerVisible then
        bannerVisible = true
        TweenService:Create(VersionBanner, TweenInfo.new(0.35, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), {
            Size = UDim2.new(1, 0, 0, 56),
        }):Play()
        -- nudge everything below down a bit
        TweenService:Create(StatusRow, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Position = UDim2.new(0, 0, 0, 140)}):Play()
        TweenService:Create(LogLabel, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Position = UDim2.new(0, 0, 0, 184)}):Play()
        TweenService:Create(LogBox, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Position = UDim2.new(0, 0, 0, 204), Size = UDim2.new(1, 0, 0, 28)}):Play()
        TweenService:Create(ConnectBtn, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Position = UDim2.new(0, 0, 0, 244)}):Play()
        -- shrink window height to compensate
        TweenService:Create(Main, TweenInfo.new(0.35, Enum.EasingStyle.Quint), {Size = UDim2.fromOffset(WIDTH, HEIGHT + 32)}):Play()
    end
end

local function paintVersionPill(status)
    if status == "current" then
        VersionPill.TextColor3 = C.ok
        VersionStroke.Color = C.ok
        VersionPill.Text = "v" .. CONNECTOR_VERSION .. " ✓"
    elseif status == "outdated" then
        VersionPill.TextColor3 = C.warn
        VersionStroke.Color = C.warn
        VersionPill.Text = "v" .. CONNECTOR_VERSION .. " ↑"
    elseif status == "blocked" then
        VersionPill.TextColor3 = C.err
        VersionStroke.Color = C.err
        VersionPill.Text = "v" .. CONNECTOR_VERSION .. " ✕"
    end
end

-- ====== close anim ======
local function closeUI()
    if pulseConn then pulseConn:Disconnect() end
    TweenService:Create(Main, TweenInfo.new(0.28, Enum.EasingStyle.Back, Enum.EasingDirection.In), {
        Size = UDim2.fromOffset(WIDTH, 0),
        Position = UDim2.new(0.5, -WIDTH/2, 0.5, 0),
    }):Play()
    TweenService:Create(Overlay, TweenInfo.new(0.3), {BackgroundTransparency = 1}):Play()
    task.delay(0.32, function() ScreenGui:Destroy() end)
end
CloseBtn.MouseButton1Click:Connect(closeUI)

-- ====== connect flow ======
local connecting = false

local function bootConnector(base)
    pushLog("loading connector v" .. CONNECTOR_VERSION, C.ok)
    getgenv().BridgeURL = TextInput.Text
    getgenv().DisableWebSocket = settings.disableWebSocket
    getgenv().DisableInitialScriptDecompMapping = settings.disableInitialDecomp

    task.wait(0.5)
    -- prefer the bridge's own /script.luau so server + connector are always in sync
    local scheme = base:match("^https") and "https" or "http"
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
        pushLog("failed to fetch connector", C.err)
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

    BtnLabel.Text = "Checking bridge..."
    setStatus("pending", "Verifying...")
    pushLog("ping " .. url, C.textDim)

    task.spawn(function()
        local alive, base = checkBridgeOnline(url)
        if not alive then
            setStatus("offline", "Bridge unreachable")
            pushLog("no response from bridge", C.err)
            BtnLabel.Text = "Retry"
            connecting = false
            return
        end
        pushLog("bridge alive · " .. base, C.ok)

        -- version probe
        local v = queryVersion(base)
        if v and v.compare then
            paintVersionPill(v.compare.status)
            if v.compare.status == "current" then
                pushLog("version current · " .. v.server.version, C.ok)
            else
                local label = v.compare.status == "blocked" and "BLOCKED" or "OUTDATED"
                local html = string.format(
                    '<b>%s</b>  your v%s · latest v%s\n<font color="rgb(200,200,220)">%s</font>',
                    label, CONNECTOR_VERSION, v.connector.latest, v.compare.fix or ""
                )
                showBanner(v.compare.status, html)
                pushLog("version " .. v.compare.status, v.compare.status == "blocked" and C.err or C.warn)
                if v.compare.status == "blocked" then
                    setStatus("blocked", "Update required · cannot boot")
                    BtnLabel.Text = "Cannot Boot"
                    ConnectBtn.AutoButtonColor = false
                    TweenService:Create(ConnectBtn, TweenInfo.new(0.2), {BackgroundColor3 = C.err}):Play()
                    BtnGrad.Color = ColorSequence.new(C.err, Color3.fromRGB(160, 40, 60))
                    connecting = false
                    return
                end
            end
        else
            pushLog("version probe failed (server too old?)", C.warn)
        end

        setStatus("online", "Connected · " .. url)
        BtnLabel.Text = "Booting connector ✓"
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

-- ====== drag (mouse + touch combined) ======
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
        Main.Position = UDim2.new(startPos.X.Scale, startPos.X.Offset + d.X, startPos.Y.Scale, startPos.Y.Offset + d.Y)
    end
end)
UserInputService.InputEnded:Connect(function(inp)
    if inp.UserInputType == Enum.UserInputType.MouseButton1 or inp.UserInputType == Enum.UserInputType.Touch then
        dragging = false
    end
end)

-- ====== orb drift loop ======
local orbConn
orbConn = RunService.Heartbeat:Connect(function()
    if not Overlay.Parent then orbConn:Disconnect() return end
    local t = tick() * 0.15
    orb1.Position = UDim2.new(0.3 + math.sin(t) * 0.15, 0, 0.2 + math.cos(t * 1.3) * 0.1, 0)
    orb2.Position = UDim2.new(0.7 + math.cos(t * 0.8) * 0.12, 0, 0.7 + math.sin(t * 1.1) * 0.1, 0)
end)

-- ====== open animation ======
Main.Size = UDim2.fromOffset(WIDTH, 0)
Main.Position = UDim2.new(0.5, -WIDTH/2, 0.5, 0)
TweenService:Create(Overlay, TweenInfo.new(0.4), {BackgroundTransparency = 0.4}):Play()
TweenService:Create(Main, TweenInfo.new(0.5, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
    Size = UDim2.fromOffset(WIDTH, HEIGHT),
    Position = UDim2.new(0.5, -WIDTH/2, 0.5, -HEIGHT/2),
}):Play()

pushLog("ui ready · " .. execName, C.accent)

-- saved url auto check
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
            local v = queryVersion(base)
            if v and v.compare then
                paintVersionPill(v.compare.status)
                if v.compare.status ~= "current" then
                    local html = string.format(
                        '<b>%s</b>  your v%s · latest v%s\n<font color="rgb(200,200,220)">%s</font>',
                        v.compare.status == "blocked" and "BLOCKED" or "OUTDATED",
                        CONNECTOR_VERSION, v.connector.latest, v.compare.fix or ""
                    )
                    showBanner(v.compare.status, html)
                end
            end
            if settings.autoConnect then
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
