import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, newId, openBlob } from '../api.ts';
import { hasRole, useSession, useUser } from '../session.tsx';
import { checkAction, type RedlineState, type StepState } from '../../shared/run.ts';
import { describeLimits } from '../../shared/limits.ts';
import { newKey, type Step } from '../../shared/schema.ts';
import { Avatar, Badge, Button, Card, cx, ErrorText, Field, fmtTime, Input, Loading, Modal, ProgressBar, Select, SignatureDialog, StatusBadge, Textarea, runCode } from '../ui.tsx';
import { StepCard } from './run/StepCard.tsx';
import { useRun } from './run/useRun.ts';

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

  // first open step = "current"
  const current = useMemo(() => state?.steps.find((s) => !s.deleted && (s.status === 'pending' || s.status === 'in_progress'))?.key ?? null, [state]);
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
    document.getElementById(`step-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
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
            {R.queue.length > 0 && <Badge color="amber">{R.queue.length} queued</Badge>}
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
        <div className={cx('rounded-xl border px-4 py-3 text-sm', state.result === 'pass' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900')}>
          <b>{state.status === 'completed' ? `Completed — ${state.result?.toUpperCase()}` : 'Aborted'}</b> by {state.ended.name} on {fmtTime(state.ended.at)}.{' '}
          {state.ended.comment || state.ended.reason}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_300px]">
        {/* navigator */}
        <aside className="lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
          <Card padded={false}>
            <div className="border-b border-slate-100 px-3 py-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {c.complete + c.skipped}/{c.total} steps
                </span>
                {c.failed > 0 && <span className="text-red-600">{c.failed} failed</span>}
              </div>
              <ProgressBar className="mt-1.5" done={c.complete + c.skipped} failed={c.failed} total={c.total} />
            </div>
            <nav className="max-h-[50vh] overflow-y-auto py-1 lg:max-h-none">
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
            </dl>
            {state.started?.equipment?.length ? (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Equipment</div>
                <ul className="space-y-1 text-xs text-slate-600">
                  {state.started.equipment.map((e, i) => (
                    <li key={i}>
                      {e.name} <span className="font-mono text-slate-400">{e.id}</span>
                      {e.calDue && <span className="text-slate-400"> · cal due {e.calDue}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <Button size="sm" onClick={() => setAnomalyFor('run')}>
                Open anomaly
              </Button>
              <Link to={`/anomalies?runId=${run.id}`} className="text-xs text-indigo-600 hover:underline">
                Anomalies from this run →
              </Link>
            </div>
          </Card>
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
            setToast(`${a.code} opened.`);
          }}
        />
      )}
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
              {r.newStep && (
                <div className="rounded border border-slate-200 bg-slate-50 p-2 text-xs text-slate-700">
                  <div className="font-semibold">{r.newStep.title}</div>
                  <div className="line-clamp-3 whitespace-pre-line">{r.newStep.body}</div>
                  {r.newStep.inputs.map((i) => (
                    <div key={i.key} className="text-slate-500">
                      • {i.label} {describeLimits(i)}
                    </div>
                  ))}
                </div>
              )}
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
                    {['number', 'text', 'checkbox', 'select', 'photo'].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </Select>
                  {f.type === 'number' ? (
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
                const a = await api.post('/api/anomalies', { title, description, severity, runId, stepKey: st?.key ?? null, stepNumber: st?.number ?? null });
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
