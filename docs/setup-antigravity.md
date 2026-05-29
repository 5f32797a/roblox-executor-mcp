# Antigravity Setup

## 1. Open the MCP config

In Antigravity, open the command palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and search for **"Antigravity: Manage MCP Servers"**, or manually edit the config file:

- **macOS:** `~/.gemini/antigravity/mcp_config.json`
- **Windows:** `%USERPROFILE%\.gemini\antigravity\mcp_config.json`
- **Linux:** `~/.gemini/antigravity/mcp_config.json`

## 2. Add the MCP server

Click the "View raw config" button and add or merge the following:

```json
{
  "mcpServers": {
    "roblox-executor-mcp": {
      "command": "npx",
      "args": ["-y", "roblox-mcp-server"]
    }
  }
}
```

`npx -y` fetches the latest `roblox-mcp-server` from npm and runs it, no clone or build step. On Windows use `"npx.cmd"` if the shim isn't on PATH. To pin a version, `npm install -g roblox-mcp-server` once and set `"command": "roblox-mcp"` with no args.

## 3. Reload

Click the "Refresh" button next to the View raw config button.

## Verify

Check that the MCP tools are available in the AI panel. If the server isn't connecting:

- Ensure Node.js ≥ 18 is installed (`node -v`)
- Run `npx -y roblox-mcp-server` once in a terminal to confirm it boots
- Check nothing else already holds port `16384`
