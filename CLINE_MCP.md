# Cline (VS Code extension) setup

Cline keeps its MCP list in its own settings file inside the VS Code globalStorage dir.

## config file

- macos:    `~/Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json`
- linux:    `~/.config/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json`
- windows:  `%APPDATA%\Code\User\globalStorage\saoudrizwan.claude-dev\settings\cline_mcp_settings.json`

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/dist/index.js"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

global install version:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "roblox-mcp",
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

## enable

Cline tab in VS Code -> MCP Servers section -> the `roblox` entry should appear, green dot = healthy.

if you want it to never prompt, fill `autoApprove` with tool names like `["execute","get-data-by-code","script-grep"]`.

## Roblox side

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/ui.luau"))()
```
