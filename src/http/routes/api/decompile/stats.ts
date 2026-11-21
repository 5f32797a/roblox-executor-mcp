import type { IncomingMessage, ServerResponse } from "http";
import { getStats } from "../../../../decompile/cache.js";
import { getDecompilerHealthSnapshot } from "../../../../decompiler/health.js";

export async function GET(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      cache: getStats(),
      health: getDecompilerHealthSnapshot(),
    })
  );
}
