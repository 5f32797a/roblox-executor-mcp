#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { resolveBaseUrl, getStatus, tool, events, ApiError, type ToolResult } from "./api.js";
import { c, out, info, ok, die, json, table } from "./term.js";

// dist/cli/index.js -> ../../package.json. read it so version never drifts from a bump.
const VERSION = (() => {
  try {
    const p = fileURLToPath(new URL("../../package.json", import.meta.url));
    return JSON.parse(readFileSync(p, "utf8")).version as string;
  } catch {
    return "0.0.0";
  }
})();

// ── tiny flag parser. --json, --quiet, --baseurl <url>, -f/--follow, rest = positional ──
interface Flags {
  json: boolean;
  quiet: boolean;
  follow: boolean;
  baseurl: string | null;
  file: string | null;
  _: string[];
}
function parse(argv: string[]): Flags {
  const f: Flags = { json: false, quiet: false, follow: false, baseurl: null, file: null, _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") f.json = true;
    else if (a === "--quiet" || a === "-q") f.quiet = true;
    else if (a === "--follow" || a === "-f") f.follow = true;
    else if (a === "--baseurl") f.baseurl = argv[++i] ?? null;
    else if (a === "--file" || a === "-F") f.file = argv[++i] ?? null;
    else f._.push(a);
  }
  return f;
}

// server returns {result} as a string, or {error}. unwrap to a clean value or die.
function unwrap(r: { result?: string; error?: string }): string {
  if (r.error) die(r.error, 1);
  const v = r.result ?? "";
  // tool route stringifies "Error: ..." inside result for client-side failures
  if (/^Error:\s/.test(v) || /^\[(compile|runtime|error)\]/.test(v)) die(v, 1);
  return v;
}

const HELP = `${c.bold("roblox")} ${c.gray("cli for the roblox mcp server")} ${c.gray("v" + VERSION)}

${c.bold("usage")}  roblox <command> [args] [flags]

${c.bold("commands")}
  status                 server role, uptime, connected clients
  clients                list connected game clients
  use <clientId>         set the active client for following calls
  exec '<lua>'           run lua, fire-and-forget        (-F file to load from disk)
  eval '<lua>'           run lua and print what it returns
  grep <pattern>         search decompiled scripts
  logs [-f]              console output  (-f tails live)
  spy [-f]               remote spy logs (-f tails live)
  tree <path>            descendants tree under an instance path
  info                   game place/job info
  repl                   interactive luau prompt

${c.bold("flags")}
  --json                 machine-readable output (one object per line for streams)
  --quiet, -q            suppress status chatter, data only
  --baseurl <url>        server address (default: $ROBLOX_MCP_URL or localhost:16384)
  -h, --help             this help          --version  print version

${c.bold("examples")}
  roblox eval 'return #game.Players:GetPlayers()'
  roblox exec -F fly.lua
  roblox logs -f --json | jq -r .msg
  ROBLOX_MCP_URL=http://192.168.1.20:16384 roblox status`;

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help" || argv[0] === "help") {
    info(HELP);
    process.exit(argv.length === 0 ? 1 : 0);
  }
  if (argv[0] === "--version" || argv[0] === "-v") {
    out(VERSION);
    return;
  }

  const cmd = argv[0];
  const flags = parse(argv.slice(1));
  const base = resolveBaseUrl(flags.baseurl);
  const quiet = flags.quiet;

  switch (cmd) {
    case "status":
      return cmdStatus(base, flags);
    case "clients":
      return cmdClients(base, flags);
    case "use":
      return cmdUse(base, flags);
    case "exec":
      return cmdExec(base, flags, quiet);
    case "eval":
      return cmdEval(base, flags);
    case "grep":
      return cmdGrep(base, flags);
    case "logs":
      return cmdLogs(base, flags);
    case "spy":
      return cmdSpy(base, flags);
    case "tree":
      return cmdTree(base, flags);
    case "info":
      return cmdInfo(base, flags);
    case "repl":
      return cmdRepl(base, flags);
    default:
      die(`unknown command '${cmd}'${didYouMean(cmd)}\nrun 'roblox help' for the list.`, 1);
  }
}

const COMMANDS = ["status", "clients", "use", "exec", "eval", "grep", "logs", "spy", "tree", "info", "repl"];
function didYouMean(cmd: string): string {
  const hit = COMMANDS.find((x) => x.startsWith(cmd[0] ?? "") && Math.abs(x.length - cmd.length) <= 2);
  return hit ? `. did you mean '${hit}'?` : "";
}

// ── commands ─────────────────────────────────────────────────────────────

async function cmdStatus(base: string, flags: Flags) {
  const st = await getStatus(base);
  if (flags.json) return json(st);
  const clients = (st.clients as Record<string, unknown>[]) ?? [];
  const up = msToClock(Date.now() - Number(st.startedAt));
  info(`${c.bold("role")} ${st.role}   ${c.bold("uptime")} ${up}   ${c.bold("clients")} ${clients.length}   ${c.bold("relays")} ${st.relayClients}`);
  if (clients.length === 0) return info(c.dim("no clients connected"));
  table(
    clients.map((cl) => [
      c.cyan(String(cl.username ?? "?")),
      c.dim(String(cl.clientId ?? "")),
      String(cl.placeName ?? cl.placeId ?? ""),
      String(cl.transport ?? ""),
    ]),
    ["user", "clientId", "place", "transport"]
  );
}

async function cmdClients(base: string, flags: Flags) {
  const st = await getStatus(base);
  const clients = (st.clients as Record<string, unknown>[]) ?? [];
  if (flags.json) return json(clients);
  if (clients.length === 0) die("no clients connected", 2);
  table(
    clients.map((cl) => [c.cyan(String(cl.username)), c.dim(String(cl.clientId)), String(cl.placeName ?? cl.placeId)]),
    ["user", "clientId", "place"]
  );
}

async function cmdUse(base: string, flags: Flags) {
  const id = flags._[0];
  if (!id) die("usage: roblox use <clientId>", 1);
  const r = await tool(base, "set-active-client", { clientId: id });
  if (r.error) die(r.error, 1);
  if (flags.json) return json({ ok: true, clientId: id });
  ok(`active client -> ${id}`);
}

async function cmdExec(base: string, flags: Flags, quiet: boolean) {
  const code = flags.file ? readFileSync(flags.file, "utf8") : flags._[0];
  if (!code) die("usage: roblox exec '<lua>'   |   roblox exec -F file.lua", 1);
  const r = await tool(base, "execute", { code });
  if (r.error) die(r.error, 1);
  if (flags.json) return json({ ok: true });
  if (!quiet) ok("dispatched");
}

async function cmdEval(base: string, flags: Flags) {
  const code = flags.file ? readFileSync(flags.file, "utf8") : flags._[0];
  if (!code) die("usage: roblox eval '<lua that returns ...>'", 1);
  const r = await tool(base, "get-data-by-code", { code });
  const v = unwrap(r);
  if (flags.json) return json({ result: v });
  out(v);
}

async function cmdGrep(base: string, flags: Flags) {
  const pattern = flags._[0];
  if (!pattern) die("usage: roblox grep <pattern>", 1);
  const r = await tool(base, "script-grep", { query: pattern });
  const v = unwrap(r);
  if (flags.json) return json({ result: v });
  out(v);
}

async function cmdTree(base: string, flags: Flags) {
  const root = flags._[0];
  if (!root) die("usage: roblox tree <instance-path>", 1);
  const r = await tool(base, "get-descendants-tree", { root });
  const v = unwrap(r);
  if (flags.json) return json({ result: v });
  out(v);
}

async function cmdInfo(base: string, flags: Flags) {
  const r = await tool(base, "get-game-info", {});
  const v = unwrap(r);
  if (flags.json) return json({ result: v });
  out(v);
}

async function cmdLogs(base: string, flags: Flags) {
  if (!flags.follow) {
    const r = await tool(base, "get-console-output", { limit: 50, logsOrder: "OldestFirst", format: flags.json ? "raw" : "json" });
    const v = unwrap(r);
    if (flags.json) {
      try {
        return json(JSON.parse(v));
      } catch {
        return out(v);
      }
    }
    return out(v);
  }
  // no console SSE kind exists, so poll + diff. dedup on the raw line text we've already printed.
  info(c.dim("tailing console (ctrl-c to stop)…"));
  let stop = false;
  process.on("SIGINT", () => {
    stop = true;
    info("");
    process.exit(0);
  });
  const seen = new Set<string>();
  let primed = false;
  while (!stop) {
    const r = await tool(base, "get-console-output", { limit: 200, logsOrder: "OldestFirst", format: "json" }).catch(() => null);
    if (r && !r.error && r.result) {
      for (const line of r.result.split("\n")) {
        if (!line.trim()) continue;
        if (seen.has(line)) continue;
        seen.add(line);
        if (primed) out(line); // skip the first batch (history), only show new
      }
      primed = true;
      if (seen.size > 4000) seen.clear(); // bound memory on long tails
    }
    await sleep(800);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function cmdSpy(base: string, flags: Flags) {
  if (!flags.follow) {
    const r = await tool(base, "get-remote-spy-logs", { limit: 25 });
    const v = unwrap(r);
    if (flags.json) return json({ result: v });
    return out(v);
  }
  // spy needs the stream turned on first, then SSE kind=remote-call
  await tool(base, "subscribe-remote", { enable: true });
  info(c.dim("tailing remote spy (ctrl-c to stop)…"));
  await streamKind(base, "remote-call", flags);
}

async function streamKind(base: string, kind: string, flags: Flags) {
  const ac = new AbortController();
  process.on("SIGINT", () => {
    ac.abort();
    info("");
    process.exit(0);
  });
  try {
    for await (const ev of events(base, kind, ac.signal)) {
      if (flags.json) out(JSON.stringify(ev.data));
      else out(formatEvent(ev.data));
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    throw e;
  }
}

function formatEvent(data: unknown): string {
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    const name = o.remoteName ?? o.name ?? o.message ?? "";
    const dir = o.direction ? c.dim(`[${o.direction}]`) : "";
    return `${c.cyan(String(name))} ${dir}`.trim();
  }
  return String(data);
}

// ── interactive luau repl ────────────────────────────────────────────────
async function cmdRepl(base: string, flags: Flags) {
  // make sure something is connected before dropping into the prompt
  const st = await getStatus(base).catch(() => null);
  if (!st || !(st.connected as boolean)) die("no client connected, can't start repl", 2);
  const who = (st.clients as Record<string, unknown>[])?.[0]?.username ?? "?";
  info(`${c.bold("roblox repl")}  ${c.dim("→ " + base + "  client=" + who)}`);
  info(c.dim("type luau, it's wrapped in 'return (...)' if it's an expression. .exit to quit.\n"));

  const rl = createInterface({ input: process.stdin, output: process.stderr, prompt: c.green("» ") });
  rl.prompt();
  rl.on("line", async (line) => {
    const src = line.trim();
    if (!src) return rl.prompt();
    if (src === ".exit" || src === ".quit") return rl.close();
    // try as expression first (return ...), fall back to raw statement
    const code = /^(local|for|while|if|do|function|repeat|return)\b/.test(src) ? src : `return (${src})`;
    const r = await tool(base, "get-data-by-code", { code }).catch((e: ApiError): ToolResult => ({ error: e.message }));
    if (r.error) info(c.red(r.error));
    else {
      const v = r.result ?? "";
      if (/^Error:\s/.test(v) || /^\[(compile|runtime|error)\]/.test(v)) info(c.red(v));
      else out(v || c.dim("nil"));
    }
    rl.prompt();
  });
  rl.on("close", () => {
    info(c.dim("bye"));
    process.exit(0);
  });
}

main().catch((e) => {
  if (e instanceof ApiError) die(e.message, e.code);
  die(e?.stack || String(e), 1);
});

function msToClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const sec = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${sec}`;
}
