import type { IncomingMessage, ServerResponse } from "http";
import { storeFallbackDecompile } from "../../../../decompile/orchestrator.js";
import { readJsonBody } from "../../../body.js";

interface RawFallbackBody {
  bytecodeBase64?: unknown;
  source?: unknown;
  provider?: unknown;
  scriptPath?: unknown;
  durationMs?: unknown;
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<RawFallbackBody>(req);
    if (typeof body.bytecodeBase64 !== "string" || body.bytecodeBase64.length === 0) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing bytecodeBase64" }));
      return;
    }
    if (typeof body.source !== "string" || body.source.length < 5) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing or invalid fallback source" }));
      return;
    }

    const provider =
      typeof body.provider === "string" && body.provider.trim().length > 0
        ? body.provider.trim()
        : "executor-native";

    const durationMs =
      typeof body.durationMs === "number" && Number.isFinite(body.durationMs) && body.durationMs >= 0
        ? body.durationMs
        : 0;

    const result = storeFallbackDecompile({
      bytecodeBase64: body.bytecodeBase64,
      source: body.source,
      provider,
      scriptPath: typeof body.scriptPath === "string" ? body.scriptPath : undefined,
      durationMs,
    });

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
}
