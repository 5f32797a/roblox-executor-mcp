import crypto from "crypto";
import { clearSemanticIndexForClient } from "../../../semantic/vector-index.js";
import {
  queueScriptExport,
  queueScriptUpdateExport,
} from "./place-export-store.js";

export interface StoredScriptSource {
  debugId: string;
  path: string;
  source: string;
  scriptHash?: string;
  sourceHash: string;
  updatedAt: number;
}

export type ScriptSyncState =
  | "disabled"
  | "syncing"
  | "empty"
  | "complete"
  | "incomplete"
  | "error";

export type ScriptSourceRejectionReason =
  | "invalid_revision"
  | "missing_revision"
  | "stale_session_timestamp"
  | "session_mismatch"
  | "stale_revision";

export interface ScriptSourceIndex {
  clientId: string;
  placeId: number;
  jobId: string;
  hasFinishedMapping: boolean;
  /** The client reported that script mapping is off (it starts on demand). */
  mappingDisabled: boolean;
  syncState: ScriptSyncState;
  mappedSources: number;
  processedSources: number;
  skippedSources: number;
  sourcesToMap: number;
  sourceGap: number;
  sourceIndexComplete: boolean;
  scanErrors?: number;
  lastError?: string;
  scripts: StoredScriptSource[];
}

export type ScriptSourceIndexSummary = Omit<ScriptSourceIndex, "scripts">;

export interface ScriptSourceUpsertResult extends ScriptSourceIndexSummary {
  acceptedMappingRevision?: number;
  rejected: boolean;
  rejectionReason?: ScriptSourceRejectionReason;
  droppedScripts: number;
}

export interface ScriptSourceStoreIdentity {
  clientId: string;
  placeId: number;
  jobId: string;
  gameId?: number;
  gameName?: string;
  placeName?: string;
  placeVersion?: number;
}

interface ClientScriptSourceStore {
  placeId: number;
  jobId: string;
  hasFinishedMapping: boolean;
  mappingDisabled: boolean;
  reportedMappingState?: ScriptSyncState;
  scanErrors: number;
  lastError?: string;
  processedSources: number;
  skippedSources: number;
  sourcesToMap: number;
  mappingSessionId?: string;
  mappingSessionStartedAt?: number;
  mappingRevision: number;
  activeScripts: Map<string, StoredScriptSource>;
  activeRevisionByScriptId: Map<string, number>;
  scripts: Map<string, StoredScriptSource>;
  scriptsByHash: Map<string, StoredScriptSource>;
}

export interface UpsertScriptSourcesInput {
  hasFinishedMapping?: boolean;
  mappingDisabled?: boolean;
  mappingState?: unknown;
  scanErrors?: unknown;
  lastError?: unknown;
  gameId?: unknown;
  gameName?: unknown;
  placeName?: unknown;
  placeVersion?: unknown;
  jobId?: unknown;
  sourcesToMap?: number;
  processedSources?: number;
  skippedSources?: number;
  mappingSessionId?: unknown;
  mappingSessionStartedAt?: unknown;
  mappingRevision?: unknown;
  beginMappingSession?: unknown;
  removedScriptIds?: unknown[];
  scripts?: {
    debugId?: unknown;
    path?: unknown;
    source?: unknown;
    scriptHash?: unknown;
  }[];
}

export interface CachedScriptSourceByHash {
  scriptHash: string;
  debugId: string;
  path: string;
  source: string;
  sourceHash: string;
  updatedAt: number;
}

const storesByClientId: Map<string, ClientScriptSourceStore> = new Map();

function hashSource(source: string): string {
  return crypto.createHash("sha256").update(source).digest("hex");
}

function normalizeScriptHash(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return undefined;
  return trimmed;
}

const VALID_SYNC_STATES = new Set<ScriptSyncState>([
  "disabled",
  "syncing",
  "empty",
  "complete",
  "incomplete",
  "error",
]);

function normalizeMappingState(value: unknown): ScriptSyncState | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim() as ScriptSyncState;
  return VALID_SYNC_STATES.has(trimmed) ? trimmed : undefined;
}

function getOrCreateStore(identity: ScriptSourceStoreIdentity): ClientScriptSourceStore {
  let store = storesByClientId.get(identity.clientId);
  if (!store || store.placeId !== identity.placeId || store.jobId !== identity.jobId) {
    if (store) clearSemanticIndexForClient(identity.clientId);
    store = {
      placeId: identity.placeId,
      jobId: identity.jobId,
      hasFinishedMapping: false,
      mappingDisabled: false,
      scanErrors: 0,
      processedSources: 0,
      skippedSources: 0,
      sourcesToMap: 0,
      mappingRevision: -1,
      activeScripts: new Map(),
      activeRevisionByScriptId: new Map(),
      scripts: new Map(),
      scriptsByHash: new Map(),
    };
    storesByClientId.set(identity.clientId, store);
  }
  return store;
}

function getExistingStoreForIdentity(
  identity: ScriptSourceStoreIdentity
): ClientScriptSourceStore | undefined {
  const store = storesByClientId.get(identity.clientId);
  if (!store) return undefined;
  if (store.placeId !== identity.placeId || store.jobId !== identity.jobId) {
    storesByClientId.delete(identity.clientId);
    clearSemanticIndexForClient(identity.clientId);
    return undefined;
  }
  return store;
}

function updateScriptHashIndex(
  store: ClientScriptSourceStore,
  script: StoredScriptSource
): void {
  if (!script.scriptHash) return;
  const indexed = store.scriptsByHash.get(script.scriptHash);
  if (!indexed || indexed.debugId === script.debugId || script.updatedAt >= indexed.updatedAt) {
    store.scriptsByHash.set(script.scriptHash, script);
  }
}

function canActivateScriptSource(
  store: ClientScriptSourceStore,
  input: UpsertScriptSourcesInput,
  inputRevision: number | undefined,
  debugId: string
): boolean {
  if (!store.mappingSessionId) return true;
  if (input.mappingSessionId !== store.mappingSessionId || inputRevision === undefined) return false;
  return inputRevision > (store.activeRevisionByScriptId.get(debugId) ?? -1);
}

function computeSyncState(
  store: ClientScriptSourceStore,
  mappedSources: number,
  processedSources: number,
  sourceGap: number
): ScriptSyncState {
  if (store.mappingDisabled) return "disabled";
  if (store.reportedMappingState === "error") return "error";
  if (!store.hasFinishedMapping) return "syncing";
  if (mappedSources === 0 && store.sourcesToMap === 0 && store.skippedSources === 0) {
    return "empty";
  }
  if (processedSources >= store.sourcesToMap && sourceGap === 0) return "complete";
  return "incomplete";
}

function getScriptSourceIndexSummary(
  identity: ScriptSourceStoreIdentity,
  store: ClientScriptSourceStore
): ScriptSourceIndexSummary {
  const mappedSources = store.mappingSessionId
    ? store.activeScripts.size
    : store.scripts.size;
  const processedSources = Math.max(store.processedSources, mappedSources);
  const sourceGap = Math.max(store.skippedSources, store.sourcesToMap - mappedSources, 0);
  const syncState = computeSyncState(store, mappedSources, processedSources, sourceGap);
  return {
    clientId: identity.clientId,
    placeId: store.placeId,
    jobId: store.jobId,
    hasFinishedMapping: store.hasFinishedMapping,
    mappingDisabled: store.mappingDisabled,
    syncState,
    mappedSources,
    processedSources,
    skippedSources: store.skippedSources,
    sourcesToMap: store.sourcesToMap,
    sourceGap,
    sourceIndexComplete:
      !store.mappingDisabled &&
      store.hasFinishedMapping &&
      processedSources >= store.sourcesToMap &&
      sourceGap === 0,
    ...(store.scanErrors > 0 ? { scanErrors: store.scanErrors } : {}),
    ...(store.lastError ? { lastError: store.lastError } : {}),
  };
}

interface MappingRevisionDecision {
  acceptsStatus: boolean;
  acceptedMappingRevision?: number;
  rejectionReason?: ScriptSourceRejectionReason;
}

function applyMappingRevision(
  store: ClientScriptSourceStore,
  input: UpsertScriptSourcesInput
): MappingRevisionDecision {
  const usesRevisionProtocol =
    input.mappingSessionId !== undefined || input.mappingRevision !== undefined;
  if (!usesRevisionProtocol) {
    if (store.mappingSessionId) {
      return {
        acceptsStatus: false,
        acceptedMappingRevision: store.mappingRevision,
        rejectionReason: "missing_revision",
      };
    }
    return { acceptsStatus: true };
  }

  const sessionId =
    typeof input.mappingSessionId === "string" && input.mappingSessionId.length <= 160
      ? input.mappingSessionId
      : undefined;
  const revision =
    typeof input.mappingRevision === "number" && Number.isSafeInteger(input.mappingRevision)
      ? input.mappingRevision
      : undefined;
  const sessionStartedAt =
    typeof input.mappingSessionStartedAt === "number" &&
    Number.isSafeInteger(input.mappingSessionStartedAt) &&
    input.mappingSessionStartedAt >= 0
      ? input.mappingSessionStartedAt
      : undefined;

  if (!sessionId || revision === undefined || revision < 0) {
    return {
      acceptsStatus: false,
      acceptedMappingRevision: store.mappingRevision,
      rejectionReason: "invalid_revision",
    };
  }

  if (input.beginMappingSession === true && store.mappingSessionId !== sessionId) {
    if (
      sessionStartedAt === undefined ||
      (store.mappingSessionStartedAt !== undefined &&
        sessionStartedAt <= store.mappingSessionStartedAt)
    ) {
      return {
        acceptsStatus: false,
        acceptedMappingRevision: store.mappingRevision,
        rejectionReason: "stale_session_timestamp",
      };
    }
    store.mappingSessionId = sessionId;
    store.mappingSessionStartedAt = sessionStartedAt;
    store.mappingRevision = -1;
    store.activeScripts.clear();
    store.activeRevisionByScriptId.clear();
    store.hasFinishedMapping = false;
    store.reportedMappingState = undefined;
    store.scanErrors = 0;
    store.lastError = undefined;
    store.processedSources = 0;
    store.skippedSources = 0;
    store.sourcesToMap = 0;
  }

  if (store.mappingSessionId !== sessionId) {
    return {
      acceptsStatus: false,
      acceptedMappingRevision: store.mappingRevision,
      rejectionReason: "session_mismatch",
    };
  }

  if (revision <= store.mappingRevision) {
    return {
      acceptsStatus: false,
      acceptedMappingRevision: store.mappingRevision,
      rejectionReason: "stale_revision",
    };
  }

  store.mappingSessionId = sessionId;
  store.mappingRevision = revision;
  return { acceptsStatus: true, acceptedMappingRevision: revision };
}

export function upsertScriptSources(
  identity: ScriptSourceStoreIdentity,
  input: UpsertScriptSourcesInput
): ScriptSourceUpsertResult {
  const store = getOrCreateStore(identity);
  const revision = applyMappingRevision(store, input);
  const inputRevision =
    typeof input.mappingRevision === "number" && Number.isSafeInteger(input.mappingRevision)
      ? input.mappingRevision
      : undefined;

  if (revision.acceptsStatus && typeof input.hasFinishedMapping === "boolean") {
    store.hasFinishedMapping = input.hasFinishedMapping;
  }
  if (revision.acceptsStatus && typeof input.mappingDisabled === "boolean") {
    store.mappingDisabled = input.mappingDisabled;
  }
  if (revision.acceptsStatus && input.mappingState !== undefined) {
    store.reportedMappingState = normalizeMappingState(input.mappingState);
  }
  if (revision.acceptsStatus && typeof input.scanErrors === "number" && Number.isFinite(input.scanErrors)) {
    store.scanErrors = Math.max(0, Math.floor(input.scanErrors));
  }
  if (revision.acceptsStatus && input.lastError !== undefined) {
    if (typeof input.lastError === "string" && input.lastError.trim()) {
      store.lastError = input.lastError.trim().slice(0, 500);
    } else if (input.lastError === null || input.lastError === "") {
      store.lastError = undefined;
    }
  }

  if (revision.acceptsStatus && typeof input.sourcesToMap === "number" && Number.isFinite(input.sourcesToMap)) {
    store.sourcesToMap = Math.max(0, Math.floor(input.sourcesToMap));
  }

  if (revision.acceptsStatus && typeof input.processedSources === "number" && Number.isFinite(input.processedSources)) {
    store.processedSources = Math.max(0, Math.floor(input.processedSources));
  }

  if (revision.acceptsStatus && typeof input.skippedSources === "number" && Number.isFinite(input.skippedSources)) {
    store.skippedSources = Math.max(0, Math.floor(input.skippedSources));
  }

  let droppedScripts = 0;
  const acceptedForExport: StoredScriptSource[] = [];
  for (const script of input.scripts ?? []) {
    if (
      store.mappingSessionId &&
      typeof input.mappingSessionId === "string" &&
      input.mappingSessionId !== store.mappingSessionId
    ) {
      droppedScripts += 1;
      continue;
    }
    if (
      !script ||
      typeof script.debugId !== "string" ||
      script.debugId.length === 0 ||
      typeof script.path !== "string" ||
      typeof script.source !== "string"
    ) {
      droppedScripts += 1;
      continue;
    }

    const existing = store.scripts.get(script.debugId);
    const sourceHash = hashSource(script.source);
    const scriptHash = normalizeScriptHash(script.scriptHash);

    if (existing && existing.sourceHash === sourceHash) {
      const updated = {
        ...existing,
        path: script.path,
        scriptHash: scriptHash ?? existing.scriptHash,
      };
      store.scripts.set(script.debugId, updated);
      updateScriptHashIndex(store, updated);
      if (canActivateScriptSource(store, input, inputRevision, script.debugId)) {
        store.activeScripts.set(script.debugId, updated);
        if (inputRevision !== undefined) {
          store.activeRevisionByScriptId.set(script.debugId, inputRevision);
        }
        acceptedForExport.push(updated);
      }
      continue;
    }

    const updated: StoredScriptSource = {
      debugId: script.debugId,
      path: script.path,
      source: script.source,
      scriptHash,
      sourceHash,
      updatedAt: Date.now(),
    };
    store.scripts.set(script.debugId, updated);
    updateScriptHashIndex(store, updated);
    if (canActivateScriptSource(store, input, inputRevision, script.debugId)) {
      store.activeScripts.set(script.debugId, updated);
      if (inputRevision !== undefined) {
        store.activeRevisionByScriptId.set(script.debugId, inputRevision);
      }
      acceptedForExport.push(updated);
    }
  }

  if (droppedScripts > 0) {
    console.error(
      `[ScriptSourceStore] Dropped ${droppedScripts} invalid or session-mismatched script item(s) for client ${identity.clientId}`
    );
  }

  // Tombstones are status-bearing operations and must obey revision ordering.
  // Source payloads may safely heal from stale same-session requests, but a
  // stale removal must never delete a script that a newer revision re-added.
  if (revision.acceptsStatus && Array.isArray(input.removedScriptIds)) {
    for (const debugId of input.removedScriptIds) {
      if (typeof debugId !== "string" || debugId.length === 0 || debugId.length > 512) continue;
      store.activeScripts.delete(debugId);
      if (inputRevision !== undefined) store.activeRevisionByScriptId.set(debugId, inputRevision);
    }
  }

  const summary = getScriptSourceIndexSummary(identity, store);
  if (revision.acceptsStatus || acceptedForExport.length > 0) {
    const parsePositive = (val: unknown): number | undefined => {
      if (typeof val === "number" && Number.isSafeInteger(val) && val > 0) return val;
      if (typeof val === "string" && /^\d+$/.test(val.trim())) {
        const parsed = Number(val.trim());
        if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
      }
      return undefined;
    };
    const parseText = (val: unknown): string | undefined =>
      typeof val === "string" && val.trim() ? val.trim() : undefined;

    queueScriptExport(
      {
        placeId: identity.placeId,
        gameId: parsePositive(input.gameId) ?? identity.gameId,
        gameName: parseText(input.gameName) ?? identity.gameName,
        placeName: parseText(input.placeName) ?? identity.placeName,
        placeVersion: parsePositive(input.placeVersion) ?? identity.placeVersion,
        jobId: parseText(input.jobId) ?? identity.jobId,
      },
      summary,
      acceptedForExport
    );
  }

  return {
    ...summary,
    acceptedMappingRevision: revision.acceptedMappingRevision,
    rejected: revision.rejectionReason !== undefined,
    ...(revision.rejectionReason ? { rejectionReason: revision.rejectionReason } : {}),
    droppedScripts,
  };
}

export function updateExistingScriptSource(
  identity: ScriptSourceStoreIdentity,
  debugId: string,
  source: string
): { ok: true; script: StoredScriptSource } | { ok: false; reason: "not_found" } {
  const store = getExistingStoreForIdentity(identity);
  if (!store) return { ok: false, reason: "not_found" };

  const activeMap = store.mappingSessionId ? store.activeScripts : store.scripts;
  const existing = activeMap.get(debugId);
  if (!existing) return { ok: false, reason: "not_found" };

  const updated: StoredScriptSource = {
    ...existing,
    source,
    sourceHash: hashSource(source),
    updatedAt: Date.now(),
  };
  store.scripts.set(debugId, updated);
  updateScriptHashIndex(store, updated);
  if (store.mappingSessionId) {
    // Keep store.mappingRevision untouched so the client's next sequential revision
    // upload is not rejected as stale, while updating activeScripts in place.
    store.activeScripts.set(debugId, updated);
    if (!store.activeRevisionByScriptId.has(debugId)) {
      store.activeRevisionByScriptId.set(debugId, store.mappingRevision);
    }
  }
  queueScriptUpdateExport(
    {
      placeId: identity.placeId,
      gameId: identity.gameId,
      gameName: identity.gameName,
      placeName: identity.placeName,
      placeVersion: identity.placeVersion,
      jobId: identity.jobId,
    },
    updated
  );
  return { ok: true, script: updated };
}

export function getCachedScriptSourcesByScriptHash(
  identity: ScriptSourceStoreIdentity,
  scriptHashes: unknown[]
): CachedScriptSourceByHash[] {
  const store = getExistingStoreForIdentity(identity);
  if (!store) return [];

  const wanted = new Set<string>();
  for (const hash of scriptHashes) {
    const normalized = normalizeScriptHash(hash);
    if (normalized) wanted.add(normalized);
  }

  if (wanted.size === 0) return [];

  const results: CachedScriptSourceByHash[] = [];
  for (const scriptHash of wanted) {
    const script = store.scriptsByHash.get(scriptHash);
    if (!script) continue;
    results.push({
      scriptHash,
      debugId: script.debugId,
      path: script.path,
      source: script.source,
      sourceHash: script.sourceHash,
      updatedAt: script.updatedAt,
    });
  }

  return results;
}

export function getScriptSourceIndex(identity: ScriptSourceStoreIdentity): ScriptSourceIndex {
  const store = getExistingStoreForIdentity(identity);
  if (!store) {
    return {
      clientId: identity.clientId,
      placeId: identity.placeId,
      jobId: identity.jobId,
      hasFinishedMapping: false,
      mappingDisabled: false,
      syncState: "syncing",
      mappedSources: 0,
      processedSources: 0,
      skippedSources: 0,
      sourcesToMap: 0,
      sourceGap: 0,
      sourceIndexComplete: false,
      scripts: [],
    };
  }
  const scripts = store.mappingSessionId
    ? [...store.activeScripts.values()]
    : [...store.scripts.values()];
  return {
    ...getScriptSourceIndexSummary(identity, store),
    scripts,
  };
}

export function clearScriptSourceIndex(clientId: string): void {
  storesByClientId.delete(clientId);
  clearSemanticIndexForClient(clientId);
}
