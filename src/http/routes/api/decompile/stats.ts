import type { IncomingMessage, ServerResponse } from "http";
import { getStats } from "../../../../decompile/cache.js";

export async function GET(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(getStats()));
}
