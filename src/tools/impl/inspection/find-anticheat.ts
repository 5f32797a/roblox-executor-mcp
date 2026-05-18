import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

// Single-call anti-cheat recon. Returns:
//   heartbeatConnections: Lua-side listeners on RunService signals (common AC poll path)
//   gcConfigHits:         GC tables holding known AC config keys (threshold values)
//   suspiciousScripts:    Script paths whose names hint at AC
// Connector throttles every chunk by DeviceProfile so mobile/console don't lag/crash.
export default function register(server: McpServer): void {
  server.registerTool(
    "find-anticheat",
    {
      title: "Run an anti-cheat recon sweep on the active client",
      description:
        "One-shot AC recon: enumerate Lua-side RunService listeners, scan GC for config tables with known threshold keys, fingerprint scripts by name. Throttled per device (mobile/console get smaller chunks).",
      inputSchema: z.object({}),
    },
    async () =>
      sendAndWait({
        type: "find-anticheat",
        timeoutMs: 120000,
        data: {},
        failureMessage: (r) => "find-anticheat failed. Response: " + JSON.stringify(r),
      })
  );
}
