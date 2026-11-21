export interface LuaExpertDecompilerOptions {
  readonly emitTypeAnnotations: boolean;
  readonly lineInfoMode: "NONE" | "FUNCTION_LEVEL";
}

export const DEFAULT_LUA_EXPERT_OPTIONS: LuaExpertDecompilerOptions = {
  emitTypeAnnotations: true,
  lineInfoMode: "FUNCTION_LEVEL",
};

export type LuaExpertAttemptResult =
  | { readonly kind: "ok"; readonly source: string; readonly durationMs: number }
  | { readonly kind: "rate_limited"; readonly retryAfterMs: number; readonly status: number; readonly durationMs: number }
  | { readonly kind: "failed"; readonly status: number; readonly reason: string; readonly durationMs: number };

type CooldownState =
  | { readonly kind: "ready" }
  | { readonly kind: "cooldown"; readonly untilMs: number; readonly reason: string };

const DEFAULT_LUA_EXPERT_URL = "https://api.lua.expert/v1/decompile";
const DEFAULT_COOLDOWN_MS = 15_000;
const MAX_COOLDOWN_MS = 120_000;

let cooldownState: CooldownState = { kind: "ready" };

function getLuaExpertEndpoint(): string {
  const override = process.env.ROBLOX_MCP_LUA_EXPERT_URL?.trim();
  return override && override.length > 0 ? override : DEFAULT_LUA_EXPERT_URL;
}

export function getLuaExpertCooldown(): { inCooldown: boolean; remainingMs: number; reason?: string } {
  if (cooldownState.kind === "ready") {
    return { inCooldown: false, remainingMs: 0 };
  }
  const remaining = cooldownState.untilMs - Date.now();
  if (remaining <= 0) {
    cooldownState = { kind: "ready" };
    return { inCooldown: false, remainingMs: 0 };
  }
  return { inCooldown: true, remainingMs: remaining, reason: cooldownState.reason };
}

export function isLuaExpertInCooldown(): boolean {
  return getLuaExpertCooldown().inCooldown;
}

export function resetLuaExpertCooldown(): void {
  cooldownState = { kind: "ready" };
}

function parseRetryAfterMs(headerValue: string | null): number {
  if (!headerValue) return DEFAULT_COOLDOWN_MS;
  const seconds = Number(headerValue.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.max(Math.round(seconds * 1000), 1000), MAX_COOLDOWN_MS);
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(Math.max(delta, 1000), MAX_COOLDOWN_MS);
  }
  return DEFAULT_COOLDOWN_MS;
}

function enterCooldown(retryAfterMs: number, reason: string): void {
  cooldownState = {
    kind: "cooldown",
    untilMs: Date.now() + retryAfterMs,
    reason,
  };
}

function isRateLimitBody(text: string): boolean {
  if (text.length >= 250) return false;
  const lower = text.toLowerCase();
  return lower.includes("rate limit") || lower.includes("too many requests");
}

function isValidDecompiledSource(source: string): boolean {
  if (!source || source.length < 5) return false;
  const lower = source.toLowerCase();
  if (lower.startsWith("<!doctype") || lower.startsWith("<html")) return false;
  if (lower.includes("unexpected server error")) return false;
  if (isRateLimitBody(source)) return false;
  return true;
}

export async function callLuaExpertV2(
  bytecodeBase64: string,
  timeoutMs = 15_000,
  options: LuaExpertDecompilerOptions = DEFAULT_LUA_EXPERT_OPTIONS
): Promise<LuaExpertAttemptResult> {
  const activeCooldown = getLuaExpertCooldown();
  if (activeCooldown.inCooldown) {
    return {
      kind: "rate_limited",
      retryAfterMs: activeCooldown.remainingMs,
      status: 429,
      durationMs: 0,
    };
  }

  const t0 = Date.now();
  try {
    const resp = await fetch(getLuaExpertEndpoint(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        script: bytecodeBase64,
        decompilerOptions: options,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await resp.text();
    const durationMs = Date.now() - t0;

    if (resp.status === 429 || isRateLimitBody(text)) {
      const retryAfterMs = parseRetryAfterMs(resp.headers.get("retry-after"));
      enterCooldown(retryAfterMs, `http_${resp.status}`);
      return { kind: "rate_limited", retryAfterMs, status: resp.status, durationMs };
    }

    if (!resp.ok) {
      return { kind: "failed", status: resp.status, reason: `http_${resp.status}`, durationMs };
    }

    if (!isValidDecompiledSource(text)) {
      return { kind: "failed", status: resp.status, reason: "invalid_response", durationMs };
    }

    return { kind: "ok", source: text, durationMs };
  } catch (err) {
    const message = err instanceof Error ? err.name : "network_error";
    return { kind: "failed", status: 0, reason: message, durationMs: Date.now() - t0 };
  }
}
