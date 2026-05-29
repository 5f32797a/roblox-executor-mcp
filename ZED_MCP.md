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
        "path": "npx",
        "args": ["-y", "roblox-mcp-server"]
      }
    }
  }
}
```

`npx -y` fetches the latest `roblox-mcp-server` from npm, no clone or build. On Windows set `"path": "npx.cmd"` if the shim isn't on PATH.

to pin a version, `npm install -g roblox-mcp-server` once and use the bin:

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
loadstring(game:HttpGet("https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/ui.luau"))()
```
