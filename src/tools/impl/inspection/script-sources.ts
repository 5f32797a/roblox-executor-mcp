import {
  getActiveClientId,
  parsePinnedPlaceId,
  resolveTargetClient,
} from "../../../bridge/handlers/shared/registry.js";
import {
  readCachedManifest,
  readCachedScriptSource,
  resolveCachedPlaceDir,
} from "../../../bridge/handlers/shared/place-export-store.js";
import {
  getScriptSourceIndex,
  type ScriptSourceIndex,
  type StoredScriptSource,
} from "../../../bridge/handlers/shared/script-source-store.js";
import { toolTextResponse, type ToolTextResponse } from "../../factory.js";
import { SendArbitraryDataToClient } from "../../../bridge/handlers/shared/communication.js";
import { INVALID_CLIENT_ERROR, NO_CLIENT_ERROR } from "../../errors.js";

export type ScriptSearchDocument = StoredScriptSource;
export type ScriptSearchIndex = ScriptSourceIndex;

export type ScriptSearchIndexResult =
  | { ok: true; index: ScriptSearchIndex }
  | { ok: false; response: ToolTextResponse };

const MAPPING_STARTED_MESSAGE =
  "Script indexing was off for this Roblox client, so it has started now in the background " +
  "(lightweight: a few decompile workers, paused during decompiler cooldowns). " +
  "Run this search again in a minute; results grow as scripts are indexed.";

const MAPPING_OFF_MESSAGE =
  "Script indexing is off for this Roblox client. Run script-grep or semantic-search-scripts to start it, " +
  "or set EnableScriptMapping = true in the loader settings.";

/**
 * Script mapping is off at connect. Search tools call this before searching: when the
 * client has not indexed anything yet it is asked to start, and a message is returned
 * for the caller to show instead of an empty result. Returns null when the search can run.
 */
export function startScriptMappingIfNeeded(
  clientId: string,
  index: Pick<ScriptSourceIndex, "mappingDisabled" | "scripts" | "sourcesToMap"> & {
    hasFinishedMapping?: boolean;
  },
  start = true
): string | null {
  const notStarted =
    index.mappingDisabled ||
    (!index.hasFinishedMapping && index.scripts.length === 0 && index.sourcesToMap === 0);
  if (!notStarted) return null;
  if (start) {
    const requestId = SendArbitraryDataToClient("start-script-mapping", {}, undefined, clientId);
    if (requestId && requestId !== "INVALID_CLIENT") return MAPPING_STARTED_MESSAGE;
  }
  return index.mappingDisabled && index.scripts.length === 0 ? MAPPING_OFF_MESSAGE : null;
}

export function fetchScriptSearchIndex(
  options: { allowIncomplete?: boolean; startMapping?: boolean } = {}
): ScriptSearchIndexResult {
  const selectedClientId = getActiveClientId();
  const target = resolveTargetClient(selectedClientId);

  if (!target) {
    return {
      ok: false,
      response: selectedClientId ? INVALID_CLIENT_ERROR : NO_CLIENT_ERROR,
    };
  }

  const index = getScriptSourceIndex({
    clientId: target.clientId,
    placeId: target.placeId,
    jobId: target.jobId,
  });

  const mappingMessage = startScriptMappingIfNeeded(target.clientId, index, options.startMapping === true);
  if (mappingMessage) {
    return { ok: false, response: toolTextResponse(mappingMessage, {}, true) };
  }

  if (!options.allowIncomplete && !index.hasFinishedMapping) {
    return {
      ok: false,
      response: toolTextResponse(
        "The MCP server is still receiving script sources from the Roblox client " +
          `(${index.processedSources}/${index.sourcesToMap} processed, ${index.mappedSources} uploaded). Please try again later.`,
        {},
        true
      ),
    };
  }

  if (index.scripts.length === 0) {
    if (index.hasFinishedMapping && index.sourcesToMap === 0) {
      return {
        ok: false,
        response: toolTextResponse(
          "Script indexing finished, but no client scripts were discovered (0/0).",
          {},
          true
        ),
      };
    }
    if (index.hasFinishedMapping && index.sourcesToMap > 0) {
      return {
        ok: false,
        response: toolTextResponse(
          `Script indexing finished, but 0 of ${index.sourcesToMap} scripts were uploaded ` +
            `(${index.processedSources} processed, ${index.skippedSources} skipped). All decompilations may have failed.`,
          {},
          true
        ),
      };
    }
    return {
      ok: false,
      response: toolTextResponse(
        `No script sources have been received from the Roblox client yet (${index.processedSources}/${index.sourcesToMap} processed). Indexing is running; try again shortly.`,
        {},
        true
      ),
    };
  }

  return { ok: true, index };
}

export async function resolveOfflinePlaceId(explicitPlaceId?: number): Promise<number | null> {
  if (explicitPlaceId !== undefined) {
    return Number.isSafeInteger(explicitPlaceId) && explicitPlaceId > 0 ? explicitPlaceId : null;
  }
  const activeId = getActiveClientId();
  const pinned = parsePinnedPlaceId(activeId);
  if (pinned !== null) return pinned;
  if (resolveTargetClient(activeId)) return null;
  return null;
}

export async function fetchCachedScriptSearchIndex(
  placeId: number
): Promise<ScriptSearchIndexResult> {
  const placeDir = await resolveCachedPlaceDir(placeId);
  const manifest = await readCachedManifest(placeId);
  if (!placeDir || !manifest) {
    return {
      ok: false,
      response: toolTextResponse(
        `Cached place not found: place:${placeId}. Use list-clients to see available cached places.`,
        {},
        true
      ),
    };
  }

  const scripts: StoredScriptSource[] = [];
  for (const [key, entry] of Object.entries(manifest.scripts || {})) {
    const loaded = await readCachedScriptSource(placeId, key);
    if (!loaded) continue;
    scripts.push({
      debugId: loaded.entry.debugId || key,
      path: loaded.entry.path,
      source: loaded.source,
      sourceHash: loaded.entry.sourceHash,
      updatedAt: loaded.entry.updatedAt,
    });
  }

  if (scripts.length === 0) {
    return {
      ok: false,
      response: toolTextResponse(
        `Cached place place:${placeId} (${manifest.placeName}) contains 0 scripts.`,
        {},
        true
      ),
    };
  }

  return {
    ok: true,
    index: {
      clientId: `place:${placeId}`,
      placeId: manifest.placeId,
      jobId: "cached",
      hasFinishedMapping: manifest.hasFinishedMapping,
      mappingDisabled: manifest.mappingDisabled,
      syncState: manifest.syncState,
      mappedSources: scripts.length,
      processedSources: scripts.length,
      skippedSources: manifest.skippedSources,
      sourcesToMap: manifest.sourcesToMap || scripts.length,
      sourceGap: manifest.sourceGap,
      sourceIndexComplete: manifest.sourceIndexComplete,
      scripts,
    },
  };
}
