// Comparing the same measurement across runs of one unit: which run is the baseline,
// and how each named measurement moved through the test campaign.
import { parseNumber, type Baseline } from '../shared/limits.ts';
import { effectiveValue, projectRun, type Phase, type RunState } from '../shared/run.ts';
import type { Queryable } from './db.ts';
import { loadRunEvents } from './runs.ts';

export interface MetricPoint {
  metric: string;
  label: string;
  unit: string;
  value: number;
  state: string;
  shiftPct: number | null;
  min?: number;
  max?: number;
  stepNumber: string;
  at: string;
  /** The step was marked failed, whatever this value was. */
  stepFailed?: boolean;
}

/**
 * The final value of every named measurement in a run. Failed, skipped and deleted steps never
 * become a baseline, but a history has to show the values that failed.
 */
export function metricsOf(state: RunState, withFailed = false): MetricPoint[] {
  const out = new Map<string, MetricPoint>();
  for (const s of state.steps) {
    if (s.status !== 'complete' && !(withFailed && (s.status === 'failed' || s.unresolvedFailures.length))) continue;
    for (const f of s.step.inputs) {
      if (!f.metric) continue;
      const v = effectiveValue(s.step, s.attempt, f.key);
      const n = v ? parseNumber(v.value) : null;
      if (!v || n === null) continue;
      const e = s.evaluations[f.key];
      out.set(f.metric, { metric: f.metric, label: f.label, unit: f.unit ?? '', value: n, state: e?.state ?? 'recorded', shiftPct: e && 'shift' in e && e.shift ? e.shift.pct : null, min: f.min, max: f.max, stepNumber: s.number, at: v.at, ...(s.status === 'failed' ? { stepFailed: true } : {}) });
    }
  }
  return [...out.values()];
}

async function stateOf(q: Queryable, run: { id: string; content: any }) {
  return projectRun(run.content, await loadRunEvents(q, run.id));
}

/**
 * The run to compare with: the one asked for, or else the latest passing for-record run of
 * this unit marked "baseline", or else none. It never guesses an unmarked run.
 */
export async function findBaseline(q: Queryable, unitId: string | null, wanted: string | null | undefined) {
  if (wanted === null || (!unitId && !wanted)) return null;
  const [run] = wanted
    ? await q.query('SELECT id, run_no, content, unit_id, status, dry_run FROM runs WHERE id = $1', [wanted])
    : await q.query(`SELECT id, run_no, content, unit_id, status, dry_run FROM runs WHERE unit_id = $1 AND phase = 'baseline' AND status = 'completed' AND result = 'pass' AND NOT dry_run ORDER BY run_no DESC LIMIT 1`, [unitId]);
  if (!run) return wanted ? { error: 'The baseline run was not found.' } : null;
  if (run.unit_id !== unitId) return { error: 'The baseline run has to be on the same unit.' };
  if (run.status !== 'completed' || run.dry_run) return { error: 'The baseline has to be a completed run for record.' };
  const values: Record<string, Baseline> = {};
  for (const m of metricsOf(await stateOf(q, run))) values[m.metric] = { value: m.value, runNo: run.run_no, unit: m.unit };
  return { runId: run.id as string, runNo: run.run_no as number, values };
}

export async function unitTrends(q: Queryable, unitId: string) {
  const runs = await q.query(`SELECT id, run_no, title, phase, status, result, started_at, content FROM runs WHERE unit_id = $1 AND NOT dry_run ORDER BY run_no`, [unitId]);
  const cols: { runId: string; runNo: number; title: string; phase: Phase | null; status: string; result: string | null; startedAt: string }[] = [];
  const rows = new Map<string, { metric: string; label: string; unit: string; points: Record<string, MetricPoint> }>();
  for (const r of runs) {
    const pts = metricsOf(await stateOf(q, r), true);
    if (!pts.length) continue;
    cols.push({ runId: r.id, runNo: r.run_no, title: r.title, phase: r.phase, status: r.status, result: r.result, startedAt: r.started_at });
    for (const p of pts) {
      // The same name in a different unit is a different row: never plot V and mV together.
      const k = `${p.metric}\n${p.unit}`;
      const row = rows.get(k) ?? { metric: p.metric, label: p.label, unit: p.unit, points: {} };
      row.label = p.label;
      row.points[r.id] = p;
      rows.set(k, row);
    }
  }
  return { runs: cols, metrics: [...rows.values()].sort((a, b) => a.metric.localeCompare(b.metric)) };
}

/** Far from the rest of a group, judged by the median so that the odd one cannot hide itself. Needs five values. */
export function unusual(values: number[]): boolean[] {
  const mid = (l: number[]) => {
    const s = [...l].sort((a, b) => a - b);
    return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
  };
  const m = mid(values);
  const off = values.map((v) => Math.abs(v - m));
  // When most readings are the same the median distance is zero, so use the mean distance. One count in the last digit is only rounding.
  const spread = 1.4826 * mid(off) || (1.2533 * off.reduce((a, b) => a + b, 0)) / off.length;
  const digit = Math.min(...values.map((v) => { const [d, e] = String(v).split('e'); return 10 ** (Number(e ?? 0) - (d.split('.')[1]?.length ?? 0)); }));
  return off.map((d) => values.length >= 5 && spread > 0 && d > 3.5 * spread && d > 1.5 * digit);
}

/** The latest value of each named measurement on every unit with this part number. A board can be inside its limits and still be unlike all the others. */
export async function siblings(q: Queryable, unitId: string) {
  const [me] = await q.query('SELECT part_number FROM units WHERE id = $1', [unitId]);
  const part = (me?.part_number ?? '').trim();
  if (!part) return { partNumber: '', units: [], metrics: [] };
  const all = await q.query(`SELECT id, serial FROM units WHERE lower(trim(part_number)) = lower($1) AND (status <> 'scrapped' OR id = $2) ORDER BY (id = $2) DESC, serial LIMIT 60`, [part, unitId]);
  const units: { id: string; serial: string }[] = [];
  const rows = new Map<string, { metric: string; label: string; unit: string; values: Record<string, { value: number; state: string; runId: string; runNo: number; unusual: boolean }> }>();
  for (const u of all) {
    const t = await unitTrends(q, u.id);
    if (t.metrics.length || u.id === unitId) units.push({ id: u.id, serial: u.serial });
    for (const m of t.metrics) {
      const run = [...t.runs].reverse().find((r) => m.points[r.runId])!;
      const p = m.points[run.runId];
      const k = `${m.metric}\n${m.unit}`;
      const row = rows.get(k) ?? { metric: m.metric, label: m.label, unit: m.unit, values: {} };
      row.values[u.id] = { value: p.value, state: p.stepFailed ? 'fail' : p.state, runId: run.runId, runNo: run.runNo, unusual: false };
      rows.set(k, row);
    }
  }
  for (const r of rows.values()) {
    const ids = Object.keys(r.values);
    unusual(ids.map((i) => r.values[i].value)).forEach((odd, i) => (r.values[ids[i]].unusual = odd));
  }
  return { partNumber: part, units, metrics: [...rows.values()].sort((a, b) => a.metric.localeCompare(b.metric)) };
}
