import assert from "node:assert/strict";
import test from "node:test";

import { fetchScriptSearchIndex } from "../dist/tools/impl/inspection/script-sources.js";
import { upsertScriptSources } from "../dist/bridge/handlers/shared/script-source-store.js";
import { registerClient, resetRegistry, setActiveClientId, getClientById } from "../dist/bridge/handlers/shared/registry.js";
import { resetPrimaryState } from "../dist/bridge/handlers/shared/communication.js";

function connect(t, jobId) {
  const sent = [];
  const ws = { readyState: 1, close() {}, send: (message) => sent.push(JSON.parse(message)) };
  const clientId = registerClient({
    username: "fixture", userId: 1, placeId: 7, jobId, placeName: "place", transport: "ws", ws,
  });
  setActiveClientId(clientId);
  t.after(() => { resetRegistry(); resetPrimaryState(); });
  const client = getClientById(clientId);
  return { sent, identity: { clientId, placeId: client.placeId, jobId: client.jobId } };
}

const text = (result) => result.response.content[0].text;

test("search tools start script mapping when the client reports it is off", (t) => {
  const { sent, identity } = connect(t, "job-off");
  upsertScriptSources(identity, { mappingDisabled: true, hasFinishedMapping: true, sourcesToMap: 0 });

  const result = fetchScriptSearchIndex({ allowIncomplete: true, startMapping: true });
  assert.equal(result.ok, false);
  assert.match(text(result), /started now in the background/);
  assert.equal(sent.at(-1)?.type, "start-script-mapping", "the client is asked to start mapping");
});

test("callers that do not start mapping get a clear message instead", (t) => {
  const { sent, identity } = connect(t, "job-off-2");
  upsertScriptSources(identity, { mappingDisabled: true, hasFinishedMapping: true, sourcesToMap: 0 });

  const result = fetchScriptSearchIndex({ allowIncomplete: true });
  assert.equal(result.ok, false);
  assert.match(text(result), /indexing is off/);
  assert.equal(sent.length, 0, "nothing is sent without startMapping");
});

test("a running index returns partial results without restarting mapping", (t) => {
  const { sent, identity } = connect(t, "job-running");
  upsertScriptSources(identity, {
    mappingDisabled: false,
    hasFinishedMapping: false,
    sourcesToMap: 10,
    processedSources: 1,
    scripts: [{ debugId: "a", path: "game.ReplicatedStorage.Mod", source: "return 1", scriptHash: "h1" }],
  });

  const result = fetchScriptSearchIndex({ allowIncomplete: true, startMapping: true });
  assert.equal(result.ok, true);
  assert.equal(result.index.scripts.length, 1);
  assert.equal(sent.length, 0, "mapping is not restarted while it runs");
});

test("mappingDisabled reports syncState=disabled and sourceIndexComplete=false in store and /api/status", async (t) => {
  const { GET: getStatus } = await import("../dist/http/routes/api/status.js");
  const { identity } = connect(t, "job-disabled-status");
  const saved = upsertScriptSources(identity, {
    mappingDisabled: true,
    hasFinishedMapping: true,
    sourcesToMap: 0,
  });

  assert.equal(saved.mappingDisabled, true);
  assert.equal(saved.syncState, "disabled");
  assert.equal(saved.sourceIndexComplete, false);

  let statusCode;
  let headers;
  let rawBody = "";
  await getStatus({}, {
    writeHead(code, h) { statusCode = code; headers = h; },
    end(chunk) { rawBody = chunk; },
  });

  assert.equal(statusCode, 200);
  assert.equal(headers?.["Cache-Control"], "no-store");
  const payload = JSON.parse(rawBody);
  const client = payload.clients.find((c) => c.clientId === identity.clientId);
  assert.ok(client);
  assert.equal(client.scriptSync.mappingDisabled, true);
  assert.equal(client.scriptSync.syncState, "disabled");
  assert.equal(client.scriptSync.sourceIndexComplete, false);
});

test("PUT /api/scripts/source updates active revisioned scripts without advancing revision", async (t) => {
  const { GET: getSource, PUT: putSource } = await import("../dist/http/routes/api/scripts/source.js");
  const { Readable } = await import("node:stream");
  const { identity } = connect(t, "job-put-revision");

  upsertScriptSources(identity, {
    beginMappingSession: true,
    mappingSessionId: "sess-put",
    mappingSessionStartedAt: 1000,
    mappingRevision: 1,
    sourcesToMap: 1,
    processedSources: 1,
    hasFinishedMapping: true,
    scripts: [{ debugId: "dbg-1", path: "game.ReplicatedStorage.Mod", source: "return 1", scriptHash: "h1" }],
  });

  const req = Readable.from([
    Buffer.from(JSON.stringify({ clientId: identity.clientId, debugId: "dbg-1", source: "return 'café'" })),
  ]);
  let putCode;
  let putBody = "";
  await putSource(req, {
    writeHead(code) { putCode = code; },
    end(chunk) { putBody = chunk; },
  });
  assert.equal(putCode, 200);
  assert.equal(JSON.parse(putBody).bytes, Buffer.byteLength("return 'café'", "utf8"));

  let getCode;
  let getBody = "";
  getSource(
    {},
    { writeHead(code) { getCode = code; }, end(chunk) { getBody = chunk; } },
    new URL(`http://127.0.0.1:16384/api/scripts/source?clientId=${identity.clientId}&debugId=dbg-1`)
  );
  assert.equal(getCode, 200);
  assert.equal(JSON.parse(getBody).source, "return 'café'");

  const next = upsertScriptSources(identity, {
    mappingSessionId: "sess-put",
    mappingRevision: 2,
    sourcesToMap: 1,
    processedSources: 1,
    hasFinishedMapping: true,
  });
  assert.equal(next.rejected, false);
  assert.equal(next.acceptedMappingRevision, 2);
});

test("relayed script-grep and semantic search start mapping too", async (t) => {
  const { POST: apiTool } = await import("../dist/http/routes/api/tool.js");
  const { Readable } = await import("node:stream");
  const { sent, identity } = connect(t, "job-relay");
  upsertScriptSources(identity, { mappingDisabled: true, hasFinishedMapping: true, sourcesToMap: 0 });

  for (const type of ["script-grep", "semantic-search"]) {
    sent.length = 0;
    const request = Readable.from([Buffer.from(JSON.stringify({ type, query: "FireServer", clientId: identity.clientId }))]);
    let body;
    await apiTool(request, { writeHead() {}, end(text) { body = JSON.parse(text); } });
    assert.match(body.error ?? "", /started now in the background/, `${type} reports that indexing started`);
    assert.equal(sent.at(-1)?.type, "start-script-mapping", `${type} asks the client to start mapping`);
  }
});
