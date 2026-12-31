#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { boot } from "./bridge/boot.js";
import { registerAllTools } from "./tools/index.js";
import { installServerLogCapture } from "./http/server-logs.js";
import { registerLocalDecompilerLifetime } from "./decompiler/local-process-lifetime.js";

// Install log capture early so all console.error calls are buffered.
installServerLogCapture();
registerLocalDecompilerLifetime();

// Import config for CLI arg parsing and startup logging.
import { SERVER_NAME } from "./config.js";

const server = new McpServer(
  {
    name: SERVER_NAME,
    version: "2.0.0",
    description:
      "Expose MCP tools for inspecting, executing Luau in, and interacting with connected Roblox game clients. Dashboard: http://localhost:16384/.",
  },
  {
    instructions: [
      "Roblox executor MCP server (default primary: http://127.0.0.1:16384; Semantic Search default OFF; decompiler order: sunberry -> builtin -> luaexpert /v1).",
      "1. Call list-clients first: shows [LIVE] clients and [CACHED] place:<placeId> snapshots (Potassium/places/<gameId>_<game>/<placeId>_<place>/). Use set-active-client to pin a live client or offline place:<placeId>.",
      "2. When exploring a game, prefer cached disk files first (zero game overhead): scripts/**/*.luau, manifest.json (syncState), game-info.json, remotes.json, hierarchy.json, and refs.json (require/remote call sites).",
      "3. Route tools to the cheapest accurate layer:",
      "   - Structure: get-descendants-tree (summaryOnly) or search-instances (supports offline placeId).",
      "   - Code lookup: script-grep -> get-script-content (startLine/endLine; supports offline placeId). Use semantic-search-scripts only if explicitly enabled in Settings.",
      "   - Runtime hooks/memory: remote-spy (operation=list, summaryOnly=true first) -> Hydroxide (ensure-hydroxide, hydroxide-list-modules, hydroxide-scan-upvalues, hydroxide-scan-constants, hydroxide-spy-closure) -> ScanX (ensure-scanX, scanX-scripts, scanX-remotes, scanX-callers, scanX-memory).",
      "   - UI/visual: dump-visible-ui or list-roblox-windows + screenshot-window; click-button / type-text-box.",
      "   - Probes/exec: get-data-by-code (small return values only), execute / execute-file / hot-reload, then verify with get-console-output. Live execution rejects offline place:<placeId> pins.",
      "4. Never assume 0/0 scripts means synced: check syncState (disabled | syncing | empty | complete | incomplete | error).",
      "5. Keep outputs lean: summaryOnly, tight selectors, line ranges, and low limits.",
    ].join("\n"),
  }
);

registerAllTools(server);

const transport = new StdioServerTransport();
server.connect(transport);
console.error("MCP Server started and connected via stdio.");

void boot();
