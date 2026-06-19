import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-memory",
        {
            title: "Search GC tables by key/value",
            description:
                "Scan getgc(true) tables in the active client then return rows whose keys or values match the query. The one thing other tools don't do: raw memory search. Use for anti-cheat config tables, cached remote tables, thresholds. Cheap (getgc capped 1500). Requires ensure-scanX first.",
            inputSchema: z.object({
                query: z
                    .string()
                    .describe("Substring (or multiple space-separated terms, AND matched). Empty returns first rows.")
                    .default(""),
                regex: z
                    .boolean()
                    .describe("Treat query as a Lua pattern instead of plain substring.")
                    .default(false),
                limit: z.number().describe("Max rows (default 50, cap 250).").min(1).max(250).default(50),
            }),
        },
        async ({ query, regex, limit }) =>
            sendAndWait({
                type: "scanX-memory",
                data: { query, regex, limit },
                failureMessage: (r) => "Failed scanX memory search. Response: " + JSON.stringify(r),
            })
    );
}
