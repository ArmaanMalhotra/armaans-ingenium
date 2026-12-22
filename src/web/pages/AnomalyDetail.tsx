import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { hasRole, useUser } from '../session.tsx';
import { Badge, Button, Card, ErrorText, Field, Loading, PageHeader, Select, StatusBadge, Textarea, cx, fmtTime, runCode } from '../ui.tsx';
import { DISPOSITION_LABELS } from './Anomalies.tsx';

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
  const nav = useNavigate();
  const data = useQuery({ queryKey: ['anomaly', id], queryFn: () => api.get<any>(`/api/anomalies/${id}`) });
  const [form, setForm] = useState({ description: '', rootCause: '', correctiveAction: '', disposition: '' });
  const [comment, setComment] = useState('');
  const a = data.data?.anomaly;

  useEffect(() => {
    if (a) setForm({ description: a.description ?? '', rootCause: a.rootCause ?? '', correctiveAction: a.correctiveAction ?? '', disposition: a.disposition ?? '' });
  }, [a?.id, a?.updatedAt]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['anomaly', id] });
    qc.invalidateQueries({ queryKey: ['anomalies'] });
    qc.invalidateQueries({ queryKey: ['unit'] });
    qc.invalidateQueries({ queryKey: ['units'] });
  };
  const update = useMutation({ mutationFn: (body: any) => api.patch(`/api/anomalies/${id}`, body), onSuccess: refresh });
  const retest = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/api/anomalies/${id}/retest`, {}),
    onSuccess: (r) => {
      refresh();
      nav(`/runs/${r.id}`);
    },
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

  const saveFields = () => {
    const body: any = { description: form.description, rootCause: form.rootCause, correctiveAction: form.correctiveAction };
    if (canDisposition && (form.disposition || null) !== (a.disposition ?? null)) body.disposition = form.disposition || null;
    update.mutate(body);
  };
  const move = (to: string) => {
    const body: any = { status: to };
    if (dirty) {
      body.description = form.description;
      body.rootCause = form.rootCause;
      body.correctiveAction = form.correctiveAction;
      if (canDisposition && (form.disposition || null) !== (a.disposition ?? null)) body.disposition = form.disposition || null;
    }
    update.mutate(body);
  };

  const disposition = form.disposition || a.disposition;
  const needsRetest = disposition && NEEDS_RETEST.includes(disposition);
  const retestPassed = a.retestRunStatus === 'completed' && a.retestRunResult === 'pass';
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
                <div className="flex justify-end">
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
                  </div>
                  <p className="text-xs text-slate-500">{retestPassed ? 'Retest passed — QA can close this anomaly.' : 'The anomaly can be closed once this run completes with PASS.'}</p>
                </div>
              ) : (
                <p className="text-sm text-slate-600">This disposition requires a passing retest before closure.</p>
              )}
              {!closed && hasRole(user, 'conductor') && (!a.retestRunId || (a.retestRunStatus === 'completed' && a.retestRunResult !== 'pass') || a.retestRunStatus === 'aborted') && (
                <Button className="mt-3 w-full" variant="primary" busy={retest.isPending} onClick={() => retest.mutate()} disabled={!a.runId}>
                  Start retest run
                </Button>
              )}
              {!a.runId && !a.retestRunId && <p className="mt-2 text-xs text-slate-500">Not linked to a run: start the retest from the procedure page with this unit selected.</p>}
              <ErrorText error={retest.error} />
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
  if (d.rootCause) extras.push(<span key="r">root cause recorded</span>);
  if (d.correctiveAction) extras.push(<span key="c">corrective action recorded</span>);
  if (d.description === true) extras.push(<span key="de">description edited</span>);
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
