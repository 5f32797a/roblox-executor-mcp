import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import crypto from "crypto";
import { WebSocket } from "ws";
import { z } from "zod";
import {
  getInstanceRole,
  getRelaySocket,
  GetResponseOfIdFromClient,
} from "../../../bridge/handlers/shared/communication.js";
import {
  parsePinnedPlaceId,
  resolveTargetClient,
  setActiveClientId,
} from "../../../bridge/handlers/shared/registry.js";
import { listCachedPlaces } from "../../../bridge/handlers/shared/place-export-store.js";
import { toolTextResponse } from "../../factory.js";
import { NO_CLIENT_ERROR } from "../../errors.js";

export default function register(server: McpServer): void {
  server.registerTool(
    "set-active-client",
    {
      title: "Set active Roblox client",
      description:
        "Route future Roblox tool calls to a connected live clientId or an offline cached place (place:<placeId>). Use list-clients first to see available targets.",
      inputSchema: z.object({
        clientId: z
          .string()
          .describe(
            "The live client ID or cached place target (place:<placeId>) to set as active. Use list-clients first."
          ),
      }),
    },
    async ({ clientId }) => {
      const normalizedClientId = clientId.trim();
      const pinnedPlaceId = parsePinnedPlaceId(normalizedClientId);
      if (pinnedPlaceId !== null) {
        const cached = (await listCachedPlaces()).find((p) => p.placeId === pinnedPlaceId);
        if (!cached) {
          return toolTextResponse(
            `Cached place not found: place:${pinnedPlaceId}. Use list-clients to see available cached places.`,
            {},
            true
          );
        }
        const pinnedId = `place:${pinnedPlaceId}`;
        setActiveClientId(pinnedId);
        return toolTextResponse(
          `Active target pinned to offline cached place ${pinnedId} ` +
            `(${cached.placeName}, ${cached.scriptCount} scripts at ${cached.placeDir}). ` +
            "Inspection tools will read from cache; live execution tools still require a live Roblox client."
        );
      }

      if (getInstanceRole() === "secondary") {
        const id = crypto.randomUUID();
        const socket = getRelaySocket();
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(
            JSON.stringify({
              id,
              type: "set-active-client",
              targetClientId: normalizedClientId,
            })
          );
          const response = await GetResponseOfIdFromClient(id);
          if (response?.error || !response?.output) {
            return toolTextResponse(response?.error ?? "Failed to set active client.", {}, true);
          }
          const selectedClientId =
            typeof response.clientId === "string" ? response.clientId : normalizedClientId;
          setActiveClientId(selectedClientId, { remote: true });
          return toolTextResponse(response.output);
        }
        return NO_CLIENT_ERROR;
      }

      const target = resolveTargetClient(normalizedClientId);
      if (!target) {
        return toolTextResponse(
          `Invalid or inactive client ID: ${normalizedClientId}. Use list-clients to get active client IDs.`,
          {},
          true
        );
      }

      setActiveClientId(target.clientId);
      return {
        content: [
          {
            type: "text" as const,
            text:
              `Active client set to ${target.clientId} ` +
              `(${target.username} @ ${target.placeName}, ${target.transport}).`,
          },
        ],
      };
    }
  );
}
