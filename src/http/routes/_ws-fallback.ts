import type { WebSocket } from "ws";
import { handleRobloxResponse } from "../../bridge/handlers/shared/communication.js";
import {
  getClientIdByWs,
  registerClient,
  unregisterClient,
} from "../../bridge/handlers/shared/registry.js";
import type { RobloxResponse } from "../../bridge/types.js";
import { publish } from "../../bridge/event-bus.js";

interface RegisterMessage {
  type: "register";
  username?: string;
  userId?: number;
  placeId?: number;
  jobId?: string;
  placeName?: string;
  device?: string;
  deviceFlags?: Record<string, boolean>;
}

interface EventMessage {
  type: "event";
  kind: string;
  [key: string]: unknown;
}

export function WS(ws: WebSocket): void {
  console.error("[Primary] Roblox client connected via WebSocket (awaiting registration).");

  ws.on("message", (rawData) => {
    try {
      const data = JSON.parse(rawData.toString()) as RegisterMessage | RobloxResponse;

      if ((data as RegisterMessage).type === "register") {
        const info = data as RegisterMessage;
        const clientId = registerClient({
          username: info.username || "Unknown",
          userId: info.userId || 0,
          placeId: info.placeId || 0,
          jobId: info.jobId || "",
          placeName: info.placeName || "Unknown",
          transport: "ws",
          ws,
        });
        ws.send(JSON.stringify({ type: "registered", clientId }));
        publish({ kind: "client-registered", clientId, ts: Date.now(), device: info.device, deviceFlags: info.deviceFlags });
        return;
      }

      if ((data as { type?: string }).type === "event") {
        const ev = data as unknown as EventMessage;
        const clientId = getClientIdByWs(ws);
        publish({ ...ev, kind: ev.kind, clientId, ts: Date.now() });
        return;
      }

      handleRobloxResponse(data as RobloxResponse);
    } catch (e) {
      console.error("[Primary] Error parsing Roblox WS message:", e);
    }
  });

  ws.on("close", () => {
    const clientId = getClientIdByWs(ws);
    if (clientId) unregisterClient(clientId);
    console.error("[Primary] Roblox client disconnected.");
  });
}
