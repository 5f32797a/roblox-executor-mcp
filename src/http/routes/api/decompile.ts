import type { IncomingMessage, ServerResponse } from "http";
import { orchestrateDecompile } from "../../../decompile/orchestrator.js";
import { readJsonBody } from "../../body.js";

interface DecompileBody {
  bytecodeBase64?: string;
  scriptPath?: string;
  forceRefresh?: boolean;
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<DecompileBody>(req);
    if (!body.bytecodeBase64 || typeof body.bytecodeBase64 !== "string") {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing bytecodeBase64" }));
      return;
    }

    const result = await orchestrateDecompile({
      bytecodeBase64: body.bytecodeBase64,
      scriptPath: body.scriptPath,
      forceRefresh: body.forceRefresh === true,
    });

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
}
