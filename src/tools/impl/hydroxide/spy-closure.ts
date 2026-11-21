import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-spy-closure",
        {
            title: "Hook + log arbitrary closure calls",
            description:
                "When you need to see what a specific Lua function is actually being called with at runtime (a local damage validator, a sanity check, a non-remote AC routine a remote spy won't catch), use this to hook it and capture live call args instead of writing and managing your own hookfunction plumbing. You pass a getter expression that resolves to the function and it logs each call with stringified arguments. Actions: start (needs getter expression returning a function), stop (needs id), list, logs (needs id). Holds at most 50 entries per spy. Requires ensure-hydroxide first.",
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
        async ({ action, getter, id }) => {
            // NOTE: the param is sent as spyId, not id. the transport spreads data over
            // { id: requestId, ...data } to set the correlation id, so a key literally named
            // "id" here clobbers it (to undefined when omitted) and the response comes back
            // uncorrelated -> server drops it -> 15s timeout. keep this named spyId.
            const data: Record<string, unknown> = { action };
            if (getter !== undefined) data.getter = getter;
            if (id !== undefined) data.spyId = id;
            return sendAndWait({
                type: "hydroxide-spy-closure",
                data,
                failureMessage: (r) =>
                    "Failed to spy closure. Response: " + JSON.stringify(r),
            });
        }
    );
}
