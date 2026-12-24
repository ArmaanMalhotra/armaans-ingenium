// The hardware log of one unit: connector mates, torque and operating hours.
// Entries are only ever added. A mistake is struck out by a later "void" entry with a reason.
export type LogKind = 'mate' | 'demate' | 'mate_limit' | 'torque' | 'hours' | 'check' | 'void';
export interface LogEntry {
  id: string;
  seq: number;
  at: string;
  kind: LogKind;
  item: string; // connector or fastener ID
  value: number | null; // torque, hours, or the mate limit
  valueUnit: string;
  min: number | null;
  max: number | null;
  rework: boolean;
  equipment: { id: string; name: string; calDue: string } | null;
  note: string;
  /** Photos, such as the close-up and location pictures of a reworked fastener. */
  files: { attachmentId: string; filename: string; mime: string }[];
  refId: string | null; // the entry a check or void is about
  runId: string | null;
  runNo: number | null;
  actorId: string;
  actorName: string;
}
export interface LogLine extends LogEntry {
  voided: { by: string; at: string; reason: string } | null;
  checkedBy: string | null;
}
export interface LogSummary {
  lines: LogLine[]; // newest first, without the check and void entries themselves
  connectors: { item: string; mates: number; limit: number | null; mated: boolean; unchecked: boolean; lastAt: string }[];
  fasteners: { item: string; value: number; valueUnit: string; ok: boolean | null; rework: boolean; at: string }[];
  hours: number;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const torqueOk = (e: Pick<LogEntry, 'value' | 'min' | 'max'>): boolean | null =>
  e.value === null || (e.min === null && e.max === null) ? null : (e.min === null || e.value >= e.min) && (e.max === null || e.value <= e.max);

export function summariseLog(entries: LogEntry[]): LogSummary {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  const voids = new Map(sorted.filter((e) => e.kind === 'void').map((e) => [e.refId, e]));
  const checks = new Map(sorted.filter((e) => e.kind === 'check').map((e) => [e.refId, e]));
  const lines = sorted
    .filter((e) => e.kind !== 'void' && e.kind !== 'check')
    .map((e): LogLine => {
      const v = voids.get(e.id);
      return { ...e, voided: v ? { by: v.actorName, at: v.at, reason: v.note } : null, checkedBy: checks.get(e.id)?.actorName ?? null };
    });
  const connectors = new Map<string, LogSummary['connectors'][number]>();
  const fasteners = new Map<string, LogSummary['fasteners'][number]>();
  let hours = 0;
  for (const e of lines) {
    if (e.voided) continue;
    const k = e.item.trim().toLowerCase();
    if (e.kind === 'hours') hours += e.value ?? 0;
    else if (e.kind === 'torque') fasteners.set(k, { item: e.item, value: e.value!, valueUnit: e.valueUnit, ok: torqueOk(e), rework: e.rework || !!fasteners.get(k)?.rework, at: e.at });
    else {
      const c = connectors.get(k) ?? { item: e.item, mates: 0, limit: null, mated: false, unchecked: false, lastAt: e.at };
      if (e.kind === 'mate_limit') c.limit = e.value;
      else {
        if (e.kind === 'mate') c.mates++;
        c.mated = e.kind === 'mate';
        c.unchecked = !e.checkedBy;
        c.lastAt = e.at;
      }
      connectors.set(k, c);
    }
  }
  const byName = <T extends { item: string }>(m: Map<string, T>) => [...m.values()].sort((a, b) => a.item.localeCompare(b.item, 'en', { numeric: true }));
  return { lines: lines.reverse(), connectors: byName(connectors), fasteners: byName(fasteners), hours: Number(hours.toFixed(4)) };
}

/** Why this entry cannot be added, or null. */
export function checkLogEntry(s: LogSummary, e: { kind: LogKind; item: string; refId?: string | null; actorId: string }): string | null {
  const c = s.connectors.find((x) => same(x.item, e.item));
  if (e.kind === 'mate' && c?.mated) return `${c.item} is already recorded as mated. Record the demate first, or strike out the wrong entry.`;
  if (e.kind === 'demate' && c && !c.mated && s.lines.some((l) => !l.voided && same(l.item, e.item) && (l.kind === 'mate' || l.kind === 'demate'))) return `${c.item} is already recorded as demated.`;
  if (e.kind === 'check' || e.kind === 'void') {
    const ref = s.lines.find((l) => l.id === e.refId);
    if (!ref) return 'That entry was not found.';
    if (ref.voided) return 'That entry is already struck out.';
    if (e.kind === 'check') {
      if (ref.checkedBy) return `${ref.checkedBy} already checked this.`;
      if (ref.actorId === e.actorId) return 'A different person has to check it.';
    }
  }
  return null;
}
