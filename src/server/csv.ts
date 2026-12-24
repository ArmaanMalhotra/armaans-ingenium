// CSV export of every value recorded in a run (including corrections and repeats).
import { describeLimits, evaluate } from '../shared/limits.ts';
import { effectiveValue, projectRun } from '../shared/run.ts';
import type { getRun } from './runs.ts';

type RunData = Awaited<ReturnType<typeof getRun>>;

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // also neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) && !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function runCsv(data: RunData): string {
  const state = projectRun(data.content, data.events);
  const rows: unknown[][] = [['run', 'procedure', 'version', 'unit_serial', 'step', 'step_title', 'attempt', 'field', 'value', 'unit', 'limits', 'result', 'current', 'recorded_by', 'recorded_at_utc', 'correction_reason', 'measurement_name', 'baseline_value', 'baseline_run', 'change_pct']];
  for (const st of state.steps) {
    const attempts = [...st.previousAttempts, st.attempt];
    attempts.forEach((a, ai) => {
      const step = a.step ?? st.step; // as it read at the time
      for (const f of step.inputs) {
        if (f.type === 'photo') continue;
        const derived = f.type === 'calc' || f.type === 'timer';
        const calc = derived ? effectiveValue(step, a, f.key) : undefined;
        const hist = derived ? (calc ? [{ ...calc, reason: undefined }] : []) : (a.values[f.key] ?? []);
        const base = f.metric ? state.started?.baseline?.values[f.metric] : undefined;
        hist.forEach((h, hi) => {
          const ev = evaluate(f, h.value, base);
          const shift = 'shift' in ev ? ev.shift : undefined;
          rows.push([
            `RUN-${String(data.run.runNo).padStart(4, '0')}`,
            data.run.procedureNumber,
            data.run.versionNo,
            data.run.unitSerial,
            st.number,
            step.title,
            ai + 1,
            f.label,
            h.value,
            f.unit ?? '',
            describeLimits(f, true),
            ev.state === 'fail' ? 'FAIL' : ev.state === 'pass' ? 'PASS' : ev.state,
            ai === attempts.length - 1 && hi === hist.length - 1 ? 'yes' : 'no',
            h.name,
            h.at,
            h.reason ?? '',
            f.metric ?? '',
            base?.value ?? '',
            base ? `RUN-${String(base.runNo).padStart(4, '0')}` : '',
            shift?.pct ?? '',
          ]);
        });
      }
    });
  }
  return csvLines(rows);
}

export function csvLines(rows: unknown[][]): string {
  return rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}
