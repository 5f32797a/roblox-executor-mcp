import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-callers",
        {
            title: "Find scripts that reference a remote name",
            description:
                "When you need to know which scripts fire or reference a specific remote, use this to get every decompiled script that mentions the remote name, with hit counts, instead of grepping by hand. It cross-references the script index for you so you can trace a remote back to its callers in one step (decompiles the client first if needed, so it's heavy on a cold index). Call ensure-scanX first.",
            inputSchema: z.object({
                name: z.string().describe("The remote name to look for in script sources."),
                limit: z.number().describe("Max rows (default 60, cap 250).").min(1).max(250).default(60),
            }),
        },
        async ({ name, limit }) =>
            sendAndWait({
                type: "scanX-callers",
                data: { name, limit },
                failureMessage: (r) => "Failed scanX find-callers. Response: " + JSON.stringify(r),
            })
    );
}
