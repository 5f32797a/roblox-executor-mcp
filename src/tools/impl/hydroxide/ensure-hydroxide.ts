import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "ensure-hydroxide",
        {
            title: "Ensure Hydroxide is loaded",
            description:
                "Call this first when you plan to inspect closure internals (upvalues, constants, or live call args) to crack an anti-cheat or find hardcoded values, then use the hydroxide-* tools. It loads the MC-Hydroxide (Upbolt fork) bundle into the client and exposes getgenv().oh plus the upvalue/constant/closure scanners, so you do not hand-roll a getgc walk. Default URL pulls the gitlab CI release bundle.",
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
