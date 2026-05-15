// Pure-TS Luau bytecode reader.
// Spec ref: https://github.com/luau-lang/luau/blob/master/Common/include/Luau/Bytecode.h
// Supports bytecode versions 3-6 (current Roblox = 6).
// Doesn't decompile to source — just reads structure for disasm / constants / diff endpoints.

export const LUAU_OPCODES = [
  "NOP","BREAK","LOADNIL","LOADB","LOADN","LOADK","MOVE","GETGLOBAL","SETGLOBAL",
  "GETUPVAL","SETUPVAL","CLOSEUPVALS","GETIMPORT","GETTABLE","SETTABLE","GETTABLEKS",
  "SETTABLEKS","GETTABLEN","SETTABLEN","NEWCLOSURE","NAMECALL","CALL","RETURN","JUMP",
  "JUMPBACK","JUMPIF","JUMPIFNOT","JUMPIFEQ","JUMPIFLE","JUMPIFLT","JUMPIFNOTEQ",
  "JUMPIFNOTLE","JUMPIFNOTLT","ADD","SUB","MUL","DIV","MOD","POW","ADDK","SUBK","MULK",
  "DIVK","MODK","POWK","AND","OR","ANDK","ORK","CONCAT","NOT","MINUS","LENGTH","NEWTABLE",
  "DUPTABLE","SETLIST","FORNPREP","FORNLOOP","FORGLOOP","FORGPREP_INEXT","FASTCALL3",
  "FORGPREP_NEXT","NATIVECALL","GETVARARGS","DUPCLOSURE","PREPVARARGS","LOADKX","JUMPX",
  "FASTCALL","COVERAGE","CAPTURE","SUBRK","DIVRK","FASTCALL1","FASTCALL2","FASTCALL2K",
  "FORGPREP","JUMPXEQKNIL","JUMPXEQKB","JUMPXEQKN","JUMPXEQKS","IDIV","IDIVK"
];

// Constants table tags
const CONST_NIL = 0;
const CONST_BOOLEAN = 1;
const CONST_NUMBER = 2;
const CONST_STRING = 3;
const CONST_IMPORT = 4;
const CONST_TABLE = 5;
const CONST_CLOSURE = 6;
const CONST_VECTOR = 7;

class Reader {
  pos = 0;
  constructor(public buf: Buffer) {}
  u8() { const v = this.buf.readUInt8(this.pos); this.pos++; return v; }
  u32() { const v = this.buf.readUInt32LE(this.pos); this.pos += 4; return v; }
  f64() { const v = this.buf.readDoubleLE(this.pos); this.pos += 8; return v; }
  f32() { const v = this.buf.readFloatLE(this.pos); this.pos += 4; return v; }
  varint() {
    let result = 0, shift = 0;
    while (true) {
      const b = this.u8();
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
      if (shift > 35) break;
    }
    return result >>> 0;
  }
  bytes(n: number) { const v = this.buf.slice(this.pos, this.pos + n); this.pos += n; return v; }
  str(): string {
    const len = this.varint();
    const s = this.buf.toString("utf8", this.pos, this.pos + len);
    this.pos += len;
    return s;
  }
}

export interface BytecodeConstant {
  tag: string;
  value: any;
}

export interface BytecodeProto {
  maxstacksize: number;
  numparams: number;
  nups: number;
  isvararg: boolean;
  flags: number;
  hashvalue?: string;
  constants: BytecodeConstant[];
  instructions: Array<{ opcode: string; raw: number; aux?: number }>;
  protos: number[]; // indices into top-level protos table
  lineinfo?: number[];
  debugname?: string;
  childProtoCount: number;
}

export interface ParsedBytecode {
  version: number;
  typesversion?: number;
  strings: string[];
  protos: BytecodeProto[];
  mainProtoIndex: number;
  importStrings: string[]; // resolved import chains (game.Workspace.Part style)
}

export function parseBytecode(buf: Buffer): ParsedBytecode {
  const r = new Reader(buf);
  const version = r.u8();
  if (version === 0) {
    // version 0 = error string follows
    const err = r.buf.toString("utf8", r.pos);
    throw new Error("Bytecode is error string: " + err);
  }
  if (version < 3 || version > 6) {
    throw new Error(`Unsupported bytecode version: ${version}`);
  }

  let typesversion: number | undefined;
  if (version >= 4) typesversion = r.u8();

  // strings table
  const stringCount = r.varint();
  const strings: string[] = [];
  for (let i = 0; i < stringCount; i++) strings.push(r.str());

  // user-data type table (v4+)
  if (version >= 4 && typesversion === 3) {
    const userdataTypeLimit = r.u8();
    for (let i = 0; i < userdataTypeLimit; i++) {
      const nameRef = r.varint();
      void nameRef;
    }
  }

  // protos
  const protoCount = r.varint();
  const protos: BytecodeProto[] = [];
  const importStrings: string[] = [];

  for (let p = 0; p < protoCount; p++) {
    const maxstacksize = r.u8();
    const numparams = r.u8();
    const nups = r.u8();
    const isvararg = r.u8() !== 0;

    let flags = 0;
    if (version >= 4) {
      flags = r.u8();
      // types blob
      const typesize = r.varint();
      r.bytes(typesize);
    }

    const sizecode = r.varint();
    const instructions: Array<{ opcode: string; raw: number; aux?: number }> = [];

    // we need to know op width to decide if next u32 is aux
    let i = 0;
    while (i < sizecode) {
      const raw = r.u32();
      const op = raw & 0xff;
      const opcode = LUAU_OPCODES[op] ?? `UNKNOWN_${op}`;
      const entry: { opcode: string; raw: number; aux?: number } = { opcode, raw };
      // Ops that have an AUX word: LOADKX, NAMECALL, GETIMPORT (sometimes), NEWTABLE, NEWCLOSURE w/captures, JUMPIFEQ family, FASTCALL2K, FASTCALL3, FORGLOOP, FORGPREP_NEXT/INEXT, JUMPXEQKNIL/B/N/S, SETLIST
      // Quick lookup of AUX-bearing ops (simplification — covers common ones):
      const auxOps = new Set([
        "LOADKX","GETGLOBAL","SETGLOBAL","GETIMPORT","GETTABLEKS","SETTABLEKS","NAMECALL",
        "JUMPIFEQ","JUMPIFLE","JUMPIFLT","JUMPIFNOTEQ","JUMPIFNOTLE","JUMPIFNOTLT",
        "NEWTABLE","SETLIST","FORGLOOP","FORGPREP_NEXT","FORGPREP_INEXT","FASTCALL2",
        "FASTCALL2K","FASTCALL3","JUMPXEQKNIL","JUMPXEQKB","JUMPXEQKN","JUMPXEQKS",
      ]);
      if (auxOps.has(opcode) && i + 1 < sizecode) {
        entry.aux = r.u32();
        i++;
      }
      instructions.push(entry);
      i++;
    }

    // constants
    const sizek = r.varint();
    const constants: BytecodeConstant[] = [];
    for (let k = 0; k < sizek; k++) {
      const tag = r.u8();
      switch (tag) {
        case CONST_NIL: constants.push({ tag: "nil", value: null }); break;
        case CONST_BOOLEAN: constants.push({ tag: "boolean", value: r.u8() !== 0 }); break;
        case CONST_NUMBER: constants.push({ tag: "number", value: r.f64() }); break;
        case CONST_STRING: {
          const sid = r.varint();
          constants.push({ tag: "string", value: strings[sid - 1] ?? `<bad string ${sid}>` });
          break;
        }
        case CONST_IMPORT: {
          const importId = r.u32();
          // import chain encoding: top 2 bits = count, then up to 3 10-bit indices into constants
          const count = (importId >>> 30) & 3;
          const parts: string[] = [];
          for (let n = 0; n < count; n++) {
            const idx = (importId >>> (20 - n * 10)) & 0x3ff;
            const kc = constants[idx];
            parts.push(kc && kc.tag === "string" ? String(kc.value) : `<${idx}>`);
          }
          const chain = parts.join(".");
          constants.push({ tag: "import", value: chain });
          importStrings.push(chain);
          break;
        }
        case CONST_TABLE: {
          const keys = r.varint();
          const keyIds: number[] = [];
          for (let n = 0; n < keys; n++) keyIds.push(r.varint());
          constants.push({ tag: "table", value: keyIds });
          break;
        }
        case CONST_CLOSURE: {
          const fid = r.varint();
          constants.push({ tag: "closure", value: fid });
          break;
        }
        case CONST_VECTOR: {
          const x = r.f32(), y = r.f32(), z = r.f32(), w = r.f32();
          constants.push({ tag: "vector", value: [x, y, z, w] });
          break;
        }
        default: constants.push({ tag: `unknown_${tag}`, value: null });
      }
    }

    // child protos
    const sizep = r.varint();
    const childIndices: number[] = [];
    for (let n = 0; n < sizep; n++) childIndices.push(r.varint());

    // lineinfo
    const lineDefined = r.varint();
    void lineDefined;
    const debugnameRef = r.varint();
    const debugname = debugnameRef > 0 ? strings[debugnameRef - 1] : undefined;

    // optional line info
    const hasLineInfo = r.u8() !== 0;
    let lineinfo: number[] | undefined;
    if (hasLineInfo) {
      const lineGapLog2 = r.u8();
      const intervals = ((sizecode - 1) >>> lineGapLog2) + 1;
      const lineinfoBytes = sizecode;
      const absLineBytes = intervals * 4;
      r.bytes(lineinfoBytes); // skip — rough, not parsing line deltas
      r.bytes(absLineBytes);
      lineinfo = []; // placeholder
    }

    // optional debug info
    const hasDebugInfo = r.u8() !== 0;
    if (hasDebugInfo) {
      const locvarCount = r.varint();
      for (let n = 0; n < locvarCount; n++) { r.varint(); r.varint(); r.varint(); r.u8(); }
      const upvalCount = r.varint();
      for (let n = 0; n < upvalCount; n++) r.varint();
    }

    protos.push({
      maxstacksize, numparams, nups, isvararg, flags,
      constants, instructions, protos: childIndices, lineinfo, debugname,
      childProtoCount: sizep,
    });
  }

  const mainProtoIndex = r.varint();

  return { version, typesversion, strings, protos, mainProtoIndex, importStrings };
}

// Quick disasm — one op per line, decoded operands where obvious
export function disassemble(parsed: ParsedBytecode, protoIndex?: number): string {
  const lines: string[] = [];
  lines.push(`-- Bytecode v${parsed.version}, types v${parsed.typesversion ?? "-"}, ${parsed.strings.length} strings, ${parsed.protos.length} protos`);
  lines.push(`-- Main proto: ${parsed.mainProtoIndex}`);
  lines.push("");

  const which = protoIndex !== undefined ? [protoIndex] : parsed.protos.map((_, i) => i);
  for (const idx of which) {
    const p = parsed.protos[idx];
    if (!p) continue;
    lines.push(`-- proto[${idx}] ${p.debugname ?? "<anon>"} (params=${p.numparams} ups=${p.nups} vararg=${p.isvararg} stack=${p.maxstacksize} children=${p.childProtoCount})`);
    p.instructions.forEach((ins, i) => {
      const a = (ins.raw >>> 8) & 0xff;
      const b = (ins.raw >>> 16) & 0xff;
      const c = (ins.raw >>> 24) & 0xff;
      let extra = "";
      if (ins.opcode === "GETIMPORT" && ins.aux !== undefined) {
        const kid = (ins.raw >>> 16) & 0xffff;
        const k = p.constants[kid];
        if (k?.tag === "import") extra = `  ; ${k.value}`;
      } else if ((ins.opcode === "LOADK" || ins.opcode === "GETGLOBAL" || ins.opcode === "SETGLOBAL") && b !== undefined) {
        const k = p.constants[b];
        if (k) extra = `  ; ${k.tag}=${JSON.stringify(k.value)?.slice(0, 60)}`;
      } else if ((ins.opcode === "GETTABLEKS" || ins.opcode === "SETTABLEKS" || ins.opcode === "NAMECALL") && ins.aux !== undefined) {
        const kid = ins.aux & 0xffffff;
        const k = p.constants[kid];
        if (k?.tag === "string") extra = `  ; "${k.value}"`;
      }
      const auxStr = ins.aux !== undefined ? ` AUX=0x${ins.aux.toString(16)}` : "";
      lines.push(`  ${i.toString().padStart(4, " ")}: ${ins.opcode.padEnd(18)} A=${a} B=${b} C=${c}${auxStr}${extra}`);
    });
    lines.push("");
  }
  return lines.join("\n");
}

// Extract all string + import constants across all protos (constants endpoint)
export function extractStrings(parsed: ParsedBytecode): { strings: string[]; imports: string[]; numbers: number[] } {
  const stringSet = new Set<string>();
  const numberSet = new Set<number>();
  for (const p of parsed.protos) {
    for (const c of p.constants) {
      if (c.tag === "string") stringSet.add(String(c.value));
      else if (c.tag === "number") numberSet.add(Number(c.value));
    }
  }
  return {
    strings: Array.from(stringSet),
    imports: Array.from(new Set(parsed.importStrings)),
    numbers: Array.from(numberSet),
  };
}

// Per-proto hash for diff endpoint
import crypto from "node:crypto";
export function hashProtos(parsed: ParsedBytecode): Array<{ index: number; name?: string; hash: string }> {
  return parsed.protos.map((p, i) => {
    const h = crypto.createHash("sha256");
    for (const ins of p.instructions) {
      h.update(Buffer.from([ins.raw & 0xff])); // opcode only, not operands — survives constant pool reshuffles
    }
    for (const c of p.constants) {
      if (c.tag === "string") h.update(`s:${c.value}`);
      else if (c.tag === "number") h.update(`n:${c.value}`);
      else if (c.tag === "import") h.update(`i:${c.value}`);
    }
    return { index: i, name: p.debugname, hash: h.digest("hex") };
  });
}

// Detect LOP_NATIVECALL — those skip Lua VM, your hooks miss them
export function findNativeCalls(parsed: ParsedBytecode): Array<{ proto: number; instructionIndex: number; protoName?: string }> {
  const out: Array<{ proto: number; instructionIndex: number; protoName?: string }> = [];
  parsed.protos.forEach((p, pi) => {
    p.instructions.forEach((ins, ii) => {
      if (ins.opcode === "NATIVECALL") {
        out.push({ proto: pi, instructionIndex: ii, protoName: p.debugname });
      }
    });
  });
  return out;
}
