# Codex Setup

There are two ways to add the server: the GUI, or the CLI config file. Pick one.

## Option A: GUI

Open Codex and go to **Settings** > **MCP**, then add a new server:

- **Name:** `roblox-executor-mcp`
- **Type:** `STDIO`
- **Command:** `npx`
- **Args:** `-y roblox-mcp-server`

## Option B: config.toml

The Codex CLI config lives at `~/.codex/config.toml`. Add:

```toml
[mcp_servers.roblox-executor-mcp]
command = "npx"
args = ["-y", "roblox-mcp-server"]
```

`npx -y` fetches the latest `roblox-mcp-server` from npm and runs it, no clone or build. On Windows use `command = "npx.cmd"` if the shim isn't on PATH. To pin a version, `npm install -g roblox-mcp-server` once and use `command = "roblox-mcp"` with `args = []`.

## Restart Codex

Restart your Codex session for the new server to connect.

## Verify

After setup, the MCP tools should appear in your Codex session. If they don't:

- Ensure Node.js ≥ 18 is installed (`node -v`)
- Run `npx -y roblox-mcp-server` once in a terminal to confirm it boots
- Check nothing else already holds port `16384`
