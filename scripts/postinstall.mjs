#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { existsSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const boot = resolve(root, "dist", "index.js");

if (process.env.npm_config_global || process.env.npm_config_production === "false") {
  // user installed us, print where the thing actually lives
}

const ok = existsSync(boot);
const w = (s) => process.stdout.write(s + "\n");

w("");
w("roblox-mcp installed");
w("");
w("  boot path:  " + boot);
w("  status:     " + (ok ? "ready" : "build first: npm run build"));
w("");
w("  start:      node " + boot);
w("  or:         npm start    (from " + root + ")");
w("");
w("  docs:       see README.md + CLAUDE_MCP.md / CURSOR_MCP.md / etc");
w("");
