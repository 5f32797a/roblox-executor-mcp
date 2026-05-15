// Maps Roblox CoreScript / PlayerModule paths to MaximumADHD/Roblox-Client-Tracker.
// Pristine source straight from Roblox engineers, zero decompile loss.

const MIRROR_BASE = "https://raw.githubusercontent.com/MaximumADHD/Roblox-Client-Tracker/roblox";

// in-memory cache keyed by full mirror URL
const fetched = new Map<string, { source: string; at: number }>();
const TTL_MS = 6 * 60 * 60 * 1000; // 6h, MaxAdhd rebuilds every few hours

// known CoreScript/Player path prefixes
const REDIRECT_RULES: Array<{ match: RegExp; build: (path: string) => string | null }> = [
  // PlayerScripts.PlayerModule and all descendants
  {
    match: /^(?:game\.)?Players\.[^.]+\.PlayerScripts\.PlayerModule(?:\.(.+))?$/i,
    build: (path) => {
      const m = path.match(/^(?:game\.)?Players\.[^.]+\.PlayerScripts\.PlayerModule(?:\.(.+))?$/i);
      const tail = m?.[1];
      if (!tail) return `${MIRROR_BASE}/PlayerScripts/PlayerModule.module.lua`;
      const sub = tail.replace(/\./g, "/");
      return `${MIRROR_BASE}/PlayerScripts/PlayerModule.module/${sub}.lua`;
    },
  },
  // generic CoreGui.RobloxGui.Modules.* core scripts
  {
    match: /^(?:game\.)?CoreGui\.RobloxGui\.Modules\.(.+)$/i,
    build: (path) => {
      const m = path.match(/^(?:game\.)?CoreGui\.RobloxGui\.Modules\.(.+)$/i);
      const sub = m?.[1]?.replace(/\./g, "/");
      return sub ? `${MIRROR_BASE}/scripts/CoreScripts/Modules/${sub}.lua` : null;
    },
  },
  // chat scripts
  {
    match: /^(?:game\.)?Chat\.ClientChatModules\.(.+)$/i,
    build: (path) => {
      const m = path.match(/^(?:game\.)?Chat\.ClientChatModules\.(.+)$/i);
      const sub = m?.[1]?.replace(/\./g, "/");
      return sub ? `${MIRROR_BASE}/Chat/ClientChatModules/${sub}.lua` : null;
    },
  },
];

export function canRedirectToMirror(scriptPath: string): boolean {
  return REDIRECT_RULES.some((r) => r.match.test(scriptPath));
}

export async function tryMirror(scriptPath: string): Promise<{ source: string; url: string } | null> {
  for (const rule of REDIRECT_RULES) {
    if (!rule.match.test(scriptPath)) continue;
    const url = rule.build(scriptPath);
    if (!url) continue;

    const now = Date.now();
    const cached = fetched.get(url);
    if (cached && now - cached.at < TTL_MS) {
      return { source: cached.source, url };
    }

    try {
      // node 20+ has global fetch
      const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) continue;
      const source = await resp.text();
      if (source.length < 20) continue; // probably a 404 page disguised as text

      const wrapped = `-- Source from MaximumADHD/Roblox-Client-Tracker (pristine Roblox source)\n-- Mirror: ${url}\n${source}`;
      fetched.set(url, { source: wrapped, at: now });
      return { source: wrapped, url };
    } catch {
      continue;
    }
  }
  return null;
}
