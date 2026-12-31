import type { IncomingMessage, ServerResponse } from "http";
import { getClientById } from "../../bridge/handlers/shared/registry.js";
import {
  queuePlaceSnapshotExport,
  type PlaceSnapshotInput,
} from "../../bridge/handlers/shared/place-export-store.js";
import { PayloadTooLargeError, readJsonBody } from "../body.js";

interface PlaceSnapshotBody extends Omit<PlaceSnapshotInput, "placeId"> {
  clientId?: unknown;
  placeId?: unknown;
}

function json(res: ServerResponse, status: number, body: unknown, close = false): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    ...(close ? { Connection: "close" } : {}),
  });
  res.end(JSON.stringify(body));
}

function parsePositiveInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<PlaceSnapshotBody>(req);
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

    const placeId = parsePositiveInt(body.placeId) ?? parsePositiveInt(client.placeId);
    if (!placeId) {
      json(res, 400, { ok: false, error: "A positive placeId is required for place snapshots" });
      return;
    }

    const result = queuePlaceSnapshotExport({
      placeId,
      gameId: parsePositiveInt(body.gameId),
      gameName: typeof body.gameName === "string" ? body.gameName : undefined,
      placeName:
        typeof body.placeName === "string" && body.placeName.trim()
          ? body.placeName
          : client.placeName,
      placeVersion: parsePositiveInt(body.placeVersion),
      jobId:
        typeof body.jobId === "string" && body.jobId.trim() ? body.jobId : client.jobId,
      gameInfo:
        body.gameInfo && typeof body.gameInfo === "object" && !Array.isArray(body.gameInfo)
          ? body.gameInfo
          : undefined,
      remotes: Array.isArray(body.remotes) ? body.remotes : undefined,
      hierarchy:
        body.hierarchy && typeof body.hierarchy === "object" && !Array.isArray(body.hierarchy)
          ? body.hierarchy
          : undefined,
    });

    json(res, 200, {
      ok: true,
      placeId,
      exportEnabled: result.accepted,
      acceptedRemotes: result.acceptedRemotes,
      acceptedServices: result.acceptedServices,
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
    console.error("[place-snapshot] Unexpected error:", err);
    json(res, 500, { ok: false, error: "Internal server error" });
  }
}
