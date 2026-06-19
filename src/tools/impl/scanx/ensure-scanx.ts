import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "ensure-scanX",
        {
            title: "Ensure scanX is loaded",
            description:
                "Load scanX inside the active client headless (no window drawn). Adds getgenv().scanX and exposes memory/remote/script search + remote caller cross-ref. Required before any scanX-* tool. Default URL pulls the gitlab main branch.",
            inputSchema: z.object({
                url: z
                    .string()
                    .describe("Override the bundle URL. Defaults to the gitlab main branch.")
                    .optional(),
            }),
        },
        async ({ url }) =>
            sendAndWait({
                type: "ensure-scanX",
                data: { url },
                failureMessage: (r) => "Failed to ensure scanX. Response: " + JSON.stringify(r),
            })
    );
}
