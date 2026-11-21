import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { clearSemanticIndexForClient } from "../../../semantic/vector-index.js";

export interface StoredScriptSource {
  debugId: string;
  path: string;
  source: string;
  sourceHash: string;
  updatedAt: number;
  provider?: string;
  isFallback?: boolean;
}

export interface SkipBreakdown {
  noBytecode: number;
  timeout: number;
  decompileError: number;
  serverStub: number;
}

export interface SkippedScriptItem {
  path: string;
  className: string;
  reason: string;
  detail?: string;
}

export interface ScriptSourceIndex {
  clientId: string;
  placeId: number;
  jobId: string;
  hasFinishedMapping: boolean;
  mappedSources: number;
  processedSources: number;
  skippedSources: number;
  sourcesToMap: number;
  scripts: StoredScriptSource[];
  skipBreakdown?: SkipBreakdown;
  skippedList?: SkippedScriptItem[];
}

export interface ScriptSourceStoreIdentity {
  clientId: string;
  placeId: number;
  jobId: string;
}

interface ClientScriptSourceStore {
  placeId: number;
  jobId: string;
  hasFinishedMapping: boolean;
  processedSources: number;
  skippedSources: number;
  sourcesToMap: number;
  scripts: Map<string, StoredScriptSource>;
  debugIdByPath: Map<string, string>;
  skipBreakdown: SkipBreakdown;
  skippedList: SkippedScriptItem[];
}

export interface UpsertScriptSourcesInput {
  hasFinishedMapping?: boolean;
  sourcesToMap?: number;
  processedSources?: number;
  skippedSources?: number;
  skipBreakdown?: Partial<SkipBreakdown>;
  skippedList?: SkippedScriptItem[];
  scripts?: {
    debugId?: unknown;
    path?: unknown;
    source?: unknown;
    provider?: unknown;
    isFallback?: unknown;
  }[];
}

function inferFallbackStatus(
  isFallbackRaw: unknown,
  providerRaw: unknown,
  source: string
): { provider?: string; isFallback: boolean } {
  const provider =
    typeof providerRaw === "string" && providerRaw.trim().length > 0
      ? providerRaw.trim()
      : undefined;
  if (typeof isFallbackRaw === "boolean") {
    return { provider, isFallback: isFallbackRaw };
  }
  if (provider) {
    const lower = provider.toLowerCase();
    return {
      provider,
      isFallback: lower.includes("fallback") || lower.includes("native"),
    };
  }
  if (/^--\s*(?:Decompiled with Delta native|Decompiled with Potassium's decompiler\.|Provider:\s*[^\r\n]*\(fallback\))/i.test(source)) {
    return { provider: "legacy-native", isFallback: true };
  }
  return { provider: undefined, isFallback: false };
}

const storesByClientId: Map<string, ClientScriptSourceStore> = new Map();

function getPlaceScriptsDir(): string {
  const override = process.env.ROBLOX_MCP_PLACE_SCRIPTS_DIR?.trim();
  return override && override.length > 0
    ? path.resolve(override)
    : path.join(os.homedir(), ".roblox-mcp", "place-scripts");
}

function ensurePlaceScriptsDir(): void {
  try {
    fs.mkdirSync(getPlaceScriptsDir(), { recursive: true, mode: 0o700 });
  } catch {}
}

function placeScriptsPath(placeId: number): string {
  return path.join(getPlaceScriptsDir(), `${placeId}.json`);
}

function loadPlaceScripts(placeId: number): StoredScriptSource[] | null {
  if (!placeId || !Number.isFinite(placeId) || placeId <= 0) return null;
  ensurePlaceScriptsDir();
  const filePath = placeScriptsPath(placeId);
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8");
    const data = JSON.parse(raw) as { placeId?: number; scripts?: StoredScriptSource[] };
    if (Array.isArray(data.scripts) && data.scripts.length > 0) {
      return data.scripts.map((s) => {
        const meta = inferFallbackStatus(s.isFallback, s.provider, s.source ?? "");
        return {
          ...s,
          ...(meta.provider !== undefined ? { provider: meta.provider } : {}),
          isFallback: meta.isFallback,
        };
      });
    }
  } catch {}
  return null;
}

function savePlaceScripts(placeId: number, scripts: StoredScriptSource[]): void {
  if (!placeId || !Number.isFinite(placeId) || placeId <= 0 || scripts.length === 0) return;
  ensurePlaceScriptsDir();
  const filePath = placeScriptsPath(placeId);
  try {
    const tmp = `${filePath}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ placeId, updatedAt: Date.now(), scripts }, null, 2), "utf8");
    fs.renameSync(tmp, filePath);
  } catch {}
}

const saveTimers: Map<number, NodeJS.Timeout> = new Map();
function queueSavePlaceScripts(placeId: number, scripts: StoredScriptSource[]): void {
  const existing = saveTimers.get(placeId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    saveTimers.delete(placeId);
    savePlaceScripts(placeId, scripts);
  }, 2000);
  saveTimers.set(placeId, timer);
}

function hashSource(source: string): string {
  return crypto.createHash("sha256").update(source).digest("hex");
}

function getOrCreateStore(identity: ScriptSourceStoreIdentity): ClientScriptSourceStore {
  let store = storesByClientId.get(identity.clientId);
  if (!store) {
    const scriptsMap = new Map<string, StoredScriptSource>();
    const debugIdByPath = new Map<string, string>();
    const cachedScripts = loadPlaceScripts(identity.placeId);
    let preHydrated = false;

    if (cachedScripts && cachedScripts.length > 0) {
      for (const s of cachedScripts) {
        scriptsMap.set(s.debugId, s);
        debugIdByPath.set(s.path, s.debugId);
      }
      preHydrated = true;
    }

    store = {
      placeId: identity.placeId,
      jobId: identity.jobId,
      hasFinishedMapping: false,
      processedSources: preHydrated ? scriptsMap.size : 0,
      skippedSources: 0,
      sourcesToMap: preHydrated ? scriptsMap.size : 0,
      scripts: scriptsMap,
      debugIdByPath,
      skipBreakdown: { noBytecode: 0, timeout: 0, decompileError: 0, serverStub: 0 },
      skippedList: [],
    };
    storesByClientId.set(identity.clientId, store);
  }
  return store;
}

export function resetScriptSourceMapping(clientId: string): void {
  const store = storesByClientId.get(clientId);
  if (store) {
    store.hasFinishedMapping = false;
    store.sourcesToMap = 0;
    store.processedSources = 0;
    store.skippedSources = 0;
    store.skipBreakdown = { noBytecode: 0, timeout: 0, decompileError: 0, serverStub: 0 };
    store.skippedList = [];
  }
}

export function upsertScriptSources(
  identity: ScriptSourceStoreIdentity,
  input: UpsertScriptSourcesInput
): ScriptSourceIndex {
  const store = getOrCreateStore(identity);

  if (typeof input.hasFinishedMapping === "boolean") {
    store.hasFinishedMapping = input.hasFinishedMapping;
  }

  if (typeof input.sourcesToMap === "number" && Number.isFinite(input.sourcesToMap)) {
    store.sourcesToMap = Math.max(0, Math.floor(input.sourcesToMap));
  }

  if (typeof input.processedSources === "number" && Number.isFinite(input.processedSources)) {
    store.processedSources = Math.max(0, Math.floor(input.processedSources));
  }

  if (typeof input.skippedSources === "number" && Number.isFinite(input.skippedSources)) {
    store.skippedSources = Math.max(0, Math.floor(input.skippedSources));
  }

  if (input.skipBreakdown && typeof input.skipBreakdown === "object") {
    store.skipBreakdown = {
      noBytecode: Number(input.skipBreakdown.noBytecode) || 0,
      timeout: Number(input.skipBreakdown.timeout) || 0,
      decompileError: Number(input.skipBreakdown.decompileError) || 0,
      serverStub: Number(input.skipBreakdown.serverStub) || 0,
    };
  }

  if (Array.isArray(input.skippedList)) {
    store.skippedList = input.skippedList;
  }

  let hasChanges = false;

  for (const script of input.scripts ?? []) {
    if (
      typeof script.debugId !== "string" ||
      typeof script.path !== "string" ||
      typeof script.source !== "string"
    ) {
      continue;
    }

    const sourceHash = hashSource(script.source);
    const { provider, isFallback } = inferFallbackStatus(
      script.isFallback,
      script.provider,
      script.source
    );

    // If a script with the same path was registered under another debugId (e.g. from pre-hydration cache or previous rejoin)
    const oldDebugId = store.debugIdByPath.get(script.path);
    if (oldDebugId && oldDebugId !== script.debugId) {
      store.scripts.delete(oldDebugId);
    }

    const existing = store.scripts.get(script.debugId);
    if (existing && existing.sourceHash === sourceHash) {
      const metadataChanged =
        existing.provider !== provider || (existing.isFallback === true) !== isFallback;
      store.scripts.set(script.debugId, {
        ...existing,
        path: script.path,
        ...(provider !== undefined ? { provider } : {}),
        isFallback,
      });
      store.debugIdByPath.set(script.path, script.debugId);
      if (metadataChanged) hasChanges = true;
      continue;
    }

    store.scripts.set(script.debugId, {
      debugId: script.debugId,
      path: script.path,
      source: script.source,
      sourceHash,
      updatedAt: Date.now(),
      ...(provider !== undefined ? { provider } : {}),
      isFallback,
    });
    store.debugIdByPath.set(script.path, script.debugId);
    hasChanges = true;
  }

  // Persist updated place scripts when mapping finishes or on new batches
  if ((input.hasFinishedMapping || hasChanges) && store.scripts.size > 0) {
    queueSavePlaceScripts(store.placeId, Array.from(store.scripts.values()));
  }

  return getScriptSourceIndex(identity);
}

export function getScriptSourceIndex(identity: ScriptSourceStoreIdentity): ScriptSourceIndex {
  const store = getOrCreateStore(identity);
  return {
    clientId: identity.clientId,
    placeId: store.placeId,
    jobId: store.jobId,
    hasFinishedMapping: store.hasFinishedMapping,
    mappedSources: store.scripts.size,
    processedSources: Math.max(store.processedSources, store.scripts.size),
    skippedSources: store.skippedSources,
    sourcesToMap: Math.max(store.sourcesToMap, store.scripts.size),
    scripts: [...store.scripts.values()],
    skipBreakdown: store.skipBreakdown,
    skippedList: store.skippedList,
  };
}

export function clearScriptSourceIndex(clientId: string): void {
  storesByClientId.delete(clientId);
  clearSemanticIndexForClient(clientId);
}
