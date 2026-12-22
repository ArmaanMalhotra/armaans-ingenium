// Side panels on the version page: changes (diff), carried redlines, review & approval.
import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ContentDiff, StepChange } from '../../../shared/procedure.ts';
import type { Step } from '../../../shared/schema.ts';
import { api } from '../../api.ts';
import { hasRole, type User } from '../../session.tsx';
import { Badge, Button, Card, ErrorText, Field, Modal, Select, SignatureDialog, Textarea, fmtTime, runCode } from '../../ui.tsx';
import type { Approval, VersionSummary } from '../ProcedureDetail.tsx';
import { StepView } from './ContentView.tsx';

// ------------------------------------------------------------------ diff
const KIND: Record<StepChange['kind'], { color: string; label: string }> = {
  added: { color: 'green', label: 'Added' },
  removed: { color: 'red', label: 'Removed' },
  modified: { color: 'amber', label: 'Changed' },
  moved: { color: 'blue', label: 'Moved' },
};

export function DiffList({ diff }: { diff: ContentDiff }) {
  const empty = !diff.changes.length && !diff.sectionsAdded.length && !diff.sectionsRemoved.length && !diff.sectionsRenamed.length;
  if (empty) return <p className="text-sm text-slate-500">No differences.</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {diff.sectionsAdded.map((s) => (
        <li key={'sa' + s} className="flex items-center gap-2">
          <Badge color="green">Section added</Badge> {s}
        </li>
      ))}
      {diff.sectionsRemoved.map((s) => (
        <li key={'sr' + s} className="flex items-center gap-2">
          <Badge color="red">Section removed</Badge> {s}
        </li>
      ))}
      {diff.sectionsRenamed.map((s) => (
        <li key={'sn' + s.from} className="flex items-center gap-2">
          <Badge color="blue">Section renamed</Badge> {s.from} → {s.to}
        </li>
      ))}
      {diff.changes.map((c) => (
        <li key={c.kind + c.key} className="flex flex-wrap items-baseline gap-2">
          <Badge color={KIND[c.kind].color}>{KIND[c.kind].label}</Badge>
          <span className="font-mono text-xs text-slate-500">
            {(c.kind === 'modified' || c.kind === 'moved') && c.oldNumber !== c.number ? `${c.oldNumber} → ${c.number}` : c.number}
          </span>
          <span className="text-slate-800">{c.title}</span>
          {c.kind === 'modified' && <span className="text-xs text-slate-500">({c.fields.join(', ')})</span>}
        </li>
      ))}
    </ul>
  );
}

export function DiffPanel({
  versionId,
  diff,
  baseline,
  versions,
}: {
  versionId: string;
  diff: ContentDiff | null;
  baseline: { id: string; versionNo: number } | null;
  versions: VersionSummary[];
}) {
  const [other, setOther] = useState('');
  const others = versions.filter((v) => v.id !== versionId);
  const cmp = useQuery({
    queryKey: ['compare', other, versionId],
    queryFn: () => api.get<{ from: { versionNo: number }; to: { versionNo: number }; diff: ContentDiff }>(`/api/versions/${other}/compare/${versionId}`),
    enabled: !!other,
  });
  return (
    <Card title={baseline ? `Changes since v${baseline.versionNo}` : 'Changes'}>
      {diff ? <DiffList diff={diff} /> : <p className="text-sm text-slate-500">First version — nothing to compare against.</p>}
      {others.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <Field label="Compare with another version">
            <Select value={other} onChange={(e) => setOther(e.target.value)} className="py-1.5">
              <option value="">— choose —</option>
              {others.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.versionNo} ({v.status.replace('_', ' ')})
                </option>
              ))}
            </Select>
          </Field>
          {other && (
            <div className="mt-3">
              {cmp.isLoading ? (
                <p className="text-sm text-slate-500">Comparing…</p>
              ) : cmp.error ? (
                <ErrorText error={cmp.error} />
              ) : cmp.data ? (
                <>
                  <p className="mb-2 text-xs font-medium text-slate-500">
                    v{cmp.data.from.versionNo} → v{cmp.data.to.versionNo}
                  </p>
                  <DiffList diff={cmp.data.diff} />
                </>
              ) : null}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ carried redlines
export interface CarriedRedline {
  redlineId: string;
  kind: 'modify' | 'add' | 'delete';
  targetStepKey: string;
  newStep?: Step;
  runId: string;
  runNo: number;
  runVersionNo: number;
  dryRun: boolean;
  reason: string;
  lineType: 'redline' | 'blueline';
  proposedByName: string;
  proposedAt: string;
  approvedBy: string[];
  targetNumber: string;
  targetTitle: string;
  applicable: boolean;
  notApplicableReason?: string;
  disposition: null | { decision: string; note: string; decidedByName: string; decidedAt: string; versionId: string };
}

const RL_KIND: Record<CarriedRedline['kind'], string> = { modify: 'Change step', add: 'Add step after', delete: 'Delete step' };

export function RedlinesPanel({
  redlines,
  canAct,
  onDecide,
}: {
  redlines: CarriedRedline[];
  canAct: boolean;
  onDecide: (redlineId: string, body: { decision: 'incorporated' | 'declined'; note?: string; apply?: boolean }) => Promise<unknown>;
}) {
  const [declining, setDeclining] = useState<CarriedRedline | null>(null);
  const [viewing, setViewing] = useState<CarriedRedline | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  if (!redlines.length) return null;
  const open = redlines.filter((r) => !r.disposition).length;

  const act = async (r: CarriedRedline, body: { decision: 'incorporated' | 'declined'; note?: string; apply?: boolean }) => {
    setBusy(r.redlineId);
    setError(null);
    try {
      await onDecide(r.redlineId, body);
      setDeclining(null);
      setNote('');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Redlines from runs
          {open > 0 ? <Badge color="red">{open} to decide</Badge> : <Badge color="green">All decided</Badge>}
        </span>
      }
      className="border-red-200"
    >
      <p className="mb-3 text-xs text-slate-500">
        Approved permanent redlines made during earlier runs are carried into the next revision. Each must be incorporated or declined (with a reason) before this
        version can go to review.
      </p>
      <ErrorText error={error} />
      <ul className="space-y-3">
        {redlines.map((r) => (
          <li key={r.redlineId} className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge color="red">{RL_KIND[r.kind]}</Badge>
              <span className="font-mono text-slate-600">{r.targetNumber}</span>
              <span className="font-medium text-slate-800">{r.targetTitle}</span>
            </div>
            <p className="mt-1.5 text-sm text-slate-700">{r.reason}</p>
            <p className="mt-1 text-xs text-slate-500">
              <Link to={`/runs/${r.runId}`} className="text-indigo-600 hover:underline">
                {runCode(r.runNo)}
              </Link>{' '}
              (v{r.runVersionNo}
              {r.dryRun ? ', dry run' : ''}) · proposed by {r.proposedByName} · approved by {r.approvedBy.join(', ')}
            </p>
            {r.newStep && (
              <button className="mt-1 text-xs text-indigo-600 hover:underline" onClick={() => setViewing(r)}>
                View proposed step
              </button>
            )}
            {r.disposition ? (
              <div className="mt-2 rounded-md bg-slate-50 px-2 py-1.5 text-xs text-slate-600">
                <Badge color={r.disposition.decision === 'incorporated' ? 'green' : 'gray'}>{r.disposition.decision === 'incorporated' ? 'Incorporated' : 'Declined'}</Badge>{' '}
                by {r.disposition.decidedByName} {fmtTime(r.disposition.decidedAt)}
                {r.disposition.note && <div className="mt-0.5 italic">“{r.disposition.note}”</div>}
              </div>
            ) : canAct ? (
              <div className="mt-2 space-y-1.5">
                {!r.applicable && <p className="text-xs text-amber-700">{r.notApplicableReason}</p>}
                <div className="flex flex-wrap gap-2">
                  {r.applicable && (
                    <Button size="sm" variant="success" busy={busy === r.redlineId} onClick={() => act(r, { decision: 'incorporated', apply: true })}>
                      Incorporate (apply change)
                    </Button>
                  )}
                  <Button size="sm" busy={busy === r.redlineId} onClick={() => act(r, { decision: 'incorporated', apply: false, note: 'Incorporated by hand' })}>
                    Mark incorporated (done by hand)
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => (setDeclining(r), setNote(''))}>
                    Decline…
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-400">Awaiting the author’s decision.</p>
            )}
          </li>
        ))}
      </ul>
      <Modal
        open={!!declining}
        onClose={() => setDeclining(null)}
        title="Decline redline"
        footer={
          <>
            <Button onClick={() => setDeclining(null)}>Cancel</Button>
            <Button variant="danger" disabled={!note.trim()} busy={!!busy} onClick={() => declining && act(declining, { decision: 'declined', note })}>
              Decline
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">{declining?.reason}</p>
        <Field label="Why is this redline not being incorporated?">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
        <ErrorText error={error} />
      </Modal>
      <Modal open={!!viewing} onClose={() => setViewing(null)} title="Proposed step" wide>
        {viewing?.newStep && <StepView step={viewing.newStep} number={viewing.kind === 'add' ? `after ${viewing.targetNumber}` : viewing.targetNumber} />}
      </Modal>
    </Card>
  );
}

// ------------------------------------------------------------------ review
const ROLE_NAME: Record<string, string> = { approver: 'Approver', qa: 'QA' };

export function ReviewPanel({
  version,
  approvals,
  requiredRoles,
  user,
  onDecided,
}: {
  version: VersionSummary;
  approvals: Approval[];
  requiredRoles: readonly string[];
  user: User;
  onDecided: () => void;
}) {
  const [pending, setPending] = useState<{ decision: 'approve' | 'reject'; role: string } | null>(null);
  const [comment, setComment] = useState('');
  const round = approvals.filter((a) => a.reviewRound === version.reviewRound);
  const approvedRoles = new Set(round.filter((a) => a.decision === 'approve').map((a) => a.role));
  const iSigned = round.some((a) => a.userId === user.id);
  const isSubmitter = version.submittedBy === user.id;
  const eligible = requiredRoles.filter((r) => hasRole(user, r) && !approvedRoles.has(r));
  const decide = useMutation({
    mutationFn: (p: { password?: string }) => api.post(`/api/versions/${version.id}/decision`, { decision: pending!.decision, role: pending!.role, comment, password: p.password ?? '' }),
    onSuccess: () => {
      setPending(null);
      setComment('');
      onDecided();
    },
  });

  const earlier = approvals.filter((a) => a.reviewRound !== version.reviewRound);

  return (
    <Card title={version.status === 'in_review' ? `Review — round ${version.reviewRound}` : 'Approvals'} className={version.status === 'in_review' ? 'border-amber-300' : ''}>
      {version.status === 'in_review' && (
        <p className="mb-3 text-xs text-slate-500">
          Submitted by {version.submittedByName} {fmtTime(version.submittedAt)}. Release needs one signature from each role below, from different people (not the submitter).
        </p>
      )}
      <ul className="space-y-2">
        {requiredRoles.map((r) => {
          const a = round.find((x) => x.role === r && x.decision === 'approve');
          return (
            <li key={r} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span className="font-medium text-slate-700">{ROLE_NAME[r] ?? r}</span>
              {a ? (
                <span className="text-right text-xs text-emerald-700">
                  ✓ {a.userName}
                  <div className="text-slate-400">{fmtTime(a.signedAt)}</div>
                </span>
              ) : (
                <Badge color={version.status === 'in_review' ? 'amber' : 'gray'}>{version.status === 'in_review' ? 'Needed' : '—'}</Badge>
              )}
            </li>
          );
        })}
      </ul>
      {round
        .filter((a) => a.comment)
        .map((a) => (
          <p key={a.id} className="mt-2 rounded-md bg-slate-50 px-2 py-1.5 text-xs text-slate-600">
            <b>{a.userName}</b> ({ROLE_NAME[a.role] ?? a.role}, {a.decision === 'approve' ? 'approved' : 'rejected'}): “{a.comment}”
          </p>
        ))}

      {version.status === 'in_review' && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          {isSubmitter ? (
            <p className="text-xs text-slate-500">You submitted this version, so someone else must review it.</p>
          ) : iSigned ? (
            <p className="text-xs text-slate-500">You have signed this review round.</p>
          ) : eligible.length === 0 ? (
            <p className="text-xs text-slate-500">{hasRole(user, 'approver', 'qa') ? 'The roles you hold have already approved.' : 'Reviewing needs the Approver or QA role.'}</p>
          ) : (
            <div className="space-y-2">
              {eligible.map((r) => (
                <div key={r} className="flex flex-wrap gap-2">
                  <Button variant="success" onClick={() => setPending({ decision: 'approve', role: r })}>
                    Approve as {ROLE_NAME[r]}
                  </Button>
                  <Button variant="danger" onClick={() => setPending({ decision: 'reject', role: r })}>
                    Reject
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {earlier.length > 0 && (
        <details className="mt-3 text-xs text-slate-500">
          <summary className="cursor-pointer">Earlier review rounds ({earlier.length})</summary>
          <ul className="mt-1 space-y-1">
            {earlier.map((a) => (
              <li key={a.id}>
                Round {a.reviewRound}: {a.userName} ({ROLE_NAME[a.role] ?? a.role}) {a.decision === 'approve' ? 'approved' : 'rejected'} {fmtTime(a.signedAt)}
                {a.comment ? ` — “${a.comment}”` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}

      <SignatureDialog
        open={!!pending}
        onClose={() => (setPending(null), decide.reset())}
        title={pending?.decision === 'approve' ? `Approve v${version.versionNo} as ${ROLE_NAME[pending.role]}` : `Reject v${version.versionNo}`}
        meaning={
          pending?.decision === 'approve'
            ? `By signing you approve version ${version.versionNo} for release as ${ROLE_NAME[pending?.role ?? ''] ?? ''}. Your signature is bound to this exact content.`
            : 'Rejecting returns the version to draft so the author can revise it.'
        }
        allowSignAs={false}
        requirePassword
        busy={decide.isPending}
        error={decide.error}
        onSign={(p) => decide.mutate({ password: p.password })}
      >
        <Field label={pending?.decision === 'reject' ? 'Reason for rejection (required)' : 'Comment (optional)'}>
          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
      </SignatureDialog>
    </Card>
  );
}
