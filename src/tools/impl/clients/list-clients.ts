import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import crypto from "crypto";
import { WebSocket } from "ws";
import {
  getInstanceRole,
  getRelaySocket,
  GetResponseOfIdFromClient,
} from "../../../bridge/handlers/shared/communication.js";
import {
  getActiveClientId,
  getActiveClients,
} from "../../../bridge/handlers/shared/registry.js";
import { listCachedPlaces } from "../../../bridge/handlers/shared/place-export-store.js";
import { toolTextResponse } from "../../factory.js";
import { NO_CLIENT_ERROR } from "../../errors.js";

function formatCachedPlacesSection(
  places: Awaited<ReturnType<typeof listCachedPlaces>>,
  selectedClientId: string | undefined
): string[] {
  if (places.length === 0) return [];
  const lines: string[] = [];
  for (const place of places) {
    const id = `place:${place.placeId}`;
    const marker = selectedClientId === id ? "* " : "  ";
    const pct =
      place.mappedSources > 0
        ? "100%"
        : place.syncState === "complete"
          ? "100%"
          : "0%";
    lines.push(
      `${marker}[CACHED] ${id} | ${place.placeName} (game=${place.gameName || place.gameId} scripts=${place.scriptCount} sync=${place.syncState} ${pct}) | ${place.placeDir}`
    );
  }
  return lines;
}

export default function register(server: McpServer): void {
  server.registerTool(
    "list-clients",
    {
      title: "List connected Roblox clients",
      description:
        "List connected live Roblox game clients and offline cached places (place:<placeId>). Use before set-active-client when multiple clients or cached places exist.",
    },
    async () => {
      const selectedClientId = getActiveClientId();
      const cachedPlaces = await listCachedPlaces();
      const cachedLines = formatCachedPlacesSection(cachedPlaces, selectedClientId);

      if (getInstanceRole() === "secondary") {
        const id = crypto.randomUUID();
        const socket = getRelaySocket();
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ id, type: "list-clients" }));
          const response = await GetResponseOfIdFromClient(id);
          if (response?.error || !response?.output) {
            if (cachedLines.length > 0) {
              return toolTextResponse(cachedLines.join("\n"));
            }
            return toolTextResponse(response?.error ?? "Failed to list clients.", {}, true);
          }
          const sections = [response.output, ...cachedLines];
          return toolTextResponse(sections.join("\n"));
        }
        if (cachedLines.length > 0) {
          return toolTextResponse(["No live Roblox clients are currently connected.", ...cachedLines].join("\n"));
        }
        return NO_CLIENT_ERROR;
      }

      const active = getActiveClients();
      const liveLines = active.map((c) => {
        const marker = c.clientId === selectedClientId ? "* " : "  ";
        return (
          `${marker}[LIVE] ${c.clientId} | ${c.username ?? "?"} @ ${c.placeName ?? c.placeId} ` +
          `(place=${c.placeId} job=${c.jobId} ${c.transport})`
        );
      });

      if (liveLines.length === 0 && cachedLines.length === 0) {
        return {
          content: [{ type: "text" as const, text: "No Roblox clients are currently connected." }],
        };
      }

      const allLines =
        liveLines.length === 0
          ? ["No live Roblox clients are currently connected.", ...cachedLines]
          : [...liveLines, ...cachedLines];

      return {
        content: [{ type: "text" as const, text: allLines.join("\n") }],
      };
    }
  );
}
