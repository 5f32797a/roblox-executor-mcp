# VS Code (GitHub Copilot Chat) setup

VS Code stores MCP servers in workspace `.vscode/mcp.json` or in user settings under `chat.mcp.servers`.

## workspace config (.vscode/mcp.json)

```json
{
  "servers": {
    "roblox": {
      "type": "stdio",
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/dist/index.js"]
    }
  }
}
```

note the key is `servers` (not `mcpServers`) and entries need `"type": "stdio"`.

## user settings.json

```json
{
  "chat.mcp.servers": {
    "roblox": {
      "type": "stdio",
      "command": "roblox-mcp"
    }
  }
}
```

## enable

Copilot Chat -> agent mode -> the `roblox` server shows up under tools. you may need to click "Start" the first time.

## Roblox side

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/ui.luau"))()
```
