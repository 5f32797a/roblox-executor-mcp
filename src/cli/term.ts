// terminal output helpers. zero dep. respects NO_COLOR + non-tty (clig.dev / no-color.org)

const noColorEnv = process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== "";
const forceColor = process.env.FORCE_COLOR === "1" || process.env.FORCE_COLOR === "true";

export const colorOn = forceColor || (!noColorEnv && process.stdout.isTTY === true);

function wrap(open: number, close: number) {
  return (s: string) => (colorOn ? `\x1b[${open}m${s}\x1b[${close}m` : s);
}

export const c = {
  dim: wrap(2, 22),
  bold: wrap(1, 22),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  cyan: wrap(36, 39),
  magenta: wrap(35, 39),
  gray: wrap(90, 39),
};

// stdout = data (pipeable), stderr = status/errors. keeps `cli eval ... | jq` clean.
export function out(s = ""): void {
  process.stdout.write(s + "\n");
}
export function info(s: string): void {
  process.stderr.write(s + "\n");
}
export function ok(s: string): void {
  process.stderr.write(c.green("✓ ") + s + "\n");
}
export function warn(s: string): void {
  process.stderr.write(c.yellow("! ") + s + "\n");
}

// structured error: human line on stderr, machine code in exit. agent reads both.
export function die(msg: string, code = 1): never {
  process.stderr.write(c.red("✗ ") + msg + "\n");
  process.exit(code);
}

export function json(value: unknown): void {
  out(JSON.stringify(value, null, process.stdout.isTTY ? 2 : 0));
}

// simple aligned 2+ col table for human mode
export function table(rows: string[][], headers?: string[]): void {
  const all = headers ? [headers, ...rows] : rows;
  const widths: number[] = [];
  for (const r of all) {
    r.forEach((cell, i) => {
      const len = stripAnsi(cell).length;
      if (!widths[i] || len > widths[i]) widths[i] = len;
    });
  }
  const fmt = (r: string[]) =>
    r.map((cell, i) => pad(cell, widths[i])).join("  ").replace(/\s+$/, "");
  if (headers) {
    out(c.bold(fmt(headers)));
    out(c.gray(widths.map((w) => "─".repeat(w)).join("  ")));
  }
  for (const r of rows) out(fmt(r));
}

function pad(s: string, w: number): string {
  const len = stripAnsi(s).length;
  return s + " ".repeat(Math.max(0, w - len));
}

function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}
