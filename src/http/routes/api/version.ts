import type { IncomingMessage, ServerResponse } from "http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// package.json read once at boot. survives the dist relocation by walking up.
let cached: any = null;
function loadPkg() {
  if (cached) return cached;
  let dir = __dirname;
  for (let i = 0; i < 8; i++) {
    const p = path.join(dir, "package.json");
    if (fs.existsSync(p)) {
      try { cached = JSON.parse(fs.readFileSync(p, "utf8")); return cached; } catch {}
    }
    dir = path.dirname(dir);
  }
  cached = { version: "0.0.0", connectorVersion: "0.0.0" };
  return cached;
}

// what counts as "too old to boot". bump this when we add server contracts
// the old connector can't speak (eg /api/decompile didn't exist before 3.0.0)
const MIN_BOOTABLE_CONNECTOR = "3.0.0";

function cmp(a: string, b: string): number {
  const pa = a.split(".").map(n => parseInt(n, 10) || 0);
  const pb = b.split(".").map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] ?? 0, db = pb[i] ?? 0;
    if (da !== db) return da < db ? -1 : 1;
  }
  return 0;
}

function detectPlatform() {
  // node's os.platform gives darwin/linux/win32. then guess termux/wsl from env.
  const plat = os.platform();
  const release = os.release();

  if (plat === "darwin") return { os: "macos", display: "macOS", release };
  if (plat === "win32") return { os: "windows", display: "Windows", release };

  if (plat === "linux") {
    if (process.env.PREFIX && process.env.PREFIX.includes("com.termux")) {
      return { os: "termux", display: "Termux (Android)", release };
    }
    if (release.toLowerCase().includes("microsoft") || release.toLowerCase().includes("wsl")) {
      return { os: "wsl", display: "WSL", release };
    }
    if (release.toLowerCase().includes("proot") || (process.env.PROOT_TMP_DIR)) {
      return { os: "termux", display: "Termux + proot", release };
    }
    return { os: "linux", display: "Linux", release };
  }

  return { os: plat, display: plat, release };
}

function platformAdvice(targetOs: string, kind: "outdated" | "blocked") {
  const updateCmd: Record<string, string> = {
    macos:   "cd ~/roblox-executor-mcp && git pull && npm run update",
    linux:   "cd ~/roblox-executor-mcp && git pull && npm run update",
    termux:  "cd ~/roblox-executor-mcp && git pull && npm run update   # restart cloudflared after",
    wsl:     "cd ~/roblox-executor-mcp && git pull && npm run update",
    windows: 'cd %USERPROFILE%\\roblox-executor-mcp && git pull && npm run update',
  };
  const tunnelHint: Record<string, string> = {
    macos:   "Re-run your ngrok / cloudflared tunnel after restart.",
    linux:   "Re-run your tunnel after restart.",
    termux:  "Cloudflared tunnel needs to be restarted manually on Termux.",
    wsl:     "If using ngrok from WSL, restart it too.",
    windows: "Re-run your tunnel from the Windows side.",
  };
  return {
    severity: kind,
    fix: updateCmd[targetOs] ?? updateCmd.linux,
    tunnelHint: tunnelHint[targetOs] ?? tunnelHint.linux,
  };
}

export async function GET(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const pkg = loadPkg();
  const url = new URL(req.url ?? "/", "http://x");
  const clientReports = url.searchParams.get("connector") ?? undefined;
  const clientPlatform = url.searchParams.get("platform") ?? undefined;

  const serverPlat = detectPlatform();
  const out: any = {
    server: {
      version: pkg.version,
      platform: serverPlat,
    },
    connector: {
      latest: pkg.connectorVersion ?? pkg.version,
      minBootable: MIN_BOOTABLE_CONNECTOR,
    },
  };

  if (clientReports) {
    const latest = pkg.connectorVersion ?? pkg.version;
    const min = MIN_BOOTABLE_CONNECTOR;
    let status: "current" | "outdated" | "blocked" = "current";
    if (cmp(clientReports, min) < 0) status = "blocked";
    else if (cmp(clientReports, latest) < 0) status = "outdated";

    out.compare = {
      reportedVersion: clientReports,
      status,
      reportedPlatform: clientPlatform,
      ...(status !== "current" ? platformAdvice(clientPlatform ?? serverPlat.os, status) : {}),
    };
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(out));
}
