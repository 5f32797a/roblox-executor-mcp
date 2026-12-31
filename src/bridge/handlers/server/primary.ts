import { createServer, IncomingMessage, ServerResponse } from "http";
import { WebSocketServer } from "ws";
import { BRIDGE_HOST, WS_PORT } from "../../../config.js";
import {
  dispatchHttp,
  dispatchWs,
  isAuthorizedWsUpgrade,
  loadRoutes,
} from "../../../http/router.js";
import {
  resetPrimaryState,
  setInstanceRole,
} from "../shared/communication.js";
import { resetRegistry } from "../shared/registry.js";
import { loadDecompilerSettings } from "../../../decompiler/settings.js";
import { ensureConfiguredLocalDecompilerProvidersRunning } from "../../../http/routes/api/decompiler-settings/setup.js";

export async function startAsPrimary(): Promise<void> {
  await loadRoutes();

  return new Promise((resolve, reject) => {
    const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
      void dispatchHttp(req, res);
    });

    httpServer.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") {
        reject(err);
      } else {
        console.error("[Primary] HTTP server error:", err);
        reject(err);
      }
    });

    httpServer.listen(WS_PORT, BRIDGE_HOST, () => {
      setInstanceRole("primary");
      resetRegistry();
      resetPrimaryState();

      console.error(
        `[Primary] MCP Bridge listening on ${BRIDGE_HOST}:${WS_PORT} (WebSocket + HTTP)`
      );

      const wss = new WebSocketServer({
        server: httpServer,
        verifyClient: ({ req }, done) => {
          const check = isAuthorizedWsUpgrade(req);
          if (!check.ok) {
            done(false, check.status, check.error);
            return;
          }
          done(true);
        },
      });
      wss.on("connection", (ws, req) => dispatchWs(ws, req));

      if (
        !process.env.NODE_TEST_CONTEXT &&
        process.env.ROBLOX_MCP_DISABLE_LOCAL_DECOMPILER_AUTOSTART !== "1"
      ) {
        void loadDecompilerSettings()
          .then((settings) => ensureConfiguredLocalDecompilerProvidersRunning(settings))
          .catch((err) => {
            console.error("[Primary] Local decompiler auto-start failed:", err);
          });
      }

      resolve();
    });
  });
}
