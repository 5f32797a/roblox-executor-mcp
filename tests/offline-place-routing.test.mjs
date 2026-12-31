import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  flushPlaceExports,
  queuePlaceSnapshotExport,
  queueScriptExport,
} from "../dist/bridge/handlers/shared/place-export-store.js";
import {
  getActiveClientId,
  parsePinnedPlaceId,
  resetRegistry,
  resolveTargetClient,
} from "../dist/bridge/handlers/shared/registry.js";
import registerListClients from "../dist/tools/impl/clients/list-clients.js";
import registerSetActiveClient from "../dist/tools/impl/clients/set-active-client.js";
import registerScriptGrep from "../dist/tools/impl/inspection/script-grep.js";
import registerGetScriptContent from "../dist/tools/impl/inspection/get-script-content.js";
import registerGetGameInfo from "../dist/tools/impl/inspection/get-game-info.js";
import registerSearchInstances from "../dist/tools/impl/inspection/search-instances.js";
import registerGetDescendantsTree from "../dist/tools/impl/inspection/get-descendants-tree.js";

function createFakeServer() {
  const tools = new Map();
  return {
    tools,
    registerTool(name, _meta, handler) {
      tools.set(name, handler);
    },
  };
}

async function withSeededCache(t, fn) {
  const prevDir = process.env.ROBLOX_MCP_PLACES_DIR;
  const prevDisable = process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "roblox-mcp-offline-test-"));
  process.env.ROBLOX_MCP_PLACES_DIR = tempRoot;
  delete process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;

  const placeId = 987654;
  queueScriptExport(
    {
      placeId,
      gameId: 12345,
      gameName: "OfflineExp",
      placeName: "Harbor",
      placeVersion: 7,
      jobId: "job-seed",
    },
    {
      clientId: "seed",
      placeId,
      jobId: "job-seed",
      hasFinishedMapping: true,
      mappingDisabled: false,
      syncState: "complete",
      mappedSources: 2,
      processedSources: 2,
      skippedSources: 0,
      sourcesToMap: 2,
      sourceGap: 0,
      sourceIndexComplete: true,
    },
    [
      {
        debugId: "dbg-net",
        path: "game.ReplicatedStorage.Shared.Net",
        source: "local Net = {}\nfunction Net.ping()\n  game.ReplicatedStorage.Remotes.Ping:FireServer()\nend\nreturn Net",
        sourceHash: "hash-net",
        updatedAt: Date.now(),
      },
      {
        debugId: "dbg-ui",
        path: "game.StarterPlayer.StarterPlayerScripts.HUD",
        source: "local Net = require(game.ReplicatedStorage.Shared.Net)\nNet.ping()",
        sourceHash: "hash-ui",
        updatedAt: Date.now(),
      },
    ]
  );
  queuePlaceSnapshotExport({
    placeId,
    gameId: 12345,
    gameName: "OfflineExp",
    placeName: "Harbor",
    placeVersion: 7,
    gameInfo: { serverType: "public", executor: { name: "Potassium" } },
    remotes: [{ path: "ReplicatedStorage.Remotes.Ping", className: "RemoteEvent" }],
    hierarchy: {
      ReplicatedStorage: {
        name: "ReplicatedStorage",
        className: "ReplicatedStorage",
        childCount: 2,
        children: [
          {
            name: "Remotes",
            className: "Folder",
            childCount: 1,
            children: [{ name: "Ping", className: "RemoteEvent", childCount: 0 }],
          },
          {
            name: "Shared",
            className: "Folder",
            childCount: 1,
            children: [{ name: "Net", className: "ModuleScript", childCount: 0 }],
          },
        ],
      },
    },
  });
  await flushPlaceExports();

  const server = createFakeServer();
  registerListClients(server);
  registerSetActiveClient(server);
  registerScriptGrep(server);
  registerGetScriptContent(server);
  registerGetGameInfo(server);
  registerSearchInstances(server);
  registerGetDescendantsTree(server);

  t.after(async () => {
    resetRegistry();
    await flushPlaceExports();
    if (prevDir === undefined) delete process.env.ROBLOX_MCP_PLACES_DIR;
    else process.env.ROBLOX_MCP_PLACES_DIR = prevDir;
    if (prevDisable === undefined) delete process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT;
    else process.env.ROBLOX_MCP_DISABLE_PLACE_EXPORT = prevDisable;
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  await fn({ server, placeId, tempRoot });
}

const textOf = (res) => res?.content?.[0]?.text ?? "";

test("list-clients and set-active-client support offline place:<placeId> pinning", async (t) => {
  await withSeededCache(t, async ({ server, placeId }) => {
    const listBefore = textOf(await server.tools.get("list-clients")({}));
    assert.match(listBefore, new RegExp(`\\[CACHED\\] place:${placeId}`));
    assert.match(listBefore, /Harbor/);
    assert.match(listBefore, /scripts=2/);

    const pinRes = await server.tools.get("set-active-client")({ clientId: `place:${placeId}` });
    assert.equal(pinRes.isError, undefined);
    assert.match(textOf(pinRes), /live execution tools still require a live Roblox client/i);
    assert.equal(getActiveClientId(), `place:${placeId}`);
    assert.equal(parsePinnedPlaceId(getActiveClientId()), placeId);
    assert.equal(resolveTargetClient(getActiveClientId()), null, "live execution must not resolve pinned place as a live socket");

    const listAfter = textOf(await server.tools.get("list-clients")({}));
    assert.match(listAfter, new RegExp(`\\* \\[CACHED\\] place:${placeId}`));

    const missingPin = await server.tools.get("set-active-client")({ clientId: "place:1111111" });
    assert.equal(missingPin.isError, true);
    assert.match(textOf(missingPin), /Cached place not found/);
  });
});

test("inspection tools read cached place data by explicit placeId and in pinned mode", async (t) => {
  await withSeededCache(t, async ({ server, placeId }) => {
    // Explicit placeId mode (no pin set)
    const grepExplicit = await server.tools.get("script-grep")({
      query: "FireServer",
      limit: 10,
      contextLines: 1,
      maxMatchesPerScript: 3,
      maxResults: 30,
      literal: true,
      caseSensitive: true,
      placeId,
    });
    assert.equal(grepExplicit.isError, undefined);
    assert.match(textOf(grepExplicit), new RegExp(`\\[CACHED place:${placeId}\\]`));
    assert.match(textOf(grepExplicit), /Ping:FireServer/);

    const contentExplicit = await server.tools.get("get-script-content")({
      scriptPath: "game.ReplicatedStorage.Shared.Net",
      startLine: 1,
      endLine: 3,
      maxLines: 80,
      placeId,
    });
    assert.equal(contentExplicit.isError, undefined);
    assert.match(textOf(contentExplicit), /function Net\.ping/);

    const infoExplicit = await server.tools.get("get-game-info")({
      includeDescription: false,
      placeId,
    });
    assert.equal(infoExplicit.isError, undefined);
    assert.match(textOf(infoExplicit), /"placeName": "Harbor"/);
    assert.match(textOf(infoExplicit), /"scriptCount": 2/);

    const searchExplicit = await server.tools.get("search-instances")({
      selector: "RemoteEvent",
      root: "game.ReplicatedStorage",
      limit: 10,
      placeId,
    });
    assert.equal(searchExplicit.isError, undefined);
    assert.match(textOf(searchExplicit), /RemoteEvent \| game\.ReplicatedStorage\.Remotes\.Ping/);

    const treeExplicit = await server.tools.get("get-descendants-tree")({
      root: "game.ReplicatedStorage",
      maxDepth: 2,
      maxChildren: 20,
      summaryOnly: false,
      placeId,
    });
    assert.equal(treeExplicit.isError, undefined);
    assert.match(textOf(treeExplicit), /"name": "Remotes"/);

    // Pinned mode (no explicit placeId passed)
    await server.tools.get("set-active-client")({ clientId: `place:${placeId}` });

    const grepPinned = await server.tools.get("script-grep")({
      query: "require",
      limit: 10,
      contextLines: 0,
      maxMatchesPerScript: 3,
      maxResults: 30,
      literal: true,
      caseSensitive: true,
    });
    assert.equal(grepPinned.isError, undefined);
    assert.match(textOf(grepPinned), /StarterPlayerScripts\.HUD/);

    const contentPinned = await server.tools.get("get-script-content")({
      scriptPath: "game.StarterPlayer.StarterPlayerScripts.HUD",
      maxLines: 80,
    });
    assert.equal(contentPinned.isError, undefined);
    assert.match(textOf(contentPinned), /Net\.ping\(\)/);

    const getterPinned = await server.tools.get("get-script-content")({
      scriptGetterSource: "return game.StarterPlayer",
      maxLines: 80,
    });
    assert.equal(getterPinned.isError, true);
    assert.match(textOf(getterPinned), /scriptGetterSource requires a live client/i);

    const treeSummary = await server.tools.get("get-descendants-tree")({
      root: "game.ReplicatedStorage",
      maxDepth: 2,
      maxChildren: 20,
      summaryOnly: true,
    });
    assert.equal(treeSummary.isError, undefined);
    assert.match(textOf(treeSummary), /"RemoteEvent": 1/);
  });
});

test("non-existent explicit placeId fails cleanly across offline inspection tools", async (t) => {
  await withSeededCache(t, async ({ server }) => {
    const missingId = 40404040;
    const grepRes = await server.tools.get("script-grep")({
      query: "x",
      limit: 5,
      contextLines: 0,
      maxMatchesPerScript: 1,
      maxResults: 5,
      literal: true,
      caseSensitive: true,
      placeId: missingId,
    });
    assert.equal(grepRes.isError, true);
    assert.match(textOf(grepRes), /Cached place not found/);

    const contentRes = await server.tools.get("get-script-content")({
      scriptPath: "game.Workspace.Foo",
      maxLines: 80,
      placeId: missingId,
    });
    assert.equal(contentRes.isError, true);
    assert.match(textOf(contentRes), /Cached place not found/);

    const infoRes = await server.tools.get("get-game-info")({
      includeDescription: false,
      placeId: missingId,
    });
    assert.equal(infoRes.isError, true);
    assert.match(textOf(infoRes), /Cached place not found/);

    const searchRes = await server.tools.get("search-instances")({
      selector: "RemoteEvent",
      root: "game",
      limit: 5,
      placeId: missingId,
    });
    assert.equal(searchRes.isError, true);
    assert.match(textOf(searchRes), /Cached place not found/);

    const treeRes = await server.tools.get("get-descendants-tree")({
      root: "game.ReplicatedStorage",
      maxDepth: 2,
      maxChildren: 10,
      summaryOnly: true,
      placeId: missingId,
    });
    assert.equal(treeRes.isError, true);
    assert.match(textOf(treeRes), /Cached hierarchy not found/);
  });
});
