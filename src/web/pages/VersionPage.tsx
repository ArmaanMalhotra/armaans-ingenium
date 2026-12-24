// A procedure version: read-only view, the draft editor (with lock + autosave),
// carried redlines, submit/withdraw, review & approval, and diffs.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ProcedureContent, stepNumbers } from '../../shared/schema.ts';
import type { ContentDiff } from '../../shared/procedure.ts';
import { api, ApiError } from '../api.ts';
import { hasRole, useUser } from '../session.tsx';
import { Badge, Button, Card, ErrorText, Field, Loading, Modal, PageHeader, StatusBadge, Textarea, cx, fmtAgo, fmtTime } from '../ui.tsx';
import type { Approval, VersionSummary } from './ProcedureDetail.tsx';
import { ContentView } from './procedure/ContentView.tsx';
import { ContentEditor } from './procedure/Editor.tsx';
import { DiffPanel, RedlinesPanel, ReviewPanel, type CarriedRedline } from './procedure/Panels.tsx';

interface VersionData {
  procedure: { id: string; number: string; title: string; description: string };
  version: VersionSummary & { content: ProcedureContent };
  approvals: Approval[];
  requiredApprovalRoles: readonly string[];
  baseline: { id: string; versionNo: number } | null;
  diff: ContentDiff | null;
  carriedRedlines: CarriedRedline[];
  requirementIds: string[];
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'invalid';

export function VersionPage() {
  const { id = '' } = useParams();
  const user = useUser();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['version', id], queryFn: () => api.get<VersionData>(`/api/versions/${id}`) });
  const procId = q.data?.procedure.id;
  const proc = useQuery({
    queryKey: ['procedure', procId],
    queryFn: () => api.get<{ versions: VersionSummary[] }>(`/api/procedures/${procId}`),
    enabled: !!procId,
  });

  const v = q.data?.version;
  const isAuthor = hasRole(user, 'author');
  const isDraft = v?.status === 'draft';
  const wantsEdit = !!v && isDraft && isAuthor;

  // ---------------------------------------------------------------- lock
  const [lock, setLock] = useState<'none' | 'mine' | 'other'>('none');
  const [lockMsg, setLockMsg] = useState('');
  useEffect(() => {
    if (!wantsEdit) return;
    let alive = true;
    const grab = async () => {
      try {
        await api.post(`/api/versions/${id}/lock`);
        if (alive) {
          setLock('mine');
          setLockMsg('');
        }
      } catch (e) {
        if (alive) {
          setLock('other');
          setLockMsg(e instanceof Error ? e.message : String(e));
        }
      }
    };
    grab();
    const t = setInterval(grab, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
      api.del(`/api/versions/${id}/lock`).catch(() => {});
    };
  }, [wantsEdit, id]);
  const editing = wantsEdit && lock === 'mine';

  // ---------------------------------------------------------------- local content + autosave
  const [content, setContent] = useState<ProcedureContent | null>(null);
  const [save, setSave] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<string>('');
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const loadedFor = useRef<string>('');
  const outdated = useRef<string>(''); // what the query still held when we last saved; never load it again
  const base = useRef<string>(''); // the server content our edits are built on
  const latest = useRef<ProcedureContent | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<void> | null>(null);

  useEffect(() => {
    if (!v) return;
    // (Re)load content when the version changes or when the server content changed underneath us
    const tag = `${v.id}:${v.contentHash}:${v.status}`;
    if (loadedFor.current === tag || outdated.current === tag) return;
    if (save === 'dirty' || save === 'saving') return; // don't clobber local edits
    loadedFor.current = tag;
    base.current = v.contentHash;
    outdated.current = '';
    setContent(v.content);
    latest.current = v.content;
  }, [v, save]);

  const doSave = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const c = latest.current;
    if (!c) return;
    const parsed = ProcedureContent.safeParse(c);
    if (!parsed.success) {
      setSave('invalid');
      setSaveError(parsed.error.issues.map((i) => i.message).filter((m, i, a) => a.indexOf(m) === i).slice(0, 5).join(' · '));
      return;
    }
    setSave('saving');
    const p = (async () => {
      try {
        const r = await api.put<{ contentHash: string }>(`/api/versions/${id}/content`, { content: parsed.data, baseHash: base.current });
        const held = qc.getQueryData<any>(['version', id])?.version;
        if (held && held.contentHash !== r.contentHash) outdated.current = `${held.id}:${held.contentHash}:${held.status}`;
        loadedFor.current = `${id}:${r.contentHash}:draft`;
        base.current = r.contentHash;
        // keep the cached copy in step, or the page would go back to the text it first loaded
        qc.setQueryData<any>(['version', id], (d: any) => d && { ...d, version: { ...d.version, content: parsed.data, contentHash: r.contentHash } });
        // if more edits arrived while saving, stay dirty
        setSave(latest.current === c ? 'saved' : 'dirty');
        setSaveError('');
        setLastSaved(new Date());
        if (latest.current !== c) timer.current = setTimeout(() => void doSave(), 800);
      } catch (e) {
        setSave('error');
        setSaveError(e instanceof Error ? e.message : String(e));
        if (e instanceof ApiError && e.status === 409) setLock('other');
      }
    })();
    saving.current = p;
    await p;
    saving.current = null;
  }, [id, qc]);

  const update = useCallback(
    (fn: (c: ProcedureContent) => ProcedureContent) => {
      setContent((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        latest.current = next;
        return next;
      });
      setSave('dirty');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void doSave(), 1500);
    },
    [doSave],
  );

  /** Make sure everything typed so far is on the server. Returns false if it couldn't be saved. */
  const flush = useCallback(async () => {
    if (saving.current) await saving.current;
    if (timer.current || save === 'dirty' || save === 'invalid' || save === 'error') await doSave();
    const parsed = latest.current ? ProcedureContent.safeParse(latest.current) : null;
    return !!parsed?.success;
  }, [doSave, save]);

  // warn before leaving with unsaved edits
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (save === 'dirty' || save === 'saving' || save === 'invalid') {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [save]);

  // flush on unmount
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void doSave();
      }
    },
    [doSave],
  );

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['version', id] });
    if (procId) qc.invalidateQueries({ queryKey: ['procedure', procId] });
    qc.invalidateQueries({ queryKey: ['procedures'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  // ---------------------------------------------------------------- actions
  const [submitOpen, setSubmitOpen] = useState(false);
  const [summary, setSummary] = useState('');
  const submit = useMutation({
    mutationFn: async () => {
      if (!(await flush())) throw new Error('Fix the problems in the procedure before submitting.');
      await api.post(`/api/versions/${id}/submit`, { changeSummary: summary });
    },
    onSuccess: () => {
      setSubmitOpen(false);
      loadedFor.current = '';
      refresh();
    },
  });
  const withdraw = useMutation({
    mutationFn: () => api.post(`/api/versions/${id}/withdraw`),
    onSuccess: () => {
      loadedFor.current = '';
      refresh();
    },
  });
  const discard = useMutation({
    mutationFn: () => api.del(`/api/versions/${id}`),
    onSuccess: () => {
      if (timer.current) clearTimeout(timer.current);
      setSave('saved');
      refresh();
      nav(procId ? `/procedures/${procId}` : '/procedures');
    },
  });

  const decideRedline = async (redlineId: string, body: { decision: 'incorporated' | 'declined'; note?: string; apply?: boolean }) => {
    if (!(await flush())) throw new Error('Fix the problems in the procedure first, so your edits are saved.');
    await api.post(`/api/versions/${id}/redlines/${redlineId}`, body);
    loadedFor.current = ''; // pick up the server's (possibly changed) content
    setSave('saved');
    await qc.invalidateQueries({ queryKey: ['version', id] });
  };

  const [showHighlights, setShowHighlights] = useState(true);
  const highlights = useMemo(() => {
    const m = new Map<string, 'added' | 'modified'>();
    for (const c of q.data?.diff?.changes ?? []) {
      if (c.kind === 'added') m.set(c.key, 'added');
      if (c.kind === 'modified') m.set(c.key, 'modified');
    }
    return m;
  }, [q.data?.diff]);

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data || !v) return <ErrorText error={q.error ?? 'Not found'} />;
  const data = q.data;
  const openRedlines = data.carriedRedlines.filter((r) => !r.disposition).length;
  const shown = content ?? v.content;
  const stepCount = shown.sections.reduce((n, s) => n + s.steps.length, 0);

  return (
    <div className="space-y-4">
      <PageHeader
        crumbs={[
          { label: 'Procedures', to: '/procedures' },
          { label: data.procedure.number, to: `/procedures/${data.procedure.id}` },
          { label: `v${v.versionNo}` },
        ]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-indigo-700">{data.procedure.number}</span>
            <span>{data.procedure.title}</span>
            <Badge color="gray" className="text-sm">
              v{v.versionNo}
            </Badge>
            <StatusBadge status={v.status} className="text-sm" />
          </span>
        }
        actions={
          <>
            {isDraft && isAuthor && (
              <>
                <SaveIndicator state={save} lastSaved={lastSaved} editing={editing} />
                <Button variant="ghost" busy={discard.isPending} onClick={() => confirm(`Discard draft v${v.versionNo}? This cannot be undone.`) && discard.mutate()}>
                  Discard draft
                </Button>
                <Button
                  variant="primary"
                  disabled={!editing || openRedlines > 0}
                  title={openRedlines > 0 ? 'Decide all carried redlines first' : undefined}
                  onClick={() => {
                    setSummary(v.changeSummary ?? '');
                    submit.reset();
                    setSubmitOpen(true);
                  }}
                >
                  Submit for review
                </Button>
              </>
            )}
            {v.status === 'in_review' && (isAuthor || v.submittedBy === user.id) && (
              <Button busy={withdraw.isPending} onClick={() => withdraw.mutate()}>
                Withdraw to draft
              </Button>
            )}
          </>
        }
      />

      <StatusBar v={v} approvals={data.approvals} stepCount={stepCount} />
      <ErrorText error={discard.error || withdraw.error} />

      {wantsEdit && lock === 'other' && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          🔒 {lockMsg || 'Someone else is editing this draft.'} You can view it; editing unlocks when they finish (locks expire after 2 minutes of inactivity).
        </div>
      )}
      {(save === 'invalid' || save === 'error') && saveError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <b>{save === 'invalid' ? 'Not saved — fix these first: ' : 'Save failed: '}</b>
          {saveError}
        </div>
      )}
      {isDraft && openRedlines > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {openRedlines} redline{openRedlines > 1 ? 's' : ''} from earlier runs need{openRedlines > 1 ? '' : 's'} a decision before this version can be submitted for review.
        </div>
      )}

      {(isDraft || v.status === 'in_review') && <ContentNotes content={shown} known={data.requirementIds} />}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {editing && content ? (
            <ContentEditor content={content} update={update} />
          ) : (
            <Card
              title={isDraft ? 'Draft content' : 'Procedure'}
              actions={
                highlights.size > 0 && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-500">
                    <input type="checkbox" checked={showHighlights} onChange={(e) => setShowHighlights(e.target.checked)} />
                    Highlight changes
                  </label>
                )
              }
            >
              <ContentView content={shown} highlights={showHighlights ? highlights : undefined} />
            </Card>
          )}
        </div>
        <aside className="space-y-4">
          <RedlinesPanel redlines={data.carriedRedlines} canAct={editing} onDecide={decideRedline} />
          {(v.status !== 'draft' || data.approvals.length > 0) && (
            <ReviewPanel version={v} approvals={data.approvals} requiredRoles={data.requiredApprovalRoles} user={user} onDecided={refresh} />
          )}
          <DiffPanel versionId={v.id} diff={data.diff} baseline={data.baseline} versions={proc.data?.versions ?? []} />
          <Card title="Record">
            <dl className="space-y-1.5 text-xs">
              <Row k="Created">
                {v.createdByName}, {fmtTime(v.createdAt)}
              </Row>
              {v.submittedAt && (
                <Row k="Submitted">
                  {v.submittedByName}, {fmtTime(v.submittedAt)}
                </Row>
              )}
              {v.releasedAt && <Row k="Released">{fmtTime(v.releasedAt)}</Row>}
              {v.supersededAt && <Row k="Superseded">{fmtTime(v.supersededAt)}</Row>}
              <Row k="Content hash">
                <span className="break-all font-mono text-[10px] text-slate-500">{v.contentHash}</span>
              </Row>
            </dl>
            {v.status === 'released' && (
              <p className="mt-2 text-xs text-slate-500">Released content is locked by the database. To change it, start a new revision from the procedure page.</p>
            )}
            {v.status === 'released' && (
              <Link to={`/procedures/${data.procedure.id}`} className="mt-2 inline-block text-xs font-medium text-indigo-600 hover:underline">
                Go to procedure →
              </Link>
            )}
          </Card>
        </aside>
      </div>

      <Modal
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        title={`Submit v${v.versionNo} for review`}
        footer={
          <>
            <Button onClick={() => setSubmitOpen(false)}>Cancel</Button>
            <Button variant="primary" busy={submit.isPending} disabled={!summary.trim()} onClick={() => submit.mutate()}>
              Submit
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Once submitted, the draft is frozen. It needs approval from an <b>Approver</b> and from <b>QA</b> (two different people, not you) before it is released.
        </p>
        {data.diff && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            {data.diff.changes.length} step change{data.diff.changes.length === 1 ? '' : 's'} since v{data.baseline?.versionNo}
            {save !== 'saved' ? ' (plus your latest unsaved edits, which will be saved first)' : ''}.
          </div>
        )}
        <Field label="What changed and why?">
          <Textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="e.g. Raised PSU current limit to 0.6 A per RUN-0001 redline; added inrush check." autoFocus />
        </Field>
        <ErrorText error={submit.error} />
      </Modal>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-slate-400">{k}</dt>
      <dd className="min-w-0 text-slate-700">{children}</dd>
    </div>
  );
}

function SaveIndicator({ state, lastSaved, editing }: { state: SaveState; lastSaved: Date | null; editing: boolean }) {
  if (!editing) return null;
  const map: Record<SaveState, [string, string]> = {
    saved: ['text-emerald-700', lastSaved ? `Saved ${fmtAgo(lastSaved)}` : 'All changes saved'],
    dirty: ['text-slate-500', 'Unsaved changes…'],
    saving: ['text-slate-500', 'Saving…'],
    error: ['text-red-600', 'Save failed'],
    invalid: ['text-amber-700', 'Not saved — needs fixes'],
  };
  const [cls, label] = map[state];
  return <span className={cx('text-xs font-medium', cls)}>{state === 'saved' ? '✓ ' : ''}{label}</span>;
}

function StatusBar({ v, approvals, stepCount }: { v: VersionSummary; approvals: Approval[]; stepCount: number }) {
  const round = approvals.filter((a) => a.reviewRound === v.reviewRound && v.reviewRound > 0);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
      <span>
        <b className="text-slate-800">{stepCount}</b> steps
      </span>
      {v.reviewRound > 0 && (
        <span>
          Review round <b className="text-slate-800">{v.reviewRound}</b>
        </span>
      )}
      {v.lockedByName && v.status === 'draft' && <span className="text-amber-700">✎ Being edited by {v.lockedByName}</span>}
      {round.map((a) => (
        <Badge key={a.id} color={a.decision === 'approve' ? 'green' : 'red'}>
          {a.decision === 'approve' ? '✓' : '✕'} {a.userName} ({a.role === 'qa' ? 'QA' : 'Approver'})
        </Badge>
      ))}
      {v.changeSummary && (
        <span className="min-w-0 flex-1 truncate" title={v.changeSummary}>
          <span className="text-slate-400">Change summary:</span> {v.changeSummary}
        </span>
      )}
      <span className="ml-auto text-slate-400">Updated {fmtAgo(v.updatedAt)}</span>
    </div>
  );
}

/** Things that are allowed but usually a mistake. Shown to the author and to the reviewers. */
function ContentNotes({ content, known }: { content: ProcedureContent; known: string[] }) {
  const nums = stepNumbers(content);
  const steps = content.sections.flatMap((s) => s.steps);
  const ids = new Set(known.map((k) => k.toLowerCase()));
  const unknown = ids.size ? steps.flatMap((s) => (s.verifies ?? []).filter((r) => !ids.has(r.toLowerCase())).map((r) => `${r} (step ${nums.get(s.key)})`)) : [];
  const unnamed = steps.flatMap((s) => s.inputs.filter((f) => (f.type === 'number' || f.type === 'calc') && !f.metric).map((f) => `${f.label} (step ${nums.get(s.key)})`));
  const list = (l: string[]) => l.slice(0, 8).join(', ') + (l.length > 8 ? ` and ${l.length - 8} more` : '');
  if (!unknown.length && !unnamed.length) return null;
  return (
    <div className="space-y-2">
      {unknown.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <b>Not in the requirement list:</b> {list(unknown)}. Check the spelling, or this test will not count for any requirement.
        </div>
      )}
      {unnamed.length > 0 && (
        <details className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
          <summary className="cursor-pointer">
            {unnamed.length} measurement{unnamed.length === 1 ? ' has' : 's have'} no measurement name, so {unnamed.length === 1 ? 'it' : 'they'} will not be compared between runs.
          </summary>
          <p className="mt-1 text-xs">{list(unnamed)}. To follow a value through the test campaign, give the field a measurement name such as bus_voltage.</p>
        </details>
      )}
    </div>
  );
}
