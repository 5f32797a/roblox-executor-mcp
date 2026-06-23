import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-scan-upvalues",
        {
            title: "Scan closure upvalues across the GC",
            description:
                "When you need to find an anti-cheat config or a live threshold value (walkspeed clamp, kick limit, godmode flag) captured inside a closure's upvalue, reach for this before hand-coding a getgc upvalue walk. It scans every non-executor closure, matches upvalue values or types against your query, and returns clean capped rows you can then trace back to setupvalue, skipping the GC bookkeeping. Use this when the value lives inside a closure; if it's a standalone table with keys/values you can name, use scanX-memory instead. Requires ensure-hydroxide first.",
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
