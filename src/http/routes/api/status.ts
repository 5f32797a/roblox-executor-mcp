import type { IncomingMessage, ServerResponse } from "http";
import { relayClients } from "../../../bridge/handlers/shared/communication.js";
import { getActiveClients } from "../../../bridge/handlers/shared/registry.js";
import { getScriptSourceIndex } from "../../../bridge/handlers/shared/script-source-store.js";
import { loadSemanticSettings, validateSemanticSettings } from "../../../semantic/settings.js";
import { getSemanticIndexStats } from "../../../semantic/vector-index.js";

import { serverStartTime } from "../../../config.js";
import {
  getPlacesRoot,
  isPlaceExportEnabled,
  listCachedPlaces,
} from "../../../bridge/handlers/shared/place-export-store.js";

let cachedPlaceCountMemo: { expiresAt: number; count: number } | null = null;

async function getCachedPlaceCount(): Promise<number> {
  if (cachedPlaceCountMemo && cachedPlaceCountMemo.expiresAt > Date.now()) {
    return cachedPlaceCountMemo.count;
  }
  const count = (await listCachedPlaces()).length;
  cachedPlaceCountMemo = { expiresAt: Date.now() + 5000, count };
  return count;
}

export async function GET(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  const active = getActiveClients();
  const settings = await loadSemanticSettings();
  const canReadSemanticStats = validateSemanticSettings(settings) === null;
  const placeExportEnabled = isPlaceExportEnabled();
  const cachedPlaceCount = placeExportEnabled ? await getCachedPlaceCount() : 0;

  res.writeHead(200, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(
    JSON.stringify({
      startedAt: serverStartTime,

      connected: active.length > 0,
      clientCount: active.length,
      role: "Primary",
      relayClients: relayClients.size,
      placeExportEnabled,
      placeExportDir: getPlacesRoot(),
      cachedPlaceCount,
      clients: active.map((c) => {
        const scriptIndex = getScriptSourceIndex({
          clientId: c.clientId,
          placeId: c.placeId,
          jobId: c.jobId,
        });
        const semanticIndex = canReadSemanticStats
          ? getSemanticIndexStats(scriptIndex, settings)
          : { chunkCount: 0, embeddedChunks: 0 };

        return {
          clientId: c.clientId,
          username: c.username,
          userId: c.userId,
          placeId: c.placeId,
          jobId: c.jobId,
          placeName: c.placeName,
          transport: c.transport,
          scriptSync: {
            hasFinishedMapping: scriptIndex.hasFinishedMapping,
            mappingDisabled: scriptIndex.mappingDisabled,
            syncState: scriptIndex.syncState,
            mappedSources: scriptIndex.mappedSources,
            processedSources: scriptIndex.processedSources,
            skippedSources: scriptIndex.skippedSources,
            sourcesToMap: scriptIndex.sourcesToMap,
            sourceGap: scriptIndex.sourceGap,
            sourceIndexComplete: scriptIndex.sourceIndexComplete,
            ...(scriptIndex.scanErrors !== undefined ? { scanErrors: scriptIndex.scanErrors } : {}),
            ...(scriptIndex.lastError ? { lastError: scriptIndex.lastError } : {}),
          },
          semanticIndex,
        };
      }),
    })
  );
}
