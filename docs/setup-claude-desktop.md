# Claude Desktop Setup

## 1. Open the config file

- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

If the file doesn't exist, create it.

## 2. Add the MCP server

Add or merge the following into your config:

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

`npx -y` fetches the latest `roblox-mcp-server` from npm and runs it, no clone or build step. On Windows, npm sometimes needs the `.cmd` shim:

```json
{
  "mcpServers": {
    "roblox-executor-mcp": {
      "command": "npx.cmd",
      "args": ["-y", "roblox-mcp-server"]
    }
  }
}
```

If you'd rather pin a version, install once with `npm install -g roblox-mcp-server` and use the global bin:

```json
{
  "mcpServers": {
    "roblox-executor-mcp": {
      "command": "roblox-mcp"
    }
  }
}
```

## 3. Restart Claude Desktop

Fully quit and reopen Claude Desktop for changes to take effect.

## Verify

Click the MCP icon (hammer) in the chat input area. You should see `roblox-executor-mcp` listed with its tools. If it doesn't appear:

- Ensure Node.js ≥ 18 is installed (`node -v`)
- Run `npx -y roblox-mcp-server` once in a terminal to confirm it boots
- Check the logs at `~/Library/Logs/Claude/` (macOS) or `%APPDATA%\Claude\logs\` (Windows)
