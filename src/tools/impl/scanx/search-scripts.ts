import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-scripts",
        {
            title: "Search decompiled scripts (client-side, heavy)",
            description:
                "When you need to search across all client scripts but the server-side script-grep reports no index yet, this decompiles every script in the client and returns matches with hit counts. This searches script SOURCE, not live tables, so for an exact word or string literal script-grep is the tool. Prefer script-grep whenever it has a cached index, since this is HEAVY: the first call decompiles the whole client and can take a while. Only reach for it when script-grep can't help. Call ensure-scanX first.",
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
