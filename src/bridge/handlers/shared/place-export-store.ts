import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { withFileTransaction, writeJsonAtomic } from "../../../shared/atomic-json.js";
import type {
  ScriptSourceIndexSummary,
  ScriptSyncState,
  StoredScriptSource,
} from "./script-source-store.js";

const SCHEMA_VERSION = 1;
const EXPORT_DEBOUNCE_MS = 250;
const WINDOWS_RESERVED_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;
const MAX_REQUIRES_PER_SCRIPT = 200;
const MAX_REMOTES_PER_SCRIPT = 300;
const REMOTE_MEMBERS = [
  "FireServer",
  "InvokeServer",
  "OnClientEvent",
  "OnServerEvent",
  "OnClientInvoke",
  "OnServerInvoke",
  "FireAllClients",
  "FireClient",
  "Fire",
  "Invoke",
].join("|");
const REQUIRE_REGEX = /\brequire\s*\(\s*([^\r\n;)]+?)\s*\)/g;
const REMOTE_CALL_REGEX = new RegExp(
  `([A-Za-z_][A-Za-z0-9_.]*(?:\\s*:\\s*(?:WaitForChild|FindFirstChild)\\s*\\(\\s*["'][^"']+["']\\s*\\)[A-Za-z0-9_.]*)*)\\s*[:.]\\s*(${REMOTE_MEMBERS})\\b`,
  "g"
);

export interface PlaceRemoteEntry {
  path: string;
  className: string;
}

export interface PlaceScriptRefRemote {
  expr: string;
  member: string;
  line: number;
}

export interface PlaceScriptRefsEntry {
  path: string;
  relativePath: string;
  sourceHash: string;
  requires: string[];
  remotes: PlaceScriptRefRemote[];
}

export interface PlaceRefsDocument {
  schemaVersion: 1;
  placeId: number;
  lastUpdatedAt: string;
  scripts: Record<string, PlaceScriptRefsEntry>;
}

export interface PlaceManifestScriptEntry {
  path: string;
  debugId: string;
  className: string;
  relativePath: string;
  sourceHash: string;
  lineCount: number;
  bytes: number;
  updatedAt: number;
}

export interface PlaceManifest {
  schemaVersion: 1;
  gameId: number;
  gameName: string;
  placeId: number;
  placeName: string;
  placeVersion: number;
  lastUpdatedAt: string;
  mappingDisabled: boolean;
  hasFinishedMapping: boolean;
  sourceIndexComplete: boolean;
  syncState: ScriptSyncState;
  mappedSources: number;
  sourcesToMap: number;
  skippedSources: number;
  sourceGap: number;
  scripts: Record<string, PlaceManifestScriptEntry>;
}

export interface CachedPlaceSummary {
  placeId: number;
  placeName: string;
  gameId: number;
  gameName: string;
  placeVersion: number;
  placeDir: string;
  lastUpdatedAt: string;
  scriptCount: number;
  mappedSources: number;
  syncState: ScriptSyncState;
  sourceIndexComplete: boolean;
}

export interface PlaceExportMetadata {
  placeId: number;
  gameId?: number;
  gameName?: string;
  placeName?: string;
  placeVersion?: number;
  jobId?: string;
}

export interface PlaceSnapshotInput extends PlaceExportMetadata {
  gameInfo?: Record<string, unknown>;
  remotes?: Array<{ path?: unknown; className?: unknown } | string>;
  hierarchy?: Record<string, unknown>;
}

interface PendingScriptRecord {
  script: StoredScriptSource;
  className?: string;
}

interface PendingPlaceBatch {
  placesRoot: string;
  metadata: PlaceExportMetadata;
  summary?: ScriptSourceIndexSummary;
  scripts: Map<string, PendingScriptRecord>;
  gameInfo?: Record<string, unknown>;
  remotes: PlaceRemoteEntry[];
  hierarchy?: Record<string, unknown>;
  timer?: NodeJS.Timeout;
}

const pendingByKey = new Map<string, PendingPlaceBatch>();
const inFlightFlushes = new Set<Promise<void>>();

export function getPlacesRoot(): string {
  const override = process.env.ROBLOX_MCP_PLACES_DIR?.trim();
  if (override) return path.resolve(override);
  if (process.platform === "win32") {
    const localAppData =
      process.env.LOCALAPPDATA?.trim() || path.join(os.homedir(), "AppData", "Local");
    return path.join(localAppData, "Potassium", "places");
  }
  return path.join(os.homedir(), ".roblox-mcp", "places");
}

export function isPlaceExportEnabled(): boolean {
  if (process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT === "1") return false;
  if (process.env.NODE_TEST_CONTEXT && !process.env.ROBLOX_MCP_PLACES_DIR?.trim()) {
    return false;
  }
  return true;
}

export function sanitizeWindowsSegment(value: unknown, fallback: string, maxLen = 80): string {
  let cleaned = String(value ?? "")
    .replace(/[\x00-\x1f<>:"/\\|?*]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .replace(/^[. ]+/g, "");

  if (!cleaned || cleaned === "." || cleaned === "..") {
    cleaned = fallback;
  }

  if (WINDOWS_RESERVED_NAMES.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }

  if (cleaned.length > maxLen) {
    cleaned = cleaned.slice(0, maxLen).replace(/[. ]+$/g, "") || fallback;
    if (WINDOWS_RESERVED_NAMES.test(cleaned)) {
      cleaned = `_${cleaned}`.slice(0, maxLen);
    }
  }

  return cleaned || fallback;
}

function sanitizeFolderName(id: number, name: string | undefined, fallback: string): string {
  const safeId = Number.isSafeInteger(id) && id > 0 ? id : 0;
  const rawName = (name || fallback).replace(/\s+/g, "_");
  const safeName = sanitizeWindowsSegment(rawName, fallback, 60);
  return `${safeId}_${safeName}`;
}

export function assertContainedPath(baseDir: string, candidatePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const rel = path.relative(resolvedBase, resolvedCandidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Path escapes allowed directory: ${candidatePath}`);
  }
  return resolvedCandidate;
}

function scriptPathParts(scriptPath: string): string[] {
  const normalized = String(scriptPath || "")
    .replace(/\\/g, ".")
    .replace(/\//g, ".");
  const parts = normalized
    .split(".")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== "..");
  return parts.length > 0 ? parts : ["script"];
}

function scriptKeyFor(script: Pick<StoredScriptSource, "debugId" | "path">): string {
  return script.debugId || script.path;
}

function inferClassName(script: StoredScriptSource, explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  const match = /^--\s*ClassName:\s*([A-Za-z0-9_]+)/m.exec(script.source.slice(0, 256));
  if (match?.[1]) return match[1];
  const lower = script.path.toLowerCase();
  if (lower.includes("replicatedstorage") || lower.includes("modules")) return "ModuleScript";
  return "Script";
}

function shortHash(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 8);
}

export function buildScriptRelativePath(
  scriptPath: string,
  scriptKey: string,
  usedPaths: Set<string>,
  parentPaths: Set<string>
): string {
  const rawParts = scriptPathParts(scriptPath);
  const pathKey = rawParts.join("\u0000");
  const hasChildren = parentPaths.has(pathKey);
  const sanitizedParts = rawParts.map((part, idx) =>
    sanitizeWindowsSegment(part, idx === 0 ? "game" : "script", 64)
  );

  const folderParts = hasChildren ? sanitizedParts : sanitizedParts.slice(0, -1);
  let fileBase = hasChildren ? "init" : sanitizedParts[sanitizedParts.length - 1] || "script";
  if (!/\.(lua|luau)$/i.test(fileBase)) {
    fileBase = `${fileBase}.luau`;
  } else if (/\.lua$/i.test(fileBase)) {
    fileBase = `${fileBase.slice(0, -4)}.luau`;
  }
  fileBase = sanitizeWindowsSegment(fileBase, "script.luau", 72);
  if (!/\.luau$/i.test(fileBase)) fileBase = `${fileBase}.luau`;

  const folder = folderParts.length > 0 ? `${folderParts.join("/")}/` : "";
  const candidate = `scripts/${folder}${fileBase}`;
  const lowerKey = candidate.toLowerCase();
  if (!usedPaths.has(lowerKey)) {
    usedPaths.add(lowerKey);
    return candidate;
  }

  const stem = fileBase.slice(0, -5);
  const suffix = sanitizeWindowsSegment(shortHash(scriptKey), "dup", 12);
  let attempt = 1;
  while (true) {
    const disambiguated =
      attempt === 1
        ? `scripts/${folder}${stem}-${suffix}.luau`
        : `scripts/${folder}${stem}-${suffix}-${attempt}.luau`;
    const key = disambiguated.toLowerCase();
    if (!usedPaths.has(key)) {
      usedPaths.add(key);
      return disambiguated;
    }
    attempt += 1;
  }
}

export function extractScriptRefs(source: string): {
  requires: string[];
  remotes: PlaceScriptRefRemote[];
} {
  const requires = new Set<string>();
  const remotes: PlaceScriptRefRemote[] = [];
  const seenRemotes = new Set<string>();
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (!line || line.trimStart().startsWith("--")) continue;

    if (requires.size < MAX_REQUIRES_PER_SCRIPT) {
      REQUIRE_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = REQUIRE_REGEX.exec(line)) !== null) {
        const expr = (match[1] ?? "").trim().slice(0, 160);
        if (expr) requires.add(expr);
        if (requires.size >= MAX_REQUIRES_PER_SCRIPT) break;
      }
    }

    if (remotes.length < MAX_REMOTES_PER_SCRIPT) {
      REMOTE_CALL_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = REMOTE_CALL_REGEX.exec(line)) !== null) {
        const expr = (match[1] ?? "").trim().slice(0, 160);
        const member = match[2] ?? "";
        if (!expr || !member) continue;
        const dedupeKey = `${expr}|${member}|${i + 1}`;
        if (seenRemotes.has(dedupeKey)) continue;
        seenRemotes.add(dedupeKey);
        remotes.push({ expr, member, line: i + 1 });
        if (remotes.length >= MAX_REMOTES_PER_SCRIPT) break;
      }
    }

    if (
      requires.size >= MAX_REQUIRES_PER_SCRIPT &&
      remotes.length >= MAX_REMOTES_PER_SCRIPT
    ) {
      break;
    }
  }

  return {
    requires: [...requires].sort(),
    remotes,
  };
}

async function writeTextAtomic(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  let committed = false;
  try {
    const handle = await fs.open(tempPath, "wx", 0o600);
    try {
      await handle.writeFile(content, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tempPath, filePath);
    committed = true;
  } finally {
    if (!committed) await fs.unlink(tempPath).catch(() => undefined);
  }
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function listSubdirs(dirPath: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

function normalizePositiveInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function normalizeNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

async function findExistingPlaceDirInRoot(
  placesRoot: string,
  placeId: number,
  preferredGameId = 0
): Promise<string | null> {
  const placePrefix = `${placeId}_`;
  const gameDirs = await listSubdirs(placesRoot);
  const preferredPrefix = preferredGameId > 0 ? `${preferredGameId}_` : null;

  const orderedGameDirs = preferredPrefix
    ? [
        ...gameDirs.filter((name) => name.startsWith(preferredPrefix)),
        ...gameDirs.filter((name) => !name.startsWith(preferredPrefix)),
      ]
    : gameDirs;

  for (const gameDirName of orderedGameDirs) {
    const gameDirPath = path.join(placesRoot, gameDirName);
    const placeDirs = await listSubdirs(gameDirPath);
    const hit = placeDirs.find((name) => name.startsWith(placePrefix));
    if (hit) {
      return assertContainedPath(placesRoot, path.join(gameDirPath, hit));
    }
  }
  return null;
}

async function resolveOrCreatePlaceDir(
  placesRoot: string,
  metadata: PlaceExportMetadata
): Promise<string> {
  const existing = await findExistingPlaceDirInRoot(
    placesRoot,
    metadata.placeId,
    metadata.gameId ?? 0
  );
  if (existing) return existing;

  const gameId = metadata.gameId && metadata.gameId > 0 ? metadata.gameId : 0;
  const gamePrefix = `${gameId}_`;
  const gameDirs = await listSubdirs(placesRoot);
  const existingGameDirName =
    gameDirs.find((name) => name.startsWith(gamePrefix)) ||
    sanitizeFolderName(gameId, metadata.gameName, gameId > 0 ? "game" : "unknown-game");

  const placeDirName = sanitizeFolderName(
    metadata.placeId,
    metadata.placeName,
    `place_${metadata.placeId}`
  );
  return assertContainedPath(placesRoot, path.join(placesRoot, existingGameDirName, placeDirName));
}

function normalizeIncomingRemotes(
  remotes: PlaceSnapshotInput["remotes"]
): PlaceRemoteEntry[] {
  if (!Array.isArray(remotes)) return [];
  const out: PlaceRemoteEntry[] = [];
  for (const item of remotes) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) out.push({ path: trimmed, className: "Unknown" });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const remotePath = normalizeNonEmptyString(item.path);
    if (!remotePath) continue;
    const className = normalizeNonEmptyString(item.className) || "Unknown";
    out.push({ path: remotePath, className });
  }
  return out;
}

function mergeRemotes(
  existing: PlaceRemoteEntry[] | null,
  incoming: PlaceRemoteEntry[]
): PlaceRemoteEntry[] {
  const byPath = new Map<string, string>();
  for (const entry of existing ?? []) {
    if (!entry?.path) continue;
    byPath.set(entry.path, entry.className || "Unknown");
  }
  for (const entry of incoming) {
    const prev = byPath.get(entry.path);
    if (!prev || prev === "Unknown" || entry.className !== "Unknown") {
      byPath.set(entry.path, entry.className || "Unknown");
    }
  }
  return [...byPath.entries()]
    .map(([remotePath, className]) => ({ path: remotePath, className }))
    .sort((a, b) => a.path.localeCompare(b.path) || a.className.localeCompare(b.className));
}

function createDefaultManifest(metadata: PlaceExportMetadata): PlaceManifest {
  return {
    schemaVersion: SCHEMA_VERSION,
    gameId: metadata.gameId && metadata.gameId > 0 ? metadata.gameId : 0,
    gameName: metadata.gameName || "",
    placeId: metadata.placeId,
    placeName: metadata.placeName || `Place ${metadata.placeId}`,
    placeVersion: metadata.placeVersion && metadata.placeVersion > 0 ? metadata.placeVersion : 0,
    lastUpdatedAt: new Date().toISOString(),
    mappingDisabled: false,
    hasFinishedMapping: false,
    sourceIndexComplete: false,
    syncState: "syncing",
    mappedSources: 0,
    sourcesToMap: 0,
    skippedSources: 0,
    sourceGap: 0,
    scripts: {},
  };
}

function collectParentPaths(paths: Iterable<string>): Set<string> {
  const all = new Set<string>();
  for (const p of paths) {
    all.add(scriptPathParts(p).join("\u0000"));
  }
  const parents = new Set<string>();
  for (const p of paths) {
    const parts = scriptPathParts(p);
    for (let i = 1; i < parts.length; i += 1) {
      const prefix = parts.slice(0, i).join("\u0000");
      if (all.has(prefix)) parents.add(prefix);
    }
  }
  return parents;
}

async function flushBatch(batch: PendingPlaceBatch): Promise<void> {
  const placeDir = await resolveOrCreatePlaceDir(batch.placesRoot, batch.metadata);
  await withFileTransaction(placeDir, async () => {
    await fs.mkdir(placeDir, { recursive: true });
    const nowIso = new Date().toISOString();

    const manifestPath = assertContainedPath(placeDir, path.join(placeDir, "manifest.json"));
    const refsPath = assertContainedPath(placeDir, path.join(placeDir, "refs.json"));
    const manifest =
      (await readJsonFile<PlaceManifest>(manifestPath)) || createDefaultManifest(batch.metadata);
    const refsDoc: PlaceRefsDocument = (await readJsonFile<PlaceRefsDocument>(refsPath)) || {
      schemaVersion: SCHEMA_VERSION,
      placeId: batch.metadata.placeId,
      lastUpdatedAt: nowIso,
      scripts: {},
    };

    if (batch.metadata.gameId && batch.metadata.gameId > 0) {
      manifest.gameId = batch.metadata.gameId;
    }
    if (batch.metadata.gameName) manifest.gameName = batch.metadata.gameName;
    if (batch.metadata.placeName) manifest.placeName = batch.metadata.placeName;
    if (batch.metadata.placeVersion && batch.metadata.placeVersion > 0) {
      manifest.placeVersion = batch.metadata.placeVersion;
    }
    manifest.placeId = batch.metadata.placeId;
    manifest.lastUpdatedAt = nowIso;

    if (batch.summary) {
      manifest.mappingDisabled = batch.summary.mappingDisabled;
      manifest.hasFinishedMapping = batch.summary.hasFinishedMapping;
      manifest.sourceIndexComplete = batch.summary.sourceIndexComplete;
      manifest.syncState = batch.summary.syncState;
      manifest.mappedSources = batch.summary.mappedSources;
      manifest.sourcesToMap = batch.summary.sourcesToMap;
      manifest.skippedSources = batch.summary.skippedSources;
      manifest.sourceGap = batch.summary.sourceGap;
    }

    let refsDirty = false;
    if (batch.scripts.size > 0) {
      const usedPaths = new Set<string>(
        Object.values(manifest.scripts).map((entry) => entry.relativePath.toLowerCase())
      );
      const allPaths = [
        ...Object.values(manifest.scripts).map((entry) => entry.path),
        ...[...batch.scripts.values()].map((record) => record.script.path),
      ];
      const parentPaths = collectParentPaths(allPaths);

      for (const [key, record] of batch.scripts) {
        const { script } = record;
        const existing = manifest.scripts[key];
        let relativePath: string | undefined = existing?.relativePath;
        if (relativePath) {
          try {
            assertContainedPath(placeDir, path.join(placeDir, relativePath));
          } catch {
            relativePath = undefined;
          }
        }
        if (!relativePath) {
          relativePath = buildScriptRelativePath(script.path, key, usedPaths, parentPaths);
        }

        const absoluteScriptPath = assertContainedPath(
          placeDir,
          path.join(placeDir, relativePath)
        );
        const unchanged =
          existing &&
          existing.sourceHash === script.sourceHash &&
          existing.relativePath === relativePath &&
          existing.path === script.path;

        if (!unchanged) {
          await writeTextAtomic(absoluteScriptPath, script.source);
        } else {
          try {
            await fs.access(absoluteScriptPath);
          } catch {
            await writeTextAtomic(absoluteScriptPath, script.source);
          }
        }

        const lineCount = script.source.split("\n").length;
        const bytes = Buffer.byteLength(script.source, "utf8");
        manifest.scripts[key] = {
          path: script.path,
          debugId: script.debugId,
          className: inferClassName(script, record.className ?? existing?.className),
          relativePath,
          sourceHash: script.sourceHash,
          lineCount,
          bytes,
          updatedAt: script.updatedAt,
        };

        const prevRef = refsDoc.scripts[key];
        if (!prevRef || prevRef.sourceHash !== script.sourceHash || prevRef.relativePath !== relativePath) {
          const extracted = extractScriptRefs(script.source);
          refsDoc.scripts[key] = {
            path: script.path,
            relativePath,
            sourceHash: script.sourceHash,
            requires: extracted.requires,
            remotes: extracted.remotes,
          };
          refsDirty = true;
        }
      }
    }

    await writeJsonAtomic(manifestPath, manifest);
    if (refsDirty || Object.keys(refsDoc.scripts).length === 0) {
      refsDoc.placeId = batch.metadata.placeId;
      refsDoc.lastUpdatedAt = nowIso;
      await writeJsonAtomic(refsPath, refsDoc);
    }

    if (batch.gameInfo || batch.metadata.gameId || batch.metadata.gameName || batch.metadata.placeName) {
      const gameInfoPath = assertContainedPath(placeDir, path.join(placeDir, "game-info.json"));
      const existingInfo = (await readJsonFile<Record<string, unknown>>(gameInfoPath)) || {};
      const merged: Record<string, unknown> = {
        ...existingInfo,
        ...(batch.gameInfo || {}),
        placeId: batch.metadata.placeId,
        lastUpdatedAt: nowIso,
      };
      if (manifest.gameId > 0) merged.gameId = manifest.gameId;
      if (manifest.gameName) merged.gameName = manifest.gameName;
      if (manifest.placeName) merged.placeName = manifest.placeName;
      if (manifest.placeVersion > 0) merged.placeVersion = manifest.placeVersion;
      if (batch.metadata.jobId) merged.lastJobId = batch.metadata.jobId;
      await writeJsonAtomic(gameInfoPath, merged);
    }

    if (batch.remotes.length > 0) {
      const remotesPath = assertContainedPath(placeDir, path.join(placeDir, "remotes.json"));
      const existingRemotes = await readJsonFile<PlaceRemoteEntry[]>(remotesPath);
      const mergedRemotes = mergeRemotes(existingRemotes, batch.remotes);
      await writeJsonAtomic(remotesPath, mergedRemotes);
    }

    if (batch.hierarchy && Object.keys(batch.hierarchy).length > 0) {
      const hierarchyPath = assertContainedPath(placeDir, path.join(placeDir, "hierarchy.json"));
      const existingHierarchy =
        (await readJsonFile<Record<string, unknown>>(hierarchyPath)) || {};
      const mergedHierarchy: Record<string, unknown> = {
        ...existingHierarchy,
        ...batch.hierarchy,
      };
      await writeJsonAtomic(hierarchyPath, mergedHierarchy);
    }
  });
}

function getOrCreatePendingBatch(metadata: PlaceExportMetadata): PendingPlaceBatch | null {
  if (!isPlaceExportEnabled()) return null;
  if (!Number.isSafeInteger(metadata.placeId) || metadata.placeId <= 0) return null;

  const placesRoot = getPlacesRoot();
  const key = `${placesRoot}\u0000${metadata.placeId}`;
  let batch = pendingByKey.get(key);
  if (!batch) {
    batch = {
      placesRoot,
      metadata: { ...metadata },
      scripts: new Map(),
      remotes: [],
    };
    pendingByKey.set(key, batch);
  } else {
    if (metadata.gameId && metadata.gameId > 0) batch.metadata.gameId = metadata.gameId;
    if (metadata.gameName) batch.metadata.gameName = metadata.gameName;
    if (metadata.placeName) batch.metadata.placeName = metadata.placeName;
    if (metadata.placeVersion && metadata.placeVersion > 0) {
      batch.metadata.placeVersion = metadata.placeVersion;
    }
    if (metadata.jobId) batch.metadata.jobId = metadata.jobId;
  }

  if (!batch.timer) {
    batch.timer = setTimeout(() => {
      pendingByKey.delete(key);
      batch.timer = undefined;
      const run = flushBatch(batch).catch((error) => {
        console.error(
          `[PlaceExport] Failed to flush place ${batch.metadata.placeId}:`,
          error
        );
      });
      inFlightFlushes.add(run);
      void run.finally(() => inFlightFlushes.delete(run));
    }, EXPORT_DEBOUNCE_MS);
    batch.timer.unref?.();
  }

  return batch;
}

export function queueScriptExport(
  metadata: PlaceExportMetadata,
  summary: ScriptSourceIndexSummary,
  scripts: StoredScriptSource[]
): void {
  const batch = getOrCreatePendingBatch(metadata);
  if (!batch) return;
  batch.summary = summary;
  for (const script of scripts) {
    batch.scripts.set(scriptKeyFor(script), { script });
  }
}

export function queueScriptUpdateExport(
  metadata: PlaceExportMetadata,
  script: StoredScriptSource
): void {
  const batch = getOrCreatePendingBatch(metadata);
  if (!batch) return;
  batch.scripts.set(scriptKeyFor(script), { script });
}

export function queuePlaceSnapshotExport(
  snapshot: PlaceSnapshotInput
): { accepted: boolean; acceptedRemotes: number; acceptedServices: number } {
  const normalizedRemotes = normalizeIncomingRemotes(snapshot.remotes);
  const serviceKeys =
    snapshot.hierarchy && typeof snapshot.hierarchy === "object" && !Array.isArray(snapshot.hierarchy)
      ? Object.keys(snapshot.hierarchy)
      : [];

  const batch = getOrCreatePendingBatch({
    placeId: snapshot.placeId,
    gameId: normalizePositiveInt(snapshot.gameId),
    gameName: normalizeNonEmptyString(snapshot.gameName),
    placeName: normalizeNonEmptyString(snapshot.placeName),
    placeVersion: normalizePositiveInt(snapshot.placeVersion),
    jobId: normalizeNonEmptyString(snapshot.jobId),
  });
  if (!batch) {
    return {
      accepted: false,
      acceptedRemotes: 0,
      acceptedServices: 0,
    };
  }

  if (snapshot.gameInfo && typeof snapshot.gameInfo === "object" && !Array.isArray(snapshot.gameInfo)) {
    batch.gameInfo = { ...(batch.gameInfo || {}), ...snapshot.gameInfo };
  }
  if (normalizedRemotes.length > 0) {
    batch.remotes.push(...normalizedRemotes);
  }
  if (serviceKeys.length > 0 && snapshot.hierarchy) {
    batch.hierarchy = { ...(batch.hierarchy || {}), ...snapshot.hierarchy };
  }

  return {
    accepted: true,
    acceptedRemotes: normalizedRemotes.length,
    acceptedServices: serviceKeys.length,
  };
}

export async function flushPlaceExports(): Promise<void> {
  const pending = [...pendingByKey.entries()];
  pendingByKey.clear();
  for (const [, batch] of pending) {
    if (batch.timer) {
      clearTimeout(batch.timer);
      batch.timer = undefined;
    }
    const run = flushBatch(batch);
    inFlightFlushes.add(run);
    try {
      await run;
    } finally {
      inFlightFlushes.delete(run);
    }
  }
  while (inFlightFlushes.size > 0) {
    await Promise.all([...inFlightFlushes]);
  }
}

export async function resolveCachedPlaceDir(placeId: number): Promise<string | null> {
  if (!Number.isSafeInteger(placeId) || placeId <= 0) return null;
  return findExistingPlaceDirInRoot(getPlacesRoot(), placeId);
}

export async function listCachedPlaces(): Promise<CachedPlaceSummary[]> {
  const placesRoot = getPlacesRoot();
  const gameDirs = await listSubdirs(placesRoot);
  const results: CachedPlaceSummary[] = [];

  for (const gameDirName of gameDirs) {
    const gameDirPath = path.join(placesRoot, gameDirName);
    const placeDirs = await listSubdirs(gameDirPath);
    for (const placeDirName of placeDirs) {
      const placeDir = path.join(gameDirPath, placeDirName);
      const manifest = await readJsonFile<PlaceManifest>(path.join(placeDir, "manifest.json"));
      if (!manifest || !Number.isSafeInteger(manifest.placeId) || manifest.placeId <= 0) {
        continue;
      }
      results.push({
        placeId: manifest.placeId,
        placeName: manifest.placeName,
        gameId: manifest.gameId,
        gameName: manifest.gameName,
        placeVersion: manifest.placeVersion,
        placeDir,
        lastUpdatedAt: manifest.lastUpdatedAt,
        scriptCount: Object.keys(manifest.scripts || {}).length,
        mappedSources: manifest.mappedSources,
        syncState: manifest.syncState,
        sourceIndexComplete: manifest.sourceIndexComplete,
      });
    }
  }

  return results.sort((a, b) => b.lastUpdatedAt.localeCompare(a.lastUpdatedAt));
}

export async function readCachedManifest(placeId: number): Promise<PlaceManifest | null> {
  const placeDir = await resolveCachedPlaceDir(placeId);
  if (!placeDir) return null;
  return readJsonFile<PlaceManifest>(assertContainedPath(placeDir, path.join(placeDir, "manifest.json")));
}

export async function readCachedGameInfo(placeId: number): Promise<Record<string, unknown> | null> {
  const placeDir = await resolveCachedPlaceDir(placeId);
  if (!placeDir) return null;
  return readJsonFile<Record<string, unknown>>(
    assertContainedPath(placeDir, path.join(placeDir, "game-info.json"))
  );
}

export async function readCachedRemotes(placeId: number): Promise<PlaceRemoteEntry[]> {
  const placeDir = await resolveCachedPlaceDir(placeId);
  if (!placeDir) return [];
  const data = await readJsonFile<PlaceRemoteEntry[]>(
    assertContainedPath(placeDir, path.join(placeDir, "remotes.json"))
  );
  return Array.isArray(data) ? data : [];
}

export async function readCachedHierarchy(placeId: number): Promise<Record<string, unknown> | null> {
  const placeDir = await resolveCachedPlaceDir(placeId);
  if (!placeDir) return null;
  return readJsonFile<Record<string, unknown>>(
    assertContainedPath(placeDir, path.join(placeDir, "hierarchy.json"))
  );
}

export async function readCachedRefs(placeId: number): Promise<PlaceRefsDocument | null> {
  const placeDir = await resolveCachedPlaceDir(placeId);
  if (!placeDir) return null;
  return readJsonFile<PlaceRefsDocument>(
    assertContainedPath(placeDir, path.join(placeDir, "refs.json"))
  );
}

export async function readCachedScriptSource(
  placeId: number,
  relativePathOrScriptPath: string
): Promise<{ entry: PlaceManifestScriptEntry; source: string } | null> {
  const placeDir = await resolveCachedPlaceDir(placeId);
  if (!placeDir) return null;
  const manifest = await readJsonFile<PlaceManifest>(
    assertContainedPath(placeDir, path.join(placeDir, "manifest.json"))
  );
  if (!manifest?.scripts) return null;

  const query = String(relativePathOrScriptPath || "").trim();
  if (!query) return null;

  const normalizedQuery = query.replace(/\\/g, "/");
  const entry =
    manifest.scripts[query] ||
    Object.values(manifest.scripts).find(
      (item) =>
        item.relativePath.replace(/\\/g, "/") === normalizedQuery ||
        item.path === query ||
        item.debugId === query
    );
  if (!entry) return null;

  let fullPath: string;
  try {
    fullPath = assertContainedPath(placeDir, path.join(placeDir, entry.relativePath));
  } catch {
    return null;
  }

  try {
    const source = await fs.readFile(fullPath, "utf8");
    return { entry, source };
  } catch {
    return null;
  }
}
