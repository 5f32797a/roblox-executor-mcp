import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sendAndWait } from "../../factory.js";
import { recent } from "../../../bridge/event-bus.js";

export default function register(server: McpServer): void {
  server.registerTool(
    "subscribe-remote",
    {
      title: "Stream remote spy events from the active client",
      description:
        "Use this to DISCOVER which remote an in-game action fires (enable it, do the action like buying an item or clicking a part, then read the backlog) or to watch remotes live as you interact, instead of hand-writing a __namecall / FireServer hook in get-data-by-code. It turns on remote-spy event streaming and returns recent events from the in-memory ring immediately so you can read what already fired without waiting, and supports direction and name filters. Call ensure-remote-spy first to load the spy. A live SSE feed is also at /api/events?kind=remote-call.",
      inputSchema: z.object({
        enable: z
          .boolean()
          .describe("Turn streaming on (default true). Pass false to stop pushing.")
          .optional()
          .default(true),
        nameFilter: z
          .string()
          .describe("Only stream remotes whose name contains this (case-insensitive).")
          .optional(),
        direction: z
          .enum(["Incoming", "Outgoing", "Both"])
          .optional()
          .default("Both"),
        backlog: z
          .number()
          .describe("How many recent events to include in the response (default 20, max 200).")
          .optional()
          .default(20),
      }),
    },
    async ({ enable, nameFilter, direction, backlog }) => {
      const cap = Math.min(Math.max(0, backlog ?? 20), 200);
      const events = recent(cap, (e) => e.kind === "remote-call");
      const toggle = await sendAndWait({
        type: "subscribe-remote",
        data: {
          enable: enable !== false,
          nameFilter: nameFilter ?? "",
          direction: direction ?? "Both",
        },
        failureMessage: (r) =>
          "Failed to toggle subscribe-remote. Response: " + JSON.stringify(r),
      });
      const header = (toggle.content[0]?.text as string) ?? "";
      const body =
        events.length === 0
          ? "no remote events captured yet"
          : events.map((e) => JSON.stringify(e)).join("\n");
      return {
        content: [{ type: "text", text: header + "\n---\n" + body }],
      };
    }
  );
}
