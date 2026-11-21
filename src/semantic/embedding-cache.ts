import fs from "node:fs/promises";
import path from "node:path";
import { SEMANTIC_CONFIG_DIR } from "./settings.js";

export const SEMANTIC_EMBEDDINGS_PATH = path.join(
  SEMANTIC_CONFIG_DIR,
  "semantic-embeddings.json"
);

export const SEMANTIC_EMBEDDINGS_BIN_PATH = path.join(
  SEMANTIC_CONFIG_DIR,
  "semantic-embeddings.bin"
);

const MIGRATED_JSON_PATH = `${SEMANTIC_EMBEDDINGS_PATH}.migrated`;
const BIN_MAGIC = "SMEM";
const HEADER_BYTES = 8;
const RECORD_HEADER_BYTES = 16;

interface PersistedEmbeddingEntry {
  embedding: number[];
  updatedAt: number;
}

interface PersistedEmbeddingCache {
  version?: number;
  entries?: Record<string, PersistedEmbeddingEntry>;
}

const CACHE_VERSION = 1;
let loadPromise: Promise<void> | null = null;
let writeChain: Promise<void> = Promise.resolve();
const entries = new Map<string, PersistedEmbeddingEntry>();

function isEmbedding(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => typeof item === "number");
}

function encodeRecords(
  records: Iterable<[string, PersistedEmbeddingEntry]>,
  includeHeader: boolean
): Buffer {
  const prepared: { keyBuf: Buffer; f32: Float32Array; updatedAt: number }[] = [];
  let totalBytes = includeHeader ? HEADER_BYTES : 0;

  for (const [key, entry] of records) {
    const keyBuf = Buffer.from(key, "utf8");
    const f32 = Float32Array.from(entry.embedding);
    totalBytes += RECORD_HEADER_BYTES + keyBuf.length + f32.byteLength;
    prepared.push({ keyBuf, f32, updatedAt: entry.updatedAt });
  }

  const out = Buffer.allocUnsafe(totalBytes);
  let offset = 0;

  if (includeHeader) {
    out.write(BIN_MAGIC, 0, 4, "ascii");
    out.writeUInt32LE(CACHE_VERSION, 4);
    offset = HEADER_BYTES;
  }

  for (const item of prepared) {
    out.writeUInt32LE(item.keyBuf.length, offset);
    out.writeUInt32LE(item.f32.length, offset + 4);
    out.writeDoubleLE(item.updatedAt, offset + 8);
    offset += RECORD_HEADER_BYTES;

    item.keyBuf.copy(out, offset);
    offset += item.keyBuf.length;

    out.set(new Uint8Array(item.f32.buffer, item.f32.byteOffset, item.f32.byteLength), offset);
    offset += item.f32.byteLength;
  }

  return out;
}

async function writeFullBinaryCache(): Promise<void> {
  await fs.mkdir(SEMANTIC_CONFIG_DIR, { recursive: true });
  const tmpPath = `${SEMANTIC_EMBEDDINGS_BIN_PATH}.tmp`;
  await fs.writeFile(tmpPath, encodeRecords(entries.entries(), true), { mode: 0o600 });
  await fs.rename(tmpPath, SEMANTIC_EMBEDDINGS_BIN_PATH);
  await fs.chmod(SEMANTIC_EMBEDDINGS_BIN_PATH, 0o600).catch(() => undefined);
}

async function loadFromDisk(): Promise<void> {
  try {
    const buf = await fs.readFile(SEMANTIC_EMBEDDINGS_BIN_PATH);
    if (
      buf.length >= HEADER_BYTES &&
      buf.toString("ascii", 0, 4) === BIN_MAGIC &&
      buf.readUInt32LE(4) === CACHE_VERSION
    ) {
      let offset = HEADER_BYTES;
      while (offset + RECORD_HEADER_BYTES <= buf.length) {
        const keyLen = buf.readUInt32LE(offset);
        const dim = buf.readUInt32LE(offset + 4);
        const updatedAt = buf.readDoubleLE(offset + 8);
        const recordEnd = offset + RECORD_HEADER_BYTES + keyLen + dim * 4;
        // Stop cleanly at last complete record if a previous append was interrupted.
        if (dim === 0 || dim > 65536 || keyLen > 65536 || recordEnd > buf.length) break;

        const key = buf.toString("utf8", offset + RECORD_HEADER_BYTES, offset + RECORD_HEADER_BYTES + keyLen);
        const f32 = new Float32Array(dim);
        new Uint8Array(f32.buffer).set(buf.subarray(offset + RECORD_HEADER_BYTES + keyLen, recordEnd));
        entries.set(key, { embedding: Array.from(f32), updatedAt });
        offset = recordEnd;
      }
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      console.error(`[Semantic] Failed to load binary embedding cache: ${String(error)}`);
    }
  }

  try {
    const raw = await fs.readFile(SEMANTIC_EMBEDDINGS_PATH, "utf8");
    const parsed = JSON.parse(raw) as PersistedEmbeddingCache;
    if (parsed.version === CACHE_VERSION && parsed.entries) {
      for (const [key, entry] of Object.entries(parsed.entries)) {
        if (!entry || !isEmbedding(entry.embedding)) continue;
        const updatedAt = typeof entry.updatedAt === "number" ? entry.updatedAt : 0;
        const existing = entries.get(key);
        if (!existing || updatedAt >= existing.updatedAt) {
          entries.set(key, { embedding: entry.embedding, updatedAt });
        }
      }
      await writeFullBinaryCache();
      await fs.rm(MIGRATED_JSON_PATH, { force: true }).catch(() => undefined);
      await fs.rename(SEMANTIC_EMBEDDINGS_PATH, MIGRATED_JSON_PATH).catch(() => undefined);
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      console.error(`[Semantic] Failed to migrate legacy JSON embedding cache: ${String(error)}`);
    }
  }
}

function ensureLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = loadFromDisk();
  }
  return loadPromise;
}

export async function readPersistedEmbedding(key: string): Promise<number[] | undefined> {
  await ensureLoaded();
  return entries.get(key)?.embedding;
}

export async function writePersistedEmbeddings(
  vectors: { key: string; embedding: number[] }[]
): Promise<void> {
  if (vectors.length === 0) return;

  await ensureLoaded();
  const updatedAt = Date.now();
  const batchRecords: [string, PersistedEmbeddingEntry][] = [];
  for (const vector of vectors) {
    const entry = { embedding: vector.embedding, updatedAt };
    entries.set(vector.key, entry);
    batchRecords.push([vector.key, entry]);
  }

  const task = writeChain.then(async () => {
    await fs.mkdir(SEMANTIC_CONFIG_DIR, { recursive: true });
    let hasValidHeader = false;
    try {
      const stat = await fs.stat(SEMANTIC_EMBEDDINGS_BIN_PATH);
      hasValidHeader = stat.size >= HEADER_BYTES;
    } catch {
      hasValidHeader = false;
    }

    if (!hasValidHeader) {
      await writeFullBinaryCache();
    } else {
      await fs.appendFile(SEMANTIC_EMBEDDINGS_BIN_PATH, encodeRecords(batchRecords, false), {
        mode: 0o600,
      });
    }
  });

  writeChain = task.catch(() => undefined);
  await task;
}

export async function clearPersistedEmbeddings(): Promise<void> {
  await writeChain;
  loadPromise = Promise.resolve();
  entries.clear();
  await Promise.all([
    fs.rm(SEMANTIC_EMBEDDINGS_BIN_PATH, { force: true }).catch(() => undefined),
    fs.rm(`${SEMANTIC_EMBEDDINGS_BIN_PATH}.tmp`, { force: true }).catch(() => undefined),
    fs.rm(SEMANTIC_EMBEDDINGS_PATH, { force: true }).catch(() => undefined),
    fs.rm(`${SEMANTIC_EMBEDDINGS_PATH}.tmp`, { force: true }).catch(() => undefined),
    fs.rm(MIGRATED_JSON_PATH, { force: true }).catch(() => undefined),
  ]);
}
