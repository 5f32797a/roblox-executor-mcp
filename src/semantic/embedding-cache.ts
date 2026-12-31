import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { SEMANTIC_CONFIG_DIR } from "./settings.js";

export const SEMANTIC_EMBEDDINGS_PATH = path.join(
  SEMANTIC_CONFIG_DIR,
  "semantic-embeddings.json"
);

interface PersistedEmbeddingEntry {
  embedding: number[];
  updatedAt: number;
}

interface PersistedEmbeddingCache {
  version?: number;
  entries?: Record<string, PersistedEmbeddingEntry>;
}

const CACHE_VERSION = 1;
const FLUSH_DEBOUNCE_MS = 500;
let hasLoaded = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushPromise: Promise<void> | null = null;
let dirty = false;
let generation = 0;
let writeChain: Promise<void> = Promise.resolve();
const entries = new Map<string, PersistedEmbeddingEntry>();

function isEmbedding(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

async function ensureLoaded(): Promise<void> {
  if (hasLoaded) return;
  hasLoaded = true;

  try {
    const raw = await fs.readFile(SEMANTIC_EMBEDDINGS_PATH, "utf8");
    const parsed = JSON.parse(raw) as PersistedEmbeddingCache;
    if (parsed.version !== CACHE_VERSION || !parsed.entries) return;

    for (const [key, entry] of Object.entries(parsed.entries)) {
      if (!entry || !isEmbedding(entry.embedding)) continue;
      entries.set(key, {
        embedding: entry.embedding,
        updatedAt: typeof entry.updatedAt === "number" ? entry.updatedAt : 0,
      });
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      console.error(`[Semantic] Failed to load embedding cache: ${String(error)}`);
    }
  }
}

async function writeCacheSnapshot(expectedGeneration: number): Promise<void> {
  if (expectedGeneration !== generation) return;
  await fs.mkdir(SEMANTIC_CONFIG_DIR, { recursive: true });
  if (expectedGeneration !== generation) return;

  const payload: PersistedEmbeddingCache = {
    version: CACHE_VERSION,
    entries: Object.fromEntries(entries),
  };
  const tmpPath = `${SEMANTIC_EMBEDDINGS_PATH}.${process.pid}.${crypto.randomUUID()}.tmp`;
  let committed = false;
  try {
    await fs.writeFile(tmpPath, JSON.stringify(payload), { mode: 0o600 });
    if (expectedGeneration !== generation) return;
    await fs.rename(tmpPath, SEMANTIC_EMBEDDINGS_PATH);
    committed = true;
    await fs.chmod(SEMANTIC_EMBEDDINGS_PATH, 0o600).catch(() => undefined);
  } finally {
    if (!committed) await fs.unlink(tmpPath).catch(() => undefined);
  }
}

function enqueueWrite(): Promise<void> {
  const targetGeneration = generation;
  const run = writeChain.catch(() => undefined).then(() => writeCacheSnapshot(targetGeneration));
  writeChain = run;
  return run;
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushPersistedEmbeddings().catch((error) => {
      console.error(`[Semantic] Failed to save embedding cache: ${String(error)}`);
    });
  }, FLUSH_DEBOUNCE_MS);
  if (typeof flushTimer.unref === "function") flushTimer.unref();
}

export async function flushPersistedEmbeddings(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!dirty && !flushPromise) return;
  dirty = false;
  const current = enqueueWrite().finally(() => {
    if (flushPromise === current) flushPromise = null;
  });
  flushPromise = current;
  await current;
}

export async function readPersistedEmbedding(key: string): Promise<number[] | undefined> {
  await ensureLoaded();
  return entries.get(key)?.embedding;
}

export async function writePersistedEmbeddings(
  vectors: { key: string; embedding: number[] }[],
  options: { immediate?: boolean } = {}
): Promise<void> {
  if (vectors.length === 0) return;

  await ensureLoaded();
  const updatedAt = Date.now();
  let wrote = false;
  for (const vector of vectors) {
    if (!isEmbedding(vector.embedding)) continue;
    entries.set(vector.key, { embedding: vector.embedding, updatedAt });
    wrote = true;
  }
  if (!wrote) return;
  dirty = true;
  if (options.immediate) {
    await flushPersistedEmbeddings();
  } else {
    scheduleFlush();
  }
}

export async function clearPersistedEmbeddings(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  dirty = false;
  generation += 1;
  hasLoaded = true;
  entries.clear();
  await writeChain.catch(() => undefined);
  await fs.rm(SEMANTIC_EMBEDDINGS_PATH, { force: true }).catch(() => undefined);
}
