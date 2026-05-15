# Windsurf setup

Windsurf reads `mcp_config.json` from its settings dir.

## config file

- macos/linux: `~/.codeium/windsurf/mcp_config.json`
- windows:     `%USERPROFILE%\.codeium\windsurf\mcp_config.json`

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/dist/index.js"]
    }
  }
}
```

or after `npm i -g`:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "roblox-mcp"
    }
  }
}
```

## enable

open Cascade panel -> hammer icon -> Configure -> save. or just edit the file and hit "Refresh".

## Roblox side

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/ui.luau"))()
```
