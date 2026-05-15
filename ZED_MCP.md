# Zed setup

Zed calls them `context_servers` and reads them from `settings.json`.

## config file

- macos/linux: `~/.config/zed/settings.json`
- windows:     `%APPDATA%\Zed\settings.json`

```json
{
  "context_servers": {
    "roblox": {
      "command": {
        "path": "node",
        "args": ["/ABSOLUTE/PATH/TO/dist/index.js"]
      }
    }
  }
}
```

global install:

```json
{
  "context_servers": {
    "roblox": {
      "command": { "path": "roblox-mcp", "args": [] }
    }
  }
}
```

## enable

Zed reads it on next assistant panel open. you can check with `zed: open log` if it failed to spawn.

## Roblox side

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/ui.luau"))()
```
