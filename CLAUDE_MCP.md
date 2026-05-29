# Claude (Desktop + Code) setup

works for Claude Desktop and Claude Code. both use the same `mcpServers` shape.

## install the server

nothing to install up front. `npx -y roblox-mcp-server` pulls the latest from npm and boots it. if you'd rather pin a version, install the bin once:

```bash
npm install -g roblox-mcp-server
# then use `roblox-mcp` anywhere `npx -y roblox-mcp-server` appears below
```

## Claude Desktop

config file:
- macos:    `~/Library/Application Support/Claude/claude_desktop_config.json`
- windows:  `%APPDATA%\Claude\claude_desktop_config.json`
- linux:    `~/.config/Claude/claude_desktop_config.json`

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

on Windows use `"npx.cmd"`. if you ran `npm i -g`, you can use the bin instead:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "roblox-mcp"
    }
  }
}
```

restart Claude Desktop. server icon should appear bottom right of the chat input.

## Claude Code

scoped config (project local, recommended):

```bash
claude mcp add roblox -- npx -y roblox-mcp-server
```

or user wide (`~/.claude.json` under `mcpServers`):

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

verify:

```bash
claude mcp list
```

## Roblox side

```lua
loadstring(game:HttpGet("https://gitlab.com/DexCodeSX/roblox-executor-mcp/-/raw/main/ui.luau"))()
```

paste the bridge URL into the panel. on the same machine that's `localhost:16384`. over a tunnel that's your `https://*.trycloudflare.com`.
