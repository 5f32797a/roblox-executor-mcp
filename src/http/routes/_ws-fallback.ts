import type { WebSocket } from "ws";
import { handleRobloxResponse } from "../../bridge/handlers/shared/communication.js";
import {
  getClientIdByWs,
  registerClient,
  unregisterClient,
} from "../../bridge/handlers/shared/registry.js";
import type { RobloxResponse } from "../../bridge/types.js";

const HEARTBEAT_INTERVAL_MS = 30_000;

interface RegisterMessage {
  type: "register";
  username?: string;
  userId?: number;
  placeId?: number;
  jobId?: string;
  placeName?: string;
  sessionId?: string;
}

export function WS(ws: WebSocket): void {
  console.error("[Primary] Roblox client connected via WebSocket (awaiting registration).");

  let isAlive = true;
  ws.on("pong", () => {
    isAlive = true;
  });

  const heartbeat = setInterval(() => {
    if (!isAlive) {
      ws.terminate();
      return;
    }
    isAlive = false;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  const stopHeartbeat = (): void => {
    clearInterval(heartbeat);
  };

  ws.on("message", (rawData) => {
    try {
      const data = JSON.parse(rawData.toString()) as RegisterMessage | RobloxResponse;

      if ((data as RegisterMessage).type === "register") {
        const info = data as RegisterMessage;
        const clientId = registerClient({
          username: typeof info.username === "string" && info.username ? info.username : "Unknown",
          userId: typeof info.userId === "number" ? info.userId : 0,
          placeId: typeof info.placeId === "number" ? info.placeId : Number(info.placeId) || 0,
          jobId: typeof info.jobId === "string" ? info.jobId : "",
          placeName: typeof info.placeName === "string" && info.placeName ? info.placeName : "Unknown",
          sessionId: typeof info.sessionId === "string" ? info.sessionId : undefined,
          transport: "ws",
          ws,
        });
        ws.send(JSON.stringify({ type: "registered", clientId }));
        return;
      }

      handleRobloxResponse(data as RobloxResponse);
    } catch (e) {
      console.error("[Primary] Error parsing Roblox WS message:", e);
    }
  });

  ws.on("close", () => {
    stopHeartbeat();
    const clientId = getClientIdByWs(ws);
    if (clientId) unregisterClient(clientId);
    console.error("[Primary] Roblox client disconnected.");
  });

  ws.on("error", () => {
    stopHeartbeat();
  });
}
