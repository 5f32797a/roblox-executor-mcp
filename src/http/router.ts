import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { IncomingMessage, ServerResponse } from "http";
import type { WebSocket } from "ws";
import { BRIDGE_AUTH_TOKEN, BRIDGE_HOST, isLoopbackHost } from "../config.js";
import {
  HTTP_METHODS,
  type HttpMethod,
  type RouteHandler,
  type WsRouteHandler,
} from "./types.js";
import { isAuthorizedLocalAdminRequest } from "./local-admin.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const routesDir = path.join(__dirname, "routes");

interface RegisteredHttpRoute {
  method: HttpMethod;
  path: string;
  handler: RouteHandler;
}

interface RegisteredWsRoute {
  path: string;
  handler: WsRouteHandler;
}

const httpRoutes: RegisteredHttpRoute[] = [];
const wsRoutes: RegisteredWsRoute[] = [];
let defaultWsHandler: WsRouteHandler | null = null;

const WS_FALLBACK_NAME = "_ws-fallback";
const LOCAL_ADMIN_API_ROUTES = new Set([
  "/api/client-setup",
  "/api/dashboard-settings",
  "/api/decompiler-settings",
  "/api/decompiler-settings/connector",
  "/api/decompiler-settings/setup",
  "/api/semantic-settings",
  "/api/semantic-settings/test",
]);

export function requiresLocalAdmin(req: IncomingMessage, pathname: string): boolean {
  if (LOCAL_ADMIN_API_ROUTES.has(pathname)) return true;
  if (pathname === "/api/server-logs" && req.method === "DELETE") return true;
  return pathname === "/api/scripts/source" && req.method === "PUT";
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walk(full)));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      out.push(full);
    }
  }
  return out;
}

const GROUP_SEGMENT = /^\(.+\)$/;

/**
 * Derive a URL pathname from the file's location under routesDir.
 * Directory segments wrapped in parens — e.g. `(auth)` — are groups and
 * are dropped from the URL, matching Next.js behavior.
 */
function fileToUrlPath(file: string): string {
  const rel = path.relative(routesDir, file);
  const parsed = path.parse(rel);
  const segments = parsed.dir
    ? parsed.dir.split(path.sep).filter((seg) => !GROUP_SEGMENT.test(seg))
    : [];
  const dir = segments.join("/");
  const name = parsed.name;

  if (!dir && name === "index") return "/";
  if (name === "index") return "/" + dir;
  return "/" + (dir ? `${dir}/${name}` : name);
}

let loadPromise: Promise<void> | null = null;

export function loadRoutes(): Promise<void> {
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const files = await walk(routesDir);

    for (const file of files) {
      const base = path.basename(file, path.extname(file));
      const isReserved = base.startsWith("_");
      const isFallback = base === WS_FALLBACK_NAME;

      if (isReserved && !isFallback) continue;

      const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;

      if (isFallback) {
        if (typeof mod.WS === "function") {
          defaultWsHandler = mod.WS as WsRouteHandler;
        } else {
          console.error(`[Router] ${WS_FALLBACK_NAME} must export a WS handler. Skipping.`);
        }
        continue;
      }

      const urlPath = fileToUrlPath(file);
      let registered = false;

      for (const method of HTTP_METHODS) {
        const handler = mod[method];
        if (typeof handler === "function") {
          httpRoutes.push({ method, path: urlPath, handler: handler as RouteHandler });
          registered = true;
        }
      }

      if (typeof mod.WS === "function") {
        wsRoutes.push({ path: urlPath, handler: mod.WS as WsRouteHandler });
        registered = true;
      }

      if (!registered) {
        console.error(
          `[Router] ${file} exports no recognized method handlers (GET/POST/…/WS). Skipping.`
        );
      }
    }

    console.error(
      `[Router] Loaded ${httpRoutes.length} HTTP route(s), ${wsRoutes.length} WS route(s)` +
        (defaultWsHandler ? " + WS fallback" : "") +
        "."
    );
  })();

  return loadPromise;
}

const BRIDGE_PROTECTED_ROUTES = new Set([
  "/register",
  "/poll",
  "/respond",
  "/script-sources",
  "/script-source-cache",
  "/place-snapshot",
  "/mcp-relay",
  "/api/status",
  "/api/scripts",
  "/api/scripts/search",
  "/api/scripts/source",
  "/api/scripts/export",
]);

function constantTimeTokenMatch(received: string, expected: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(received, "utf8");
  return (
    expectedBuf.length === receivedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, receivedBuf)
  );
}

function extractBridgeToken(req: IncomingMessage, url: URL): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token) return token;
  }
  const headerToken = req.headers["x-mcp-token"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  const queryToken = url.searchParams.get("token");
  if (queryToken && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

function isCrossOriginBrowserRequest(req: IncomingMessage): boolean {
  const fetchSite = req.headers["sec-fetch-site"];
  if (typeof fetchSite === "string" && fetchSite !== "same-origin" && fetchSite !== "none") {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !origin) return false;
  const host = req.headers.host;
  if (!host) return true;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.host !== host
    );
  } catch {
    return true;
  }
}

function checkBridgeAccess(
  req: IncomingMessage,
  url: URL,
  forceAuthCheck = false
): { ok: true } | { ok: false; status: number; error: string } {
  if (!forceAuthCheck && !BRIDGE_PROTECTED_ROUTES.has(url.pathname)) {
    return { ok: true };
  }

  if (isCrossOriginBrowserRequest(req)) {
    return { ok: false, status: 403, error: "Cross-origin request rejected." };
  }

  const requiresToken =
    !isLoopbackHost(BRIDGE_HOST) || !isLoopbackHost(req.socket?.remoteAddress);
  if (requiresToken) {
    if (!BRIDGE_AUTH_TOKEN) {
      return {
        ok: false,
        status: 403,
        error: "MCP_AUTH_TOKEN is required for non-loopback bridge access.",
      };
    }
    const provided = extractBridgeToken(req, url);
    if (!provided || !constantTimeTokenMatch(provided, BRIDGE_AUTH_TOKEN)) {
      return { ok: false, status: 403, error: "Invalid or missing bridge auth token." };
    }
  }

  return { ok: true };
}

export function isAuthorizedWsUpgrade(
  req: IncomingMessage
): { ok: true } | { ok: false; status: number; error: string } {
  let url: URL;
  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    return { ok: false, status: 400, error: "Bad Request" };
  }
  return checkBridgeAccess(req, url, true);
}

export async function dispatchHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let url: URL;
  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  if (
    requiresLocalAdmin(req, url.pathname) &&
    !isAuthorizedLocalAdminRequest(req)
  ) {
    res.writeHead(403, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: "Authorized local dashboard access required." }));
    return;
  }

  const bridgeAccess = checkBridgeAccess(req, url);
  if (!bridgeAccess.ok) {
    res.writeHead(bridgeAccess.status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ error: bridgeAccess.error }));
    return;
  }

  const allowedMethods: HttpMethod[] = [];
  for (const route of httpRoutes) {
    if (route.path !== url.pathname) continue;
    if (route.method === req.method) {
      try {
        await route.handler(req, res, url);
      } catch (err) {
        console.error(`[Router] Handler error for ${req.method} ${url.pathname}:`, err);
        if (!res.headersSent) {
          res.writeHead(500);
          res.end("Internal server error");
        }
      }
      return;
    }
    if (!allowedMethods.includes(route.method)) allowedMethods.push(route.method);
  }

  if (allowedMethods.length > 0) {
    res.writeHead(405, {
      Allow: allowedMethods.join(", "),
      "Content-Type": "application/json",
    });
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }

  if (url.pathname === "/health") {
    if (req.method === "GET" || req.method === "HEAD") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(req.method === "HEAD" ? undefined : JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(405, {
      Allow: "GET, HEAD",
      "Content-Type": "application/json",
    });
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}

export function dispatchWs(ws: WebSocket, req: IncomingMessage): void {
  let pathname: string;
  try {
    pathname = new URL(req.url || "/", "http://localhost").pathname;
  } catch {
    ws.close(1008, "Bad Request");
    return;
  }
  const match = wsRoutes.find((r) => r.path === pathname);
  if (match) {
    match.handler(ws, req);
    return;
  }
  defaultWsHandler?.(ws, req);
}
