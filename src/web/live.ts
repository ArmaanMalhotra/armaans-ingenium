// Live telemetry for any component: one shared subscription, many listeners.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getTransport } from './api.ts';

export interface Channel {
  channel: string;
  value: number | string;
  unit: string;
  at: string;
  source: string;
  history: { t: number; v: number }[];
}

const channels = new Map<string, Channel>();
const listeners = new Set<() => void>();
let version = 0;
let unsub: (() => void) | null = null;
let refs = 0;

function emit() {
  version++;
  for (const l of listeners) l();
}

function ensure() {
  if (unsub) return;
  unsub = getTransport().subscribeTelemetry({
    onSnapshot(list) {
      channels.clear();
      for (const c of list) channels.set(c.channel, { ...c, history: c.history ?? [] });
      emit();
    },
    onTelemetry(points) {
      for (const p of points) {
        const prev = channels.get(p.channel);
        const history = prev ? prev.history : [];
        if (typeof p.value === 'number') {
          history.push({ t: Date.parse(p.at), v: p.value });
          if (history.length > 240) history.splice(0, history.length - 240);
        }
        channels.set(p.channel, { ...p, history });
      }
      emit();
    },
  });
}

/** Subscribe to the live telemetry map. Re-renders on every update. */
export function useTelemetry(): Map<string, Channel> {
  useEffect(() => {
    refs++;
    ensure();
    return () => {
      refs--;
      if (refs === 0 && unsub) {
        // keep the stream for a moment in case another component mounts
        setTimeout(() => {
          if (refs === 0 && unsub) {
            unsub();
            unsub = null;
          }
        }, 3000);
      }
    };
  }, []);
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
  return channels;
}

/** Re-render every `ms` (for "x seconds ago" labels and staleness). */
export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}
