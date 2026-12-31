import type { IncomingMessage, ServerResponse } from "http";
import { getActiveClients } from "../../../../bridge/handlers/shared/registry.js";
import {
  getScriptSourceIndex,
  updateExistingScriptSource,
  type ScriptSourceStoreIdentity,
} from "../../../../bridge/handlers/shared/script-source-store.js";
import { PayloadTooLargeError, readJsonBody } from "../../../body.js";

export function GET(req: IncomingMessage, res: ServerResponse, url: URL): void {
  const clientId = url.searchParams.get("clientId");
  const debugId = url.searchParams.get("debugId");

  if (!clientId || !debugId) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "clientId and debugId are required" }));
    return;
  }

  const client = getActiveClients().find((c) => c.clientId === clientId);
  if (!client) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Client not found" }));
    return;
  }

  const identity: ScriptSourceStoreIdentity = {
    clientId: client.clientId,
    placeId: client.placeId,
    jobId: client.jobId,
    placeName: client.placeName,
  };

  const index = getScriptSourceIndex(identity);
  const script = index.scripts.find((s) => s.debugId === debugId);

  if (!script) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Script not found" }));
    return;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      debugId: script.debugId,
      path: script.path,
      source: script.source,
      sourceHash: script.sourceHash,
      updatedAt: script.updatedAt,
    })
  );
}

export async function PUT(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let body: { clientId?: string; debugId?: string; source?: string };
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      res.writeHead(413, { "Content-Type": "application/json", Connection: "close" });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Invalid JSON body" }));
    return;
  }

  const { clientId, debugId, source } = body;

  if (!clientId || !debugId || typeof source !== "string") {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "clientId, debugId, and source are required" }));
    return;
  }

  const client = getActiveClients().find((c) => c.clientId === clientId);
  if (!client) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Client not found" }));
    return;
  }

  const identity: ScriptSourceStoreIdentity = {
    clientId: client.clientId,
    placeId: client.placeId,
    jobId: client.jobId,
    placeName: client.placeName,
  };

  const result = updateExistingScriptSource(identity, debugId, source);
  if (!result.ok) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Script not found" }));
    return;
  }

  const lines = source.split("\n");

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      debugId,
      path: result.script.path,
      lines: lines.length,
      bytes: Buffer.byteLength(source, "utf8"),
    })
  );
}
