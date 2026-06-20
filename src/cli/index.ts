#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { resolveBaseUrl, getStatus, tool, events, ApiError, type ToolResult } from "./api.js";
import { c, out, info, ok, warn, die, json, table } from "./term.js";

// dist/cli/index.js -> ../../package.json. read it so version never drifts from a bump.
const VERSION = (() => {
  try {
    const p = fileURLToPath(new URL("../../package.json", import.meta.url));
    return JSON.parse(readFileSync(p, "utf8")).version as string;
  } catch {
    return "0.0.0";
  }
})();

// tiny flag parser. --json, --quiet, --baseurl <url>, -f/--follow, rest = positional
interface Flags {
  json: boolean;
  quiet: boolean;
  follow: boolean;
  watch: boolean;
  copy: boolean;
  baseurl: string | null;
  file: string | null;
  every: string | null;
  _: string[];
}
function parse(argv: string[]): Flags {
  const f: Flags = { json: false, quiet: false, follow: false, watch: false, copy: false, baseurl: null, file: null, every: null, _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") f.json = true;
    else if (a === "--quiet" || a === "-q") f.quiet = true;
    else if (a === "--follow" || a === "-f") f.follow = true;
    else if (a === "--watch" || a === "-w") f.watch = true;
    else if (a === "--copy" || a === "-c") f.copy = true;
    else if (a === "--baseurl") f.baseurl = argv[++i] ?? null;
    else if (a === "--file" || a === "-F") f.file = argv[++i] ?? null;
    else if (a === "--every" || a === "--interval" || a === "-n") f.every = argv[++i] ?? null;
    else f._.push(a);
  }
  return f;
}

// "1500", "1.5s", "2m", "750ms" -> ms. used by watch --every.
function parseDuration(s: string | null, fallbackMs: number): number {
  if (!s) return fallbackMs;
  const m = /^(\d+(?:\.\d+)?)(ms|s|m)?$/.exec(s.trim());
  if (!m) return fallbackMs;
  const n = parseFloat(m[1]);
  const unit = m[2] ?? "ms";
  if (unit === "s") return n * 1000;
  if (unit === "m") return n * 60000;
  return n;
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
  run <file.lua> [-w]    run a file; -w re-runs it on every save (hot reload)
  watch '<lua>' [-n 1s]  re-run an eval on a loop, reprint each tick
  grep <pattern>         search decompiled scripts
  logs [-f]              console output  (-f tails live)
  spy [-f]               remote spy logs (-f tails live)
  tree <path>            descendants tree under an instance path
  info                   game place/job info
  loader [-c]            print the executor loadstring for this server (-c copies)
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
    case "run":
      return cmdRun(base, flags);
    case "watch":
      return cmdWatch(base, flags);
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
    case "loader":
      return cmdLoader(base, flags);
    case "repl":
      return cmdRepl(base, flags);
    default:
      die(`unknown command '${cmd}'${didYouMean(cmd)}\nrun 'roblox help' for the list.`, 1);
  }
}

const COMMANDS = ["status", "clients", "use", "exec", "eval", "run", "watch", "grep", "logs", "spy", "tree", "info", "loader", "repl"];
function didYouMean(cmd: string): string {
  const hit = COMMANDS.find((x) => x.startsWith(cmd[0] ?? "") && Math.abs(x.length - cmd.length) <= 2);
  return hit ? `. did you mean '${hit}'?` : "";
}

// commands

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

// wrap user source so a re-run tears down the previous run before starting.
// STATE survives reloads (config/handles). STATE.onCleanup(fn) registers teardown
// (disconnect connections, destroy drawings) so saves don't stack loops -> lag/crash.
function hotWrap(src: string, label: string): string {
  const lbl = label.replace(/[^\w.-]/g, "_");
  // build via concat so the user source is never parsed by us, only by luau.
  return [
    `local genv = getgenv()`,
    `genv.__roblox_cli = genv.__roblox_cli or {}`,
    `local slot = genv.__roblox_cli["${lbl}"] or {}`,
    `genv.__roblox_cli["${lbl}"] = slot`,
    // run prior cleanups, swallow individual errors so one bad teardown can't block reload
    `if slot.__cleanup then for _,fn in ipairs(slot.__cleanup) do pcall(fn) end end`,
    `slot.__cleanup = {}`,
    `slot.onCleanup = function(fn) if type(fn)=="function" then table.insert(slot.__cleanup, fn) end end`,
    `genv.STATE = slot`,
    `local body = function()`,
    src,
    `end`,
    `local ok, err = pcall(body)`,
    `if not ok then warn("[roblox cli:${lbl}] "..tostring(err)) end`,
    `return ok and "applied" or ("error: "..tostring(err))`,
  ].join("\n");
}

async function cmdRun(base: string, flags: Flags) {
  const file = flags.file ?? flags._[0];
  if (!file) die("usage: roblox run <file.lua> [-w]", 1);
  const label = file.split(/[\\/]/).pop() || "live";

  // returns true on a clean apply. watch mode ignores it (stays resilient),
  // one-shot run uses it for the exit code.
  async function reload(): Promise<boolean> {
    let src: string;
    try {
      src = readFileSync(file, "utf8");
    } catch (e) {
      warn(`can't read ${file}: ${(e as Error).message}`);
      return false;
    }
    // run + return status so we can show compile/runtime errors instead of going silent
    const r = await tool(base, "get-data-by-code", { code: hotWrap(src, label) }).catch((e: ApiError): ToolResult => ({ error: e.message }));
    if (r.error) {
      warn(r.error);
      return false;
    }
    const v = r.result ?? "";
    if (v.startsWith("error:") || /^\[(compile|runtime|error)\]/.test(v) || /^Error:/.test(v)) {
      warn(v);
      return false;
    }
    if (!flags.quiet) ok(`${label} ${c.dim(stamp())}`);
    return true;
  }

  if (!flags.watch) {
    const okRun = await reload();
    process.exit(okRun ? 0 : 1);
  }
  await reload();

  info(c.dim(`watching ${file} (ctrl-c to stop)…`));
  // editors fire multiple fs events per save, so debounce. and never let a reload
  // overlap itself: if one is in flight when the timer fires, queue a single rerun.
  let busy = false;
  let queued = false;
  let timer: NodeJS.Timeout | null = null;
  const trigger = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (busy) {
        queued = true;
        return;
      }
      busy = true;
      do {
        queued = false;
        await reload();
      } while (queued);
      busy = false;
    }, 200);
  };
  // lazy import so the rest of the cli has zero fs.watch overhead
  const { watch } = await import("node:fs");
  const w = watch(file, { persistent: true }, () => trigger());
  process.on("SIGINT", () => {
    w.close();
    info("");
    process.exit(0);
  });
  await new Promise(() => {}); // run until ctrl-c
}

async function cmdWatch(base: string, flags: Flags) {
  const code = flags.file ? readFileSync(flags.file, "utf8") : flags._[0];
  if (!code) die("usage: roblox watch '<lua that returns ...>' [-n 1s]", 1);
  // floor at 250ms so a typo can't hammer the game into lag. default 1s.
  const everyMs = Math.max(250, parseDuration(flags.every, 1000));

  let stop = false;
  process.on("SIGINT", () => {
    stop = true;
    info("");
    process.exit(0);
  });

  const clear = process.stdout.isTTY ? "\x1b[2J\x1b[H" : "";
  let busy = false;
  while (!stop) {
    if (!busy) {
      busy = true;
      const r = await tool(base, "get-data-by-code", { code }).catch((e: ApiError): ToolResult => ({ error: e.message }));
      busy = false;
      if (flags.json) {
        out(JSON.stringify({ t: Date.now(), result: r.result ?? null, error: r.error ?? null }));
      } else {
        if (clear) process.stdout.write(clear);
        info(c.dim(`every ${everyMs}ms  ${stamp()}  (ctrl-c to stop)`));
        const v = r.result ?? "";
        if (r.error) warn(r.error);
        else if (v.startsWith("error:") || /^\[(compile|runtime|error)\]/.test(v) || /^Error:/.test(v)) warn(v);
        else out(v || c.dim("nil"));
      }
    }
    await sleep(everyMs);
  }
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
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

// build the executor loadstring for THIS server. base is whatever resolveBaseUrl gave us
// (env, --baseurl, or default), so a cross-machine setup just works without a separate flag.
function buildLoader(base: string): string {
  // connector wants host:port, no scheme. default stays localhost:16384 like the connector's fallback
  let bridge = base.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!bridge) bridge = "localhost:16384";
  if (bridge === "localhost:16384") {
    return `local bridgeUrl = getgenv().BridgeURL or "localhost:16384"\nloadstring(game:HttpGet("http://" .. bridgeUrl .. "/script.luau"))()`;
  }
  return `getgenv().BridgeURL = "${bridge}"\nlocal bridgeUrl = getgenv().BridgeURL\nloadstring(game:HttpGet("http://" .. bridgeUrl .. "/script.luau"))()`;
}

// best-effort clipboard. returns the tool that worked or null. dont throw, copy is a nicety
async function clip(text: string): Promise<string | null> {
  const { spawn } = await import("node:child_process");
  const tries: [string, string[]][] = process.platform === "darwin"
    ? [["pbcopy", []]]
    : process.platform === "win32"
    ? [["clip", []]]
    : [["wl-copy", []], ["xclip", ["-selection", "clipboard"]], ["xsel", ["--clipboard", "--input"]], ["termux-clipboard-set", []]];
  for (const [bin, args] of tries) {
    const okd = await new Promise<boolean>((res) => {
      try {
        const p = spawn(bin, args, { stdio: ["pipe", "ignore", "ignore"] });
        p.on("error", () => res(false));
        p.on("close", (code) => res(code === 0));
        p.stdin.end(text);
      } catch {
        res(false);
      }
    });
    if (okd) return bin;
  }
  return null;
}

async function cmdLoader(base: string, flags: Flags) {
  const snippet = buildLoader(base);
  if (flags.json) {
    out(JSON.stringify({ loader: snippet, bridge: base.replace(/^https?:\/\//, "").replace(/\/+$/, "") || "localhost:16384" }));
    return;
  }
  out(snippet);
  if (flags.copy) {
    const used = await clip(snippet);
    if (used) ok(`copied to clipboard (${used})`);
    else warn("couldn't copy, no clipboard tool found");
  }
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
  // make sure the cobalt spy is loaded in the client either way
  const ens = await tool(base, "ensure-remote-spy", {}).catch((e: ApiError): ToolResult => ({ error: e.message }));
  if (ens.error) die(ens.error, ens.error.includes("active client") ? 2 : 1);

  if (!flags.follow) {
    const r = await tool(base, "get-remote-spy-logs", { limit: 25 });
    const v = unwrap(r);
    if (flags.json) return json({ result: v });
    return out(v);
  }
  // turn streaming on, then read the SSE remote-call feed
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

// interactive luau repl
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
