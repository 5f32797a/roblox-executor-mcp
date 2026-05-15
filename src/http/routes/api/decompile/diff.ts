import type { IncomingMessage, ServerResponse } from "http";
import { parseBytecode, hashProtos } from "../../../../decompile/luau-bytecode.js";
import { readJsonBody } from "../../../body.js";

interface Body { oldBytecodeBase64?: string; newBytecodeBase64?: string; }

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<Body>(req);
    if (!body.oldBytecodeBase64 || !body.newBytecodeBase64) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Need oldBytecodeBase64 and newBytecodeBase64" }));
      return;
    }
    const oldP = parseBytecode(Buffer.from(body.oldBytecodeBase64, "base64"));
    const newP = parseBytecode(Buffer.from(body.newBytecodeBase64, "base64"));
    const oldHashes = hashProtos(oldP);
    const newHashes = hashProtos(newP);

    const oldMap = new Map(oldHashes.map((h) => [h.name ?? `#${h.index}`, h.hash]));
    const changed: Array<{ name: string; oldHash?: string; newHash: string; status: "added" | "modified" }> = [];
    const newNames = new Set<string>();
    for (const nh of newHashes) {
      const key = nh.name ?? `#${nh.index}`;
      newNames.add(key);
      const oldH = oldMap.get(key);
      if (!oldH) changed.push({ name: key, newHash: nh.hash, status: "added" });
      else if (oldH !== nh.hash) changed.push({ name: key, oldHash: oldH, newHash: nh.hash, status: "modified" });
    }
    const removed: Array<{ name: string; oldHash: string }> = [];
    for (const oh of oldHashes) {
      const key = oh.name ?? `#${oh.index}`;
      if (!newNames.has(key)) removed.push({ name: key, oldHash: oh.hash });
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      oldProtoCount: oldP.protos.length,
      newProtoCount: newP.protos.length,
      changed,
      removed,
      identical: changed.length === 0 && removed.length === 0,
    }));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
}
