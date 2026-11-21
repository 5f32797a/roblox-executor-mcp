import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-memory",
        {
            title: "Search GC tables by key/value",
            description:
                "When you need to find a live table in client memory by its keys or values, such as an anti-cheat config, a cached remote table, or a speed/health threshold, use this instead of hand-writing a getgc(true) loop in get-data-by-code. It walks the GC for you and returns clean serialized rows that matched, capped at 1500 entries so it stays cheap and won't hang the client. This is the one search that does raw memory. Use it when the thing is a standalone table with keys/values you can name; if the value is captured inside a closure (an upvalue) rather than a plain table, use hydroxide-scan-upvalues instead. Call ensure-scanX first.",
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
