# Continue (continue.dev) setup

Continue takes MCP servers in its `config.yaml` (newer) or `config.json` (older).

## config file

- macos/linux: `~/.continue/config.yaml`
- windows:     `%USERPROFILE%\.continue\config.yaml`

```yaml
mcpServers:
  - name: roblox
    command: npx
    args:
      - -y
      - roblox-mcp-server
```

`npx -y` fetches the latest `roblox-mcp-server` from npm, no clone or build. On Windows use `npx.cmd` if the shim isn't on PATH.

to pin a version, `npm install -g roblox-mcp-server` once and use the bin:

```yaml
mcpServers:
  - name: roblox
    command: roblox-mcp
```

if you're on the older JSON form (`~/.continue/config.json`):

```json
{
  "experimental": {
    "modelContextProtocolServers": [
      {
        "transport": {
          "type": "stdio",
          "command": "npx",
          "args": ["-y", "roblox-mcp-server"]
        }
      }
    ]
  }
}
```

## enable

Continue reloads on file save. open the assistant, you should see new tools under @.

## Roblox side

```lua
loadstring(game:HttpGet("https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/ui.luau"))()
```
