import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-remotes",
        {
            title: "Search remotes by name",
            description:
                "Index every RemoteEvent/RemoteFunction/UnreliableRemoteEvent/Bindable in the client then return matches by name, with how many scripts reference each (callerCount). Requires ensure-scanX first.",
            inputSchema: z.object({
                query: z
                    .string()
                    .describe("Remote name substring (space-separated terms AND matched). Empty returns first rows.")
                    .default(""),
                regex: z.boolean().describe("Treat query as a Lua pattern.").default(false),
                limit: z.number().describe("Max rows (default 50, cap 250).").min(1).max(250).default(50),
            }),
        },
        async ({ query, regex, limit }) =>
            sendAndWait({
                type: "scanX-remotes",
                data: { query, regex, limit },
                failureMessage: (r) => "Failed scanX remote search. Response: " + JSON.stringify(r),
            })
    );
}
