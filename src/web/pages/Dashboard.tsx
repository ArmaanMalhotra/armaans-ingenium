import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { useTelemetry } from '../live.ts';
import { hasRole, useUser } from '../session.tsx';
import { Avatar, Badge, Card, Empty, Loading, PageHeader, ProgressBar, Sparkline, StatusBadge, fmtAgo, runCode } from '../ui.tsx';

function Stat({ label, value, to, tone = 'slate' }: { label: string; value: number | string; to: string; tone?: 'slate' | 'red' | 'amber' | 'blue' | 'green' }) {
  const color = { slate: 'text-slate-900', red: 'text-red-600', amber: 'text-amber-600', blue: 'text-sky-600', green: 'text-emerald-600' }[tone];
  return (
    <Link to={to} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${color}`}>{value}</div>
    </Link>
  );
}

export function Dashboard() {
  const user = useUser();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get('/api/dashboard'), refetchInterval: 5000 });
  const tlm = useTelemetry();
  if (q.isLoading || !q.data) return <Loading />;
  const d = q.data;
  const firstName = user.name.split(' ')[0];
  const watch = ['eps.vbat', 'eps.ibus_ma', 'obc.temp', 'gs.rssi'].map((c) => tlm.get(c)).filter(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader title={`Hello, ${firstName}`} subtitle="What's happening on the floor right now." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Active runs" value={d.activeRuns.length} to="/runs" tone="blue" />
        <Stat label="Awaiting review" value={d.reviews.length} to="/procedures" tone={d.reviews.some((r: any) => r.canSign) ? 'amber' : 'slate'} />
        <Stat label="Open anomalies" value={d.hardware.openAnomalies} to="/anomalies" tone={d.hardware.criticalAnomalies ? 'red' : d.hardware.openAnomalies ? 'amber' : 'green'} />
        <Stat label="Units tracked" value={d.hardware.units} to="/units" />
        <Stat label="Units on hold" value={d.hardware.onHold} to="/units" tone={d.hardware.onHold ? 'amber' : 'slate'} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {d.waiting.length > 0 && (
            <Card title={`Waiting for you (${d.waiting.length})`} padded={false}>
              <ul className="divide-y divide-slate-100">
                {d.waiting.map((w: any) => (
                  <li key={w.runId + w.stepKey + w.kind}>
                    <Link to={`/runs/${w.runId}?step=${encodeURIComponent(w.stepKey)}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm hover:bg-slate-50">
                      <span className="font-mono text-xs text-slate-500">{runCode(w.runNo)}</span>
                      <span className="min-w-0 flex-1 text-slate-900">{w.text}</span>
                      <span className="text-xs text-slate-500">{w.runTitle}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Active runs" actions={<Link to="/runs" className="text-xs font-medium text-indigo-600 hover:underline">All runs →</Link>} padded={false}>
            {d.activeRuns.length === 0 ? (
              <div className="p-4">
                <Empty>
                  No runs in progress.{' '}
                  {hasRole(user, 'conductor') && (
                    <>
                      Start one from a <Link className="text-indigo-600 underline" to="/procedures">procedure</Link>.
                    </>
                  )}
                </Empty>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {d.activeRuns.map((r: any) => (
                  <li key={r.id}>
                    <Link to={`/runs/${r.id}`} className="block px-4 py-3 hover:bg-slate-50">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-slate-500">{runCode(r.runNo)}</span>
                        <span className="font-medium text-slate-900">{r.title}</span>
                        <StatusBadge status={r.status} />
                        {r.dryRun && <Badge color="purple">Dry run</Badge>}
                        {r.retestOf && <Badge color="indigo">Retest</Badge>}
                        <div className="ml-auto flex -space-x-2">
                          {r.presence.map((p: any) => (
                            <Avatar key={p.userId} name={p.name} />
                          ))}
                        </div>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-slate-500">
                        <span>
                          {r.procedureNumber} v{r.versionNo}
                        </span>
                        {r.unitSerial && <span>Unit {r.unitSerial}</span>}
                        <span>Started {fmtAgo(r.startedAt)} by {r.startedByName}</span>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <ProgressBar done={r.counts.complete + r.counts.skipped} failed={r.counts.failed} total={r.counts.total} />
                        <span className="whitespace-nowrap text-xs text-slate-500">
                          {r.counts.complete + r.counts.skipped}/{r.counts.total} steps
                        </span>
                        {r.counts.openRedlines > 0 && <Badge color="red">{r.counts.openRedlines} redline pending</Badge>}
                        {r.counts.deviations > 0 && <Badge color="amber">{r.counts.deviations} deviation</Badge>}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Recently completed" padded={false}>
            {d.recentRuns.length === 0 ? (
              <div className="p-4">
                <Empty>No completed runs yet.</Empty>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {d.recentRuns.map((r: any) => (
                  <li key={r.id}>
                    <Link to={`/runs/${r.id}`} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm hover:bg-slate-50">
                      <span className="font-mono text-xs text-slate-500">{runCode(r.runNo)}</span>
                      <span className="text-slate-900">{r.title}</span>
                      {r.unitSerial && <span className="text-xs text-slate-500">· {r.unitSerial}</span>}
                      <span className="ml-auto flex items-center gap-2">
                        <StatusBadge status={r.result ?? r.status} />
                        <span className="text-xs text-slate-400">{fmtAgo(r.endedAt)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Procedure reviews" padded={false}>
            {d.reviews.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">Nothing waiting for approval.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {d.reviews.map((v: any) => (
                  <li key={v.versionId}>
                    <Link to={`/versions/${v.versionId}`} className="block px-4 py-2.5 hover:bg-slate-50">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900">
                          {v.procedureNumber} v{v.versionNo}
                        </span>
                        {v.canSign && <Badge color="amber">Your signature needed</Badge>}
                      </div>
                      <div className="truncate text-xs text-slate-500">{v.procedureTitle}</div>
                      <div className="text-xs text-slate-400">
                        Submitted by {v.submittedByName} {fmtAgo(v.submittedAt)}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Open anomalies" actions={<Link to="/anomalies" className="text-xs font-medium text-indigo-600 hover:underline">All →</Link>} padded={false}>
            {d.anomalies.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No open anomalies.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {d.anomalies.map((a: any) => (
                  <li key={a.id}>
                    <Link to={`/anomalies/${a.id}`} className="block px-4 py-2.5 hover:bg-slate-50">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-slate-500">{a.code}</span>
                        <StatusBadge status={a.severity} />
                        <StatusBadge status={a.status} />
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-sm text-slate-800">{a.title}</div>
                      {a.unitSerial && <div className="text-xs text-slate-500">Unit {a.unitSerial}</div>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Live telemetry" actions={<Link to="/telemetry" className="text-xs font-medium text-indigo-600 hover:underline">All channels →</Link>}>
            {watch.length === 0 ? (
              <p className="text-sm text-slate-500">No telemetry is being published. Connect a script or instrument (see Telemetry).</p>
            ) : (
              <div className="space-y-3">
                {watch.map((c) => (
                  <div key={c!.channel} className="flex items-center gap-3">
                    <div className="w-24 shrink-0 truncate font-mono text-xs text-slate-500">{c!.channel}</div>
                    <Sparkline points={c!.history.slice(-60)} className="h-7 flex-1" />
                    <div className="w-24 text-right font-mono text-sm tabular-nums text-slate-900">
                      {c!.value} <span className="text-xs text-slate-500">{c!.unit}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
