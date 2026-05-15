# Cursor setup

Cursor uses `mcp.json` (not `mcpServers`).

## config file

- project local:  `.cursor/mcp.json` (next to your repo)
- global:         `~/.cursor/mcp.json`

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

global install version:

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

`Cmd/Ctrl + ,` -> search "MCP" -> toggle the `roblox` server on. Cursor reloads tools automatically. you should see the tool list in the composer when you hit @.

## Roblox side

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/ui.luau"))()
```
