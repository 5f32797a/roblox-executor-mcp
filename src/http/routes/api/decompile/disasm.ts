import type { IncomingMessage, ServerResponse } from "http";
import { parseBytecode, disassemble, findNativeCalls } from "../../../../decompile/luau-bytecode.js";
import { readJsonBody } from "../../../body.js";

interface Body { bytecodeBase64?: string; protoIndex?: number; }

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
    const asm = disassemble(parsed, body.protoIndex);
    const natives = findNativeCalls(parsed);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      version: parsed.version,
      typesversion: parsed.typesversion,
      protoCount: parsed.protos.length,
      mainProtoIndex: parsed.mainProtoIndex,
      disassembly: asm,
      nativeCalls: natives,
    }));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
}
