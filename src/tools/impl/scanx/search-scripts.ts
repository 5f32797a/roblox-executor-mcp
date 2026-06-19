import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-scripts",
        {
            title: "Search decompiled scripts (client-side, heavy)",
            description:
                "Decompile every script in the client then return matches with hit counts. HEAVY: first call decompiles the whole client and can take a while. Prefer the server-side `script-grep` tool which searches already-cached sources. Use this only when script-grep has no index. Requires ensure-scanX first.",
            inputSchema: z.object({
                query: z
                    .string()
                    .describe("Search text (space-separated terms AND matched).")
                    .default(""),
                regex: z.boolean().describe("Treat query as a Lua pattern.").default(false),
                limit: z.number().describe("Max rows (default 50, cap 250).").min(1).max(250).default(50),
            }),
        },
        async ({ query, regex, limit }) =>
            sendAndWait({
                type: "scanX-scripts",
                data: { query, regex, limit },
                failureMessage: (r) => "Failed scanX script search. Response: " + JSON.stringify(r),
            })
    );
}
