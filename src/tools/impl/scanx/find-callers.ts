import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-callers",
        {
            title: "Find scripts that reference a remote name",
            description:
                "Return every decompiled script that mentions a remote name, with hit counts. Cross-references the script index (decompiles the client first if needed, so it's heavy on a cold index). Use to find who fires a given remote. Requires ensure-scanX first.",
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
