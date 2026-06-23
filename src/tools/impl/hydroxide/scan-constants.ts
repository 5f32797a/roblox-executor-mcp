import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-scan-constants",
        {
            title: "Scan closure bytecode constants",
            description:
                "When you are hunting a hardcoded string baked into game code (an error/kick message, a remote name, a magic password) and only know roughly what it says, use this rather than writing your own getgc constant loop. It walks every non-executor closure, matches constant reprs against your query substring, and returns capped serialized hits, handling the GC traversal and your-own-closure filtering for you. Requires ensure-hydroxide first.",
            inputSchema: z.object({
                query: z
                    .string()
                    .describe("Substring to match against constant repr.")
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
                type: "hydroxide-scan-constants",
                data: { query, limit },
                failureMessage: (r) =>
                    "Failed to scan constants. Response: " + JSON.stringify(r),
            })
    );
}
