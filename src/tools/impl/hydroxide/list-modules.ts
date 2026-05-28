import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-list-modules",
        {
            title: "List loaded ModuleScripts",
            description:
                "Returns every require'd ModuleScript in the client via getloadedmodules(). Filter by path substring. Cheaper read-only alternative to walking game:GetDescendants. Requires ensure-hydroxide first.",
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
