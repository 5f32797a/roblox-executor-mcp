import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  readCachedGameInfo,
  readCachedManifest,
  resolveCachedPlaceDir,
} from "../../../bridge/handlers/shared/place-export-store.js";
import { sendAndWait, toolTextResponse } from "../../factory.js";
import { maxOutputCharsSchema } from "../../schemas.js";
import { resolveOfflinePlaceId } from "./script-sources.js";

export default function register(server: McpServer): void {
  server.registerTool(
    "get-game-info",
    {
      title: "Get information about the current Roblox game",
      description:
        "Get current Roblox place/universe metadata and executor capability availability, or read cached game-info.json/manifest.json offline when placeId is specified or pinned.",
      inputSchema: z.object({
        includeDescription: z
          .boolean()
          .describe("When true, include the (potentially long) place description text. Off by default to keep output small.")
          .optional()
          .default(false),
        placeId: z
          .number()
          .int()
          .positive()
          .describe("Optional cached placeId to read offline from persistent places/ export.")
          .optional(),
        maxOutputChars: maxOutputCharsSchema,
      }),
    },
    async ({ includeDescription, placeId, maxOutputChars }) => {
      const offlinePlaceId = await resolveOfflinePlaceId(placeId);
      if (offlinePlaceId !== null) {
        const placeDir = await resolveCachedPlaceDir(offlinePlaceId);
        const manifest = await readCachedManifest(offlinePlaceId);
        if (!placeDir || !manifest) {
          return toolTextResponse(
            `Cached place not found: place:${offlinePlaceId}. Use list-clients to see available cached places.`,
            {},
            true
          );
        }
        const gameInfo = (await readCachedGameInfo(offlinePlaceId)) ?? {};
        return toolTextResponse(
          `[CACHED place:${offlinePlaceId}]\n` +
            JSON.stringify(
              {
                placeDir,
                gameInfo,
                manifestSummary: {
                  gameId: manifest.gameId,
                  gameName: manifest.gameName,
                  placeId: manifest.placeId,
                  placeName: manifest.placeName,
                  placeVersion: manifest.placeVersion,
                  lastUpdatedAt: manifest.lastUpdatedAt,
                  syncState: manifest.syncState,
                  sourceIndexComplete: manifest.sourceIndexComplete,
                  scriptCount: Object.keys(manifest.scripts || {}).length,
                  mappedSources: manifest.mappedSources,
                  sourcesToMap: manifest.sourcesToMap,
                  skippedSources: manifest.skippedSources,
                  sourceGap: manifest.sourceGap,
                },
              },
              null,
              2
            ),
          { maxOutputChars }
        );
      }

      return sendAndWait({
        type: "get-game-info",
        data: { includeDescription },
        maxOutputChars,
        stampClient: true,
        failureMessage: () => "Failed to get game info.",
      });
    }
  );
}
