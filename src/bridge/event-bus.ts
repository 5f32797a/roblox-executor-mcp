// Lightweight in-process bus for connector -> server -> SSE listeners.
// Used by `subscribe-remote` to stream remote spy events without polling.

type Listener = (event: BridgeEvent) => void;

export interface BridgeEvent {
  kind: string;             // "remote-call" | "hot-reload-applied" | "ac-finding" | ...
  clientId?: string;
  ts: number;
  [key: string]: unknown;
}

const listeners = new Set<Listener>();
const RING_SIZE = 500;
const ring: BridgeEvent[] = [];

export function publish(ev: BridgeEvent): void {
  ev.ts = ev.ts ?? Date.now();
  ring.push(ev);
  if (ring.length > RING_SIZE) ring.shift();
  for (const l of listeners) {
    try { l(ev); } catch {}
  }
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function recent(n = 50, filter?: (e: BridgeEvent) => boolean): BridgeEvent[] {
  const out: BridgeEvent[] = [];
  for (let i = ring.length - 1; i >= 0 && out.length < n; i--) {
    const e = ring[i];
    if (!filter || filter(e)) out.unshift(e);
  }
  return out;
}
