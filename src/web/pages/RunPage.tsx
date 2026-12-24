import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api, newId, openBlob } from '../api.ts';
import { addAnomalyFile } from '../files.ts';
import type { EquipmentItem } from './Equipment.tsx';
import { hasRole, useSession, useUser } from '../session.tsx';
import { checkAction, PHASE_LABELS, resultLabel, type RedlineState, type RunState, type StepState } from '../../shared/run.ts';
import { describeLimits } from '../../shared/limits.ts';
import { newKey, type Step } from '../../shared/schema.ts';
import { Avatar, Badge, Button, Card, cx, ErrorText, Field, fmtTime, Input, Loading, Modal, ProgressBar, Select, SignatureDialog, StatusBadge, Textarea, runCode } from '../ui.tsx';
import { HardwareLog } from './HardwareLog.tsx';
import { StepCard } from './run/StepCard.tsx';
import { useRun } from './run/useRun.ts';
import type { Queued } from './run/outbox.ts';

/** Actions made offline that are not in the record yet, so nobody assumes they are. */
function OutboxNotice({ queue, userId, state, onDiscard }: { queue: Queued[]; userId: string; state: RunState; onDiscard: (id: string) => Promise<unknown> }) {
  const refused = queue.filter((q) => q.refused && q.userId === userId);
  const others = queue.filter((q) => q.userId !== userId);
  if (!refused.length && !others.length) return null;
  const describe = (q: Queued) => {
    const a = q.action as any;
    const st = state.byKey.get(a.stepKey ?? a.targetStepKey);
    const what = a.type === 'value_recorded' ? `${st?.step.inputs.find((i) => i.key === a.inputKey)?.label ?? a.inputKey} = ${a.value}` : a.type === 'step_signed' ? 'sign-off' : a.type.replace(/_/g, ' ');
    return `${st ? `Step ${st.number}: ` : ''}${what}`;
  };
  return (
    <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
      {refused.length > 0 && (
        <>
          <b>Not in the record:</b> the server refused {refused.length === 1 ? 'this action' : 'these actions'} made while offline.
          <ul className="mt-2 space-y-2">
            {refused.map((q) => (
              <li key={q.clientEventId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{describe(q)}</span> <span className="text-red-700">({fmtTime(q.deviceTime, true)}) — {q.refused}</span>
                </span>
                <Button size="sm" onClick={() => onDiscard(q.clientEventId)}>
                  Dismiss
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <p className={refused.length ? 'mt-2' : ''}>
          <b>{others.length} unsent action(s)</b> on this device were made by {[...new Set(others.map((q) => q.userName ?? 'an earlier user'))].join(', ')}. They will be sent when that person signs in here again.
        </p>
      )}
    </div>
  );
}

export function RunPage() {
  const { id = '' } = useParams();
  const user = useUser();
  const { config } = useSession();
  const [simBusy, setSimBusy] = useState(false);
  const nav = useNavigate();
  const R = useRun(id, user);
  const { run, state, content } = R;
  const [focus, setFocus] = useState<string | null>(null);
  const [redline, setRedline] = useState<{ kind: 'modify' | 'add' | 'delete'; st: StepState } | null>(null);
  const [anomalyFor, setAnomalyFor] = useState<StepState | 'run' | null>(null);
  const [closeKind, setCloseKind] = useState<'complete' | 'abort' | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [verify, setVerify] = useState<any>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [addEquip, setAddEquip] = useState(false);
  const found = useQuery({ queryKey: ['anomalies', 'run', run?.id], queryFn: () => api.get<any[]>(`/api/anomalies?runId=${run!.id}`), enabled: !!run, refetchInterval: 60_000 });

  // first open step = "current"
  const current = useMemo(() => state?.steps.find((s) => !s.deleted && (s.status === 'pending' || s.status === 'in_progress'))?.key ?? null, [state]);
  // A link from the dashboard or a notice opens at the step it is about.
  const [params] = useSearchParams();
  const wanted = params.get('step');
  const loaded = !!state;
  useEffect(() => {
    if (!loaded || !wanted || !state!.byKey.has(wanted)) return;
    setFocus(wanted);
    requestAnimationFrame(() => document.getElementById(`step-${wanted}`)?.scrollIntoView({ block: 'start' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, wanted]);
  useEffect(() => {
    if (!focus && current) setFocus(current);
  }, [current, focus]);
  useEffect(() => {
    if (focus) R.sendPresence(focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  useEffect(() => {
    if (!R.error) return;
    const t = setTimeout(() => R.setError(null), 8000);
    return () => clearTimeout(t);
  }, [R.error, R]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!run || !state || !content) return R.error ? <ErrorText error={R.error} /> : <Loading label="Loading run…" />;

  const closed = state.status === 'completed' || state.status === 'aborted';
  const c = state.counts;
  const openRedlines = state.redlines.filter((r) => r.status === 'proposed');
  const others = R.presence.filter((p) => p.userId !== user.id);
  const sections = content.sections.map((sec) => ({ ...sec, items: state.steps.filter((s) => s.sectionKey === sec.key) }));
  const completeWhy = checkAction(state, { type: 'run_completed' }, user as any);
  const goTo = (key: string) => {
    setFocus(key);
    setNavOpen(false);
    document.getElementById(`step-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
            <Link to="/runs" className="hover:text-indigo-600">
              Runs
            </Link>
            <span className="text-slate-300">/</span>
            <span className="font-mono">{runCode(run.runNo)}</span>
          </div>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{run.title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <StatusBadge status={state.status} />
            {state.result && <StatusBadge status={state.result === 'aborted' ? 'aborted' : state.result} />}
            {run.dryRun && <Badge color="purple">Dry run — not for record</Badge>}
            <Link to={`/versions/${run.versionId}`} className="hover:text-indigo-600">
              {run.procedureNumber} v{run.versionNo}
            </Link>
            {run.unitSerial &&
              (run.unitId ? (
                <Link to={`/units/${run.unitId}`} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs hover:bg-indigo-50 hover:text-indigo-700">
                  {run.unitSerial}
                </Link>
              ) : (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">{run.unitSerial}</span>
              ))}
            {run.retestOf && (
              <Link to={`/anomalies/${run.retestOf}`}>
                <Badge color="indigo">Retest for AR-{String(run.retestAnomalyNumber).padStart(4, '0')}</Badge>
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className={cx('h-2 w-2 rounded-full', R.online ? 'bg-emerald-500' : 'bg-amber-500')} />
            {R.online ? 'Live' : 'Offline'}
            {R.waiting.length > 0 && <Badge color="amber">{R.waiting.length} waiting to send</Badge>}
          </div>
          {others.length > 0 && (
            <div className="flex -space-x-2" title={others.map((p) => p.name).join(', ')}>
              {others.map((p) => (
                <Avatar key={p.userId} name={p.name} />
              ))}
            </div>
          )}
          {config.browserDemo && !closed && (
            <Button
              size="sm"
              variant="primary"
              busy={simBusy}
              title="A second demo user (Sam Operator) joins and works the next steps, so you can watch live collaboration"
              onClick={async () => {
                setSimBusy(true);
                setToast('Sam Operator is joining the run…');
                const { simulateTeammate } = await import('../demo/boot.ts');
                await simulateTeammate(run.id, (m) => setToast(m));
                setSimBusy(false);
              }}
            >
              👥 Simulate a teammate
            </Button>
          )}
          <Button size="sm" onClick={() => openBlob(`/api/runs/${run.id}/report.pdf`).catch(R.setError)}>
            📄 Report PDF
          </Button>
          <Button size="sm" onClick={() => openBlob(`/api/runs/${run.id}/values.csv`, `${runCode(run.runNo)}-values.csv`).catch(R.setError)}>
            CSV
          </Button>
          <Button size="sm" onClick={() => api.get(`/api/runs/${run.id}/verify`).then(setVerify).catch(R.setError)}>
            🔒 Verify
          </Button>
        </div>
      </div>

      <OutboxNotice queue={R.queue} userId={user.id} state={state} onDiscard={R.discard} />

      {state.status === 'paused' && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <b>Run paused:</b> {state.pausedReason}
          {hasRole(user, 'conductor') && (
            <Button size="sm" variant="warning" onClick={() => R.submit({ type: 'run_resumed' }).catch(R.setError)}>
              Resume
            </Button>
          )}
        </div>
      )}
      {closed && state.ended && (
        <div className={cx('rounded-xl border px-4 py-3 text-sm', state.result === 'pass' && !c.deviations ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : state.result === 'pass' ? 'border-amber-300 bg-amber-50 text-amber-900' : state.result === 'incomplete' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-900')}>
          <b>{state.status === 'completed' ? `Completed — ${resultLabel(state.result, c.deviations)}` : 'Aborted'}</b> by {state.ended.name} on {fmtTime(state.ended.at)}.{' '}
          {state.ended.comment || state.ended.reason}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_300px]">
        {/* navigator */}
        <aside className="sticky top-12 z-20 lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
          <Card padded={false}>
            <div className="border-b border-slate-100 px-3 py-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {c.complete + c.skipped}/{c.total} steps
                </span>
                {c.failed > 0 && <span className="text-red-600">{c.failed} failed</span>}
              </div>
              <ProgressBar className="mt-1.5" done={c.complete + c.skipped} failed={c.failed} total={c.total} />
              <div className="mt-2 flex items-center gap-2">
                <Button size="sm" className="lg:hidden" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}>
                  {navOpen ? 'Hide steps' : 'All steps'}
                </Button>
                {current && (
                  <Button size="sm" className="ml-auto lg:ml-0 lg:w-full" onClick={() => goTo(current)}>
                    Next open step: {state.byKey.get(current)!.number}
                  </Button>
                )}
              </div>
            </div>
            <nav className={cx('max-h-[50vh] overflow-y-auto py-1 lg:block lg:max-h-none', !navOpen && 'hidden')}>
              {sections.map((sec, si) => (
                <div key={sec.key} className="py-1">
                  <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {si + 1}. {sec.title}
                  </div>
                  {sec.items.map((s) => {
                    const viewers = others.filter((p) => p.stepKey === s.key);
                    return (
                      <button
                        key={s.key}
                        onClick={() => goTo(s.key)}
                        className={cx('flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm', focus === s.key ? 'bg-indigo-50 text-indigo-900' : 'text-slate-700 hover:bg-slate-50', s.deleted && 'line-through opacity-50')}
                      >
                        <span
                          className={cx(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] text-white',
                            s.status === 'complete' ? 'bg-emerald-500' : s.status === 'failed' ? 'bg-red-500' : s.status === 'skipped' ? 'bg-slate-400' : s.status === 'in_progress' ? 'bg-sky-500' : 'border border-slate-300 bg-white',
                          )}
                        >
                          {s.status === 'complete' ? '✓' : s.status === 'failed' ? '!' : ''}
                        </span>
                        <span className="w-7 shrink-0 font-mono text-[11px] text-slate-400">{s.number}</span>
                        <span className="min-w-0 flex-1 truncate">{s.step.title}</span>
                        {s.unresolvedFailures.length > 0 && <span className="text-xs text-red-600">●</span>}
                        {s.step.holdPoint && <span className="text-[10px]">⛔</span>}
                        {viewers.length > 0 && <Avatar name={viewers[0].name} className="h-5 w-5 text-[8px]" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </Card>
        </aside>

        {/* steps */}
        <div className="min-w-0 space-y-3">
          {sections.map((sec, si) => (
            <div key={sec.key} className="space-y-3">
              <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
                {si + 1}. {sec.title}
              </h2>
              {sec.items.map((s) => (
                <StepCard
                  key={s.key + ':' + s.previousAttempts.length}
                  st={s}
                  state={state}
                  user={user}
                  submit={R.submit}
                  presence={R.presence}
                  focused={focus === s.key}
                  onFocus={() => focus !== s.key && setFocus(s.key)}
                  onRedline={(kind, st) => setRedline({ kind, st })}
                  onAnomaly={(st) => setAnomalyFor(st)}
                  anomalies={(found.data ?? []).filter((a) => a.stepKey === s.key)}
                  setError={R.setError}
                />
              ))}
            </div>
          ))}

          {!closed && hasRole(user, 'conductor') && (
            <Card title="Close the run">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="success" disabled={!!completeWhy} title={completeWhy ?? ''} onClick={() => setCloseKind('complete')}>
                  Complete run
                </Button>
                {state.status === 'in_progress' && <Button onClick={() => setPauseOpen(true)}>Pause</Button>}
                <Button variant="danger" onClick={() => setCloseKind('abort')}>
                  Abort run
                </Button>
                {completeWhy && <span className="text-sm text-slate-500">{completeWhy}</span>}
              </div>
            </Card>
          )}
        </div>

        {/* side panel */}
        <aside className="space-y-4 lg:col-span-2 xl:col-span-1 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-y-auto">
          <RedlinesPanel redlines={state.redlines} state={state} user={user} submit={R.submit} setError={R.setError} />
          <Card title="Run details">
            <dl className="space-y-1.5 text-sm">
              <Row k="Started">
                {fmtTime(run.startedAt)} by {run.startedByName}
              </Row>
              <Row k="Procedure">
                {run.procedureNumber} — {run.procedureTitle}
              </Row>
              <Row k="Version">
                v{run.versionNo} <StatusBadge status={run.versionStatus} />
              </Row>
              {R.approvals.length > 0 && (
                <Row k="Approved by">
                  {R.approvals.map((a: any) => (
                    <div key={a.userName + a.role}>
                      {a.userName} ({a.role === 'qa' ? 'QA' : 'Approver'})
                    </div>
                  ))}
                </Row>
              )}
              {run.unitName && <Row k="Unit">{run.unitName}</Row>}
              <Row k="Deviations">{c.deviations}</Row>
              {state.started?.phase && <Row k="Phase">{PHASE_LABELS[state.started.phase]}</Row>}
              {state.started?.baseline && (
                <Row k="Compared with">
                  <Link to={`/runs/${state.started.baseline.runId}`} className="text-indigo-600 hover:underline">
                    {runCode(state.started.baseline.runNo)}
                  </Link>
                </Row>
              )}
            </dl>
            {
              <div className="mt-3 border-t border-slate-100 pt-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Equipment</span>
                  {!closed && hasRole(user, 'operator', 'conductor', 'qa') && (
                    <Button size="sm" onClick={() => setAddEquip(true)}>
                      Add
                    </Button>
                  )}
                </div>
                {!state.equipment.length && (
                  <p className={cx('text-xs', !run.dryRun && content.sections.some((x) => x.steps.some((t) => t.inputs.some((f) => f.type === 'number'))) ? 'rounded bg-amber-50 px-2 py-1 text-amber-900' : 'text-slate-500')}>No test equipment is listed, so the report cannot show what measured these values.</p>
                )}
                <ul className="space-y-1 text-xs text-slate-600">
                  {state.equipment.map((e, i) => (
                    <li key={i}>
                      {e.name} <span className="font-mono text-slate-400">{e.id}</span>
                      {e.calDue && <span className="text-slate-400"> · cal due {e.calDue}</span>}
                      {e.addedBy && <span className="text-slate-400"> · added by {e.addedBy}, {fmtTime(e.addedAt)}</span>}
                      {e.calOverride && (
                        <div className="text-amber-700">
                          Out of calibration, accepted by {e.calOverrideBy}: “{e.calOverride}”
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            }
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <Button size="sm" onClick={() => setAnomalyFor('run')}>
                Open anomaly
              </Button>
              <Link to={`/anomalies?runId=${run.id}`} className="text-xs text-indigo-600 hover:underline">
                Anomalies from this run →
              </Link>
            </div>
          </Card>
          {run.unitId && !run.dryRun && <HardwareLog unitId={run.unitId} runId={run.id} compact />}
          <RunComments state={state} submit={R.submit} closed={closed} setError={R.setError} />
        </aside>
      </div>

      {(R.error || toast) && (
        <div className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
          <div className={cx('max-w-xl rounded-xl px-4 py-3 text-sm shadow-lg', R.error ? 'bg-red-600 text-white' : 'bg-slate-900 text-white')} onClick={() => (R.setError(null), setToast(null))}>
            {R.error ? (R.error as Error).message : toast}
          </div>
        </div>
      )}

      {redline && <RedlineDialog kind={redline.kind} st={redline.st} onClose={() => setRedline(null)} submit={R.submit} />}
      {anomalyFor && (
        <AnomalyDialog
          runId={run.id}
          st={anomalyFor === 'run' ? null : anomalyFor}
          onClose={() => setAnomalyFor(null)}
          onCreated={(a) => {
            setAnomalyFor(null);
            void found.refetch();
            setToast(`${a.code} opened.`);
          }}
        />
      )}
      {addEquip && <AddEquipment dryRun={run.dryRun} listed={state.equipment.map((e) => e.equipmentId)} onClose={() => setAddEquip(false)} submit={R.submit} />}
      <CloseDialog kind={closeKind} onClose={() => setCloseKind(null)} submit={R.submit} result={state.counts.failed || state.deviations.length ? 'review' : 'pass'} />
      <PauseDialog open={pauseOpen} onClose={() => setPauseOpen(false)} submit={R.submit} />
      <Modal open={!!verify} onClose={() => setVerify(null)} title="Record integrity check">
        {verify && (
          <div className="space-y-3 text-sm">
            <div className={cx('rounded-lg px-3 py-2 font-medium', verify.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800')}>
              {verify.ok ? `✓ Intact — all ${verify.checked} events verified against the hash chain.` : '✗ Problems found'}
            </div>
            {!verify.ok && (
              <ul className="list-disc pl-5 text-red-700">
                {verify.problems.map((p: string, i: number) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            )}
            <p className="text-slate-600">
              Every action is chained to the previous one with SHA-256, starting from the fingerprint of the approved procedure. Any edit to the stored record breaks the chain. Fingerprint:
            </p>
            <code className="block break-all rounded bg-slate-100 p-2 text-xs">{verify.headHash}</code>
          </div>
        )}
      </Modal>
      {void nav}
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[90px_1fr] gap-2">
      <dt className="text-slate-500">{k}</dt>
      <dd className="text-slate-800">{children}</dd>
    </div>
  );
}

/** What a redline changes, with the old text beside the new, so an approver sees what they agree to. */
function StepChange({ before, after }: { before?: Step; after: Step }) {
  const line = (f: Step['inputs'][number]) => `${f.label}${describeLimits(f) ? ` (${describeLimits(f)})` : ''}${f.formula ? ` = ${f.formula}` : ''}`;
  const rows: { was?: string; now?: string }[] = [];
  if (!before) rows.push({ now: after.title }, ...(after.body ? [{ now: after.body }] : []), ...after.inputs.map((f) => ({ now: '• ' + line(f) })));
  else {
    if (before.title !== after.title) rows.push({ was: before.title, now: after.title });
    if (before.body !== after.body) rows.push({ was: before.body, now: after.body });
    for (const f of after.inputs) {
      const old = before.inputs.find((x) => x.key === f.key);
      if (!old) rows.push({ now: '• ' + line(f) });
      else if (line(old) !== line(f)) rows.push({ was: '• ' + line(old), now: '• ' + line(f) });
    }
    for (const f of before.inputs) if (!after.inputs.some((x) => x.key === f.key)) rows.push({ was: '• ' + line(f) });
    if (JSON.stringify(before.signoffs) !== JSON.stringify(after.signoffs)) rows.push({ was: 'Signed by ' + before.signoffs.map((x) => x.label || x.role).join(', '), now: 'Signed by ' + after.signoffs.map((x) => x.label || x.role).join(', ') });
    if (!rows.length) rows.push({ now: 'Only the settings of the step change (callouts, hold point or measurement names).' });
  }
  return (
    <div className="space-y-1.5 rounded border border-slate-200 bg-slate-50 p-2 text-xs">
      {rows.map((r, i) => (
        <div key={i} className="whitespace-pre-line">
          {r.was && <div className="text-red-700 line-through decoration-red-300">{r.was}</div>}
          {r.now && <div className={before ? 'text-emerald-800' : 'text-slate-700'}>{r.now}</div>}
        </div>
      ))}
    </div>
  );
}

function AddEquipment({ dryRun, listed, onClose, submit }: { dryRun: boolean; listed: (string | undefined)[]; onClose: () => void; submit: any }) {
  const user = useUser();
  const registry = useQuery({ queryKey: ['equipment'], queryFn: () => api.get<EquipmentItem[]>('/api/equipment') });
  const [f, setF] = useState({ pick: '', name: '', id: '', calDue: '', why: '', email: '', password: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const item = registry.data?.find((x) => x.id === f.pick);
  const typed = f.pick === 'typed';
  const overdue = !dryRun && (item ? item.cal === 'expired' || item.cal === 'unknown' : typed && !!f.calDue && f.calDue < new Date().toISOString().slice(0, 10));
  const isQa = hasRole(user, 'qa');
  const ready = (item || (typed && f.name.trim())) && (!overdue || (f.why.trim() && (isQa || (f.email && f.password))));
  return (
    <Modal
      open
      onClose={onClose}
      title="Add test equipment to this run"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!ready}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                const e = item ? { equipmentId: item.id, name: item.name, id: item.assetId, calDue: item.calDue } : { name: f.name.trim(), id: f.id.trim(), calDue: f.calDue };
                await submit({ type: 'equipment_added', equipment: [{ ...e, ...(overdue ? { calOverride: f.why.trim() } : {}) }] }, { online: true, ...(overdue && !isQa ? { signAs: { email: f.email.trim(), password: f.password } } : {}) });
                onClose();
              } catch (x) {
                setErr(x);
              } finally {
                setBusy(false);
              }
            }}
          >
            Add to the run
          </Button>
        </>
      }
    >
      <Field label="Instrument" hint="The record shows that it was added during the run, by whom and when.">
        <Select value={f.pick} onChange={set('pick')}>
          <option value="">Choose from the equipment list</option>
          {(registry.data ?? [])
            .filter((x) => !x.retired && !listed.includes(x.id))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.assetId} — {x.name}
                {x.cal === 'expired' ? ' (calibration expired)' : x.cal === 'unknown' ? ' (no calibration date)' : ''}
              </option>
            ))}
          <option value="typed">Not on the list: type it in</option>
        </Select>
      </Field>
      {typed && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name or model">
            <Input value={f.name} onChange={set('name')} />
          </Field>
          <Field label="Asset ID">
            <Input value={f.id} onChange={set('id')} />
          </Field>
          <Field label="Calibration due">
            <Input type="date" value={f.calDue} onChange={set('calDue')} />
          </Field>
        </div>
      )}
      {overdue && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>This instrument is not in calibration. Use another one, or have QA accept it.</p>
          <Input aria-label="Why it is acceptable" placeholder="QA: why is it acceptable to use? (goes in the record)" value={f.why} onChange={set('why')} />
          {!isQa && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Input aria-label="QA email" type="email" autoComplete="off" placeholder="QA email" value={f.email} onChange={set('email')} />
              <Input aria-label="QA password" type="password" autoComplete="new-password" placeholder="QA password" value={f.password} onChange={set('password')} />
            </div>
          )}
        </div>
      )}
      <ErrorText error={err} />
    </Modal>
  );
}

function RedlinesPanel({ redlines, state, user, submit, setError }: { redlines: RedlineState[]; state: any; user: any; submit: any; setError: (e: unknown) => void }) {
  const [sign, setSign] = useState<RedlineState | null>(null);
  const [signErr, setSignErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [reject, setReject] = useState<RedlineState | null>(null);
  const [reason, setReason] = useState('');
  if (!redlines.length)
    return (
      <Card title="Redlines">
        <p className="text-sm text-slate-500">No changes proposed. Use a step's ••• menu to propose one — it needs Test Conductor + QA approval before work continues.</p>
      </Card>
    );
  return (
    <Card title={`Redlines (${redlines.length})`} padded={false}>
      <ul className="divide-y divide-slate-100">
        {redlines.map((r) => {
          const target = state.byKey.get(r.targetStepKey);
          const why = checkAction(state, { type: 'redline_approved', redlineId: r.id }, user);
          return (
            <li key={r.id} className="space-y-1.5 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge color={r.lineType === 'blueline' ? 'blue' : 'red'}>{r.lineType === 'blueline' ? 'Blueline' : 'Redline'}</Badge>
                <span className="font-medium text-slate-800">
                  {r.kind === 'modify' ? 'Change' : r.kind === 'add' ? 'Add after' : 'Delete'} step {target?.number}
                </span>
                <StatusBadge status={r.status} />
              </div>
              <p className="text-slate-600">“{r.reason}”</p>
              {r.newStep && <StepChange before={r.kind === 'modify' ? (r.baseStep ?? target?.step) : undefined} after={r.newStep} />}
              <div className="text-xs text-slate-500">
                Proposed by {r.proposedBy.name} · {fmtTime(r.proposedBy.at)}
              </div>
              <div className="text-xs text-slate-500">
                Approvals: {r.approvals.length ? r.approvals.map((a) => `${a.name} (${a.role === 'qa' ? 'QA' : 'TC'})`).join(', ') : 'none yet'} · needs Test Conductor + QA
              </div>
              {r.status === 'rejected' && r.rejected && <div className="text-xs text-red-700">Rejected by {r.rejected.name}: {r.rejected.reason}</div>}
              {r.status === 'proposed' && hasRole(user, 'conductor', 'qa') && state.status !== 'completed' && state.status !== 'aborted' && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" variant="success" disabled={!!why} title={why ?? ''} onClick={() => (setSignErr(null), setSign(r))}>
                    Approve
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => (setReason(''), setReject(r))}>
                    Reject
                  </Button>
                </div>
              )}
              {r.status === 'proposed' && why && hasRole(user, 'conductor', 'qa') && <div className="text-[11px] text-slate-500">{why}</div>}
              {r.lineType === 'redline' && r.status === 'approved' && <div className="text-[11px] text-slate-500">Will be carried into the next procedure revision.</div>}
            </li>
          );
        })}
      </ul>
      <SignatureDialog
        open={!!sign}
        onClose={() => setSign(null)}
        title="Approve redline"
        meaning={sign ? `You approve this ${sign.lineType} (“${sign.reason}”). Work on the step continues with the changed instructions.` : ''}
        busy={busy}
        error={signErr}
        onSign={async (auth) => {
          setBusy(true);
          setSignErr(null);
          try {
            await submit({ type: 'redline_approved', redlineId: sign!.id }, auth);
            setSign(null);
          } catch (e) {
            setSignErr(e);
          } finally {
            setBusy(false);
          }
        }}
      />
      <Modal
        open={!!reject}
        onClose={() => setReject(null)}
        title="Reject redline"
        footer={
          <>
            <Button onClick={() => setReject(null)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={!reason.trim()}
              onClick={async () => {
                try {
                  await submit({ type: 'redline_rejected', redlineId: reject!.id, reason: reason.trim() });
                  setReject(null);
                } catch (e) {
                  setError(e);
                }
              }}
            >
              Reject
            </Button>
          </>
        }
      >
        <Field label="Reason">
          <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Modal>
    </Card>
  );
}

function RedlineDialog({ kind, st, onClose, submit }: { kind: 'modify' | 'add' | 'delete'; st: StepState; onClose: () => void; submit: any }) {
  const base: Step =
    kind === 'add'
      ? { key: newKey('s'), title: '', body: '', callouts: [], inputs: [], signoffs: [{ key: 'op', role: 'operator' }], holdPoint: false, hazardous: false }
      : JSON.parse(JSON.stringify(st.step));
  const [step, setStep] = useState<Step>(base);
  const [lineType, setLineType] = useState<'redline' | 'blueline'>('redline');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const setInput = (i: number, patch: any) => setStep({ ...step, inputs: step.inputs.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={kind === 'modify' ? `Propose a change to step ${st.number}` : kind === 'add' ? `Propose a new step after ${st.number}` : `Propose deleting step ${st.number}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            busy={busy}
            disabled={!reason.trim() || (kind !== 'delete' && !step.title.trim())}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await submit({ type: 'redline_proposed', redlineId: newId(), kind, lineType, targetStepKey: st.key, reason: reason.trim(), ...(kind !== 'delete' ? { newStep: step } : {}) });
                onClose();
              } catch (e) {
                setErr(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            Propose {lineType}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={cx('cursor-pointer rounded-lg border p-3 text-sm', lineType === 'redline' ? 'border-red-400 bg-red-50' : 'border-slate-200')}>
          <input type="radio" className="mr-2" checked={lineType === 'redline'} onChange={() => setLineType('redline')} />
          <b>Redline</b> — a permanent correction. It will be carried into the next revision of the procedure.
        </label>
        <label className={cx('cursor-pointer rounded-lg border p-3 text-sm', lineType === 'blueline' ? 'border-sky-400 bg-sky-50' : 'border-slate-200')}>
          <input type="radio" className="mr-2" checked={lineType === 'blueline'} onChange={() => setLineType('blueline')} />
          <b>Blueline</b> — applies to this run only (e.g. a lab-specific workaround).
        </label>
      </div>
      {kind !== 'delete' && (
        <>
          <Field label="Step title">
            <Input value={step.title} onChange={(e) => setStep({ ...step, title: e.target.value })} />
          </Field>
          <Field label="Instructions (Markdown)">
            <Textarea rows={5} value={step.body} onChange={(e) => setStep({ ...step, body: e.target.value })} />
          </Field>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Measurements / inputs</span>
              <Button size="sm" onClick={() => setStep({ ...step, inputs: [...step.inputs, { key: newKey('i'), label: 'New value', type: 'number', required: true }] })}>
                + Add input
              </Button>
            </div>
            <div className="space-y-2">
              {step.inputs.map((f, i) => (
                <div key={f.key} className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-6">
                  <Input className="col-span-2" value={f.label} onChange={(e) => setInput(i, { label: e.target.value })} placeholder="Label" />
                  <Select value={f.type} onChange={(e) => setInput(i, { type: e.target.value, ...(e.target.value === 'select' && !f.options?.length ? { options: ['Yes', 'No'] } : {}) })}>
                    {/* a calculated field can only be written in the procedure editor */}
                    {['number', 'text', 'checkbox', 'select', 'photo', ...(f.type === 'calc' || f.type === 'timer' ? [f.type] : [])].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </Select>
                  {f.type === 'number' || f.type === 'calc' || f.type === 'timer' ? (
                    <>
                      <Input placeholder="min" defaultValue={f.min ?? ''} onChange={(e) => setInput(i, { min: num(e.target.value) })} />
                      <Input placeholder="max" defaultValue={f.max ?? ''} onChange={(e) => setInput(i, { max: num(e.target.value) })} />
                      <Input placeholder="unit" value={f.unit ?? ''} onChange={(e) => setInput(i, { unit: e.target.value || undefined })} />
                    </>
                  ) : (
                    <div className="col-span-2 sm:col-span-3" />
                  )}
                  <button className="col-span-2 text-left text-xs text-red-600 hover:underline sm:col-span-6" onClick={() => setStep({ ...step, inputs: step.inputs.filter((_, j) => j !== i) })}>
                    Remove input
                  </button>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      <Field label="Reason for the change">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What's wrong with the current step and why this fixes it" />
      </Field>
      <p className="text-xs text-slate-500">The step is blocked until a Test Conductor and QA (two different people) approve.</p>
      <ErrorText error={err} />
    </Modal>
  );
}

function AnomalyDialog({ runId, st, onClose, onCreated }: { runId: string; st: StepState | null; onClose: () => void; onCreated: (a: any) => void }) {
  const [title, setTitle] = useState(st ? `Step ${st.number}: ` : '');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('major');
  const [files, setFiles] = useState<File[]>([]);
  const [opened, setOpened] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title={st ? `Open anomaly from step ${st.number}` : 'Open anomaly'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            busy={busy}
            disabled={title.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              try {
                // If a photo fails to upload, the second try only sends what is left.
                const a = opened ?? (await api.post<any>('/api/anomalies', { title, description, severity, runId, stepKey: st?.key ?? null, stepNumber: st?.number ?? null }));
                setOpened(a);
                for (const f of files) {
                  await addAnomalyFile(a.id, f);
                  setFiles((l) => l.filter((x) => x !== f));
                }
                onCreated(a);
              } catch (e) {
                setErr(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            Open anomaly
          </Button>
        </>
      }
    >
      <Field label="Title">
        <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Description">
        <Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="Photos or files (optional)">
        <input type="file" multiple aria-label="Photos or files" className="text-sm" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
      </Field>
      <Field label="Severity" hint="Critical puts the unit on hold automatically.">
        <Select value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="minor">Minor</option>
          <option value="major">Major</option>
          <option value="critical">Critical</option>
        </Select>
      </Field>
      <ErrorText error={err} />
    </Modal>
  );
}

function CloseDialog({ kind, onClose, submit, result }: { kind: 'complete' | 'abort' | null; onClose: () => void; submit: any; result: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    setText('');
    setErr(null);
  }, [kind]);
  return (
    <SignatureDialog
      open={!!kind}
      onClose={onClose}
      title={kind === 'complete' ? 'Complete the run' : 'Abort the run'}
      meaning={
        kind === 'complete'
          ? 'Your signature closes the run. The record becomes permanent and the result is calculated from the steps (any failed step = FAIL).'
          : 'Aborting ends the run permanently. Everything recorded so far is kept.'
      }
      allowSignAs={false}
      busy={busy}
      error={err}
      onSign={async (auth) => {
        setBusy(true);
        setErr(null);
        try {
          if (kind === 'complete') await submit({ type: 'run_completed', comment: text.trim() || undefined }, auth);
          else await submit({ type: 'run_aborted', reason: text.trim() }, auth);
          onClose();
        } catch (e) {
          setErr(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label={kind === 'complete' ? 'Closing comment (optional)' : 'Reason for aborting'}>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {kind === 'complete' && result === 'review' && <p className="text-sm text-amber-700">This run has failed steps or deviations — check the summary before closing.</p>}
    </SignatureDialog>
  );
}

function PauseDialog({ open, onClose, submit }: { open: boolean; onClose: () => void; submit: any }) {
  const [reason, setReason] = useState('');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pause the run"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="warning"
            disabled={!reason.trim()}
            onClick={async () => {
              await submit({ type: 'run_paused', reason: reason.trim() });
              setReason('');
              onClose();
            }}
          >
            Pause
          </Button>
        </>
      }
    >
      <Field label="Reason" hint="Steps can't be worked while paused; comments are still allowed.">
        <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. End of shift, investigating anomaly" />
      </Field>
    </Modal>
  );
}

function RunComments({ state, submit, closed, setError }: { state: any; submit: any; closed: boolean; setError: (e: unknown) => void }) {
  const [text, setText] = useState('');
  return (
    <Card title="Run log & comments">
      <div className="max-h-72 space-y-2 overflow-y-auto">
        {state.comments.length === 0 && <p className="text-sm text-slate-500">No run-level comments yet.</p>}
        {state.comments.map((c: any) => (
          <div key={c.seq} className="text-sm">
            <div className="text-slate-800">{c.text}</div>
            <div className="text-xs text-slate-400">
              {c.name} · {fmtTime(c.at)}
            </div>
          </div>
        ))}
      </div>
      {!closed && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim()) return;
            try {
              await submit({ type: 'comment_added', text: text.trim() });
              setText('');
            } catch (err) {
              setError(err);
            }
          }}
        >
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note for the team…" />
          <Button type="submit">Post</Button>
        </form>
      )}
    </Card>
  );
}
