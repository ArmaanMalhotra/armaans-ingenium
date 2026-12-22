// CSV export of every value recorded in a run (including corrections and repeats).
import { describeLimits, evaluate } from '../shared/limits.ts';
import { projectRun } from '../shared/run.ts';
import type { getRun } from './runs.ts';

type RunData = Awaited<ReturnType<typeof getRun>>;

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // also neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? "'" + s : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function runCsv(data: RunData): string {
  const state = projectRun(data.content, data.events);
  const rows: unknown[][] = [['run', 'procedure', 'version', 'unit_serial', 'step', 'step_title', 'attempt', 'field', 'value', 'unit', 'limits', 'result', 'current', 'recorded_by', 'recorded_at_utc', 'correction_reason']];
  for (const st of state.steps) {
    const attempts = [...st.previousAttempts, st.attempt];
    attempts.forEach((a, ai) => {
      for (const f of st.step.inputs) {
        if (f.type === 'photo') continue;
        const hist = a.values[f.key] ?? [];
        hist.forEach((h, hi) => {
          const ev = evaluate(f, h.value);
          rows.push([
            `RUN-${String(data.run.runNo).padStart(4, '0')}`,
            data.run.procedureNumber,
            data.run.versionNo,
            data.run.unitSerial,
            st.number,
            st.step.title,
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
          ]);
        });
      }
    });
  }
  return rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}
