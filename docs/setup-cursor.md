# Cursor Setup

## Option 1: Deeplink (Quick)

Click the button below to auto-install. Nothing to edit afterwards, it runs `npx -y roblox-mcp-server`:

[![Install MCP Server](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en-US/install-mcp?name=roblox-executor-mcp&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInJvYmxveC1tY3Atc2VydmVyIl19)

## Option 2: Manual

1. Open Cursor
2. Go to **Settings** > **Features** > **MCP**
3. Click **Add New MCP Server**
4. Fill in:
   - **Name:** `roblox-executor-mcp`
   - **Type:** `command`
   - **Command:** `npx -y roblox-mcp-server`

## Option 3: JSON Config

Add this to your Cursor MCP config file (`.cursor/mcp.json` in your project or global config):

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

`npx -y` fetches the latest `roblox-mcp-server` from npm, no clone or build. On Windows use `"npx.cmd"` if needed. To pin a version, `npm install -g roblox-mcp-server` once and use `"command": "roblox-mcp"` with no args.

## Verify

After setup, you should see `roblox-executor-mcp` listed in your MCP servers with a green status indicator. If it shows red:

- Ensure Node.js ≥ 18 is installed (`node -v`)
- Run `npx -y roblox-mcp-server` once in a terminal to confirm it boots
- Check nothing else already holds port `16384`
