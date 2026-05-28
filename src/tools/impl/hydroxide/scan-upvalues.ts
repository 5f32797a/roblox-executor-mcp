import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-scan-upvalues",
        {
            title: "Scan closure upvalues across the GC",
            description:
                "Walk every non-executor closure in getgc() and return upvalues matching the query substring (case-insensitive, matches type or string repr). Use for finding anti-cheat config tables, walkspeed limits, kick thresholds. Requires ensure-hydroxide first.",
            inputSchema: z.object({
                query: z
                    .string()
                    .describe(
                        "Substring to match against upvalue value or type. Empty = return first <limit> upvalues."
                    )
                    .default(""),
                limit: z
                    .number()
                    .describe("Max results (default 25, cap 200).")
                    .min(1)
                    .max(200)
                    .default(25),
            }),
        },
        async ({ query, limit }) =>
            sendAndWait({
                type: "hydroxide-scan-upvalues",
                data: { query, limit },
                failureMessage: (r) =>
                    "Failed to scan upvalues. Response: " + JSON.stringify(r),
            })
    );
}
