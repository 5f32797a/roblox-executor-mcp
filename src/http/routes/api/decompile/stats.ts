import type { IncomingMessage, ServerResponse } from "http";
import { getStats } from "../../../../decompile/cache.js";
import { getDecompilerHealthSnapshot } from "../../../../decompiler/health.js";

export async function GET(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/api/decompile/stats", "http://localhost");
  const clientId = url.searchParams.get("clientId")?.slice(0, 160) || undefined;
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      cache: getStats(),
      health: getDecompilerHealthSnapshot(clientId),
    })
  );
}
