import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
  server.registerTool(
    "dump-visible-ui",
    {
      title: "Dump visible UI elements from PlayerGui + CoreGui",
      description:
        "When you need to see what UI is on screen (to find a button path for click-button, read a label, or understand the current menu), use this before reaching for a screenshot or hand-writing a PlayerGui walk via get-data-by-code. It walks PlayerGui, gethui(), and CoreGui for visible elements (ScreenGui, Frame, TextLabel, TextButton, ImageButton, TextBox, ImageLabel with AbsoluteSize > 0) and returns a clean flat tree with path, class, position, size, and text. Payload is a few KB versus a full screenshot, and it saves you writing the recursive traversal yourself. Skips Drawing API visuals, use a screenshot for those.",
      inputSchema: z.object({
        interactiveOnly: z
          .boolean()
          .describe("If true, only return Buttons and TextBoxes (skip labels/frames). Default false.")
          .optional()
          .default(false),
        includeOffscreen: z
          .boolean()
          .describe("If true, include elements with AbsolutePosition outside viewport. Default false.")
          .optional()
          .default(false),
        maxItems: z
          .number()
          .int()
          .min(1)
          .max(2000)
          .describe("Cap on returned elements. Default 150. Bump for full dumps.")
          .optional()
          .default(150),
        textPreviewLen: z
          .number()
          .int()
          .min(0)
          .max(200)
          .describe("Max chars of Text content to show per element. Default 60.")
          .optional()
          .default(60),
      }),
    },
    async ({ interactiveOnly, includeOffscreen, maxItems, textPreviewLen }) => {
      const source = `
local Players = game:GetService("Players")
local CoreGui = game:GetService("CoreGui")
local lp = Players.LocalPlayer
local cam = workspace.CurrentCamera
local vp = cam and cam.ViewportSize or Vector2.new(1920, 1080)

local interactiveOnly = ${interactiveOnly}
local includeOffscreen = ${includeOffscreen}
local maxItems = ${maxItems}
local previewLen = ${textPreviewLen}

local interactiveClasses = {
    TextButton = true, ImageButton = true, TextBox = true,
}
local trackClasses = {
    ScreenGui = true, SurfaceGui = true, BillboardGui = true,
    Frame = true, ScrollingFrame = true, CanvasGroup = true,
    TextLabel = true, TextButton = true, TextBox = true,
    ImageLabel = true, ImageButton = true,
    ViewportFrame = true, VideoFrame = true,
}

local roots = {}
table.insert(roots, { name = "PlayerGui", inst = lp:FindFirstChild("PlayerGui") })
if gethui then
    local ok, hui = pcall(gethui)
    if ok and hui then table.insert(roots, { name = "gethui", inst = hui }) end
end
table.insert(roots, { name = "CoreGui", inst = CoreGui })

local lines = {}
local count = 0
local truncated = false

local function clip(s)
    if not s then return "" end
    s = tostring(s):gsub("[\\r\\n]+", " "):gsub("\\t", " ")
    if #s > previewLen then s = s:sub(1, previewLen) .. "..." end
    return s
end

local function isVisibleChain(inst)
    -- walks up checking Visible/Enabled where applicable
    local cur = inst
    while cur and cur:IsA("GuiObject") do
        if cur.Visible == false then return false end
        cur = cur.Parent
    end
    if cur and (cur:IsA("LayerCollector") or cur:IsA("ScreenGui") or cur:IsA("SurfaceGui") or cur:IsA("BillboardGui")) then
        if cur.Enabled == false then return false end
    end
    return true
end

local function dumpOne(inst, rootName)
    if count >= maxItems then truncated = true return end
    local cls = inst.ClassName
    if not trackClasses[cls] then return end
    if interactiveOnly and not interactiveClasses[cls] then return end

    if inst:IsA("GuiObject") then
        if not isVisibleChain(inst) then return end
        local sz = inst.AbsoluteSize
        if sz.X <= 0 or sz.Y <= 0 then return end
        local pos = inst.AbsolutePosition
        if not includeOffscreen then
            if pos.X + sz.X < 0 or pos.Y + sz.Y < 0 or pos.X > vp.X or pos.Y > vp.Y then return end
        end
        local txt = ""
        local ok = pcall(function()
            if inst:IsA("TextLabel") or inst:IsA("TextButton") or inst:IsA("TextBox") then
                txt = inst.Text or ""
            elseif inst:IsA("ImageLabel") or inst:IsA("ImageButton") then
                txt = "img=" .. tostring(inst.Image)
            end
        end)
        local txtPart = ""
        if txt ~= "" then txtPart = ' "' .. clip(txt) .. '"' end
        local path = inst:GetFullName()
        lines[#lines+1] = string.format("[%s] %s @ (%d,%d) size (%d,%d)%s",
            cls, path,
            math.floor(pos.X), math.floor(pos.Y),
            math.floor(sz.X), math.floor(sz.Y),
            txtPart)
        count = count + 1
    elseif inst:IsA("LayerCollector") then
        if inst.Enabled == false then return end
        if not interactiveOnly then
            lines[#lines+1] = string.format("[%s] %s (root, enabled)", cls, inst:GetFullName())
            count = count + 1
        end
    end
end

for _, r in ipairs(roots) do
    if r.inst then
        local ok, descendants = pcall(function() return r.inst:GetDescendants() end)
        if ok then
            for _, d in ipairs(descendants) do
                if count >= maxItems then break end
                pcall(dumpOne, d, r.name)
            end
        end
        if count >= maxItems then break end
    end
end

local header = string.format("Viewport %dx%d | %d elements%s",
    math.floor(vp.X), math.floor(vp.Y), count, truncated and " (TRUNCATED)" or "")
return { ok = true, header = header, body = table.concat(lines, "\\n") }
`;

      const resp = await sendAndWait({
        type: "get-data-by-code",
        data: { source: `setthreadidentity(8);${source}` },
        timeoutMs: 30000,
        failureMessage: (r) => "dump-visible-ui dispatch failed: " + JSON.stringify(r),
      });

      if (resp.isError) return resp;

      const txt = resp.content[0].text;
      const headerMatch = txt.match(/header\s*=\s*"((?:[^"\\]|\\.)*)"/);
      const bodyMatch = txt.match(/body\s*=\s*"((?:[^"\\]|\\.)*)"/);
      if (!headerMatch) {
        return {
          content: [{ type: "text", text: "Could not parse response: " + txt.slice(0, 600) }],
          isError: true,
        };
      }
      const unescape = (s: string) =>
        s.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      const header = unescape(headerMatch[1]);
      const body = bodyMatch ? unescape(bodyMatch[1]) : "";
      return {
        content: [{ type: "text", text: header + (body ? "\n" + body : "") }],
      };
    }
  );
}
