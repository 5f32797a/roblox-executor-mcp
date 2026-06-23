import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "ensure-scanX",
        {
            title: "Ensure scanX is loaded",
            description:
                "Call this once to set up scanX before using any scanX-memory, scanX-remotes, scanX-scripts, or scanX-callers tool. It loads the scanX toolkit headless (no window) into the active client and exposes getgenv().scanX for raw memory, remote, and script-caller search. Default URL pulls the gitlab main branch.",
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
