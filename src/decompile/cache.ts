import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";

// Persistent SHA384(bytecode) -> decompiled source cache on disk.
const ensuredDirs = new Set<string>();

export function getCacheDir(): string {
  const override = process.env.ROBLOX_MCP_CACHE_DIR?.trim();
  return override && override.length > 0
    ? path.resolve(override)
    : path.join(os.homedir(), ".roblox-mcp", "decompile-cache");
}

function ensureDir(dir: string): void {
  if (ensuredDirs.has(dir)) return;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  ensuredDirs.add(dir);
}

export function hashBytecode(bytecode: Buffer | string): string {
  const buf = typeof bytecode === "string" ? Buffer.from(bytecode, "base64") : bytecode;
  return crypto.createHash("sha384").update(buf).digest("hex");
}

export interface CacheEntry {
  source: string;
  provider: string;
  decompiledAt: number;
  durationMs: number;
  scriptPath?: string;
  bytes: number;
  isFallback?: boolean;
}

function entryPath(hash: string): string {
  return path.join(getCacheDir(), hash.slice(0, 2), `${hash}.json`);
}

function isCacheEntry(value: unknown): value is CacheEntry {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.source === "string" &&
    typeof obj.provider === "string" &&
    typeof obj.decompiledAt === "number" &&
    typeof obj.durationMs === "number" &&
    typeof obj.bytes === "number"
  );
}

export function getCached(hash: string): CacheEntry | null {
  const dir = getCacheDir();
  ensureDir(dir);
  const fp = entryPath(hash);
  try {
    const raw = fs.readFileSync(fp, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return isCacheEntry(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function putCached(hash: string, entry: CacheEntry): void {
  const dir = getCacheDir();
  ensureDir(dir);
  const fp = entryPath(hash);
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const tmp = `${fp}.${process.pid}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(entry), "utf8");
    fs.renameSync(tmp, fp);
  } catch (e) {
    console.warn("[decompile-cache] write failed:", (e as Error).message);
  }
}

let hits = 0;
let misses = 0;
let fallbackSaves = 0;
let fallbackUpgrades = 0;
const providerWins = new Map<string, number>();

export function recordHit(): void {
  hits++;
}

export function recordMiss(): void {
  misses++;
}

export function recordWin(provider: string): void {
  providerWins.set(provider, (providerWins.get(provider) ?? 0) + 1);
}

export function recordFallbackSave(provider: string): void {
  fallbackSaves++;
  providerWins.set(provider, (providerWins.get(provider) ?? 0) + 1);
}

export function recordFallbackUpgrade(): void {
  fallbackUpgrades++;
}

export function getStats() {
  const cacheDir = getCacheDir();
  let entryCount = 0;
  let totalBytes = 0;
  try {
    ensureDir(cacheDir);
    const dirs = fs.readdirSync(cacheDir);
    for (const d of dirs) {
      const sub = path.join(cacheDir, d);
      try {
        const files = fs.readdirSync(sub);
        for (const f of files) {
          if (!f.endsWith(".json")) continue;
          entryCount++;
          try {
            totalBytes += fs.statSync(path.join(sub, f)).size;
          } catch {}
        }
      } catch {}
    }
  } catch {}

  return {
    hits,
    misses,
    hitRate: hits + misses > 0 ? hits / (hits + misses) : 0,
    fallbackSaves,
    fallbackUpgrades,
    entryCount,
    totalBytes,
    providerWins: Object.fromEntries(providerWins),
    cacheDir,
  };
}
