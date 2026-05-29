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
      "command": "npx",
      "args": ["-y", "roblox-mcp-server"],
      "disabled": false,
      "alwaysAllow": []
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
      "alwaysAllow": []
    }
  }
}
```

## enable

Roo panel -> MCP -> reload. you should see the tool list under the `roblox` server.

## Roblox side

```lua
loadstring(game:HttpGet("https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/ui.luau"))()
```
