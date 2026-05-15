// Direct server-side provider calls (the connector currently makes these from inside Delta,
// but doing them server-side lets us race them in parallel + reuse one TCP pool).

interface ProviderResult { source: string; provider: string; }

async function postBytecode(url: string, body: string | Buffer, headers: Record<string, string>, timeoutMs: number): Promise<string | null> {
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers,
      body: body as any,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return null;
    const text = await resp.text();
    if (!text || text.length < 5) return null;
    return text;
  } catch {
    return null;
  }
}

export async function callLuaExpert(bytecodeBase64: string, timeoutMs = 30000): Promise<string | null> {
  return postBytecode(
    "https://api.lua.expert/decompile",
    JSON.stringify({ script: bytecodeBase64 }),
    { "Content-Type": "application/json" },
    timeoutMs,
  );
}

export async function callMedal(bytecodeBase64: string, timeoutMs = 30000): Promise<string | null> {
  return postBytecode(
    "https://medal.upio.dev/decompile",
    bytecodeBase64,
    { "Content-Type": "text/plain" },
    timeoutMs,
  );
}

export async function callKonstant(bytecodeRaw: Buffer, timeoutMs = 30000): Promise<string | null> {
  return postBytecode(
    "http://api.plusgiant5.com/konstant/decompile",
    bytecodeRaw,
    { "Content-Type": "text/plain" },
    timeoutMs,
  );
}

// Race all three providers in parallel, return whichever wins.
// Filter out obvious garbage (HTML, error strings, < 10 chars).
export async function raceProviders(bytecodeRaw: Buffer, perTimeoutMs = 30000): Promise<ProviderResult | null> {
  const b64 = bytecodeRaw.toString("base64");

  const candidates: Array<Promise<ProviderResult | null>> = [
    callLuaExpert(b64, perTimeoutMs).then((s) => s && validate(s) ? { source: s, provider: "lua.expert" } : null),
    callMedal(b64, perTimeoutMs).then((s) => s && validate(s) ? { source: s, provider: "medal" } : null),
    callKonstant(bytecodeRaw, perTimeoutMs).then((s) => s && validate(s) ? { source: s, provider: "konstant" } : null),
  ];

  // Promise.any rejects only if ALL reject — we want first non-null
  return new Promise((resolve) => {
    let pending = candidates.length;
    let resolved = false;
    for (const p of candidates) {
      p.then((r) => {
        if (resolved) return;
        if (r) {
          resolved = true;
          resolve(r);
          return;
        }
        pending--;
        if (pending === 0 && !resolved) {
          resolved = true;
          resolve(null);
        }
      }).catch(() => {
        pending--;
        if (pending === 0 && !resolved) {
          resolved = true;
          resolve(null);
        }
      });
    }
  });
}

function validate(source: string): boolean {
  if (!source || source.length < 10) return false;
  // common error responses
  const lower = source.toLowerCase();
  if (lower.startsWith("<!doctype") || lower.startsWith("<html")) return false;
  if (lower.includes("unexpected server error")) return false;
  if (lower.includes("rate limit") && source.length < 200) return false;
  return true;
}
