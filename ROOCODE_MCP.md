# Roo Code (VS Code extension) setup

Roo Code is the fork of Cline. same file layout, different extension id.

## config file

- macos:    `~/Library/Application Support/Code/User/globalStorage/rooveterinaryinc.roo-cline/settings/mcp_settings.json`
- linux:    `~/.config/Code/User/globalStorage/rooveterinaryinc.roo-cline/settings/mcp_settings.json`
- windows:  `%APPDATA%\Code\User\globalStorage\rooveterinaryinc.roo-cline\settings\mcp_settings.json`

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/dist/index.js"],
      "disabled": false,
      "alwaysAllow": []
    }
  }
}
```

global install:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "roblox-mcp",
      "disabled": false,
      "alwaysAllow": []
    }
  }
}
```

## enable

Roo panel -> MCP -> reload. you should see the tool list under the `roblox` server.

## Roblox side

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/ui.luau"))()
```
