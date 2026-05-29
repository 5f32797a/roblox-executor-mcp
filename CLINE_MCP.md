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
      "command": "npx",
      "args": ["-y", "roblox-mcp-server"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

`npx -y` fetches the latest `roblox-mcp-server` from npm, no clone or build. On Windows use `"npx.cmd"` if the shim isn't on PATH.

to pin a version, `npm install -g roblox-mcp-server` once and use the bin:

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
loadstring(game:HttpGet("https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/ui.luau"))()
```
