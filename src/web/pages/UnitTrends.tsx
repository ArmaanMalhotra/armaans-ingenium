// How each named measurement moved across this unit's runs.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';
import { PHASE_LABELS } from '../../shared/run.ts';
import { fmt, fmtPct } from '../../shared/limits.ts';
import { Button, Card, ErrorText, Loading, cx, runCode } from '../ui.tsx';

export function UnitTrends({ unitId }: { unitId: string }) {
  const q = useQuery({ queryKey: ['unit', unitId, 'trends'], queryFn: () => api.get<any>(`/api/units/${unitId}/trends`) });
  if (q.error) return <ErrorText error={q.error} />;
  const d = q.data;
  if (!d?.metrics.length) return null;
  // Compare with the latest baseline run, else the first run shown.
  const ref = [...d.runs].reverse().find((r: any) => r.phase === 'baseline' && r.result === 'pass') ?? d.runs[0];
  return (
    <Card title="Measurements across runs" padded={false}>
      <p className="px-4 pb-2 pt-3 text-xs text-slate-500">
        Change is against {runCode(ref.runNo)}
        {ref.phase === 'baseline' ? ', the latest passing baseline' : ', the first run with these measurements'}. Dry runs are left out.
      </p>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 font-semibold">Measurement</th>
              {d.runs.map((r: any) => (
                <th key={r.runId} className={cx('whitespace-nowrap px-3 py-2 text-right font-semibold', r.runId === ref.runId && 'bg-indigo-50')}>
                  <Link to={`/runs/${r.runId}`} className="text-indigo-600 hover:underline">
                    {runCode(r.runNo)}
                  </Link>
                  <div className="font-normal text-slate-400">{r.phase ? PHASE_LABELS[r.phase as keyof typeof PHASE_LABELS] : r.status === 'completed' ? 'No phase' : r.status}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {d.metrics.map((m: any) => (
              <tr key={m.metric + m.unit}>
                <td className="px-3 py-2">
                  <div className="text-slate-800">{m.label}</div>
                  <div className="font-mono text-[11px] text-slate-400">{m.metric}</div>
                </td>
                {d.runs.map((r: any) => {
                  const p = m.points[r.runId];
                  const b = m.points[ref.runId];
                  const pct = p && b && b.value !== 0 && r.runId !== ref.runId ? ((p.value - b.value) / Math.abs(b.value)) * 100 : null;
                  return (
                    <td key={r.runId} className={cx('whitespace-nowrap px-3 py-2 text-right tabular-nums', r.runId === ref.runId && 'bg-indigo-50/50')}>
                      {p ? (
                        <>
                          <span className={cx(p.state === 'fail' ? 'font-semibold text-red-700' : 'text-slate-900')} title={`Step ${p.stepNumber}`}>
                            {fmt(p.value)} {m.unit}
                          </span>
                          {(p.state === 'fail' || p.stepFailed) && <div className="text-[11px] text-red-700">{p.state === 'fail' ? 'out of limits' : 'step failed'}</div>}
                          {pct !== null && <div className="text-[11px] text-slate-500">{fmtPct(pct)}</div>}
                        </>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** The same measurement on every unit with this part number. */
export function Siblings({ unitId, partNumber }: { unitId: string; partNumber: string }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['unit', unitId, 'siblings'], queryFn: () => api.get<any>(`/api/units/${unitId}/siblings`), enabled: open });
  const d = q.data;
  const others = d?.units.filter((u: any) => u.id !== unitId) ?? [];
  return (
    <Card title={`Compared with other ${partNumber}`} padded={!d?.metrics.length || !others.length} actions={!open && <Button size="sm" onClick={() => setOpen(true)}>Compare</Button>}>
      {!open && <p className="text-sm text-slate-500">See the latest value of each measurement beside the other serial numbers. A board can pass its limits and still be unlike the rest.</p>}
      {open && q.isLoading && <Loading />}
      <ErrorText error={q.error} />
      {d && (!d.metrics.length || !others.length) && <p className="text-sm text-slate-500">No other unit with this part number has named measurements yet.</p>}
      {d && d.metrics.length > 0 && others.length > 0 && (
        <>
          <p className="px-4 pb-2 pt-3 text-xs text-slate-500">Latest value for record on each unit. A value is marked unusual when it is far from the median of at least five units. That is a reason to look, not a failure.</p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Measurement</th>
                  {d.units.map((u: any) => (
                    <th key={u.id} className={cx('whitespace-nowrap px-3 py-2 text-right font-mono font-semibold', u.id === unitId && 'bg-indigo-50')}>
                      <Link to={`/units/${u.id}`} className="text-indigo-600 hover:underline">
                        {u.serial}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {d.metrics.map((m: any) => (
                  <tr key={m.metric + m.unit}>
                    <td className="px-3 py-2 text-slate-800">{m.label}</td>
                    {d.units.map((u: any) => {
                      const v = m.values[u.id];
                      return (
                        <td key={u.id} className={cx('whitespace-nowrap px-3 py-2 text-right tabular-nums', u.id === unitId && 'bg-indigo-50/50')}>
                          {v ? (
                            <Link to={`/runs/${v.runId}`} title={runCode(v.runNo)} className={v.state === 'fail' ? 'font-semibold text-red-700' : 'text-slate-900 hover:underline'}>
                              {fmt(v.value)} {m.unit}
                              {v.state === 'fail' && <div className="text-[11px]">failed</div>}
                              {v.unusual && <div className="text-[11px] font-semibold text-amber-700">unusual</div>}
                            </Link>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
