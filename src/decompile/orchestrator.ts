import {
  getCached,
  putCached,
  recordHit,
  recordMiss,
  recordWin,
  recordFallbackSave,
  recordFallbackUpgrade,
  hashBytecode,
  type CacheEntry,
} from "./cache.js";
import { tryMirror, canRedirectToMirror } from "./github-mirror.js";
import { callLuaExpertV2, getLuaExpertCooldown } from "./providers.js";

export type DecompileMode = "bulk" | "interactive";
export type FallbackReason = "rate_limited" | "cooldown" | "provider_failed";

export interface DecompileRequest {
  bytecodeBase64: string;
  scriptPath?: string;
  forceRefresh?: boolean;
  upgradeFallback?: boolean;
  mode?: DecompileMode;
}

export interface DecompileResponse {
  source: string;
  provider: string;
  fromCache: boolean;
  isFallback: boolean;
  durationMs: number;
  hash: string;
  fallbackReason?: FallbackReason;
  cooldownRemainingMs?: number;
}

export interface StoreFallbackRequest {
  bytecodeBase64: string;
  source: string;
  provider: string;
  scriptPath?: string;
  durationMs?: number;
}

export interface StoreFallbackResponse {
  ok: boolean;
  skippedOverwrite: boolean;
  hash: string;
  provider: string;
  isFallback: boolean;
}

const BULK_TIMEOUT_MS = 9_000;
const INTERACTIVE_TIMEOUT_MS = 18_000;

function formatCachedResponse(
  hit: CacheEntry,
  hash: string,
  durationMs: number,
  fallbackReason?: FallbackReason,
  cooldownRemainingMs?: number
): DecompileResponse {
  return {
    source: hit.source,
    provider: `${hit.provider} (cached)`,
    fromCache: true,
    isFallback: hit.isFallback === true,
    durationMs,
    hash,
    ...(fallbackReason ? { fallbackReason } : {}),
    ...(cooldownRemainingMs !== undefined ? { cooldownRemainingMs } : {}),
  };
}

export async function orchestrateDecompile(req: DecompileRequest): Promise<DecompileResponse> {
  const t0 = Date.now();
  const bytecode = Buffer.from(req.bytecodeBase64, "base64");
  const hash = hashBytecode(bytecode);

  const cached = !req.forceRefresh ? getCached(hash) : null;
  if (cached) {
    const cachedIsFallback = cached.isFallback === true;
    if (!cachedIsFallback || !req.upgradeFallback) {
      recordHit();
      return formatCachedResponse(cached, hash, Date.now() - t0);
    }
  } else {
    recordMiss();
  }

  if (req.scriptPath && canRedirectToMirror(req.scriptPath)) {
    const mirror = await tryMirror(req.scriptPath);
    if (mirror) {
      putCached(hash, {
        source: mirror.source,
        provider: "github-mirror",
        decompiledAt: Date.now(),
        durationMs: Date.now() - t0,
        scriptPath: req.scriptPath,
        bytes: bytecode.length,
        isFallback: false,
      });
      recordWin("github-mirror");
      return {
        source: mirror.source,
        provider: "github-mirror",
        fromCache: false,
        isFallback: false,
        durationMs: Date.now() - t0,
        hash,
      };
    }
  }

  const cooldown = getLuaExpertCooldown();
  if (cooldown.inCooldown) {
    if (cached) {
      recordHit();
      return formatCachedResponse(cached, hash, Date.now() - t0, "cooldown", cooldown.remainingMs);
    }
    return {
      source: "",
      provider: "none",
      fromCache: false,
      isFallback: false,
      durationMs: Date.now() - t0,
      hash,
      fallbackReason: "cooldown",
      cooldownRemainingMs: cooldown.remainingMs,
    };
  }

  const timeoutMs = req.mode === "bulk" ? BULK_TIMEOUT_MS : INTERACTIVE_TIMEOUT_MS;
  const attempt = await callLuaExpertV2(req.bytecodeBase64, timeoutMs);

  if (attempt.kind === "ok") {
    const wrapped = `-- Decompiled with lua.expert v2\n${attempt.source}`;
    if (cached?.isFallback === true) {
      recordFallbackUpgrade();
    }
    putCached(hash, {
      source: wrapped,
      provider: "lua.expert-v2",
      decompiledAt: Date.now(),
      durationMs: Date.now() - t0,
      scriptPath: req.scriptPath,
      bytes: bytecode.length,
      isFallback: false,
    });
    recordWin("lua.expert-v2");
    return {
      source: wrapped,
      provider: "lua.expert-v2",
      fromCache: false,
      isFallback: false,
      durationMs: Date.now() - t0,
      hash,
    };
  }

  const reason: FallbackReason = attempt.kind === "rate_limited" ? "rate_limited" : "provider_failed";
  const nextCooldown = getLuaExpertCooldown();

  if (cached) {
    recordHit();
    return formatCachedResponse(
      cached,
      hash,
      Date.now() - t0,
      reason,
      nextCooldown.inCooldown ? nextCooldown.remainingMs : undefined
    );
  }

  return {
    source: "",
    provider: "none",
    fromCache: false,
    isFallback: false,
    durationMs: Date.now() - t0,
    hash,
    fallbackReason: reason,
    ...(nextCooldown.inCooldown ? { cooldownRemainingMs: nextCooldown.remainingMs } : {}),
  };
}

export function storeFallbackDecompile(req: StoreFallbackRequest): StoreFallbackResponse {
  const bytecode = Buffer.from(req.bytecodeBase64, "base64");
  const hash = hashBytecode(bytecode);
  const existing = getCached(hash);

  // Preserve higher-quality primary decompiler entries if they already exist for this bytecode.
  if (existing && existing.isFallback !== true) {
    return {
      ok: true,
      skippedOverwrite: true,
      hash,
      provider: existing.provider,
      isFallback: false,
    };
  }

  putCached(hash, {
    source: req.source,
    provider: req.provider,
    decompiledAt: Date.now(),
    durationMs: req.durationMs ?? 0,
    scriptPath: req.scriptPath,
    bytes: bytecode.length,
    isFallback: true,
  });
  recordFallbackSave(req.provider);

  return {
    ok: true,
    skippedOverwrite: false,
    hash,
    provider: req.provider,
    isFallback: true,
  };
}
