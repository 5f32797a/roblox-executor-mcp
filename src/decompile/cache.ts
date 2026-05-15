import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";

// persistent decompile cache. SHA384(bytecode) -> source on disk.
// survives restarts, dedupes across clients/places/games.

const cacheDir = path.join(os.homedir(), ".roblox-mcp", "decompile-cache");
let initialized = false;

function ensureDir() {
  if (initialized) return;
  fs.mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  initialized = true;
}

export function hashBytecode(bytecode: Buffer | string): string {
  const buf = typeof bytecode === "string" ? Buffer.from(bytecode, "base64") : bytecode;
  return crypto.createHash("sha384").update(buf).digest("hex");
}

interface CacheEntry {
  source: string;
  provider: string;
  decompiledAt: number;
  durationMs: number;
  scriptPath?: string;
  bytes: number;
}

function entryPath(hash: string) {
  return path.join(cacheDir, hash.slice(0, 2), `${hash}.json`);
}

export function getCached(hash: string): CacheEntry | null {
  ensureDir();
  const fp = entryPath(hash);
  try {
    const raw = fs.readFileSync(fp, "utf8");
    return JSON.parse(raw) as CacheEntry;
  } catch {
    return null;
  }
}

export function putCached(hash: string, entry: CacheEntry): void {
  ensureDir();
  const fp = entryPath(hash);
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(entry), "utf8");
  } catch (e) {
    // cache failures shouldn't break decompile
    console.warn("[decompile-cache] write failed:", (e as Error).message);
  }
}

// stats for the dashboard
let hits = 0;
let misses = 0;
const providerWins = new Map<string, number>();

export function recordHit() { hits++; }
export function recordMiss() { misses++; }
export function recordWin(provider: string) {
  providerWins.set(provider, (providerWins.get(provider) ?? 0) + 1);
}

export function getStats() {
  let entryCount = 0;
  let totalBytes = 0;
  try {
    ensureDir();
    const dirs = fs.readdirSync(cacheDir);
    for (const d of dirs) {
      const sub = path.join(cacheDir, d);
      try {
        const files = fs.readdirSync(sub);
        for (const f of files) {
          entryCount++;
          try { totalBytes += fs.statSync(path.join(sub, f)).size; } catch {}
        }
      } catch {}
    }
  } catch {}

  return {
    hits,
    misses,
    hitRate: hits + misses > 0 ? hits / (hits + misses) : 0,
    entryCount,
    totalBytes,
    providerWins: Object.fromEntries(providerWins),
    cacheDir,
  };
}
