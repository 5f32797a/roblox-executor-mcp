import crypto from "crypto";
import { WebSocket } from "ws";
import { TOOL_RESPONSE_TIMEOUT, MAX_PENDING_HTTP_COMMANDS } from "../../../config.js";
import type {
  DispatchResult,
  InstanceRole,
  RobloxClient,
  RobloxResponse,
  ResponseResolver,
} from "../../types.js";
import { getActiveClients, resolveTargetClient } from "./registry.js";

// ─── Instance role ────────────────────────────────────────────────────────────
let instanceRole: InstanceRole = "primary";

export function getInstanceRole(): InstanceRole {
  return instanceRole;
}

export function setInstanceRole(role: InstanceRole): void {
  instanceRole = role;
}

// ─── Primary-mode routing state ───────────────────────────────────────────────
export const httpResponseResolvers: Map<string, ResponseResolver> = new Map();
export const requestToClientId: Map<string, string> = new Map();

export const relayClients: Set<WebSocket> = new Set();
export const relayRequestOrigin: Map<string, WebSocket> = new Map();

// ─── Secondary-mode routing state ─────────────────────────────────────────────
let relaySocket: WebSocket | null = null;
export const secondaryResponseResolvers: Map<string, ResponseResolver> = new Map();

export function getRelaySocket(): WebSocket | null {
  return relaySocket;
}

export function setRelaySocket(ws: WebSocket | null): void {
  relaySocket = ws;
}

export function resetPrimaryState(): void {
  httpResponseResolvers.clear();
  requestToClientId.clear();
  relayClients.clear();
  relayRequestOrigin.clear();
}

export function resetSecondaryState(): void {
  secondaryResponseResolvers.clear();
}

// ─── Low-level send ───────────────────────────────────────────────────────────
export function SendToClient(target: RobloxClient, message: string): void {
  if (target.transport === "ws" && target.ws && target.ws.readyState === WebSocket.OPEN) {
    target.ws.send(message);
  } else if (target.transport === "http") {
    // queue instead of overwrite, a second dispatch inside the poll window used to clobber the first
    target.pendingHttpCommands.push(message);
    if (target.pendingHttpCommands.length > MAX_PENDING_HTTP_COMMANDS) {
      target.pendingHttpCommands.shift();
    }
    // if a poll is parked waiting, hand it the batch right now instead of making it time out
    if (target.pendingPollResolve) {
      const flush = target.pendingPollResolve;
      target.pendingPollResolve = null;
      const batch = target.pendingHttpCommands;
      target.pendingHttpCommands = [];
      flush(batch);
    }
  }
}

// ─── Response waiter ──────────────────────────────────────────────────────────
export function GetResponseOfIdFromClient(
  id: string,
  timeoutMs: number = TOOL_RESPONSE_TIMEOUT
): Promise<RobloxResponse> {
  return new Promise((resolve) => {
    let settled = false;
    let timeout: NodeJS.Timeout;

    const resolveOnce: ResponseResolver = (data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(data);
    };

    timeout = setTimeout(() => {
      if (instanceRole === "secondary") {
        secondaryResponseResolvers.delete(id);
      } else {
        httpResponseResolvers.delete(id);
      }

      resolveOnce({
        id,
        output: undefined,
        error: `Timed out waiting for response after ${timeoutMs}ms.`,
      });
    }, timeoutMs);

    if (instanceRole === "secondary") {
      secondaryResponseResolvers.set(id, resolveOnce);
      return;
    }
    httpResponseResolvers.set(id, resolveOnce);
  });
}

// ─── High-level dispatch ──────────────────────────────────────────────────────
export function SendArbitraryDataToClient(
  type: string,
  data: Record<string, unknown>,
  id?: string,
  clientId?: string
): DispatchResult {
  if (instanceRole === "secondary") {
    if (!relaySocket || relaySocket.readyState !== WebSocket.OPEN) return null;
    const requestId = id ?? crypto.randomUUID();
    // spread data FIRST so a tool that happens to carry its own "id" key cant clobber the
    // correlation id. that exact bug made spy-closure responses come back uncorrelated.
    const message = {
      ...data,
      id: requestId,
      type,
      ...(clientId ? { targetClientId: clientId } : {}),
    };
    relaySocket.send(JSON.stringify(message));
    return requestId;
  }

  // Primary mode
  if (clientId !== undefined) {
    const target = resolveTargetClient(clientId);
    if (!target) return "INVALID_CLIENT";

    const requestId = id ?? crypto.randomUUID();
    const message = { ...data, id: requestId, type };
    requestToClientId.set(requestId, target.clientId);
    SendToClient(target, JSON.stringify(message));
    return requestId;
  }

  // No clientId: broadcast to all active clients (most recent wins for routing)
  const activeClients = getActiveClients();
  if (activeClients.length === 0) return null;

  const requestId = id ?? crypto.randomUUID();
  const message = { ...data, id: requestId, type };

  for (const target of activeClients) {
    requestToClientId.set(requestId, target.clientId);
    SendToClient(target, JSON.stringify(message));
  }

  return requestId;
}

// ─── Route a response from a Roblox client ────────────────────────────────────
export function handleRobloxResponse(data: RobloxResponse): void {
  if (!data.id) return;

  // If the request originated from a relayed secondary, forward it back.
  const originRelay = relayRequestOrigin.get(data.id);
  if (originRelay && originRelay.readyState === WebSocket.OPEN) {
    originRelay.send(JSON.stringify(data));
    relayRequestOrigin.delete(data.id);
    requestToClientId.delete(data.id);
    return;
  }
  relayRequestOrigin.delete(data.id);

  // Otherwise it's a local primary request.
  const resolver = httpResponseResolvers.get(data.id);
  if (resolver) {
    resolver(data);
    httpResponseResolvers.delete(data.id);
  }
  requestToClientId.delete(data.id);
}
