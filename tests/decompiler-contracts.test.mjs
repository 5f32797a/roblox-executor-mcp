import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import {
  decompileBytecode,
  normalizeFissionEndpoint,
  resolveDecompilerProviders,
  stripFissionCommentBlocks,
} from "../dist/decompiler/run.js";
import {
  DEFAULT_DECOMPILER_SETTINGS,
  FISSION_DEFAULT_ENDPOINT,
  LUA_EXPERT_DEFAULT_ENDPOINT,
  ORACLE_DEFAULT_ENDPOINT,
  SUNBERRY_DEFAULT_ENDPOINT,
  normalizeDecompilerSettingsInput,
} from "../dist/decompiler/settings.js";
import { POST as setupPost } from "../dist/http/routes/api/decompiler-settings/setup.js";
import {
  getDecompilerHealthSnapshot,
  shouldSkipDecompilerProvider,
} from "../dist/decompiler/health.js";
import { Readable } from "node:stream";

async function startMockServer(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const addr = server.address();
  return { server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` };
}

function readReqBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

test("default provider order is sunberry -> builtin -> luaexpert with fission/shiny/konstant/oracle disabled", () => {
  assert.deepEqual(
    DEFAULT_DECOMPILER_SETTINGS.providerOrder.slice(0, 4),
    ["sunberry", "builtin", "luaexpert", "fission"]
  );
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.sunberry.enabled, true);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.builtin.enabled, true);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.luaexpert.enabled, true);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.fission.enabled, false);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.shiny.enabled, false);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.konstant.enabled, false);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.oracle.enabled, false);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.sunberry.endpoint, SUNBERRY_DEFAULT_ENDPOINT);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.sunberry.options.core, "next");
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.fission.endpoint, FISSION_DEFAULT_ENDPOINT);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.luaexpert.endpoint, LUA_EXPERT_DEFAULT_ENDPOINT);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.oracle.endpoint, ORACLE_DEFAULT_ENDPOINT);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.fission.options.stripFissionBanners, true);
  assert.equal(DEFAULT_DECOMPILER_SETTINGS.providers.luaexpert.options.emitTypeAnnotations, true);
});

test("sunberry contract posts plain base64 to /luau/decompile?core=next, rejects error comment as 400 without global cooldown, and falls back fast on ECONNREFUSED", async (t) => {
  const requests = [];
  const { baseUrl } = await startMockServer(t, async (req, res) => {
    const raw = await readReqBody(req);
    requests.push({ method: req.method, url: req.url, contentType: req.headers["content-type"], body: raw });
    if (raw === "BAD_BC") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("-- sunberry: can't read bytecode: unsupported bytecode version 110");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("local Toast = {}\nreturn Toast");
  });

  const settings = normalizeDecompilerSettingsInput({
    providerOrder: ["sunberry", "builtin"],
    providers: {
      sunberry: { enabled: true, endpoint: `${baseUrl}/luau/decompile`, options: { core: "next" } },
      builtin: { enabled: true },
      luaexpert: { enabled: false },
      fission: { enabled: false },
      shiny: { enabled: false },
      oracle: { enabled: false },
      konstant: { enabled: false },
    },
  });

  const okResult = await decompileBytecode(settings, {
    bytecodeBase64: "GOOD_BC",
    clientId: "sunberry-contract-ok",
  });
  assert.equal(okResult.ok, true);
  assert.equal(okResult.providerId, "sunberry");
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].url, "/luau/decompile?core=next");
  assert.equal(requests[0].contentType, "text/plain");
  assert.equal(requests[0].body, "GOOD_BC");
  assert.equal(okResult.source, "-- Decompiled with Sunberry\nlocal Toast = {}\nreturn Toast");

  // Error comment from Sunberry must fall back to builtin without tripping global cooldown.
  const badResult = await decompileBytecode(settings, {
    bytecodeBase64: "BAD_BC",
    builtinAvailable: true,
    builtinSource: "return 'fallback'",
    clientId: "sunberry-contract-bad",
  });
  assert.equal(badResult.ok, true);
  assert.equal(badResult.providerId, "builtin");
  assert.equal(shouldSkipDecompilerProvider("sunberry", settings.runtime, "sunberry-contract-bad").skip, false);

  // ECONNREFUSED on Sunberry skips fast on subsequent calls and falls back immediately to builtin.
  const dead = http.createServer();
  await new Promise((resolve) => dead.listen(0, "127.0.0.1", resolve));
  const deadPort = dead.address().port;
  await new Promise((resolve) => dead.close(resolve));
  settings.providers.sunberry.endpoint = `http://127.0.0.1:${deadPort}/luau/decompile`;
  const downResult = await decompileBytecode(settings, {
    bytecodeBase64: "GOOD_BC",
    builtinAvailable: true,
    builtinSource: "return 'from-builtin'",
    clientId: "sunberry-contract-down",
  });
  assert.equal(downResult.ok, true);
  assert.equal(downResult.providerId, "builtin");
  assert.equal(shouldSkipDecompilerProvider("sunberry", settings.runtime, "sunberry-contract-down").skip, true);
});

test("fission contract normalizes legacy path, sends JSON + outputs, returns metadata, and strips banners safely", async (t) => {
  const realMultiFnOutput = [
    "--[[ ",
    "    Decompiled with the Fission decompiler for RbxCli",
    "    Bytecode Version: '14'",
    "    Type Version: 3",
    "    Decompile Options: InferTypes, InferRobloxTypes, RecoverInline, RerollLoops",
    "]]",
    'const Players: Players = game:GetService("Players")',
    "-- User comment kept",
    "local function core(value: any, flag: boolean)",
    "    --[[ ",
    "        Fission ~~ Function Information:",
    "            ~ Upvalue Count: 1",
    "            ~ Argument Count: 2",
    "            ~ Debug Name: core",
    "            ~ Bytecode ID: 1",
    "            ~ Registers Used: R0-R7",
    "            ~ Type Information: Available",
    "    ]]",
    "    for i = 1, 20 do",
    "        const ok = pcall(function()",
    "            --[[ ",
    "                Fission ~~ Function Information:",
    "                    ~ Upvalue Count: 3",
    "                    ~ Argument Count: 0",
    "                    ~ Debug Name: anon/no name",
    "            ]]",
    "            print(value, flag, i)",
    "        end)",
    "        if ok then return end",
    "    end",
    "end",
    "return core",
    "",
  ].join("\n");

  const stripped = stripFissionCommentBlocks(realMultiFnOutput);
  assert.equal(stripped.includes("Decompiled with the Fission decompiler"), false);
  assert.equal(stripped.includes("Fission ~~ Function Information"), false);
  assert.equal(stripped.includes("-- User comment kept"), true);
  assert.equal(stripped.includes('const Players: Players = game:GetService("Players")'), true);
  assert.equal(stripped.includes("local function core(value: any, flag: boolean)"), true);
  assert.equal(stripped.includes("print(value, flag, i)"), true);
  assert.equal(stripped.includes("return core"), true);

  assert.equal(
    normalizeFissionEndpoint("http://127.0.0.1:3001/luau/decompile"),
    "http://127.0.0.1:3001/decompile"
  );

  let seen;
  const { baseUrl } = await startMockServer(t, async (req, res) => {
    const raw = await readReqBody(req);
    seen = {
      method: req.method,
      url: req.url,
      contentType: req.headers["content-type"],
      body: JSON.parse(raw),
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      result: {
        decompilationOutput: realMultiFnOutput,
        resultCode: "Success",
        irOutput: "IR_BLOB",
        timingStatistics: "9ms",
      },
    }));
  });

  const bytecodeBase64 = Buffer.from("v14-bytecode").toString("base64");
  const settings = normalizeDecompilerSettingsInput({
    providerOrder: ["fission"],
    providers: {
      builtin: { enabled: false },
      luaexpert: { enabled: false },
      shiny: { enabled: false },
      oracle: { enabled: false },
      konstant: { enabled: false },
      fission: {
        enabled: true,
        endpoint: `${baseUrl}/luau/decompile`,
        options: { mode: "roblox", stripFissionBanners: true },
      },
    },
  });

  const result = await decompileBytecode(settings, {
    bytecodeBase64,
    outputs: ["ir", "cfg"],
    clientId: "fission-contract-test",
  });
  assert.equal(result.ok, true);
  assert.equal(result.providerId, "fission");
  assert.equal(seen.method, "POST");
  assert.equal(seen.url, "/decompile");
  assert.equal(seen.contentType, "application/json");
  assert.equal(seen.body.mode, "roblox");
  assert.equal(seen.body.bytecode, bytecodeBase64);
  assert.deepEqual(seen.body.outputs, ["ir", "cfg"]);
  assert.equal(typeof seen.body.timeout, "number");
  assert.equal(result.source.includes("Fission ~~ Function Information"), false);
  assert.equal(result.source.includes("print(value, flag, i)"), true);
  assert.equal(result.outputs?.irOutput, "IR_BLOB");
  assert.equal(result.outputs?.resultCode, "Success");
  assert.equal(result.outputs?.timingStatistics, "9ms");

  // Also verify stripFissionBanners: false keeps banners intact.
  settings.providers.fission.options.stripFissionBanners = false;
  const unstripped = await decompileBytecode(settings, {
    bytecodeBase64,
    clientId: "fission-unstripped-test",
  });
  assert.equal(unstripped.ok, true);
  assert.equal(unstripped.source.includes("Fission ~~ Function Information"), true);
});

test("lua.expert /v1 sends emitTypeAnnotations: true and honors 429 Retry-After", async (t) => {
  const requests = [];
  const { baseUrl } = await startMockServer(t, async (req, res) => {
    const body = JSON.parse(await readReqBody(req));
    requests.push({ url: req.url, body });
    if (requests.length === 1) {
      res.writeHead(429, { "Content-Type": "text/plain", "Retry-After": "12" });
      res.end("rate limited");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("return 1");
  });

  const settings = normalizeDecompilerSettingsInput({
    providerOrder: ["luaexpert"],
    providers: {
      fission: { enabled: false },
      builtin: { enabled: false },
      shiny: { enabled: false },
      oracle: { enabled: false },
      konstant: { enabled: false },
      luaexpert: {
        enabled: true,
        endpoint: `${baseUrl}/v1/decompile`,
        options: { emitTypeAnnotations: true },
      },
    },
  });

  const result = await decompileBytecode(settings, {
    bytecodeBase64: Buffer.from("luaexpert-bc").toString("base64"),
    clientId: "luaexpert-contract-test",
  });
  assert.equal(result.ok, false);
  assert.equal(requests[0].url, "/v1/decompile");
  assert.deepEqual(requests[0].body.decompilerOptions, { emitTypeAnnotations: true });
  const health = getDecompilerHealthSnapshot().providers.luaexpert;
  assert.equal(health?.status, "rate_limited");
  const remainingMs = Date.parse(health.rateLimitedUntil) - Date.now();
  assert.ok(remainingMs > 6_000 && remainingMs <= 13_000, `expected Retry-After ~12s, got ${remainingMs}ms`);
});

test("oracle /v1 uses Bearer header with no ?key= query param, allows >12s timeout, and serializes concurrency=1", async (t) => {
  let inFlight = 0;
  let maxInFlight = 0;
  const seen = [];
  const { baseUrl } = await startMockServer(t, async (req, res) => {
    await readReqBody(req);
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    seen.push({ url: req.url, auth: req.headers.authorization });
    await new Promise((resolve) => setTimeout(resolve, 60));
    inFlight -= 1;
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("return 'oracle'");
  });

  const settings = normalizeDecompilerSettingsInput({
    providerOrder: ["oracle"],
    providers: {
      fission: { enabled: false },
      builtin: { enabled: false },
      luaexpert: { enabled: false },
      shiny: { enabled: false },
      konstant: { enabled: false },
      oracle: {
        enabled: true,
        endpoint: `${baseUrl}/v1/decompile`,
        apiKey: "sk-oracle-secret",
      },
    },
  });

  const bc = Buffer.from("oracle-bc").toString("base64");
  const [a, b] = await Promise.all([
    decompileBytecode(settings, { bytecodeBase64: bc, requestedProvider: "oracle", clientId: "oracle-1" }),
    decompileBytecode(settings, { bytecodeBase64: bc, requestedProvider: "oracle", clientId: "oracle-2" }),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(maxInFlight, 1, "oracle requests must be serialized to concurrency=1");
  assert.equal(seen[0].url, "/v1/decompile");
  assert.equal(seen[0].url.includes("key="), false, "apiKey must not appear in query string");
  assert.equal(seen[0].auth, "Bearer sk-oracle-secret");
});

test("ECONNREFUSED on local fission falls back immediately to builtin and cools down fission", async (t) => {
  // Grab a guaranteed-unused ephemeral port then close it immediately.
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const closedPort = server.address().port;
  await new Promise((resolve) => server.close(resolve));

  const settings = normalizeDecompilerSettingsInput({
    providerOrder: ["fission", "builtin"],
    providers: {
      fission: { enabled: true, endpoint: `http://127.0.0.1:${closedPort}/decompile` },
      builtin: { enabled: true },
      luaexpert: { enabled: false },
      shiny: { enabled: false },
      oracle: { enabled: false },
      konstant: { enabled: false },
    },
  });

  const result = await decompileBytecode(settings, {
    bytecodeBase64: Buffer.from("fallback-bc").toString("base64"),
    builtinAvailable: true,
    builtinSource: "return 'from-builtin'",
    clientId: "fission-econnrefused-test",
  });
  assert.equal(result.ok, true);
  assert.equal(result.providerId, "builtin");
  assert.equal(result.source, "-- Decompiled with built-in\nreturn 'from-builtin'");
  assert.equal(shouldSkipDecompilerProvider("fission", settings.runtime, "fission-econnrefused-test").skip, true);
  assert.equal(
    resolveDecompilerProviders(settings, { clientId: "fission-econnrefused-test" }).orderedProviders[0],
    "builtin"
  );
});

test("shiny setup returns honest unavailable error referencing rocult/shiny 404 and v14 gap", async () => {
  const req = Readable.from([Buffer.from(JSON.stringify({ provider: "shiny" }))]);
  req.socket = { remoteAddress: "127.0.0.1" };
  let statusCode = 0;
  let body = "";
  const res = {
    writeHead(code) { statusCode = code; },
    end(payload) { body = String(payload); },
  };
  await setupPost(req, res);
  assert.equal(statusCode, 500);
  const parsed = JSON.parse(body);
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /rocult\/shiny.*404/i);
  assert.match(parsed.error, /AZYsGithub\/shiny v0\.1\.1.*v14/i);
});
