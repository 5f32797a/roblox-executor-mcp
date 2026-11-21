import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { sendAndWait } from "../../factory.js";

// Hot reload: push a chunk of Luau to the active client and re-exec it.
// Either inline source or a server-local file path (resolved relative to cwd).
// State preserved across reloads via getgenv().__mcp_hr_state[stateKey].
export default function register(server: McpServer): void {
  server.registerTool(
    "hot-reload",
    {
      title: "Push a Luau chunk to the active client and re-execute",
      description:
        "When you are iterating on a script and want to re-run an edited version without losing accumulated state, use this instead of repeatedly pasting code through execute. It re-execs a Luau chunk (inline `source` or a server-local `filePath`) and preserves data across reloads via getgenv().STATE, so loops, hooks, and counters survive between edits, and it returns compile and runtime status so you see failures immediately. Good for the edit-run-edit dev loop where a fresh execute would reset everything.",
      inputSchema: z.object({
        source: z.string().describe("Inline Luau source").optional(),
        filePath: z.string().describe("Absolute or relative path on the server to load").optional(),
        label: z.string().describe("Friendly name shown in errors (default 'live')").optional().default("live"),
        stateKey: z
          .string()
          .describe("Slot in getgenv().__mcp_hr_state. Defaults to label.")
          .optional(),
      }),
    },
    async ({ source, filePath, label, stateKey }) => {
      let body = source ?? "";
      if (!body && filePath) {
        const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath);
        try {
          body = fs.readFileSync(resolved, "utf8");
        } catch (e) {
          return {
            content: [{ type: "text", text: `Failed to read ${resolved}: ${(e as Error).message}` }],
            isError: true,
          };
        }
      }
      if (!body) {
        return {
          content: [{ type: "text", text: "Provide either source or filePath." }],
          isError: true,
        };
      }
      return sendAndWait({
        type: "hot-reload",
        data: {
          source: body,
          label: label ?? "live",
          stateKey: stateKey ?? label ?? "live",
        },
        failureMessage: (r) => "Failed to hot-reload. Response: " + JSON.stringify(r),
      });
    }
  );
}
