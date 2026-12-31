import type { IncomingMessage, ServerResponse } from "http";
import { decompileBytecode, type DecompilerOutputKind } from "../../decompiler/run.js";
import { loadDecompilerSettings } from "../../decompiler/settings.js";
import { readJsonBody } from "../body.js";

const ALLOWED_OUTPUT_KINDS = new Set<DecompilerOutputKind>(["ir", "cfg", "ast", "debug"]);

interface DecompileBody {
  bytecode?: unknown;
  builtinAvailable?: unknown;
  builtinSource?: unknown;
  builtinLatencyMs?: unknown;
  clientId?: unknown;
  requestedProvider?: unknown;
  disabledProviders?: unknown;
  outputs?: unknown;
}

function cleanOutputs(value: unknown): DecompilerOutputKind[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const filtered: DecompilerOutputKind[] = [];
  for (const item of value) {
    if (typeof item === "string" && ALLOWED_OUTPUT_KINDS.has(item as DecompilerOutputKind)) {
      const kind = item as DecompilerOutputKind;
      if (!filtered.includes(kind)) filtered.push(kind);
    }
  }
  return filtered.length > 0 ? filtered : undefined;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function cleanString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.length === 0 || value.length > maxLength) return undefined;
  return value;
}

function cleanNumber(value: unknown, min: number, max: number): number | undefined {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return undefined;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const abortController = new AbortController();
  const onResClose = () => {
    if (!res.writableEnded) abortController.abort();
  };
  const onReqAborted = () => {
    abortController.abort();
  };
  res.once("close", onResClose);
  req.once("aborted", onReqAborted);

  try {
    const body = await readJsonBody<DecompileBody>(req);
    const bytecodeBase64 = cleanString(body.bytecode, 50 * 1024 * 1024);
    if (!bytecodeBase64) {
      json(res, 400, { ok: false, error: "Missing bytecode." });
      return;
    }

    const settings = await loadDecompilerSettings();

    const result = await decompileBytecode(settings, {
      bytecodeBase64,
      builtinAvailable: body.builtinAvailable === true,
      builtinSource: cleanString(body.builtinSource, 50 * 1024 * 1024),
      builtinLatencyMs: cleanNumber(body.builtinLatencyMs, 0, 120_000),
      clientId: cleanString(body.clientId, 160),
      requestedProvider: cleanString(body.requestedProvider, 80),
      disabledProviders: Array.isArray(body.disabledProviders) ? body.disabledProviders : undefined,
      outputs: cleanOutputs(body.outputs),
      useDiskCache: true,
      signal: abortController.signal,
    });

    if (abortController.signal.aborted && (res.writableEnded || res.destroyed)) return;
    json(res, result.ok || result.needsBuiltin ? 200 : 502, result);
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode === 413 ? 413 : 400;
    const message = error instanceof Error ? error.message : "Invalid decompile request.";
    json(res, status, { ok: false, error: message });
  } finally {
    res.removeListener("close", onResClose);
    req.removeListener("aborted", onReqAborted);
  }
}
