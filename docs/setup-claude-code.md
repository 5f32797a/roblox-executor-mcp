# Claude Code (CLI) Setup

## 1. Add the MCP server

Run this in your terminal, no clone or build needed:

```bash
claude mcp add roblox-executor-mcp -- npx -y roblox-mcp-server
```

This adds the server to your local project config (`.claude/settings.local.json`). To add it globally instead:

```bash
claude mcp add --global roblox-executor-mcp -- npx -y roblox-mcp-server
```

`npx -y` pulls the latest published `roblox-mcp-server` from npm and always boots the current version. If you'd rather pin it, install once with `npm install -g roblox-mcp-server` and use the `roblox-mcp` bin:

```bash
claude mcp add roblox-executor-mcp -- roblox-mcp
```

## 2. Verify

Start Claude Code and run:

```
/mcp
```

You should see `roblox-executor-mcp` listed with a status of `connected`. If it shows `failed`:

- Ensure Node.js ≥ 18 is installed (`node -v`)
- Run `npx -y roblox-mcp-server` once by hand to confirm it boots and prints the listen line
- Check nothing else already holds port `16384`

## Managing the server

```bash
# List configured MCP servers
claude mcp list

# Remove the server
claude mcp remove roblox-executor-mcp
```

## Cross-machine (AI here, Roblox elsewhere)

If Roblox / your executor runs on a different device than Claude Code (common with Delta on Android), point the server at the remote primary:

```bash
claude mcp add roblox-executor-mcp -- npx -y roblox-mcp-server --baseurl http://<device-ip>:16384
```

See `docs/advanced.md` for the full relay behavior.
