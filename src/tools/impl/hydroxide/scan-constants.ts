import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "hydroxide-scan-constants",
        {
            title: "Scan closure bytecode constants",
            description:
                "Walk every non-executor closure in getgc() and return constants matching the query substring. Use for finding hardcoded error strings, remote names, kick messages. Requires ensure-hydroxide first.",
            inputSchema: z.object({
                query: z
                    .string()
                    .describe("Substring to match against constant repr.")
                    .default(""),
                limit: z
                    .number()
                    .describe("Max results (default 25, cap 200).")
                    .min(1)
                    .max(200)
                    .default(25),
            }),
        },
        async ({ query, limit }) =>
            sendAndWait({
                type: "hydroxide-scan-constants",
                data: { query, limit },
                failureMessage: (r) =>
                    "Failed to scan constants. Response: " + JSON.stringify(r),
            })
    );
}
