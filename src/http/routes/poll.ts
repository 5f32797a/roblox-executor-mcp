import type { IncomingMessage, ServerResponse } from "http";
import { getClientById } from "../../bridge/handlers/shared/registry.js";
import { HTTP_POLL_HOLD } from "../../config.js";

export function GET(req: IncomingMessage, res: ServerResponse, url: URL): void {
  const clientId = url.searchParams.get("clientId");
  if (!clientId) {
    res.writeHead(400);
    res.end("Missing clientId query parameter");
    return;
  }

  const client = getClientById(clientId);
  if (!client) {
    res.writeHead(404);
    res.end("Unknown clientId");
    return;
  }

  client.lastHttpPoll = Date.now();

  // queue holds already-encoded json strings. wrap as an array WITHOUT re-stringifying
  // or you get ["{...}"] (array of strings) and the connector skips every command
  const shipBatch = (commands: string[]) => "[" + commands.join(",") + "]";

  // got commands waiting, ship the whole batch as an array
  if (client.pendingHttpCommands.length > 0) {
    const batch = client.pendingHttpCommands;
    client.pendingHttpCommands = [];
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(shipBatch(batch));
    return;
  }

  // nothing queued, park the response. SendToClient resolves us early when a command lands,
  // otherwise we time out at HTTP_POLL_HOLD (kept under the liveness window so we dont flap)
  let done = false;
  const finish = (commands: string[]) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (client.pendingPollResolve === finish) client.pendingPollResolve = null;
    if (commands.length > 0) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(shipBatch(commands));
    } else {
      res.writeHead(204);
      res.end();
    }
  };

  // if an older poll was somehow still parked, release it empty before taking the slot
  if (client.pendingPollResolve) client.pendingPollResolve([]);
  client.pendingPollResolve = finish;

  const timer = setTimeout(() => finish([]), HTTP_POLL_HOLD);
  req.on("close", () => finish([]));
}
