import type { IncomingMessage, ServerResponse } from "http";
import { parseBytecode, extractStrings } from "../../../../decompile/luau-bytecode.js";
import { readJsonBody } from "../../../body.js";

interface Body { bytecodeBase64?: string; }

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<Body>(req);
    if (!body.bytecodeBase64) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing bytecodeBase64" }));
      return;
    }
    const buf = Buffer.from(body.bytecodeBase64, "base64");
    const parsed = parseBytecode(buf);
    const c = extractStrings(parsed);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      stringCount: c.strings.length,
      importCount: c.imports.length,
      numberCount: c.numbers.length,
      ...c,
    }));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
}
