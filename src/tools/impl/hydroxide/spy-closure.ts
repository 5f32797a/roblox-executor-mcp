import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-spy-closure",
        {
            title: "Hook + log arbitrary closure calls",
            description:
                "Hook any Lua function and log every call with stringified arguments. Actions: start (needs getter expression returning a function), stop (needs id), list, logs (needs id). Holds at most 50 entries per spy. Useful for non-remote AC checks like local damage validators.",
            inputSchema: z.object({
                action: z
                    .enum(["start", "stop", "list", "logs"])
                    .describe("start hooks a closure, stop unhooks, list dumps active spies, logs returns captured calls."),
                getter: z
                    .string()
                    .describe(
                        "Luau expression that evaluates to the target function. Example: 'require(game.ReplicatedStorage.Combat).Validate' or 'game:GetService(\"Players\").LocalPlayer.Character.Humanoid.TakeDamage'. Required for action=start."
                    )
                    .optional(),
                id: z
                    .string()
                    .describe("Spy id returned by start. Required for stop and logs.")
                    .optional(),
            }),
        },
        async ({ action, getter, id }) =>
            sendAndWait({
                type: "hydroxide-spy-closure",
                data: { action, getter, id },
                failureMessage: (r) =>
                    "Failed to spy closure. Response: " + JSON.stringify(r),
            })
    );
}
