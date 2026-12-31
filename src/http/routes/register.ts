import type { IncomingMessage, ServerResponse } from "http";
import { registerClient } from "../../bridge/handlers/shared/registry.js";
import { PayloadTooLargeError, readJsonBody } from "../body.js";

interface RegisterBody {
  username?: unknown;
  userId?: unknown;
  placeId?: unknown;
  jobId?: unknown;
  placeName?: unknown;
  sessionId?: unknown;
}

function isValidOptionalInt(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return /^-?\d+$/.test(value.trim());
  return false;
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const info = await readJsonBody<RegisterBody>(req);
    if (!info || typeof info !== "object" || Array.isArray(info)) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Expected JSON object" }));
      return;
    }

    if (
      (info.username !== undefined && typeof info.username !== "string") ||
      (info.placeName !== undefined && typeof info.placeName !== "string") ||
      (info.jobId !== undefined && typeof info.jobId !== "string") ||
      (info.sessionId !== undefined && typeof info.sessionId !== "string") ||
      !isValidOptionalInt(info.userId) ||
      !isValidOptionalInt(info.placeId)
    ) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid registration field types" }));
      return;
    }

    const clientId = registerClient({
      username: info.username || "Unknown",
      userId: typeof info.userId === "number" ? info.userId : Number(info.userId) || 0,
      placeId: typeof info.placeId === "number" ? info.placeId : Number(info.placeId) || 0,
      jobId: info.jobId || "",
      placeName: info.placeName || "Unknown",
      sessionId: info.sessionId,
      transport: "http",
    });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ clientId }));
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      res.writeHead(413, { "Content-Type": "application/json", Connection: "close" });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Invalid JSON" }));
  }
}
