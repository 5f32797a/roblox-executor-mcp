// thin http client against the running mcp server (:16384). native fetch, zero dep.

const DEFAULT = "http://localhost:16384";

export function resolveBaseUrl(flag?: string | null): string {
  let raw = flag || process.env.ROBLOX_MCP_URL || DEFAULT;
  raw = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//.test(raw)) raw = "http://" + raw;
  return raw;
}

export interface ToolResult {
  result?: string;
  error?: string;
  jobId?: string;
  [k: string]: unknown;
}

export class ApiError extends Error {
  constructor(message: string, readonly code: number) {
    super(message);
  }
}

async function req(base: string, path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(base + path, init);
  } catch {
    // ECONNREFUSED etc -> server not running. exit 2 = "not reachable" for scripts.
    throw new ApiError(`can't reach server at ${base} (is it running? try: roblox-mcp)`, 2);
  }
  return res;
}

export async function getStatus(base: string): Promise<Record<string, unknown>> {
  const res = await req(base, "/api/status");
  if (!res.ok) throw new ApiError(`status ${res.status} from /api/status`, 1);
  return (await res.json()) as Record<string, unknown>;
}

// POST /api/tool. server always 200s with {result} or {error}.
export async function tool(
  base: string,
  type: string,
  params: Record<string, unknown> = {}
): Promise<ToolResult> {
  const res = await req(base, "/api/tool", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, ...params }),
  });
  const data = (await res.json().catch(() => ({}))) as ToolResult;
  return data;
}

// SSE reader over fetch streaming. yields {event, data} per message until aborted.
export async function* events(
  base: string,
  kind: string | undefined,
  signal: AbortSignal
): AsyncGenerator<{ event: string; data: unknown }> {
  const qs = kind ? `?kind=${encodeURIComponent(kind)}` : "";
  const res = await req(base, "/api/events" + qs, { signal });
  if (!res.ok || !res.body) throw new ApiError(`status ${res.status} from /api/events`, 1);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const chunks = buf.split("\n\n");
    buf = chunks.pop() ?? "";
    for (const chunk of chunks) {
      let evName = "message";
      let dataLine = "";
      for (const line of chunk.split("\n")) {
        if (line.startsWith("event:")) evName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      let parsed: unknown = dataLine;
      try {
        parsed = JSON.parse(dataLine);
      } catch {
        /* keep raw */
      }
      yield { event: evName, data: parsed };
    }
  }
}
