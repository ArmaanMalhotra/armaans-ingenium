// Live telemetry / instrument channels. Scripts, serial bridges, lab instruments or
// a COSMOS poller POST readings here; the run screen shows them next to any input
// bound to the same channel and lets the operator capture the live value (or a
// script can record it straight into the run). Kept in memory: the run's event log
// is the record, telemetry is just the live feed.
import { z } from 'zod';
import { hub } from './realtime.ts';

export const TELEMETRY_TOPIC = '__telemetry__';
const HISTORY = 240;

export interface ChannelState {
  channel: string;
  value: number | string;
  unit: string;
  at: string;
  source: string;
  history: { t: number; v: number }[];
}

const channels = new Map<string, ChannelState>();

export const TelemetryInput = z.object({
  source: z.string().trim().max(100).default('script'),
  points: z
    .array(
      z.object({
        channel: z.string().trim().min(1).max(100).regex(/^[\w.:/-]+$/, 'Channel names may use letters, digits and . _ : / -'),
        value: z.union([z.number().finite(), z.string().max(200)]),
        unit: z.string().max(20).optional(),
        at: z.string().max(40).optional(),
      }),
    )
    .min(1)
    .max(500),
});

export function ingest(raw: unknown, defaultSource?: string) {
  const input = TelemetryInput.parse(raw);
  const updated: Omit<ChannelState, 'history'>[] = [];
  for (const p of input.points) {
    const at = p.at && !Number.isNaN(Date.parse(p.at)) ? new Date(p.at).toISOString() : new Date().toISOString();
    let ch = channels.get(p.channel);
    if (!ch) {
      ch = { channel: p.channel, value: p.value, unit: p.unit ?? '', at, source: input.source || defaultSource || 'script', history: [] };
      channels.set(p.channel, ch);
    }
    ch.value = p.value;
    if (p.unit !== undefined) ch.unit = p.unit;
    ch.at = at;
    ch.source = input.source || defaultSource || ch.source;
    if (typeof p.value === 'number') {
      ch.history.push({ t: Date.parse(at), v: p.value });
      if (ch.history.length > HISTORY) ch.history.splice(0, ch.history.length - HISTORY);
    }
    updated.push({ channel: ch.channel, value: ch.value, unit: ch.unit, at: ch.at, source: ch.source });
  }
  hub.publish(TELEMETRY_TOPIC, { kind: 'telemetry', data: updated });
  return { accepted: input.points.length };
}

export function snapshot(withHistory = false) {
  return [...channels.values()]
    .sort((a, b) => a.channel.localeCompare(b.channel))
    .map((c) => (withHistory ? { ...c, history: [...c.history] } : { channel: c.channel, value: c.value, unit: c.unit, at: c.at, source: c.source }));
}

export function current(channel: string): ChannelState | undefined {
  return channels.get(channel);
}

export function clearTelemetry() {
  channels.clear();
}
