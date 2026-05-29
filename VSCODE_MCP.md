# VS Code (GitHub Copilot Chat) setup

VS Code stores MCP servers in workspace `.vscode/mcp.json` or in user settings under `chat.mcp.servers`.

## workspace config (.vscode/mcp.json)

```json
{
  "servers": {
    "roblox": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "roblox-mcp-server"]
    }
  }
}
```

note the key is `servers` (not `mcpServers`) and entries need `"type": "stdio"`. `npx -y` fetches the latest from npm, no clone or build. On Windows use `"npx.cmd"`.

## user settings.json

```json
{
  "chat.mcp.servers": {
    "roblox": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "roblox-mcp-server"]
    }
  }
}
```

if you've run `npm install -g roblox-mcp-server`, you can drop the args and use `"command": "roblox-mcp"` to pin the installed version.

## enable

Copilot Chat -> agent mode -> the `roblox` server shows up under tools. you may need to click "Start" the first time.

## Roblox side

```lua
loadstring(game:HttpGet("https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/ui.luau"))()
```
