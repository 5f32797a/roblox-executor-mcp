import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";

import {
  assertContainedPath,
  buildScriptRelativePath,
  extractScriptRefs,
  flushPlaceExports,
  isPlaceExportEnabled,
  listCachedPlaces,
  readCachedGameInfo,
  readCachedHierarchy,
  readCachedManifest,
  readCachedRefs,
  readCachedRemotes,
  readCachedScriptSource,
  resolveCachedPlaceDir,
  sanitizeWindowsSegment,
} from "../dist/bridge/handlers/shared/place-export-store.js";
import {
  clearScriptSourceIndex,
  upsertScriptSources,
} from "../dist/bridge/handlers/shared/script-source-store.js";
import {
  registerClient,
  resetRegistry,
} from "../dist/bridge/handlers/shared/registry.js";
import { POST as postPlaceSnapshot } from "../dist/http/routes/place-snapshot.js";
import { dispatchHttp } from "../dist/http/router.js";

async function withTempPlacesDir(t, fn) {
  const prev = process.env.ROBLOX_MCP_PLACES_DIR;
  const prevDisable = process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "roblox-mcp-places-test-"));
  process.env.ROBLOX_MCP_PLACES_DIR = tempRoot;
  delete process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
  t.after(async () => {
    await flushPlaceExports();
    if (prev === undefined) delete process.env.ROBLOX_MCP_PLACES_DIR;
    else process.env.ROBLOX_MCP_PLACES_DIR = prev;
    if (prevDisable === undefined) delete process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
    else process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT = prevDisable;
    resetRegistry();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });
  await fn(tempRoot);
}

test("isPlaceExportEnabled stays off under NODE_TEST_CONTEXT unless ROBLOX_MCP_PLACES_DIR is set", () => {
  const prev = process.env.ROBLOX_MCP_PLACES_DIR;
  const prevDisable = process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
  delete process.env.ROBLOX_MCP_PLACES_DIR;
  delete process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
  try {
    assert.equal(isPlaceExportEnabled(), false);
    process.env.ROBLOX_MCP_PLACES_DIR = path.join(os.tmpdir(), "dummy-places");
    assert.equal(isPlaceExportEnabled(), true);
    process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT = "1";
    assert.equal(isPlaceExportEnabled(), false);
  } finally {
    if (prev === undefined) delete process.env.ROBLOX_MCP_PLACES_DIR;
    else process.env.ROBLOX_MCP_PLACES_DIR = prev;
    if (prevDisable === undefined) delete process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
    else process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT = prevDisable;
  }
});

test("Windows segment sanitization, reserved names, and containment checks", () => {
  assert.equal(sanitizeWindowsSegment("CON", "fallback"), "_CON");
  assert.equal(sanitizeWindowsSegment("nul.luau", "fallback"), "_nul.luau");
  assert.equal(sanitizeWindowsSegment("COM1", "fallback"), "_COM1");
  assert.equal(sanitizeWindowsSegment("LPT9.txt", "fallback"), "_LPT9.txt");
  assert.equal(sanitizeWindowsSegment("..", "fallback"), "fallback");
  assert.equal(sanitizeWindowsSegment("a<b>c:d/e\\f|g?h*i...", "fallback"), "a_b_c_d_e_f_g_h_i");

  const used = new Set();
  const rel1 = buildScriptRelativePath("game.Workspace.CON", "id-1", used, new Set());
  const rel2 = buildScriptRelativePath("game.Workspace.CON", "id-2", used, new Set());
  assert.equal(rel1, "scripts/game/Workspace/_CON.luau");
  assert.notEqual(rel1, rel2);
  assert.match(rel2, /^scripts\/game\/Workspace\/_CON-[a-f0-9]{8}\.luau$/);

  const base = path.resolve(os.tmpdir(), "contain-root");
  assert.throws(() => assertContainedPath(base, path.join(base, "..", "escape.luau")));
  assert.throws(() => assertContainedPath(base, base));
  assert.ok(assertContainedPath(base, path.join(base, "scripts", "ok.luau")));
});

test("refs extraction collects requires and remote calls while skipping comments", () => {
  const source = [
    "-- local ignored = require(game.Fake)",
    "-- remote:FireServer(123)",
    "local Net = require(ReplicatedStorage.Shared.Net)",
    "local Cfg = require(script.Parent.Config)",
    "ReplicatedStorage.Remotes.Cast:FireServer(1, 2)",
    "ReplicatedStorage:WaitForChild('Remotes').Ping.OnClientEvent:Connect(function() end)",
    "local res = fn:InvokeServer('ok')",
  ].join("\n");

  const refs = extractScriptRefs(source);
  assert.deepEqual(refs.requires, [
    "ReplicatedStorage.Shared.Net",
    "script.Parent.Config",
  ]);
  assert.deepEqual(
    refs.remotes.map((r) => `${r.member}@${r.line}`),
    ["FireServer@5", "OnClientEvent@6", "InvokeServer@7"]
  );
});

test("cumulative export persists scripts without deleting removed ones and reuses place folder", async (t) => {
  await withTempPlacesDir(t, async (tempRoot) => {
    const id = { clientId: "exp-1", placeId: 4242, jobId: "j1", placeName: "Lobby", gameId: 0 };
    upsertScriptSources(id, {
      beginMappingSession: true,
      mappingSessionId: "s1",
      mappingSessionStartedAt: 100,
      mappingRevision: 1,
      sourcesToMap: 2,
      processedSources: 2,
      hasFinishedMapping: true,
      scripts: [
        {
          debugId: "dbg-a",
          path: "game.ReplicatedStorage.Net",
          source: "local x = require(script.Parent.Util)\nreturn x",
          scriptHash: "ha1",
        },
        {
          debugId: "dbg-b",
          path: "game.Workspace.CON",
          source: "ReplicatedStorage.Remotes.Ping:FireServer()",
          scriptHash: "hb1",
        },
      ],
    });
    await flushPlaceExports();

    const firstDir = await resolveCachedPlaceDir(4242);
    assert.ok(firstDir && firstDir.startsWith(tempRoot));

    // Second session removes dbg-a and updates gameId + placeName + dbg-b.
    // Cumulative export MUST keep dbg-a on disk and reuse firstDir.
    upsertScriptSources(
      { ...id, gameId: 9001, gameName: "CoolGame", placeName: "RenamedLobby" },
      {
        beginMappingSession: true,
        mappingSessionId: "s2",
        mappingSessionStartedAt: 200,
        mappingRevision: 1,
        sourcesToMap: 1,
        processedSources: 1,
        hasFinishedMapping: true,
        removedScriptIds: ["dbg-a"],
        scripts: [
          {
            debugId: "dbg-b",
            path: "game.Workspace.CON",
            source: "ReplicatedStorage.Remotes.Ping:FireServer('v2')",
            scriptHash: "hb2",
          },
        ],
      }
    );
    await flushPlaceExports();

    const secondDir = await resolveCachedPlaceDir(4242);
    assert.equal(secondDir, firstDir, "must reuse existing place folder instead of duplicating");

    const places = await listCachedPlaces();
    assert.equal(places.length, 1);
    assert.equal(places[0].placeId, 4242);
    assert.equal(places[0].gameId, 9001);
    assert.equal(places[0].scriptCount, 2);

    const manifest = await readCachedManifest(4242);
    assert.ok(manifest.scripts["dbg-a"], "removed script must stay in cumulative manifest");
    assert.ok(manifest.scripts["dbg-b"]);
    assert.equal(manifest.gameName, "CoolGame");
    assert.equal(manifest.placeName, "RenamedLobby");

    const readA = await readCachedScriptSource(4242, "game.ReplicatedStorage.Net");
    assert.match(readA?.source ?? "", /require\(script\.Parent\.Util\)/);
    const readB = await readCachedScriptSource(4242, manifest.scripts["dbg-b"].relativePath);
    assert.match(readB?.source ?? "", /FireServer\('v2'\)/);

    const refs = await readCachedRefs(4242);
    assert.deepEqual(refs?.scripts["dbg-a"]?.requires, ["script.Parent.Util"]);
    assert.equal(refs?.scripts["dbg-b"]?.remotes[0]?.member, "FireServer");

    // Traversal attempt via manifest must fail closed and return null.
    manifest.scripts["evil"] = {
      path: "evil",
      debugId: "evil",
      className: "Script",
      relativePath: "../../outside.luau",
      sourceHash: "x",
      lineCount: 1,
      bytes: 1,
      updatedAt: 0,
    };
    await fs.writeFile(path.join(firstDir, "manifest.json"), JSON.stringify(manifest), "utf8");
    assert.equal(await readCachedScriptSource(4242, "evil"), null);

    clearScriptSourceIndex(id.clientId);
  });
});

test("POST /place-snapshot merges game-info, remotes, and hierarchy cumulatively", async (t) => {
  await withTempPlacesDir(t, async () => {
    const clientId = registerClient({
      username: "snapuser",
      userId: 1,
      placeId: 7777,
      jobId: "snap-job",
      placeName: "Arena",
      transport: "http",
    });

    const sendSnapshot = async (body) => {
      const req = Readable.from([Buffer.from(JSON.stringify(body))]);
      let statusCode;
      let raw = "";
      await postPlaceSnapshot(req, {
        writeHead(code) { statusCode = code; },
        end(chunk) { raw = chunk; },
      });
      return { statusCode, data: JSON.parse(raw) };
    };

    const r1 = await sendSnapshot({
      clientId,
      gameId: 555,
      gameName: "TestExp",
      placeId: 7777,
      placeName: "Arena",
      placeVersion: 12,
      gameInfo: { serverType: "public", executor: "Potassium" },
      remotes: [
        { path: "ReplicatedStorage.Remotes.B", className: "RemoteEvent" },
        "ReplicatedStorage.Remotes.A",
      ],
      hierarchy: {
        ReplicatedStorage: { children: [{ name: "Remotes", className: "Folder" }] },
      },
    });
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.data.acceptedRemotes, 2);
    assert.equal(r1.data.acceptedServices, 1);

    const r2 = await sendSnapshot({
      clientId,
      placeId: 7777,
      remotes: [
        { path: "ReplicatedStorage.Remotes.A", className: "RemoteFunction" },
        { path: "ReplicatedStorage.Remotes.C", className: "UnreliableRemoteEvent" },
      ],
      hierarchy: {
        Workspace: { children: [{ name: "Map", className: "Model" }] },
      },
    });
    assert.equal(r2.statusCode, 200);
    await flushPlaceExports();

    const gameInfo = await readCachedGameInfo(7777);
    assert.equal(gameInfo?.gameId, 555);
    assert.equal(gameInfo?.executor, "Potassium");
    assert.equal(gameInfo?.placeVersion, 12);

    const remotes = await readCachedRemotes(7777);
    assert.deepEqual(remotes, [
      { path: "ReplicatedStorage.Remotes.A", className: "RemoteFunction" },
      { path: "ReplicatedStorage.Remotes.B", className: "RemoteEvent" },
      { path: "ReplicatedStorage.Remotes.C", className: "UnreliableRemoteEvent" },
    ]);

    const hierarchy = await readCachedHierarchy(7777);
    assert.ok(hierarchy?.ReplicatedStorage);
    assert.ok(hierarchy?.Workspace);
  });
});

test("POST /health returns 405 Method Not Allowed with Allow: GET, HEAD", async () => {
  let statusCode;
  let headers;
  let body = "";
  await dispatchHttp(
    {
      method: "POST",
      url: "/health",
      headers: { host: "127.0.0.1:16384" },
      socket: { remoteAddress: "127.0.0.1" },
    },
    {
      headersSent: false,
      writeHead(code, h) { statusCode = code; headers = h; },
      end(chunk) { body = chunk || ""; },
    }
  );
  assert.equal(statusCode, 405);
  assert.equal(headers?.Allow, "GET, HEAD");
  assert.match(body, /Method not allowed/);
});
