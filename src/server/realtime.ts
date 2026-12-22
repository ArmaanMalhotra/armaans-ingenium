// Live updates for runs: an in-process publish/subscribe hub feeding
// Server-Sent Events, plus "who is looking at which step" presence.
// (One server process; the database stays the source of truth.)
export type HubMessage =
  | { kind: 'event'; data: unknown }
  | { kind: 'presence'; data: PresenceEntry[] }
  | { kind: 'reload'; data: { reason: string } }
  | { kind: 'telemetry'; data: unknown };

export interface PresenceEntry {
  userId: string;
  name: string;
  stepKey: string | null;
  at: number;
}

type Listener = (m: HubMessage) => void;

const PRESENCE_TTL_MS = 45_000;

class Hub {
  private listeners = new Map<string, Set<Listener>>();
  private presence = new Map<string, Map<string, PresenceEntry>>();

  subscribe(runId: string, fn: Listener): () => void {
    let set = this.listeners.get(runId);
    if (!set) this.listeners.set(runId, (set = new Set()));
    set.add(fn);
    return () => {
      set!.delete(fn);
      if (set!.size === 0) this.listeners.delete(runId);
    };
  }

  publish(runId: string, m: HubMessage) {
    for (const fn of this.listeners.get(runId) ?? []) {
      try {
        fn(m);
      } catch {
        /* a broken connection must not affect others */
      }
    }
  }

  setPresence(runId: string, entry: PresenceEntry) {
    let m = this.presence.get(runId);
    if (!m) this.presence.set(runId, (m = new Map()));
    m.set(entry.userId, entry);
    this.publish(runId, { kind: 'presence', data: this.getPresence(runId) });
  }

  removePresence(runId: string, userId: string) {
    const m = this.presence.get(runId);
    if (m?.delete(userId)) this.publish(runId, { kind: 'presence', data: this.getPresence(runId) });
  }

  getPresence(runId: string): PresenceEntry[] {
    const m = this.presence.get(runId);
    if (!m) return [];
    const now = Date.now();
    for (const [k, v] of m) if (now - v.at > PRESENCE_TTL_MS) m.delete(k);
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  activeRunIds(): string[] {
    return [...this.presence.keys()].filter((id) => this.getPresence(id).length > 0);
  }
}

export const hub = new Hub();
