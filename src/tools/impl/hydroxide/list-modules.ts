import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-list-modules",
        {
            title: "List loaded ModuleScripts",
            description:
                "When you need to find which ModuleScripts are actually loaded and running (to locate an AC module, a remote wrapper, or game logic by path), use this instead of writing a game:GetDescendants walk. It enumerates every require'd ModuleScript via getloadedmodules(), filters by path substring, and returns clean serialized rows, read-only and cheaper than a full descendant scan. Requires ensure-hydroxide first.",
            inputSchema: z.object({
                query: z
                    .string()
                    .describe("Substring to match in module's GetFullName().")
                    .default(""),
                limit: z
                    .number()
                    .describe("Max results (default 50, cap 200).")
                    .min(1)
                    .max(200)
                    .default(50),
            }),
        },
        async ({ query, limit }) =>
            sendAndWait({
                type: "hydroxide-list-modules",
                data: { query, limit },
                failureMessage: (r) =>
                    "Failed to list modules. Response: " + JSON.stringify(r),
            })
    );
}
