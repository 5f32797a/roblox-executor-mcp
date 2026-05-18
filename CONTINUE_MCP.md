# Continue (continue.dev) setup

Continue takes MCP servers in its `config.yaml` (newer) or `config.json` (older).

## config file

- macos/linux: `~/.continue/config.yaml`
- windows:     `%USERPROFILE%\.continue\config.yaml`

```yaml
mcpServers:
  - name: roblox
    command: node
    args:
      - /ABSOLUTE/PATH/TO/dist/index.js
```

global install:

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
          "command": "node",
          "args": ["/ABSOLUTE/PATH/TO/dist/index.js"]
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
