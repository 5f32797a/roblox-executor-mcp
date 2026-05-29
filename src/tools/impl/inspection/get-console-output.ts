import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";

export default function register(server: McpServer): void {
  server.registerTool(
    "get-console-output",
    {
      title: "Get the roblox developer console output from the Roblox Game Client",
      description:
        "Read Roblox developer console logs with smart filtering. Supports plain substring (filter), Lua pattern (pattern), substring exclusion (exclude), level filter (level=Output/Info/Warning/Error), incremental polling (since=timestamp), and consecutive-repeat collapsing (dedupConsecutive). Default format is JSON lines with relative timestamps so repeated lines collapse to repeated=N.",
      inputSchema: z.object({
        limit: z
          .number()
          .describe("Max log entries returned after filtering (default 25, cap 200).")
          .optional()
          .default(25),
        logsOrder: z
          .enum(["NewestFirst", "OldestFirst"])
          .describe("Ordering of returned logs (default NewestFirst).")
          .optional()
          .default("NewestFirst"),
        filter: z
          .string()
          .describe("Plain substring; only logs whose message contains this are returned. Case-sensitive.")
          .optional(),
        pattern: z
          .string()
          .describe("Lua string pattern; only logs whose message matches are returned. Use for prefix/suffix/character class matching.")
          .optional(),
        exclude: z
          .string()
          .describe("Plain substring; logs containing this are dropped (applied after filter/pattern).")
          .optional(),
        level: z
          .enum(["Output", "Info", "Warning", "Error"])
          .describe("Only return logs of this MessageType.")
          .optional(),
        since: z
          .number()
          .describe("Return only logs with timestamp greater than this (epoch seconds). Use the highest timestamp from a previous response to poll incrementally.")
          .optional(),
        dedupConsecutive: z
          .boolean()
          .describe("Collapse consecutive identical (level+message) entries into a single line with repeated=N. Use to compress spammy logs.")
          .optional()
          .default(false),
        format: z
          .enum(["json", "raw"])
          .describe("Output shape. 'json' (default) returns JSON-lines text optimized for LLM token budget. 'raw' returns a structured object with results array.")
          .optional()
          .default("json"),
      }),
    },
    async ({ limit, logsOrder, filter, pattern, exclude, level, since, dedupConsecutive, format }) =>
      sendAndWait({
        type: "get-console-output",
        data: { limit, logsOrder, filter, pattern, exclude, level, since, dedupConsecutive, format },
        failureMessage: () => "Failed to get console output.",
      })
  );
}
