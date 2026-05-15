# Claude (Desktop + Code) setup

works for Claude Desktop and Claude Code. both use the same `mcpServers` shape.

## install the server

```bash
npm install -g roblox-mcp-server
# postinstall prints the absolute boot path
# something like:  /usr/lib/node_modules/roblox-mcp-server/dist/index.js
```

or local:

```bash
git clone https://github.com/DexCodeSX/roblox-executor-mcp
cd roblox-executor-mcp && npm install && npm run build
# boot path: $(pwd)/dist/index.js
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
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/dist/index.js"]
    }
  }
}
```

if you `npm i -g` it instead, use the bin:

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

scoped config file (project local, recommended):

```bash
claude mcp add roblox node /ABSOLUTE/PATH/TO/dist/index.js
```

or user wide (`~/.claude.json` under `mcpServers`):

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/dist/index.js"]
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
loadstring(game:HttpGet("https://raw.githubusercontent.com/DexCodeSX/roblox-executor-mcp/refs/heads/main/ui.luau"))()
```

paste the bridge URL into the panel. on the same machine that's `localhost:16384`. over a tunnel that's your `https://*.trycloudflare.com`.
