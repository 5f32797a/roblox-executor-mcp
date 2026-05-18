import type { IncomingMessage, ServerResponse } from "http";
import { subscribe, recent } from "../../../bridge/event-bus.js";

// SSE stream of all bridge events. Optional ?kind= filter (comma list).
// Optional ?clientId=. ?backlog=N to replay last N matching events first.
export async function GET(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://x");
  const kindFilter = url.searchParams.get("kind");
  const clientFilter = url.searchParams.get("clientId") ?? undefined;
  const backlog = parseInt(url.searchParams.get("backlog") ?? "0", 10) || 0;

  const kinds = kindFilter ? new Set(kindFilter.split(",")) : null;
  const matches = (e: { kind: string; clientId?: string }) =>
    (!kinds || kinds.has(e.kind)) && (!clientFilter || e.clientId === clientFilter);

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(": connected\n\n");

  if (backlog > 0) {
    for (const e of recent(backlog, matches)) {
      res.write(`event: ${e.kind}\ndata: ${JSON.stringify(e)}\n\n`);
    }
  }

  const unsub = subscribe((e) => {
    if (!matches(e)) return;
    res.write(`event: ${e.kind}\ndata: ${JSON.stringify(e)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(": ping\n\n");
  }, 15000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsub();
    try { res.end(); } catch {}
  });
}
