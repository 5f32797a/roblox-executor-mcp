import { getCached, putCached, recordHit, recordMiss, recordWin, hashBytecode } from "./cache.js";
import { tryMirror, canRedirectToMirror } from "./github-mirror.js";
import { raceProviders } from "./providers.js";

interface DecompileRequest {
  bytecodeBase64: string;
  scriptPath?: string;
  forceRefresh?: boolean;
}

interface DecompileResponse {
  source: string;
  provider: string;
  fromCache: boolean;
  durationMs: number;
  hash: string;
}

export async function orchestrateDecompile(req: DecompileRequest): Promise<DecompileResponse> {
  const t0 = Date.now();
  const bytecode = Buffer.from(req.bytecodeBase64, "base64");
  const hash = hashBytecode(bytecode);

  // Step 1: cache
  if (!req.forceRefresh) {
    const hit = getCached(hash);
    if (hit) {
      recordHit();
      return {
        source: hit.source,
        provider: hit.provider + " (cached)",
        fromCache: true,
        durationMs: Date.now() - t0,
        hash,
      };
    }
  }
  recordMiss();

  // Step 2: GitHub mirror for CoreScripts / PlayerModule
  if (req.scriptPath && canRedirectToMirror(req.scriptPath)) {
    const mirror = await tryMirror(req.scriptPath);
    if (mirror) {
      const entry = {
        source: mirror.source,
        provider: "github-mirror",
        decompiledAt: Date.now(),
        durationMs: Date.now() - t0,
        scriptPath: req.scriptPath,
        bytes: bytecode.length,
      };
      putCached(hash, entry);
      recordWin("github-mirror");
      return { source: mirror.source, provider: "github-mirror", fromCache: false, durationMs: Date.now() - t0, hash };
    }
  }

  // Step 3: race the three providers
  const winner = await raceProviders(bytecode, 30000);
  if (winner) {
    const wrapped = `-- Decompiled with ${winner.provider} (server-side race winner)\n${winner.source}`;
    const entry = {
      source: wrapped,
      provider: winner.provider,
      decompiledAt: Date.now(),
      durationMs: Date.now() - t0,
      scriptPath: req.scriptPath,
      bytes: bytecode.length,
    };
    putCached(hash, entry);
    recordWin(winner.provider);
    return { source: wrapped, provider: winner.provider, fromCache: false, durationMs: Date.now() - t0, hash };
  }

  // Step 4: all failed
  const fail = `-- All decompile providers failed for ${req.scriptPath ?? "unknown script"}\n-- Bytecode hash: ${hash}\n-- Try again later or use bytecode disassembler`;
  return { source: fail, provider: "none", fromCache: false, durationMs: Date.now() - t0, hash };
}
