/**
 * Server log buffer — intercepts console.error (stderr) and stores recent entries
 * for the dashboard to display.
 */

export interface ServerLogEntry {
  timestamp: string;
  level: "error" | "warn" | "info";
  message: string;
}

const MAX_LOGS = 500;
const logBuffer: ServerLogEntry[] = [];

/** Get all buffered server logs (newest first). */
export function getServerLogs(limit = 100): ServerLogEntry[] {
  return logBuffer.slice(0, Math.min(limit, logBuffer.length));
}

/** Clear the server log buffer. */
export function clearServerLogs(): void {
  logBuffer.length = 0;
}

function classifyLevel(args: unknown[]): ServerLogEntry["level"] {
  const msg = args
    .map((a) => (typeof a === "string" ? a : ""))
    .join(" ")
    .toLowerCase();
  if (
    msg.includes("error") ||
    msg.includes("fatal") ||
    msg.includes("failed")
  )
    return "error";
  if (msg.includes("warn")) return "warn";
  return "info";
}

function safeStringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack || value.message;
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(value, (_key, v: unknown) => {
      if (typeof v === "bigint") return v.toString();
      if (typeof v === "object" && v !== null) {
        if (seen.has(v)) return "[Circular]";
        seen.add(v);
      }
      return v;
    }) ?? String(value);
  } catch {
    return String(value);
  }
}

function pushLog(level: ServerLogEntry["level"], args: unknown[]): void {
  const message = args.map((a) => safeStringify(a)).join(" ");
  logBuffer.unshift({
    timestamp: new Date().toISOString(),
    level,
    message,
  });
  if (logBuffer.length > MAX_LOGS) logBuffer.length = MAX_LOGS;
}

/** Monkey-patch console.error/warn to also buffer logs. Call once at startup. */
export function installServerLogCapture(): void {
  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);

  console.error = (...args: unknown[]) => {
    origError(...args);
    pushLog(classifyLevel(args), args);
  };

  console.warn = (...args: unknown[]) => {
    origWarn(...args);
    pushLog("warn", args);
  };
}
