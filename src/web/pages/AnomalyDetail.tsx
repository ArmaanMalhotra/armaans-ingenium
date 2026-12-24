import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, openBlob } from '../api.ts';
import { addAnomalyFile } from '../files.ts';
import { projectRun } from '../../shared/run.ts';
import { hasRole, useUser } from '../session.tsx';
import { AttachmentImage, Badge, Button, Card, ErrorText, Field, Loading, PageHeader, Select, StatusBadge, Textarea, cx, fmtTime, runCode } from '../ui.tsx';
import { DISPOSITION_LABELS } from './Anomalies.tsx';
import { StartRunDialog } from './ProcedureDetail.tsx';

const STAGES = ['open', 'investigating', 'dispositioned', 'closed'] as const;
const STAGE_LABELS: Record<string, string> = { open: 'Open', investigating: 'Investigating', dispositioned: 'Dispositioned', closed: 'Closed' };
const NEXT_STATUS: Record<string, string[]> = {
  open: ['investigating', 'dispositioned'],
  investigating: ['open', 'dispositioned'],
  dispositioned: ['investigating', 'closed'],
  closed: [],
};
const NEEDS_RETEST = ['retest', 'rework', 'repair'];

export function AnomalyDetail() {
  const { id } = useParams();
  const user = useUser();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['anomaly', id], queryFn: () => api.get<any>(`/api/anomalies/${id}`) });
  const [form, setForm] = useState({ description: '', rootCause: '', correctiveAction: '', disposition: '' });
  const [comment, setComment] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [retestIn, setRetestIn] = useState<{ procedureId: string; versions: any[]; phase?: any; equipment?: any[] } | null>(null);
  const addFiles = useMutation({
    mutationFn: async (files: File[]) => {
      for (const f of files) await addAnomalyFile(id!, f);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['anomaly', id] }),
  });
  const a = data.data?.anomaly;

  // When the anomaly changes on the server, take the new text for boxes this person has not touched and keep what they typed.
  const seen = useRef(form);
  useEffect(() => {
    if (!a) return;
    const now = { description: a.description ?? '', rootCause: a.rootCause ?? '', correctiveAction: a.correctiveAction ?? '', disposition: a.disposition ?? '' };
    const before = seen.current;
    seen.current = now;
    setForm((f) => Object.fromEntries(Object.entries(now).map(([k, v]) => [k, (f as any)[k] === (before as any)[k] ? v : (f as any)[k]])) as typeof f);
  }, [a?.id, a?.updatedAt]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['anomaly', id] });
    qc.invalidateQueries({ queryKey: ['anomalies'] });
    qc.invalidateQueries({ queryKey: ['unit'] });
    qc.invalidateQueries({ queryKey: ['units'] });
  };
  const update = useMutation({ mutationFn: (body: any) => api.patch(`/api/anomalies/${id}`, body), onSuccess: refresh });
  const [pick, setPick] = useState('');
  const procedures = useQuery({ queryKey: ['procedures'], queryFn: () => api.get<any[]>('/api/procedures'), enabled: !!a && !a.runId && a.status !== 'closed' });
  const retest = useMutation({
    // Open the same dialog as any other run, so the retest records its instruments and phase too.
    mutationFn: async () => {
      if (!data.data!.anomaly.runId) return { procedureId: pick, versions: (await api.get<any>(`/api/procedures/${pick}`)).versions as any[] };
      const run = await api.get<any>(`/api/runs/${data.data!.anomaly.runId}`);
      const p = await api.get<any>(`/api/procedures/${run.run.procedureId}`);
      const s = projectRun(run.content, run.events);
      return { procedureId: run.run.procedureId as string, versions: p.versions as any[], phase: s.started?.phase, equipment: s.equipment };
    },
    onSuccess: setRetestIn,
  });

  if (data.isLoading) return <Loading />;
  if (data.error) return <ErrorText error={data.error} />;
  const events: any[] = data.data.events;
  const closed = a.status === 'closed';
  const canWork = hasRole(user, 'admin', 'author', 'conductor', 'qa', 'operator', 'approver') && !closed;
  const canDisposition = hasRole(user, 'qa', 'conductor', 'admin') && !closed;
  const isQa = hasRole(user, 'qa', 'admin');
  const dirty =
    form.description !== (a.description ?? '') ||
    form.rootCause !== (a.rootCause ?? '') ||
    form.correctiveAction !== (a.correctiveAction ?? '') ||
    (form.disposition || null) !== (a.disposition ?? null);

  // Send only what this person changed, so an old page cannot put old text back.
  const changedText = () => Object.fromEntries((['description', 'rootCause', 'correctiveAction'] as const).filter((k) => form[k] !== (a[k] ?? '')).map((k) => [k, form[k]]));
  const saveFields = () => {
    const body: any = changedText();
    if (canDisposition && (form.disposition || null) !== (a.disposition ?? null)) body.disposition = form.disposition || null;
    update.mutate(body);
  };
  const move = (to: string) => {
    const body: any = { status: to };
    if (dirty) {
      Object.assign(body, changedText());
      if (canDisposition && (form.disposition || null) !== (a.disposition ?? null)) body.disposition = form.disposition || null;
    }
    update.mutate(body);
  };

  const disposition = form.disposition || a.disposition;
  const needsRetest = disposition && NEEDS_RETEST.includes(disposition);
  const retestPassed = a.retestRunStatus === 'completed' && a.retestRunResult === 'pass' && !a.retestRunDryRun;
  const stageIdx = STAGES.indexOf(a.status);

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Anomalies', to: '/anomalies' }, { label: a.code }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-slate-500">{a.code}</span>
            <span>{a.title}</span>
          </span>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={a.severity} />
            <StatusBadge status={a.status} />
            <span>
              Opened by {a.openedBy} · {fmtTime(a.openedAt)}
            </span>
            {a.closedAt && (
              <span>
                · Closed by {a.closedBy} · {fmtTime(a.closedAt)}
              </span>
            )}
          </span>
        }
      />

      {/* workflow stepper */}
      <ol className="mb-5 flex items-center gap-0 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        {STAGES.map((s, i) => (
          <li key={s} className="flex flex-1 items-center">
            <div className="flex items-center gap-2">
              <span
                className={cx(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  i < stageIdx ? 'bg-emerald-500 text-white' : i === stageIdx ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-400',
                )}
              >
                {i < stageIdx ? '✓' : i + 1}
              </span>
              <span className={cx('whitespace-nowrap text-sm', i === stageIdx ? 'font-semibold text-slate-900' : 'text-slate-500')}>{STAGE_LABELS[s]}</span>
            </div>
            {i < STAGES.length - 1 && <div className={cx('mx-3 h-px min-w-6 flex-1', i < stageIdx ? 'bg-emerald-400' : 'bg-slate-200')} />}
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card
            title="Investigation"
            actions={
              canWork && (
                <Button size="sm" variant="primary" disabled={!dirty} busy={update.isPending && !update.variables?.status} onClick={saveFields}>
                  Save
                </Button>
              )
            }
          >
            <div className="space-y-4">
              <Field label="Description">
                <Textarea rows={4} value={form.description} disabled={!canWork} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
              <Field label="Root cause" hint={a.status === 'dispositioned' ? 'Required before QA can close.' : undefined}>
                <Textarea rows={3} value={form.rootCause} disabled={!canWork} onChange={(e) => setForm({ ...form, rootCause: e.target.value })} />
              </Field>
              <Field label="Corrective action">
                <Textarea rows={3} value={form.correctiveAction} disabled={!canWork} onChange={(e) => setForm({ ...form, correctiveAction: e.target.value })} />
              </Field>
              <Field label="Disposition" hint={canDisposition || closed ? undefined : 'Only QA or a Test Conductor can set the disposition.'}>
                <Select value={form.disposition} disabled={!canDisposition} onChange={(e) => setForm({ ...form, disposition: e.target.value })}>
                  <option value="">— not yet dispositioned —</option>
                  {Object.entries(DISPOSITION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>

          <Card title="Activity">
            <ol className="relative space-y-4 border-l border-slate-200 pl-4">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className={cx('absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white', e.type === 'comment' ? 'bg-slate-400' : e.type === 'opened' ? 'bg-red-500' : 'bg-indigo-500')} />
                  <div className="text-sm text-slate-800">{describeEvent(e)}</div>
                  <div className="text-xs text-slate-500">
                    {e.actorName} · {fmtTime(e.at)}
                  </div>
                </li>
              ))}
            </ol>
            {!closed && user.roles.some((r) => r !== 'viewer') && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <Textarea rows={2} placeholder="Add a comment…" value={comment} onChange={(e) => setComment(e.target.value)} />
                <ErrorText error={addFiles.error} />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <input ref={fileRef} type="file" multiple aria-label="Add photos or files" className="hidden" onChange={(e) => (e.target.files?.length && addFiles.mutate(Array.from(e.target.files)), (e.target.value = ''))} />
                  <Button size="sm" busy={addFiles.isPending} onClick={() => fileRef.current?.click()}>
                    📎 Add photos or files
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!comment.trim()}
                    busy={update.isPending && !!update.variables?.comment}
                    onClick={() => update.mutate({ comment }, { onSuccess: () => setComment('') })}
                  >
                    Comment
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {!closed && canWork && (
            <Card title="Next step">
              <div className="space-y-2">
                {NEXT_STATUS[a.status].map((to) => {
                  const isClose = to === 'closed';
                  const blockedReason = isClose
                    ? !isQa
                      ? 'Only QA can close an anomaly.'
                      : !form.rootCause.trim()
                        ? 'Record the root cause first.'
                        : needsRetest && !retestPassed
                          ? `Disposition "${DISPOSITION_LABELS[disposition]}" needs a passing retest run first.`
                          : null
                    : to === 'dispositioned' && !disposition
                      ? 'Choose a disposition first.'
                      : null;
                  return (
                    <div key={to}>
                      <Button
                        className="w-full"
                        variant={isClose ? 'success' : to === 'open' || (to === 'investigating' && a.status === 'dispositioned') ? 'secondary' : 'primary'}
                        disabled={!!blockedReason}
                        busy={update.isPending && update.variables?.status === to}
                        onClick={() => move(to)}
                      >
                        {isClose ? 'Close anomaly' : to === 'open' ? 'Reopen' : a.status === 'dispositioned' && to === 'investigating' ? 'Back to investigating' : `Move to ${STAGE_LABELS[to].toLowerCase()}`}
                      </Button>
                      {blockedReason && <p className="mt-1 text-xs text-slate-500">{blockedReason}</p>}
                    </div>
                  );
                })}
              </div>
              <ErrorText error={update.error} />
            </Card>
          )}

          {(needsRetest || a.retestRunId) && (
            <Card title="Retest">
              {a.retestRunId ? (
                <div className="space-y-2 text-sm">
                  <div className="flex items-center gap-2">
                    <Link to={`/runs/${a.retestRunId}`} className="font-mono font-semibold text-indigo-600 hover:underline">
                      {runCode(a.retestRunNo)}
                    </Link>
                    <StatusBadge status={a.retestRunStatus} />
                    {a.retestRunResult && <StatusBadge status={a.retestRunResult} />}
                    {a.retestRunDryRun && <Badge color="purple">Dry run</Badge>}
                  </div>
                  <p className="text-xs text-slate-500">{retestPassed ? 'Retest passed — QA can close this anomaly.' : a.retestRunDryRun ? 'A dry run is practice. Closing needs a passing run for record.' : 'The anomaly can be closed once this run completes with PASS.'}</p>
                </div>
              ) : (
                <p className="text-sm text-slate-600">This disposition requires a passing retest before closure.</p>
              )}
              {!closed && hasRole(user, 'conductor') && (!a.retestRunId || a.retestRunDryRun || (a.retestRunStatus === 'completed' && a.retestRunResult !== 'pass') || a.retestRunStatus === 'aborted') && (
                <div className="mt-3 space-y-2">
                  {!a.runId && (
                    <Field label="Procedure for the retest" hint="This anomaly was not found in a run, so choose what to run.">
                      <Select value={pick} onChange={(e) => setPick(e.target.value)}>
                        <option value="">Choose…</option>
                        {(procedures.data ?? []).filter((p) => p.released).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.number} {p.title}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <Button className="w-full" variant="primary" busy={retest.isPending} onClick={() => retest.mutate()} disabled={!a.runId && !pick}>
                    Start retest run
                  </Button>
                </div>
              )}
              <ErrorText error={retest.error} />
              {retestIn && (
                <StartRunDialog open onClose={() => (setRetestIn(null), refresh())} procedureId={retestIn.procedureId} versions={retestIn.versions} retestOf={{ id: a.id, code: a.code, title: a.title, unitId: a.unitId, unitSerial: a.unitSerial, phase: retestIn.phase, equipment: retestIn.equipment }} />
              )}
            </Card>
          )}

          <Card title="Links">
            <dl className="space-y-3 text-sm">
              <LinkRow label="Unit">
                {a.unitId ? (
                  <Link to={`/units/${a.unitId}`} className="font-mono text-indigo-600 hover:underline">
                    {a.unitSerial}
                  </Link>
                ) : (
                  '—'
                )}
              </LinkRow>
              <LinkRow label="Found in">
                {a.runId ? (
                  <Link to={`/runs/${a.runId}`} className="text-indigo-600 hover:underline">
                    {runCode(a.runNo)}
                    {a.stepNumber && ` · step ${a.stepNumber}`}
                  </Link>
                ) : (
                  '—'
                )}
              </LinkRow>
              <LinkRow label="Disposition">{a.disposition ? <Badge color="blue">{DISPOSITION_LABELS[a.disposition]}</Badge> : '—'}</LinkRow>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}

function LinkRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function describeEvent(e: any): ReactNode {
  const d = e.details ?? {};
  const extras: ReactNode[] = [];
  if (d.disposition) extras.push(<span key="d">disposition <b>{DISPOSITION_LABELS[d.disposition] ?? d.disposition}</b></span>);
  if (d.severity && typeof d.severity === 'object') extras.push(<span key="s">severity {d.severity.from} → <b>{d.severity.to}</b></span>);
  const text = (k: string, name: string, first: string) => {
    if (!d[k] || e.type === 'opened') return;
    const from = typeof d[k] === 'object' ? d[k].from : '';
    extras.push(from ? <details key={k} className="inline-block align-top"><summary className="cursor-pointer">{name} changed</summary><span className="block whitespace-pre-wrap text-xs">Before: {from}</span></details> : <span key={k}>{name} {first}</span>);
  };
  text('rootCause', 'root cause', 'recorded');
  text('correctiveAction', 'corrective action', 'recorded');
  text('description', 'description', 'edited');
  if (d.title && e.type !== 'opened') extras.push(<span key="t">title changed</span>);
  const tail = extras.length ? (
    <span className="text-slate-500">
      {' '}
      ({extras.map((x, i) => (
        <span key={i}>
          {i > 0 && ', '}
          {x}
        </span>
      ))}
      )
    </span>
  ) : null;
  switch (e.type) {
    case 'opened':
      return <>Opened as <b>{d.severity}</b></>;
    case 'status_changed':
      return (
        <>
          Status <b>{STAGE_LABELS[d.from] ?? d.from}</b> → <b>{STAGE_LABELS[d.to] ?? d.to}</b>
          {tail}
        </>
      );
    case 'updated':
      return <>Updated{tail}</>;
    case 'comment':
      return <span className="whitespace-pre-wrap">💬 {d.text}</span>;
    case 'attachment':
      return (
        <button className="text-left text-indigo-600 hover:underline" onClick={() => openBlob(`/api/attachments/${d.attachmentId}`, d.mime?.startsWith('image/') ? undefined : d.filename).catch(() => {})}>
          {d.mime?.startsWith('image/') ? <AttachmentImage id={d.attachmentId} alt={d.filename} className="max-h-48 rounded-md ring-1 ring-slate-200" /> : `📄 ${d.filename}`}
        </button>
      );
    case 'retest_started':
      return (
        <>
          Retest{' '}
          <Link to={`/runs/${d.runId}`} className="font-mono text-indigo-600 hover:underline">
            {runCode(d.runNo)}
          </Link>{' '}
          started
        </>
      );
    default:
      return e.type.replace(/_/g, ' ');
  }
}
