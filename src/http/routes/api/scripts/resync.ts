import type { IncomingMessage, ServerResponse } from "http";
import { SendArbitraryDataToClient } from "../../../../bridge/handlers/shared/communication.js";
import { getActiveClients, resolveTargetClient } from "../../../../bridge/handlers/shared/registry.js";
import { resetScriptSourceMapping } from "../../../../bridge/handlers/shared/script-source-store.js";
import { readJsonBody } from "../../../body.js";

interface ResyncBody {
  clientId?: string;
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<ResyncBody>(req).catch(() => ({} as ResyncBody));
    const target = body.clientId
      ? resolveTargetClient(body.clientId)
      : getActiveClients()[0];

    if (!target) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "No active Roblox client found" }));
      return;
    }

    resetScriptSourceMapping(target.clientId);
    SendArbitraryDataToClient("resync-scripts", {}, undefined, target.clientId);

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        message: "Script resynchronization triggered",
        clientId: target.clientId,
      })
    );
  } catch (error) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: String(error) }));
  }
}
