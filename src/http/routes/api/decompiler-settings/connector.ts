import type { IncomingMessage, ServerResponse } from "http";
import {
  loadDecompilerSettings,
  toConnectorDecompilerSettings,
} from "../../../../decompiler/settings.js";
import {
  ensureConfiguredLocalDecompilerProvidersRunning,
  isLocalDecompilerSetupRequest,
} from "./setup.js";

export async function GET(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!isLocalDecompilerSetupRequest(req)) {
    res.writeHead(403, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: "Decompiler connector settings are only available from localhost." }));
    return;
  }

  const settings = await loadDecompilerSettings();
  await ensureConfiguredLocalDecompilerProvidersRunning(settings);

  res.writeHead(200, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(toConnectorDecompilerSettings(settings)));
}
