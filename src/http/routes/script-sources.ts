import type { IncomingMessage, ServerResponse } from "http";
import { getClientById } from "../../bridge/handlers/shared/registry.js";
import {
  upsertScriptSources,
  type UpsertScriptSourcesInput,
} from "../../bridge/handlers/shared/script-source-store.js";
import { PayloadTooLargeError, readJsonBody } from "../body.js";

interface ScriptSourcesBody extends UpsertScriptSourcesInput {
  clientId?: string;
}

function json(res: ServerResponse, status: number, body: unknown, close = false): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    ...(close ? { Connection: "close" } : {}),
  });
  res.end(JSON.stringify(body));
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<ScriptSourcesBody>(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      json(res, 400, { ok: false, error: "Expected JSON object" });
      return;
    }

    const clientId = typeof body.clientId === "string" ? body.clientId : "";
    const client = clientId ? getClientById(clientId) : undefined;
    if (!clientId || !client) {
      json(res, 404, { ok: false, error: "Unknown clientId" });
      return;
    }

    const index = upsertScriptSources(
      {
        clientId: client.clientId,
        placeId: client.placeId,
        jobId:
          typeof body.jobId === "string" && body.jobId.trim() ? body.jobId : client.jobId,
        placeName:
          typeof body.placeName === "string" && body.placeName.trim()
            ? body.placeName
            : client.placeName,
      },
      body
    );

    const status = index.rejected
      ? index.rejectionReason === "invalid_revision"
        ? 400
        : 409
      : 200;

    if (index.rejected) {
      console.error(
        `[script-sources] Rejected update for client ${client.clientId}: ${index.rejectionReason} (acceptedRevision=${index.acceptedMappingRevision})`
      );
    }

    json(res, status, {
      ok: !index.rejected,
      rejected: index.rejected,
      ...(index.rejectionReason ? { rejectionReason: index.rejectionReason } : {}),
      droppedScripts: index.droppedScripts,
      mappedSources: index.mappedSources,
      processedSources: index.processedSources,
      skippedSources: index.skippedSources,
      sourcesToMap: index.sourcesToMap,
      hasFinishedMapping: index.hasFinishedMapping,
      mappingDisabled: index.mappingDisabled,
      syncState: index.syncState,
      sourceGap: index.sourceGap,
      sourceIndexComplete: index.sourceIndexComplete,
      acceptedMappingRevision: index.acceptedMappingRevision,
      ...(index.scanErrors !== undefined ? { scanErrors: index.scanErrors } : {}),
      ...(index.lastError ? { lastError: index.lastError } : {}),
    });
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      json(res, 413, { ok: false, error: err.message }, true);
      return;
    }
    if (err instanceof SyntaxError) {
      json(res, 400, { ok: false, error: "Invalid JSON" });
      return;
    }
    console.error("[script-sources] Unexpected error:", err);
    json(res, 500, { ok: false, error: "Internal server error" });
  }
}
