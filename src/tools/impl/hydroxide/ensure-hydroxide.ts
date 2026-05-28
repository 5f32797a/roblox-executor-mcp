import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "ensure-hydroxide",
        {
            title: "Ensure Hydroxide is loaded",
            description:
                "Load MC-Hydroxide (Upbolt fork) inside the active client. Adds getgenv().oh and exposes upvalue + constant + closure spy scanners. Required before any hydroxide-* tool. Default URL pulls the gitlab CI release bundle.",
            inputSchema: z.object({
                url: z
                    .string()
                    .describe("Override the bundle URL. Defaults to the gitlab CI release.")
                    .optional(),
            }),
        },
        async ({ url }) =>
            sendAndWait({
                type: "ensure-hydroxide",
                data: { url },
                failureMessage: (r) => "Failed to ensure hydroxide. Response: " + JSON.stringify(r),
            })
    );
}
