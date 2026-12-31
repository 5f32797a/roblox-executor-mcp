import {
  DEFAULT_DECOMPILER_RUNTIME_SETTINGS,
  DEFAULT_PROVIDER_TIMEOUTS_MS,
  isCustomDecompilerProviderId,
  isDecompilerProviderId,
  type DecompilerProviderId,
  type DecompilerProviderSettings,
  type DecompilerRuntimeSettings,
  type DecompilerSettings,
} from "./settings.js";
import {
  getDecompilerProviderStatus,
  recordDecompilerProviderFailure,
  recordDecompilerProviderSuccess,
  shouldSkipDecompilerProvider,
} from "./health.js";
import { compileCustomDecompilerWorkflow } from "./custom-workflow.js";
import {
  getCached,
  hashBytecode,
  putCached,
  recordFallbackSave,
  recordFallbackUpgrade,
  recordHit,
  recordMiss,
  recordWin,
} from "../decompile/cache.js";

export type DecompilerOutputKind = "ir" | "cfg" | "ast" | "debug";

export interface DecompileProviderOutputs {
  resultCode?: string;
  irOutput?: string;
  cfg?: unknown;
  ast?: unknown;
  debug?: unknown;
  timingStatistics?: string;
}

export interface DecompileInput {
  bytecodeBase64: string;
  builtinAvailable?: boolean;
  builtinSource?: string;
  builtinLatencyMs?: number;
  clientId?: string;
  requestedProvider?: string;
  disabledProviders?: unknown[];
  outputs?: DecompilerOutputKind[];
  useDiskCache?: boolean;
  signal?: AbortSignal;
}

export interface DecompileResult {
  ok: boolean;
  source?: string;
  providerId?: DecompilerProviderId;
  outputs?: DecompileProviderOutputs;
  attempts: string[];
  attemptedProviders: DecompilerProviderId[];
  error?: string;
  needsBuiltin?: boolean;
}

interface ProviderRunResult {
  ok: boolean;
  result?: string;
  outputs?: DecompileProviderOutputs;
  error?: string;
  statusCode?: number;
  retryAfterMs?: number;
  connectionRefused?: boolean;
  timedOut?: boolean;
  aborted?: boolean;
  latencyMs: number;
}

const ENDPOINT_BRIDGE_HOST_TOKEN = "{{BridgeHost}}";
const MAX_ERROR_BODY_CHARS = 600;
const LUA_EXPERT_MIN_INTERVAL_MS = 150;
const ORACLE_MIN_INTERVAL_MS = 0;
const LOAD_IDLE_RESET_MS = 5000;
let luaExpertLastCallAt = 0;
let luaExpertQueue: Promise<void> = Promise.resolve();
let oracleLastCallAt = 0;
let oracleQueue: Promise<void> = Promise.resolve();

interface ProviderLoadState {
  active: number;
  recentAssignments: number;
  lastAssignedAtMs: number;
}

const providerLoadById = new Map<DecompilerProviderId, ProviderLoadState>();

function providerDisplayName(id: DecompilerProviderId, provider: DecompilerProviderSettings): string {
  if (id === "sunberry") return "Sunberry";
  if (id === "luaexpert") return "lua.expert";
  if (id === "shiny") return provider.options.mode === "hosted" ? "Shiny hosted" : "Shiny";
  if (id === "oracle") return "Oracle";
  if (id === "konstant") return "Konstant";
  if (id === "fission") return "Fission";
  if (isCustomDecompilerProviderId(id)) {
    const name = provider.options.name;
    return typeof name === "string" && name.trim()
      ? name.trim().replace(/\s+/g, " ").slice(0, 80)
      : "custom provider";
  }
  return "built-in";
}

function providerLoad(id: DecompilerProviderId): ProviderLoadState {
  let load = providerLoadById.get(id);
  const now = Date.now();
  if (!load) {
    load = { active: 0, recentAssignments: 0, lastAssignedAtMs: 0 };
    providerLoadById.set(id, load);
  }
  if (load.active === 0 && now - load.lastAssignedAtMs > LOAD_IDLE_RESET_MS) {
    load.recentAssignments = 0;
  }
  return load;
}

function startProviderAttempt(id: DecompilerProviderId): () => void {
  const load = providerLoad(id);
  load.active += 1;
  load.recentAssignments += 1;
  load.lastAssignedAtMs = Date.now();

  return () => {
    const current = providerLoad(id);
    current.active = Math.max(0, current.active - 1);
  };
}

function providerLoadScore(id: DecompilerProviderId): number {
  const load = providerLoad(id);
  return load.active * 1000 + load.recentAssignments;
}

function cleanDisabledProviders(value: unknown[] | undefined): Set<DecompilerProviderId> {
  const disabled = new Set<DecompilerProviderId>();
  if (!Array.isArray(value)) return disabled;
  for (const item of value) {
    if (isDecompilerProviderId(item)) disabled.add(item);
  }
  return disabled;
}

function orderProvidersForRequest(
  candidates: DecompilerProviderId[],
  runtime: DecompilerRuntimeSettings,
  requestedProvider: DecompilerProviderId | null,
  clientId = "server"
): DecompilerProviderId[] {
  if (requestedProvider && candidates.includes(requestedProvider)) {
    return [requestedProvider, ...candidates.filter((id) => id !== requestedProvider)];
  }

  const firstCandidate = candidates[0];
  if (
    runtime.loadBalanceSlowProviders === false ||
    !firstCandidate ||
    getDecompilerProviderStatus(firstCandidate, clientId) !== "slow"
  ) {
    return candidates;
  }

  const priorityIndex = new Map(candidates.map((id, index) => [id, index]));
  return [...candidates].sort((left, right) => {
    const leftScore = providerLoadScore(left);
    const rightScore = providerLoadScore(right);
    if (leftScore !== rightScore) return leftScore - rightScore;
    return (priorityIndex.get(left) ?? 0) - (priorityIndex.get(right) ?? 0);
  });
}

function resolveProviderEndpoint(endpoint: string): string {
  return endpoint.replaceAll(ENDPOINT_BRIDGE_HOST_TOKEN, "localhost");
}

function truncateErrorBody(body: string): string {
  return body.length > MAX_ERROR_BODY_CHARS
    ? `${body.slice(0, MAX_ERROR_BODY_CHARS)}...(truncated)`
    : body;
}

function bufferToArrayBuffer(buffer: Buffer): ArrayBuffer {
  const bytes = new Uint8Array(buffer.byteLength);
  bytes.set(buffer);
  return bytes.buffer;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForQueueTurn(previous: Promise<void>, signal?: AbortSignal, deadline?: number): Promise<"ready" | "aborted" | "deadline"> {
  if (signal?.aborted) return Promise.resolve("aborted");
  if (deadline !== undefined && Date.now() >= deadline) return Promise.resolve("deadline");

  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (state: "ready" | "aborted" | "deadline") => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(state);
    };
    const onAbort = () => finish("aborted");
    signal?.addEventListener("abort", onAbort, { once: true });
    if (deadline !== undefined) {
      timer = setTimeout(() => finish("deadline"), Math.max(0, deadline - Date.now()));
    }
    previous.then(() => finish("ready"), () => finish("ready"));
  });
}

async function runInSerialQueue(
  queueRef: {
    get(): Promise<void>;
    set(next: Promise<void>): void;
    getLastCallAt(): number;
    setLastCallAt(ts: number): void;
  },
  minIntervalMs: number,
  run: (remainingMs: number) => Promise<ProviderRunResult>,
  timeoutMs: number,
  signal?: AbortSignal,
  deadline?: number
): Promise<ProviderRunResult> {
  const effectiveDeadline = deadline ?? Date.now() + timeoutMs;
  const previous = queueRef.get();
  let release: () => void = () => undefined;
  queueRef.set(new Promise<void>((resolve) => {
    release = resolve;
  }));

  const turn = await waitForQueueTurn(previous, signal, effectiveDeadline);
  if (turn !== "ready") {
    previous.finally(release);
    return turn === "aborted"
      ? { ok: false, error: "Request aborted.", aborted: true, latencyMs: 0 }
      : { ok: false, error: "Overall decompile deadline reached while queued.", timedOut: true, latencyMs: 0 };
  }

  let didFetch = false;
  try {
    if (signal?.aborted) {
      return { ok: false, error: "Request aborted.", aborted: true, latencyMs: 0 };
    }
    const waitMs = Math.max(0, minIntervalMs - (Date.now() - queueRef.getLastCallAt()));
    if (waitMs > 0) {
      if (Date.now() + waitMs >= effectiveDeadline) {
        return { ok: false, error: "Overall decompile deadline reached while queued.", timedOut: true, latencyMs: 0 };
      }
      await delay(waitMs, signal);
    }
    if (signal?.aborted) {
      return { ok: false, error: "Request aborted.", aborted: true, latencyMs: 0 };
    }
    const remainingMs = Math.min(timeoutMs, effectiveDeadline - Date.now());
    if (remainingMs <= 0) {
      return { ok: false, error: "Overall decompile deadline reached while queued.", timedOut: true, latencyMs: 0 };
    }
    didFetch = true;
    return await run(remainingMs);
  } finally {
    if (didFetch) queueRef.setLastCallAt(Date.now());
    release();
  }
}

const luaExpertQueueRef = {
  get: () => luaExpertQueue,
  set: (next: Promise<void>) => { luaExpertQueue = next; },
  getLastCallAt: () => luaExpertLastCallAt,
  setLastCallAt: (ts: number) => { luaExpertLastCallAt = ts; },
};

const oracleQueueRef = {
  get: () => oracleQueue,
  set: (next: Promise<void>) => { oracleQueue = next; },
  getLastCallAt: () => oracleLastCallAt,
  setLastCallAt: (ts: number) => { oracleLastCallAt = ts; },
};

function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(600_000, Math.round(seconds * 1000));
    }
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(600_000, Math.max(0, dateMs - Date.now()));
  }
  return undefined;
}

function isConnectionRefusedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; message?: unknown; cause?: unknown };
  if (err.code === "ECONNREFUSED") return true;
  if (typeof err.message === "string" && err.message.includes("ECONNREFUSED")) return true;
  const cause = err.cause;
  if (cause && typeof cause === "object") {
    const c = cause as { code?: unknown; errors?: unknown };
    if (c.code === "ECONNREFUSED") return true;
    if (Array.isArray(c.errors)) {
      return c.errors.some(
        (inner) => inner && typeof inner === "object" && (inner as { code?: unknown }).code === "ECONNREFUSED"
      );
    }
  }
  return false;
}

export function normalizeFissionEndpoint(endpoint: string): string {
  const resolved = resolveProviderEndpoint(endpoint);
  try {
    const url = new URL(resolved);
    if (url.pathname.replace(/\/+$/, "") === "/luau/decompile") {
      url.pathname = "/decompile";
    }
    return url.toString().replace(/\/+$/, "");
  } catch {
    return resolved.replace(/\/luau\/decompile\/?$/i, "/decompile");
  }
}

export function stripFissionCommentBlocks(source: string): string {
  // Strip Fission file header comment block and per-function Function Information blocks
  // only when they appear as standalone Luau long comments, leaving code and user comments intact.
  const withoutHeader = source.replace(
    /^--\[\[[ \t]*\r?\n[ \t]*Decompiled with the Fission decompiler[^\n]*\r?\n[\s\S]*?\r?\n[ \t]*\]\][ \t]*\r?\n?/,
    ""
  );
  return withoutHeader.replace(
    /^[ \t]*--\[\[[ \t]*\r?\n[ \t]*Fission ~~ Function Information:[\s\S]*?\r?\n[ \t]*\]\][ \t]*\r?\n?/gm,
    ""
  );
}

async function withLuaExpertRateLimit(
  run: (remainingMs: number) => Promise<ProviderRunResult>,
  timeoutMs: number,
  signal?: AbortSignal,
  deadline?: number
): Promise<ProviderRunResult> {
  return runInSerialQueue(luaExpertQueueRef, LUA_EXPERT_MIN_INTERVAL_MS, run, timeoutMs, signal, deadline);
}

function withQuery(endpoint: string, params: Record<string, string | number | null | undefined>): string {
  try {
    const url = new URL(endpoint);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  } catch {
    const parts = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    if (parts.length === 0) return endpoint;
    return `${endpoint}${endpoint.includes("?") ? "&" : "?"}${parts.join("&")}`;
  }
}

async function fetchText(
  url: string,
  init: Omit<RequestInit, "signal">,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<ProviderRunResult> {
  if (externalSignal?.aborted) {
    return {
      ok: false,
      error: "Request aborted.",
      aborted: true,
      latencyMs: 0,
    };
  }
  const startedAt = Date.now();
  const controller = new AbortController();
  let timedOutByTimer = false;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    timedOutByTimer = true;
    controller.abort();
  }, Math.max(1, timeoutMs));

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const body = await response.text();
    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return {
        ok: false,
        error: `HTTP ${response.status}: ${truncateErrorBody(body)}`,
        statusCode: response.status,
        retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
        latencyMs,
      };
    }

    return {
      ok: true,
      result: body.replaceAll(String.fromCharCode(0x00CD), " "),
      statusCode: response.status,
      latencyMs,
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const aborted = Boolean(externalSignal?.aborted);
    const timedOut = !aborted && timedOutByTimer && error instanceof Error && error.name === "AbortError";
    const connectionRefused = !aborted && !timedOut && isConnectionRefusedError(error);
    return {
      ok: false,
      error: aborted
        ? "Request aborted."
        : timedOut
          ? `Timed out after ${Math.round(timeoutMs / 100) / 10}s.`
          : error instanceof Error
            ? error.message
            : String(error),
      timedOut,
      aborted,
      connectionRefused,
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

async function runLuaExpert(
  provider: DecompilerProviderSettings,
  bytecodeBase64: string,
  timeoutMs: number,
  signal?: AbortSignal,
  deadline?: number
): Promise<ProviderRunResult> {
  const rawOpts = provider.options ?? {};
  const nested =
    rawOpts.decompilerOptions &&
    typeof rawOpts.decompilerOptions === "object" &&
    !Array.isArray(rawOpts.decompilerOptions)
      ? (rawOpts.decompilerOptions as Record<string, unknown>)
      : rawOpts;
  const decompilerOptions: Record<string, unknown> = {
    emitTypeAnnotations: true,
    ...nested,
  };
  return withLuaExpertRateLimit(
    (remainingMs) =>
      fetchText(
        resolveProviderEndpoint(provider.endpoint),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ script: bytecodeBase64, decompilerOptions }),
        },
        remainingMs,
        signal
      ),
    timeoutMs,
    signal,
    deadline
  );
}

async function runFission(
  provider: DecompilerProviderSettings,
  bytecodeBase64: string,
  timeoutMs: number,
  outputs?: DecompilerOutputKind[],
  signal?: AbortSignal
): Promise<ProviderRunResult> {
  const mode = provider.options.mode === "vanilla" ? "vanilla" : "roblox";
  const payload: Record<string, unknown> = {
    mode,
    bytecode: bytecodeBase64,
    timeout: Math.max(1, Math.ceil(timeoutMs / 1000)),
  };
  if (outputs && outputs.length > 0) {
    payload.outputs = outputs;
  }

  const response = await fetchText(
    normalizeFissionEndpoint(provider.endpoint),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    timeoutMs,
    signal
  );
  if (!response.ok || typeof response.result !== "string") return response;

  let parsed: unknown;
  try {
    parsed = JSON.parse(response.result);
  } catch {
    return {
      ...response,
      ok: false,
      result: undefined,
      error: "Fission returned invalid JSON.",
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ...response,
      ok: false,
      result: undefined,
      error: "Fission returned an unexpected response payload.",
    };
  }

  const body = parsed as Record<string, unknown>;
  if (body.ok === false) {
    return {
      ...response,
      ok: false,
      result: undefined,
      error: typeof body.error === "string" && body.error ? body.error : "Fission decompilation failed.",
    };
  }

  const result = body.result && typeof body.result === "object" && !Array.isArray(body.result)
    ? (body.result as Record<string, unknown>)
    : undefined;
  const rawOutput = typeof result?.decompilationOutput === "string" ? result.decompilationOutput : undefined;
  const resultCode = typeof result?.resultCode === "string" ? result.resultCode : undefined;
  if (rawOutput === undefined) {
    return {
      ...response,
      ok: false,
      result: undefined,
      error: `Fission response did not contain result.decompilationOutput${resultCode ? ` (resultCode: ${resultCode})` : ""}.`,
    };
  }
  if (resultCode && resultCode !== "Success" && rawOutput === "") {
    return {
      ...response,
      ok: false,
      result: undefined,
      error: `Fission failed with resultCode: ${resultCode}.`,
    };
  }

  const stripBanners = provider.options.stripFissionBanners !== false;
  const source = stripBanners ? stripFissionCommentBlocks(rawOutput) : rawOutput;

  const extraOutputs: DecompileProviderOutputs = {};
  if (resultCode) extraOutputs.resultCode = resultCode;
  if (typeof result?.irOutput === "string" && result.irOutput !== "") extraOutputs.irOutput = result.irOutput;
  if (typeof result?.timingStatistics === "string" && result.timingStatistics !== "") {
    extraOutputs.timingStatistics = result.timingStatistics;
  }
  if (result?.cfg !== undefined && result.cfg !== "") extraOutputs.cfg = result.cfg;
  if (result?.ast !== undefined && result.ast !== "") extraOutputs.ast = result.ast;
  if (result?.debug !== undefined && result.debug !== "") extraOutputs.debug = result.debug;

  return {
    ...response,
    result: source,
    ...(Object.keys(extraOutputs).length > 0 ? { outputs: extraOutputs } : {}),
  };
}

async function runSunberry(
  provider: DecompilerProviderSettings,
  bytecodeBase64: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<ProviderRunResult> {
  const core = provider.options.core === "old" ? "old" : "next";
  const url = withQuery(resolveProviderEndpoint(provider.endpoint), { core });
  const response = await fetchText(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: bytecodeBase64,
    },
    timeoutMs,
    signal
  );
  if (!response.ok || typeof response.result !== "string") return response;
  // Sunberry returns HTTP 200 with a "-- sunberry: can't read bytecode: ..." comment on invalid bytecode.
  if (/^\s*--\s*sunberry:\s*can't read bytecode:/i.test(response.result)) {
    return {
      ...response,
      ok: false,
      result: undefined,
      statusCode: 400,
      error: response.result.trim(),
    };
  }
  return response;
}

async function runPlainBase64(
  provider: DecompilerProviderSettings,
  bytecodeBase64: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<ProviderRunResult> {
  return fetchText(
    resolveProviderEndpoint(provider.endpoint),
    {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: bytecodeBase64,
    },
    timeoutMs,
    signal
  );
}

async function runPlainBytecode(
  provider: DecompilerProviderSettings,
  bytecode: Buffer,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<ProviderRunResult> {
  return fetchText(
    resolveProviderEndpoint(provider.endpoint),
    {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: bufferToArrayBuffer(bytecode),
    },
    timeoutMs,
    signal
  );
}

async function runOracle(
  provider: DecompilerProviderSettings,
  bytecodeBase64: string,
  timeoutMs: number,
  signal?: AbortSignal,
  deadline?: number
): Promise<ProviderRunResult> {
  if (!provider.apiKey) {
    return {
      ok: false,
      error: "Oracle API key is not configured.",
      latencyMs: 0,
    };
  }

  const url = withQuery(resolveProviderEndpoint(provider.endpoint), {
    version: provider.version,
  });

  return runInSerialQueue(
    oracleQueueRef,
    ORACLE_MIN_INTERVAL_MS,
    (remainingMs) =>
      fetchText(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${provider.apiKey}`,
          },
          body: JSON.stringify({
            script: bytecodeBase64,
            decompilerOptions: provider.options,
          }),
        },
        remainingMs,
        signal
      ),
    timeoutMs,
    signal,
    deadline
  );
}

function customOptionString(
  provider: DecompilerProviderSettings,
  key: string,
  fallback: string
): string {
  const value = provider.options[key];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function customOptionTemplate(
  provider: DecompilerProviderSettings,
  key: string,
  fallback: string
): string {
  const value = provider.options[key];
  return typeof value === "string" ? value : fallback;
}

function customHeaders(provider: DecompilerProviderSettings): Record<string, string> {
  const configured = provider.options.headers;
  const headers: Record<string, string> = {};
  if (configured && typeof configured === "object" && !Array.isArray(configured)) {
    for (const [name, value] of Object.entries(configured)) {
      if (typeof value === "string" && name.trim()) headers[name.trim()] = value;
    }
  }

  if (provider.apiKey) {
    const configuredHeader = provider.options.apiKeyHeader;
    const header = typeof configuredHeader === "string"
      ? configuredHeader.trim()
      : "Authorization";
    if (!header) return headers;
    const configuredPrefix = provider.options.apiKeyPrefix;
    const prefix = typeof configuredPrefix === "string" ? configuredPrefix.trim() : "Bearer";
    const existingHeader = Object.keys(headers).find(
      (name) => name.toLowerCase() === header.toLowerCase()
    );
    if (existingHeader) delete headers[existingHeader];
    headers[header] = prefix ? `${prefix} ${provider.apiKey}` : provider.apiKey;
  }
  return headers;
}

type CustomTemplateValue = string | Buffer;

function customTemplateVariables(
  provider: DecompilerProviderSettings,
  bytecode: Buffer,
  bytecodeBase64: string
): Record<string, CustomTemplateValue> {
  const values: Record<string, CustomTemplateValue> = { api_key: provider.apiKey };
  const configured = provider.options.requestVariables;
  if (!Array.isArray(configured)) return values;
  for (const item of configured) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const name = (item as Record<string, unknown>).name;
    const value = (item as Record<string, unknown>).value;
    if (typeof name !== "string") continue;
    if (value === "bytecode") values[name] = bytecode;
    else if (value === "base64") values[name] = bytecodeBase64;
  }
  return values;
}

function renderCustomTemplate(
  template: string,
  values: Record<string, CustomTemplateValue>
): string {
  return template.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (_match, name: string) => {
    const value = values[name];
    const text = Buffer.isBuffer(value) ? value.toString("base64") : String(value ?? "");
    return JSON.stringify(text).slice(1, -1);
  });
}

function renderCustomHeadersTemplate(
  template: string,
  values: Record<string, CustomTemplateValue>
): Record<string, string> {
  const parsed: unknown = JSON.parse(renderCustomTemplate(template, values));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Rendered request headers must be a JSON object.");
  }
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(parsed)) {
    if (typeof value !== "string") throw new Error("Rendered request header values must be strings.");
    if (name.trim()) headers[name.trim()] = value;
  }
  return headers;
}

function renderCustomBodyTemplate(
  template: string,
  values: Record<string, CustomTemplateValue>
): { body: BodyInit; binary: boolean } {
  const exact = /^\s*\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}\s*$/.exec(template);
  const exactValue = exact ? values[exact[1]] : undefined;
  if (Buffer.isBuffer(exactValue)) {
    return { body: bufferToArrayBuffer(exactValue), binary: true };
  }
  return { body: renderCustomTemplate(template, values), binary: false };
}

function setDefaultHeader(
  headers: Record<string, string>,
  name: string,
  value: string
): void {
  const exists = Object.keys(headers).some(
    (header) => header.toLowerCase() === name.toLowerCase()
  );
  if (!exists) headers[name] = value;
}

function valueAtJsonPath(value: unknown, path: string): unknown {
  if (!path) return value;
  let current = value;
  for (const segment of path.split(".").filter(Boolean)) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

async function runCustom(
  provider: DecompilerProviderSettings,
  bytecode: Buffer,
  bytecodeBase64: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<ProviderRunResult> {
  let effectiveProvider = provider;
  try {
    const workflow = compileCustomDecompilerWorkflow(provider.options.workflow);
    if (workflow) {
      effectiveProvider = {
        ...provider,
        endpoint: workflow.endpoint,
        options: { ...provider.options, ...workflow },
      };
    }
  } catch (error) {
    return {
      ok: false,
      error: `Invalid custom provider workflow: ${error instanceof Error ? error.message : String(error)}`,
      latencyMs: 0,
    };
  }

  const requestFormat = customOptionString(effectiveProvider, "requestFormat", "json-script");
  const headers = customHeaders(effectiveProvider);
  let body: BodyInit;

  if (requestFormat === "template") {
    const values = customTemplateVariables(effectiveProvider, bytecode, bytecodeBase64);
    const headersTemplate = customOptionTemplate(effectiveProvider, "requestHeadersTemplate", "{}");
    const bodyTemplate = customOptionTemplate(effectiveProvider, "requestBodyTemplate", "");
    try {
      Object.assign(headers, renderCustomHeadersTemplate(headersTemplate, values));
      const rendered = renderCustomBodyTemplate(bodyTemplate, values);
      body = rendered.body;
      if (rendered.binary) setDefaultHeader(headers, "Content-Type", "application/octet-stream");
      else {
        try {
          JSON.parse(String(body));
          setDefaultHeader(headers, "Content-Type", "application/json");
        } catch {
          setDefaultHeader(headers, "Content-Type", "text/plain");
        }
      }
    } catch (error) {
      return {
        ok: false,
        error: `Could not render custom request template: ${error instanceof Error ? error.message : String(error)}`,
        latencyMs: 0,
      };
    }
  } else if (requestFormat === "plain-base64") {
    setDefaultHeader(headers, "Content-Type", "text/plain");
    body = bytecodeBase64;
  } else if (requestFormat === "plain-bytecode") {
    setDefaultHeader(headers, "Content-Type", "application/octet-stream");
    body = bufferToArrayBuffer(bytecode);
  } else if (requestFormat === "json-script") {
    setDefaultHeader(headers, "Content-Type", "application/json");
    const requestField = customOptionString(effectiveProvider, "requestField", "script");
    body = JSON.stringify({ [requestField]: bytecodeBase64 });
  } else {
    return {
      ok: false,
      error: `Unsupported custom request format: ${requestFormat}`,
      latencyMs: 0,
    };
  }

  const result = await fetchText(
    resolveProviderEndpoint(effectiveProvider.endpoint),
    { method: "POST", headers, body },
    timeoutMs,
    signal
  );
  if (!result.ok || typeof result.result !== "string") return result;

  if (customOptionString(effectiveProvider, "responseFormat", "text") !== "json") {
    return result;
  }

  try {
    const parsed: unknown = JSON.parse(result.result);
    const responseField = customOptionString(effectiveProvider, "responseField", "source");
    const source = valueAtJsonPath(parsed, responseField);
    if (typeof source !== "string") {
      return {
        ...result,
        ok: false,
        result: undefined,
        error: `Custom provider JSON response did not contain a string at "${responseField}".`,
      };
    }
    return { ...result, result: source };
  } catch {
    return {
      ...result,
      ok: false,
      result: undefined,
      error: "Custom provider returned invalid JSON.",
    };
  }
}

async function runProvider(options: {
  id: DecompilerProviderId;
  provider: DecompilerProviderSettings;
  bytecode: Buffer;
  bytecodeBase64: string;
  builtinSource?: string;
  builtinLatencyMs?: number;
  outputs?: DecompilerOutputKind[];
  timeoutMs: number;
  signal?: AbortSignal;
  deadline?: number;
}): Promise<ProviderRunResult> {
  const startedAt = Date.now();

  if (options.id === "builtin") {
    if (!options.builtinSource) {
      return {
        ok: false,
        error: "Executor built-in decompile is unavailable or returned no source.",
        latencyMs: Date.now() - startedAt,
      };
    }
    return {
      ok: true,
      result: options.builtinSource,
      latencyMs: options.builtinLatencyMs ?? Date.now() - startedAt,
    };
  }

  if (options.id === "sunberry") {
    return runSunberry(
      options.provider,
      options.bytecodeBase64,
      options.timeoutMs,
      options.signal
    );
  }
  if (options.id === "luaexpert") {
    return runLuaExpert(
      options.provider,
      options.bytecodeBase64,
      options.timeoutMs,
      options.signal,
      options.deadline
    );
  }
  if (options.id === "fission") {
    return runFission(
      options.provider,
      options.bytecodeBase64,
      options.timeoutMs,
      options.outputs,
      options.signal
    );
  }
  if (options.id === "shiny") {
    return runPlainBase64(options.provider, options.bytecodeBase64, options.timeoutMs, options.signal);
  }
  if (options.id === "konstant") {
    return runPlainBytecode(options.provider, options.bytecode, options.timeoutMs, options.signal);
  }
  if (options.id === "oracle") {
    return runOracle(
      options.provider,
      options.bytecodeBase64,
      options.timeoutMs,
      options.signal,
      options.deadline
    );
  }
  if (isCustomDecompilerProviderId(options.id)) {
    return runCustom(
      options.provider,
      options.bytecode,
      options.bytecodeBase64,
      options.timeoutMs,
      options.signal
    );
  }

  return {
    ok: false,
    error: `Unsupported decompiler provider: ${options.id}`,
    latencyMs: Date.now() - startedAt,
  };
}

function runtimeOrDefault(runtime: DecompilerSettings["runtime"]): DecompilerRuntimeSettings {
  return runtime ?? DEFAULT_DECOMPILER_RUNTIME_SETTINGS;
}

export interface ResolvedDecompilerProviders {
  orderedProviders: DecompilerProviderId[];
  skippedAttempts: string[];
}

export function resolveDecompilerProviders(
  settings: DecompilerSettings,
  options: Pick<DecompileInput, "requestedProvider" | "disabledProviders" | "clientId"> = {}
): ResolvedDecompilerProviders {
  const runtime = runtimeOrDefault(settings.runtime);
  const disabledProviders = cleanDisabledProviders(options.disabledProviders);
  const requestedProvider = isDecompilerProviderId(options.requestedProvider)
    ? options.requestedProvider
    : null;
  const candidates: DecompilerProviderId[] = [];
  const skippedAttempts: string[] = [];

  for (const id of settings.providerOrder) {
    const provider = settings.providers[id];
    if (!provider?.enabled || disabledProviders.has(id)) continue;

    const skip = shouldSkipDecompilerProvider(id, runtime, options.clientId);
    // A failed-script resync explicitly requests the provider that handled its
    // first attempt. Give that provider one real retry even while adaptive
    // health policy has it in cooldown; subsequent providers still follow the
    // normal filtered fallback plan.
    if (skip.skip && id !== requestedProvider) {
      skippedAttempts.push(
        `[${id}] skipped: ${skip.reason ?? "provider is temporarily unavailable"}`
      );
      continue;
    }

    candidates.push(id);
  }

  return {
    orderedProviders: orderProvidersForRequest(candidates, runtime, requestedProvider, options.clientId),
    skippedAttempts,
  };
}

export async function decompileBytecode(
  settings: DecompilerSettings,
  input: DecompileInput
): Promise<DecompileResult> {
  const runtime = runtimeOrDefault(settings.runtime);
  const bytecode = Buffer.from(input.bytecodeBase64, "base64");
  const resolved = resolveDecompilerProviders(settings, input);
  const attempts: string[] = [...resolved.skippedAttempts];
  const attemptedProviders: DecompilerProviderId[] = [];
  const baseOverallTimeoutMs = runtime.overallTimeoutMs || 12000;
  const oracleExplicitOrSole =
    input.requestedProvider === "oracle" ||
    (resolved.orderedProviders.length === 1 && resolved.orderedProviders[0] === "oracle");
  const oracleTimeoutMs = runtime.providerTimeoutsMs?.oracle ?? DEFAULT_PROVIDER_TIMEOUTS_MS.oracle;
  const deadline = Date.now() + (oracleExplicitOrSole ? Math.max(baseOverallTimeoutMs, oracleTimeoutMs) : baseOverallTimeoutMs);

  if (input.signal?.aborted) {
    return {
      ok: false,
      attempts: ["Request aborted."],
      attemptedProviders: [],
      error: "Request aborted.",
    };
  }

  const wantsExtraOutputs = Boolean(input.outputs && input.outputs.length > 0);
  const useDiskCache = input.useDiskCache === true && !wantsExtraOutputs;
  const diskHash = useDiskCache ? hashBytecode(bytecode) : undefined;
  const cachedEntry = diskHash ? getCached(diskHash) : null;
  const hasHigherPriorityCandidate = resolved.orderedProviders.some((id) => id !== "builtin");
  const requestedMismatch = Boolean(
    input.requestedProvider && cachedEntry && cachedEntry.provider !== input.requestedProvider
  );

  if (
    useDiskCache &&
    cachedEntry &&
    !requestedMismatch &&
    (!cachedEntry.isFallback || !hasHigherPriorityCandidate)
  ) {
    recordHit();
    return {
      ok: true,
      providerId: isDecompilerProviderId(cachedEntry.provider) ? cachedEntry.provider : "builtin",
      source: cachedEntry.source,
      attempts: [...resolved.skippedAttempts, "[cache] disk hit"],
      attemptedProviders: [],
    };
  }
  if (useDiskCache) {
    recordMiss();
  }

  for (const id of resolved.orderedProviders) {
    if (input.signal?.aborted) {
      attempts.push("Request aborted.");
      break;
    }
    const provider = settings.providers[id];
    if (!provider?.enabled) continue;

    if (id === "builtin" && !input.builtinSource) {
      if (useDiskCache && cachedEntry) {
        attempts.push("[builtin] skipped client handshake because cached fallback exists.");
        continue;
      }
      if (input.builtinAvailable) {
        attemptedProviders.push(id);
        const releaseReservation = startProviderAttempt(id);
        releaseReservation();
        return {
          ok: false,
          providerId: "builtin",
          attempts,
          attemptedProviders,
          needsBuiltin: true,
        };
      }

      attempts.push("[builtin] Executor built-in decompile is unavailable or returned no source.");
      continue;
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      attempts.push("Overall decompile deadline reached.");
      break;
    }
    attemptedProviders.push(id);

    const providerTimeoutMs = Math.min(
      runtime.providerTimeoutsMs?.[id] ?? DEFAULT_PROVIDER_TIMEOUTS_MS[id] ?? 6000,
      remainingMs
    );
    const displayName = providerDisplayName(id, provider);
    const finishProviderAttempt = startProviderAttempt(id);
    let result: ProviderRunResult;
    try {
      result = await runProvider({
        id,
        provider,
        bytecode,
        bytecodeBase64: input.bytecodeBase64,
        builtinSource: input.builtinSource,
        builtinLatencyMs: input.builtinLatencyMs,
        outputs: input.outputs,
        timeoutMs: providerTimeoutMs,
        signal: input.signal,
        deadline,
      });
    } finally {
      finishProviderAttempt();
    }

    if (result.ok && typeof result.result === "string" && result.result !== "") {
      recordDecompilerProviderSuccess(id, result.latencyMs, runtime, input.clientId);
      const source = `-- Decompiled with ${displayName}\n${result.result}`;
      if (useDiskCache && diskHash) {
        const isFallback = id === "builtin";
        putCached(diskHash, {
          source,
          provider: id,
          decompiledAt: Date.now(),
          durationMs: result.latencyMs,
          bytes: bytecode.length,
          isFallback,
        });
        if (cachedEntry?.isFallback && !isFallback) {
          recordFallbackUpgrade();
        } else if (isFallback) {
          recordFallbackSave(id);
        } else {
          recordWin(id);
        }
      }
      return {
        ok: true,
        providerId: id,
        source,
        ...(result.outputs ? { outputs: result.outputs } : {}),
        attempts,
        attemptedProviders,
      };
    }

    if (result.aborted || input.signal?.aborted) {
      attempts.push(`[${id}] Request aborted.`);
      break;
    }

    const error = result.error || "Provider returned no source.";
    recordDecompilerProviderFailure({
      id,
      errorMessage: error,
      runtime,
      statusCode: result.statusCode,
      timedOut: result.timedOut,
      retryAfterMs: result.retryAfterMs,
      connectionRefused: result.connectionRefused,
      latencyMs: result.latencyMs,
      clientId: input.clientId,
    });
    attempts.push(`[${id}] ${error}`);
  }

  if (input.signal?.aborted) {
    return {
      ok: false,
      attempts,
      attemptedProviders,
      error: "Request aborted.",
    };
  }

  if (useDiskCache && cachedEntry) {
    recordHit();
    return {
      ok: true,
      providerId: isDecompilerProviderId(cachedEntry.provider) ? cachedEntry.provider : "builtin",
      source: cachedEntry.source,
      attempts: [...attempts, "[cache] fallback to cached source"],
      attemptedProviders,
    };
  }

  if (attempts.length === 0) {
    attempts.push("No decompiler providers are enabled.");
  }

  return {
    ok: false,
    attempts,
    attemptedProviders,
    error: attempts.join("\n\n"),
  };
}
