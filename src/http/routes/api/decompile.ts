import type { IncomingMessage, ServerResponse } from "http";
import { orchestrateDecompile, type DecompileMode } from "../../../decompile/orchestrator.js";
import { readJsonBody } from "../../body.js";

interface RawDecompileBody {
  bytecodeBase64?: unknown;
  scriptPath?: unknown;
  forceRefresh?: unknown;
  upgradeFallback?: unknown;
  mode?: unknown;
}

function parseMode(raw: unknown): DecompileMode {
  return raw === "bulk" ? "bulk" : "interactive";
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<RawDecompileBody>(req);
    if (typeof body.bytecodeBase64 !== "string" || body.bytecodeBase64.length === 0) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing bytecodeBase64" }));
      return;
    }

    const result = await orchestrateDecompile({
      bytecodeBase64: body.bytecodeBase64,
      scriptPath: typeof body.scriptPath === "string" ? body.scriptPath : undefined,
      forceRefresh: body.forceRefresh === true,
      upgradeFallback: body.upgradeFallback === true,
      mode: parseMode(body.mode),
    });

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
}
