import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
    server.registerTool(
        "scanX-remotes",
        {
            title: "Search remotes by name",
            description:
                "When you need to find a remote by name and see how heavily it's used, use this rather than manually enumerating descendants in get-data-by-code. It indexes every RemoteEvent, RemoteFunction, UnreliableRemoteEvent, and Bindable in the client and returns name matches with a callerCount showing how many scripts reference each, so you can spot the real gameplay remote fast. Call ensure-scanX first.",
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
