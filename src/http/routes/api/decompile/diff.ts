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

    const keyProtos = (hashes: ReturnType<typeof hashProtos>) => {
      const counts = new Map<string, number>();
      return hashes.map((h) => {
        if (h.name !== undefined) {
          const occ = (counts.get(h.name) ?? 0) + 1;
          counts.set(h.name, occ);
          return {
            key: `n:${h.name}\0${occ}`,
            label: occ > 1 ? `${h.name}#${occ}` : h.name,
            hash: h.hash,
          };
        }
        return { key: `i:${h.index}`, label: `#${h.index}`, hash: h.hash };
      });
    };

    const oldEntries = keyProtos(oldHashes);
    const newEntries = keyProtos(newHashes);
    const oldMap = new Map(oldEntries.map((entry) => [entry.key, entry.hash]));
    const changed: Array<{ name: string; oldHash?: string; newHash: string; status: "added" | "modified" }> = [];
    const newKeys = new Set<string>();
    for (const nh of newEntries) {
      newKeys.add(nh.key);
      const oldH = oldMap.get(nh.key);
      if (!oldH) changed.push({ name: nh.label, newHash: nh.hash, status: "added" });
      else if (oldH !== nh.hash) changed.push({ name: nh.label, oldHash: oldH, newHash: nh.hash, status: "modified" });
    }
    const removed: Array<{ name: string; oldHash: string }> = [];
    for (const oh of oldEntries) {
      if (!newKeys.has(oh.key)) removed.push({ name: oh.label, oldHash: oh.hash });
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
