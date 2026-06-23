export const serverStartTime = Date.now();
export const WS_PORT = 16384;

export const HTTP_POLL_TIMEOUT = 10000;
// keep the long-poll hold strictly under HTTP_POLL_TIMEOUT or a parked poll
// reads as stale at its own boundary and the client flaps out mid-hold
export const HTTP_POLL_HOLD = 8000;
export const MAX_PENDING_HTTP_COMMANDS = 100;
export const PROMOTION_JITTER_MAX = 300;
export const TOOL_RESPONSE_TIMEOUT = 15000;

const args = process.argv.slice(2);
const baseUrlIdx = args.indexOf("--baseurl");
export const BASE_URL: string | null =
  baseUrlIdx !== -1 ? (args[baseUrlIdx + 1] ?? null) : null;

if (BASE_URL) {
  console.error(
    `[Config] --baseurl specified: ${BASE_URL} (will run as secondary relay to this host)`
  );
}
