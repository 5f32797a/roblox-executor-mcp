# Cursor setup

Cursor reads MCP servers from `mcp.json` under the `mcpServers` key.

## config file

- project local:  `.cursor/mcp.json` (next to your repo)
- global:         `~/.cursor/mcp.json`

```json
{
  "mcpServers": {
    "roblox": {
      "command": "npx",
      "args": ["-y", "roblox-mcp-server"]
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
      "command": "roblox-mcp"
    }
  }
}
```

## enable

`Cmd/Ctrl + ,` -> search "MCP" -> toggle the `roblox` server on. Cursor reloads tools automatically. you should see the tool list in the composer when you hit @.

## Roblox side

```lua
loadstring(game:HttpGet("https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/ui.luau"))()
```
