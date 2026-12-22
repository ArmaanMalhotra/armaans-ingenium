// The run engine. A run's state is never stored directly: it is rebuilt by
// replaying the run's append-only event log over the procedure content that was
// snapshotted when the run started. The server uses `checkAction` to refuse
// invalid actions before they are written; the browser uses the same code to
// render the run and to grey out buttons, so both always agree.
import { z } from 'zod';
import {
  Step,
  type InputField,
  type ProcedureContent,
  type Role,
  type RunStatus,
  type SignoffRole,
  stepNumbers,
} from './schema.ts';
import { evaluate, type Evaluation } from './limits.ts';

// ---------------------------------------------------------------------------
// Actions a client can submit (validated with zod on the server)
// ---------------------------------------------------------------------------
const key = z.string().min(1).max(64);
const text = (max = 2000) => z.string().trim().min(1, 'This field is required').max(max);

export const DISPOSITIONS = ['use_as_is', 'retest', 'rework', 'stop_test', 'other'] as const;
export const DISPOSITION_LABELS: Record<(typeof DISPOSITIONS)[number], string> = {
  use_as_is: 'Use as is (accepted with justification)',
  retest: 'Retest',
  rework: 'Rework / repair, then retest',
  stop_test: 'Stop test',
  other: 'Other (see justification)',
};

/** Where a value came from, when not typed by hand. */
export const ValueSource = z.object({
  kind: z.enum(['telemetry', 'instrument', 'serial', 'script']),
  name: z.string().max(100),
  channel: z.string().max(100).optional(),
});
export type ValueSource = z.infer<typeof ValueSource>;

export const ActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('value_recorded'),
    stepKey: key,
    inputKey: key,
    value: z.string().max(2000),
    reason: z.string().trim().max(500).optional(),
    source: ValueSource.optional(),
  }),
  z.object({
    type: z.literal('attachment_added'),
    stepKey: key,
    inputKey: key.optional(),
    attachmentId: z.string().regex(/^[a-f0-9]{64}$/),
    filename: z.string().max(255),
    mime: z.string().max(100),
    size: z.number().int().nonnegative(),
  }),
  z.object({ type: z.literal('step_signed'), stepKey: key, slotKey: key }),
  z.object({ type: z.literal('step_skipped'), stepKey: key, reason: text(500) }),
  z.object({ type: z.literal('step_failed'), stepKey: key, reason: text(500) }),
  z.object({ type: z.literal('step_repeated'), stepKey: key, reason: text(500) }),
  z.object({
    type: z.literal('deviation_recorded'),
    stepKey: key,
    inputKey: key,
    description: text(2000),
    disposition: z.enum(DISPOSITIONS),
    justification: text(2000),
  }),
  z.object({ type: z.literal('comment_added'), stepKey: key.optional(), text: text(4000) }),
  z.object({
    type: z.literal('redline_proposed'),
    redlineId: z.string().uuid(),
    kind: z.enum(['modify', 'add', 'delete']),
    lineType: z.enum(['redline', 'blueline']),
    targetStepKey: key,
    newStep: Step.optional(),
    reason: text(2000),
  }),
  z.object({ type: z.literal('redline_approved'), redlineId: z.string().uuid() }),
  z.object({ type: z.literal('redline_rejected'), redlineId: z.string().uuid(), reason: text(500) }),
  z.object({ type: z.literal('run_paused'), reason: text(500) }),
  z.object({ type: z.literal('run_resumed') }),
  z.object({ type: z.literal('run_completed'), comment: z.string().trim().max(2000).optional() }),
  z.object({ type: z.literal('run_aborted'), reason: text(2000) }),
]);
export type Action = z.infer<typeof ActionSchema>;
export type ActionType = Action['type'];

/** Actions that need the signer to re-enter their password (an electronic signature). */
export const REAUTH_ACTIONS: ReadonlySet<ActionType> = new Set(['run_completed', 'run_aborted', 'redline_approved']);
export function needsReauth(action: Action, state: RunState): boolean {
  if (REAUTH_ACTIONS.has(action.type)) return true;
  if (action.type === 'step_signed') {
    const st = state.byKey.get(action.stepKey);
    const slot = st?.step.signoffs.find((s) => s.key === action.slotKey);
    return slot?.role === 'qa';
  }
  return false;
}

export function signatureMeaning(role: SignoffRole): string {
  switch (role) {
    case 'operator':
      return 'Performed by';
    case 'qa':
      return 'Verified by (QA)';
    case 'conductor':
      return 'Verified by (Test Conductor)';
    case 'approver':
      return 'Approved by';
  }
}

// ---------------------------------------------------------------------------
// Stored events (as returned by the server)
// ---------------------------------------------------------------------------
export interface RunStartedPayload {
  versionId: string;
  versionNo: number;
  contentHash: string;
  unitSerial: string;
  dryRun: boolean;
  equipment: { name: string; id: string; calDue: string }[];
}

export interface RunEvent {
  seq: number;
  type: ActionType | 'run_started';
  stepKey: string | null;
  actorId: string;
  actorName: string;
  payload: any; // the action (minus "type"), or RunStartedPayload for run_started
  auth: { method: 'session' | 'password' | 'sign_as'; deviceUserId?: string; deviceUserName?: string };
  deviceTime: string | null;
  serverTime: string;
  clientEventId: string;
  prevHash: string;
  hash: string;
}

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------
export interface Who {
  id: string;
  name: string;
  at: string;
  seq: number;
}
export interface ValueRec extends Who {
  value: string;
  reason?: string;
  source?: ValueSource;
}
export interface AttachmentRec extends Who {
  attachmentId: string;
  filename: string;
  mime: string;
  size: number;
  inputKey?: string;
}
export interface SignatureRec extends Who {
  slotKey: string;
  role: SignoffRole;
  meaning: string;
  authMethod: RunEvent['auth']['method'];
}
export interface DeviationRec extends Who {
  inputKey: string;
  value: string;
  description: string;
  disposition: (typeof DISPOSITIONS)[number];
  justification: string;
}
export interface OutcomeRec extends Who {
  type: 'skipped' | 'failed';
  reason: string;
}
export interface CommentRec extends Who {
  stepKey?: string;
  text: string;
}
export interface Attempt {
  values: Record<string, ValueRec[]>; // history per input; last entry is current
  attachments: AttachmentRec[];
  signatures: Record<string, SignatureRec>;
  deviations: DeviationRec[];
  outcome: OutcomeRec | null;
  repeatReason?: string;
}

export type StepStatus = 'pending' | 'in_progress' | 'complete' | 'skipped' | 'failed' | 'deleted';

export interface StepState {
  key: string;
  number: string;
  sectionKey: string;
  step: Step; // effective content (after any approved modify redline)
  originalStep?: Step; // set when an approved redline modified this step
  origin: 'original' | 'redline_added';
  redlineId?: string; // the redline that added or modified/deleted this step
  addedAfter?: string; // for redline-added steps: the step it was inserted after
  deleted: boolean;
  pendingRedlineIds: string[];
  attempt: Attempt;
  previousAttempts: Attempt[];
  status: StepStatus;
  evaluations: Record<string, Evaluation>;
  unresolvedFailures: string[]; // input keys that are out of limits without a deviation
  comments: CommentRec[];
}

export interface RedlineApproval extends Who {
  role: 'conductor' | 'qa';
}
export interface RedlineState {
  id: string;
  kind: 'modify' | 'add' | 'delete';
  lineType: 'redline' | 'blueline';
  targetStepKey: string;
  newStep?: Step;
  reason: string;
  proposedBy: Who;
  approvals: RedlineApproval[];
  status: 'proposed' | 'approved' | 'rejected';
  rejected?: Who & { reason: string };
  approvedSeq?: number;
}

export interface RunState {
  status: RunStatus;
  started?: Who & RunStartedPayload;
  pausedReason?: string;
  ended?: Who & { comment?: string; reason?: string };
  result: 'pass' | 'fail' | 'aborted' | null;
  steps: StepState[];
  byKey: Map<string, StepState>;
  redlines: RedlineState[];
  redlineById: Map<string, RedlineState>;
  comments: CommentRec[]; // run-level comments (no step)
  deviations: (DeviationRec & { stepKey: string; stepNumber: string })[];
  counts: { total: number; complete: number; skipped: number; failed: number; remaining: number; deviations: number; openRedlines: number };
  lastSeq: number;
}

function emptyAttempt(): Attempt {
  return { values: {}, attachments: [], signatures: {}, deviations: [], outcome: null };
}

function who(ev: RunEvent): Who {
  return { id: ev.actorId, name: ev.actorName, at: ev.serverTime, seq: ev.seq };
}

/** Rebuild a run's full state from its procedure snapshot and event log. Pure and deterministic. */
export function projectRun(content: ProcedureContent, events: RunEvent[]): RunState {
  const numbers = stepNumbers(content);
  // Ordered list of step keys; redline-added steps are spliced in after their target.
  const order: string[] = [];
  const byKey = new Map<string, StepState>();
  for (const section of content.sections) {
    for (const step of section.steps) {
      order.push(step.key);
      byKey.set(step.key, newStepState(step, section.key, numbers.get(step.key) ?? '?', 'original'));
    }
  }

  const redlines: RedlineState[] = [];
  const redlineById = new Map<string, RedlineState>();
  const comments: CommentRec[] = [];
  let status: RunStatus = 'in_progress';
  let started: RunState['started'];
  let pausedReason: string | undefined;
  let ended: RunState['ended'];
  let aborted = false;
  let lastSeq = 0;

  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  for (const ev of sorted) {
    lastSeq = ev.seq;
    const p = ev.payload ?? {};
    const st = ev.stepKey ? byKey.get(ev.stepKey) : undefined;
    switch (ev.type) {
      case 'run_started':
        started = { ...who(ev), ...(p as RunStartedPayload) };
        break;
      case 'value_recorded':
        if (st) (st.attempt.values[p.inputKey] ??= []).push({ ...who(ev), value: p.value, reason: p.reason, source: p.source });
        break;
      case 'attachment_added':
        if (st)
          st.attempt.attachments.push({
            ...who(ev),
            attachmentId: p.attachmentId,
            filename: p.filename,
            mime: p.mime,
            size: p.size,
            inputKey: p.inputKey,
          });
        break;
      case 'step_signed':
        if (st) {
          const slot = st.step.signoffs.find((s) => s.key === p.slotKey);
          const role = (slot?.role ?? 'operator') as SignoffRole;
          st.attempt.signatures[p.slotKey] = { ...who(ev), slotKey: p.slotKey, role, meaning: signatureMeaning(role), authMethod: ev.auth?.method ?? 'session' };
        }
        break;
      case 'step_skipped':
      case 'step_failed':
        if (st) st.attempt.outcome = { ...who(ev), type: ev.type === 'step_skipped' ? 'skipped' : 'failed', reason: p.reason };
        break;
      case 'step_repeated':
        if (st) {
          st.previousAttempts.push(st.attempt);
          st.attempt = { ...emptyAttempt(), repeatReason: p.reason };
        }
        break;
      case 'deviation_recorded':
        if (st) {
          const cur = currentValue(st.attempt, p.inputKey);
          st.attempt.deviations.push({
            ...who(ev),
            inputKey: p.inputKey,
            value: cur?.value ?? '',
            description: p.description,
            disposition: p.disposition,
            justification: p.justification,
          });
        }
        break;
      case 'comment_added':
        if (st) st.comments.push({ ...who(ev), stepKey: st.key, text: p.text });
        else comments.push({ ...who(ev), text: p.text });
        break;
      case 'redline_proposed': {
        const r: RedlineState = {
          id: p.redlineId,
          kind: p.kind,
          lineType: p.lineType,
          targetStepKey: p.targetStepKey,
          newStep: p.newStep,
          reason: p.reason,
          proposedBy: who(ev),
          approvals: [],
          status: 'proposed',
        };
        redlines.push(r);
        redlineById.set(r.id, r);
        byKey.get(r.targetStepKey)?.pendingRedlineIds.push(r.id);
        break;
      }
      case 'redline_approved': {
        const r = redlineById.get(p.redlineId);
        if (!r || r.status !== 'proposed') break;
        const role = (ev.payload.role ?? 'conductor') as 'conductor' | 'qa';
        r.approvals.push({ ...who(ev), role });
        if (redlineFullyApproved(r)) {
          r.status = 'approved';
          r.approvedSeq = ev.seq;
          clearPending(byKey, r);
          applyRedline(r, byKey, order);
        }
        break;
      }
      case 'redline_rejected': {
        const r = redlineById.get(p.redlineId);
        if (!r || r.status !== 'proposed') break;
        r.status = 'rejected';
        r.rejected = { ...who(ev), reason: p.reason };
        clearPending(byKey, r);
        break;
      }
      case 'run_paused':
        status = 'paused';
        pausedReason = p.reason;
        break;
      case 'run_resumed':
        status = 'in_progress';
        pausedReason = undefined;
        break;
      case 'run_completed':
        status = 'completed';
        ended = { ...who(ev), comment: p.comment };
        break;
      case 'run_aborted':
        status = 'aborted';
        aborted = true;
        ended = { ...who(ev), reason: p.reason };
        break;
    }
  }

  // Number redline-added steps after their targets: 3.2 -> 3.2.1, 3.2.2 ...
  const childCount = new Map<string, number>();
  for (const k of order) {
    const s = byKey.get(k)!;
    if (s.origin === 'redline_added') {
      const parent = s.addedAfter ? byKey.get(s.addedAfter) : undefined;
      const n = (childCount.get(parent?.key ?? '') ?? 0) + 1;
      childCount.set(parent?.key ?? '', n);
      s.number = `${parent?.number ?? '?'}.${n}`;
    }
  }

  const steps = order.map((k) => byKey.get(k)!);
  const deviations: RunState['deviations'] = [];
  for (const s of steps) {
    finaliseStep(s);
    for (const a of [...s.previousAttempts, s.attempt]) for (const d of a.deviations) deviations.push({ ...d, stepKey: s.key, stepNumber: s.number });
  }

  const live = steps.filter((s) => !s.deleted);
  const counts = {
    total: live.length,
    complete: live.filter((s) => s.status === 'complete').length,
    skipped: live.filter((s) => s.status === 'skipped').length,
    failed: live.filter((s) => s.status === 'failed').length,
    remaining: live.filter((s) => s.status === 'pending' || s.status === 'in_progress').length,
    deviations: deviations.length,
    openRedlines: redlines.filter((r) => r.status === 'proposed').length,
  };

  let result: RunState['result'] = null;
  if (aborted) result = 'aborted';
  else if (status === 'completed') result = counts.failed > 0 ? 'fail' : 'pass';

  return { status, started, pausedReason, ended, result, steps, byKey, redlines, redlineById, comments, deviations, counts, lastSeq };
}

function newStepState(step: Step, sectionKey: string, number: string, origin: StepState['origin']): StepState {
  return {
    key: step.key,
    number,
    sectionKey,
    step,
    origin,
    deleted: false,
    pendingRedlineIds: [],
    attempt: emptyAttempt(),
    previousAttempts: [],
    status: 'pending',
    evaluations: {},
    unresolvedFailures: [],
    comments: [],
  };
}

export function redlineFullyApproved(r: Pick<RedlineState, 'approvals'>): boolean {
  // Two-person rule: a Test Conductor AND a QA approval, from two different people.
  const c = r.approvals.filter((a) => a.role === 'conductor');
  const q = r.approvals.filter((a) => a.role === 'qa');
  return c.some((ca) => q.some((qa) => qa.id !== ca.id));
}

function clearPending(byKey: Map<string, StepState>, r: RedlineState) {
  const t = byKey.get(r.targetStepKey);
  if (t) t.pendingRedlineIds = t.pendingRedlineIds.filter((id) => id !== r.id);
}

function applyRedline(r: RedlineState, byKey: Map<string, StepState>, order: string[]) {
  const target = byKey.get(r.targetStepKey);
  if (!target) return;
  if (r.kind === 'modify' && r.newStep) {
    target.originalStep ??= target.step;
    target.step = { ...r.newStep, key: target.key };
    target.redlineId = r.id;
  } else if (r.kind === 'delete') {
    target.deleted = true;
    target.redlineId = r.id;
  } else if (r.kind === 'add' && r.newStep && !byKey.has(r.newStep.key)) {
    const added = newStepState(r.newStep, target.sectionKey, '?', 'redline_added');
    added.redlineId = r.id;
    added.addedAfter = target.key;
    byKey.set(added.key, added);
    // insert after the target and after any steps previously added after it
    let idx = order.indexOf(target.key);
    while (idx + 1 < order.length && isDescendantAddition(byKey.get(order[idx + 1])!, target.key, byKey)) idx++;
    order.splice(idx + 1, 0, added.key);
  }
}

function isDescendantAddition(s: StepState, ancestorKey: string, byKey: Map<string, StepState>): boolean {
  // true if `s` was added (directly or through a chain of additions) after `ancestorKey`
  let cur: StepState | undefined = s;
  const seen = new Set<string>();
  while (cur && cur.origin === 'redline_added' && cur.addedAfter && !seen.has(cur.key)) {
    seen.add(cur.key);
    if (cur.addedAfter === ancestorKey) return true;
    cur = byKey.get(cur.addedAfter);
  }
  return false;
}

export function currentValue(attempt: Attempt, inputKey: string): ValueRec | undefined {
  const h = attempt.values[inputKey];
  return h && h.length ? h[h.length - 1] : undefined;
}

function finaliseStep(s: StepState) {
  const a = s.attempt;
  s.evaluations = {};
  s.unresolvedFailures = [];
  for (const f of s.step.inputs) {
    if (f.type === 'photo') {
      const has = a.attachments.some((x) => x.inputKey === f.key);
      s.evaluations[f.key] = has ? { state: 'recorded' } : { state: 'empty' };
      continue;
    }
    const cur = currentValue(a, f.key);
    const ev = evaluate(f, cur?.value);
    s.evaluations[f.key] = ev;
    if (ev.state === 'fail' && !hasMatchingDeviation(a, f.key, cur)) s.unresolvedFailures.push(f.key);
  }
  if (s.deleted) s.status = 'deleted';
  else if (a.outcome) s.status = a.outcome.type;
  else if (s.step.signoffs.length > 0 && s.step.signoffs.every((so) => a.signatures[so.key])) s.status = 'complete';
  else if (Object.keys(a.values).length || a.attachments.length || Object.keys(a.signatures).length) s.status = 'in_progress';
  else s.status = 'pending';
}

function hasMatchingDeviation(a: Attempt, inputKey: string, cur: ValueRec | undefined): boolean {
  if (!cur) return false;
  return a.deviations.some((d) => d.inputKey === inputKey && d.seq > cur.seq);
}

// ---------------------------------------------------------------------------
// Rules: may this actor perform this action right now?
// Returns null if allowed, otherwise a plain-English reason.
// ---------------------------------------------------------------------------
export interface Actor {
  id: string;
  roles: readonly Role[];
}

const EXEC_ROLES: Role[] = ['operator', 'conductor', 'qa'];
const has = (actor: Actor, ...roles: Role[]) => roles.some((r) => actor.roles.includes(r));

export function blockingHoldPoint(state: RunState, stepKey: string): StepState | null {
  for (const s of state.steps) {
    if (s.key === stepKey) return null;
    if (s.deleted || !s.step.holdPoint) continue;
    if (s.status !== 'complete' && s.status !== 'skipped') return s;
  }
  return null;
}

export function checkAction(state: RunState, action: Action, actor: Actor, allStepKeys?: Set<string>): string | null {
  if (state.status === 'completed' || state.status === 'aborted') return 'This run is closed. Its record can no longer be changed.';
  const isRunControl = action.type === 'run_paused' || action.type === 'run_resumed' || action.type === 'run_completed' || action.type === 'run_aborted';
  if (!isRunControl && action.type !== 'comment_added' && state.status === 'paused') return `The run is paused (${state.pausedReason ?? 'no reason given'}). Resume it first.`;

  switch (action.type) {
    case 'value_recorded':
    case 'attachment_added':
    case 'step_signed': {
      const allowed = action.type === 'step_signed' ? EXEC_ROLES : [...EXEC_ROLES, 'instrument' as Role];
      if (!has(actor, ...allowed)) return 'You need the Operator, Test Conductor or QA role to work steps.';
      const st = state.byKey.get(action.stepKey);
      if (!st) return 'Unknown step.';
      const stepErr = stepWorkable(state, st);
      if (stepErr) return stepErr;
      if (action.type === 'value_recorded') return checkValue(st, action);
      if (action.type === 'attachment_added') {
        if (Object.keys(st.attempt.signatures).length) return 'This step has already been signed. Repeat the step to add evidence.';
        if (action.inputKey) {
          const f = st.step.inputs.find((i) => i.key === action.inputKey);
          if (!f) return 'Unknown field.';
        }
        return null;
      }
      return checkSign(st, action.slotKey, actor);
    }
    case 'step_skipped': {
      if (!has(actor, 'conductor')) return 'Only a Test Conductor can skip a step.';
      const st = state.byKey.get(action.stepKey);
      if (!st) return 'Unknown step.';
      if (st.deleted) return 'This step was deleted by a redline.';
      if (st.status === 'complete' || st.status === 'skipped' || st.status === 'failed') return 'This step is already closed. Repeat it first.';
      return null;
    }
    case 'step_failed': {
      if (!has(actor, 'conductor', 'qa')) return 'Only a Test Conductor or QA can mark a step failed.';
      const st = state.byKey.get(action.stepKey);
      if (!st) return 'Unknown step.';
      if (st.deleted) return 'This step was deleted by a redline.';
      if (st.status === 'complete' || st.status === 'skipped' || st.status === 'failed') return 'This step is already closed. Repeat it first.';
      return null;
    }
    case 'step_repeated': {
      if (!has(actor, 'conductor')) return 'Only a Test Conductor can repeat a step.';
      const st = state.byKey.get(action.stepKey);
      if (!st) return 'Unknown step.';
      if (st.deleted) return 'This step was deleted by a redline.';
      if (st.status === 'pending') return 'This step has not been started, so there is nothing to repeat.';
      return null;
    }
    case 'deviation_recorded': {
      if (!has(actor, 'conductor', 'qa')) return 'Only a Test Conductor or QA can disposition an out-of-limit value.';
      const st = state.byKey.get(action.stepKey);
      if (!st) return 'Unknown step.';
      if (st.status === 'complete' || st.status === 'skipped' || st.status === 'failed') return 'This step is already closed.';
      if (!st.unresolvedFailures.includes(action.inputKey)) return 'That value is within limits or already dispositioned.';
      return null;
    }
    case 'comment_added': {
      if (!actor.roles.some((r) => r !== 'viewer' && r !== 'instrument')) return 'Viewers cannot comment.';
      if (action.stepKey && !state.byKey.get(action.stepKey)) return 'Unknown step.';
      return null;
    }
    case 'redline_proposed': {
      if (!has(actor, ...EXEC_ROLES)) return 'You need the Operator, Test Conductor or QA role to propose a redline.';
      const target = state.byKey.get(action.targetStepKey);
      if (!target) return 'Unknown target step.';
      if (target.deleted) return 'That step has been deleted.';
      if (state.redlineById.has(action.redlineId)) return 'This redline already exists.';
      if (action.kind === 'modify' || action.kind === 'delete') {
        if (target.status === 'complete' || target.status === 'skipped' || target.status === 'failed')
          return 'That step is already closed. Repeat it first, or add a new step after it.';
        if (target.pendingRedlineIds.some((id) => state.redlineById.get(id)?.kind !== 'add'))
          return 'That step already has a change waiting for approval.';
      }
      if ((action.kind === 'modify' || action.kind === 'add') && !action.newStep) return 'A redline that adds or changes a step needs the new step content.';
      if (action.kind === 'add' && action.newStep) {
        const keys = allStepKeys ?? new Set(state.byKey.keys());
        if (keys.has(action.newStep.key) || state.redlines.some((r) => r.newStep?.key === action.newStep!.key))
          return 'The new step needs a unique key.';
      }
      return null;
    }
    case 'redline_approved': {
      if (!has(actor, 'conductor', 'qa')) return 'Only a Test Conductor or QA can approve a redline.';
      const r = state.redlineById.get(action.redlineId);
      if (!r) return 'Unknown redline.';
      if (r.status !== 'proposed') return `This redline is already ${r.status}.`;
      if (r.approvals.some((a) => a.id === actor.id)) return 'You have already approved this redline. A second person must approve it.';
      const role = redlineApprovalRole(r, actor);
      if (!role) return 'This redline already has your role’s approval. It now needs the other role (Test Conductor or QA) from a different person.';
      return null;
    }
    case 'redline_rejected': {
      if (!has(actor, 'conductor', 'qa')) return 'Only a Test Conductor or QA can reject a redline.';
      const r = state.redlineById.get(action.redlineId);
      if (!r) return 'Unknown redline.';
      if (r.status !== 'proposed') return `This redline is already ${r.status}.`;
      return null;
    }
    case 'run_paused':
      if (!has(actor, 'conductor')) return 'Only a Test Conductor can pause the run.';
      if (state.status !== 'in_progress') return 'The run is not in progress.';
      return null;
    case 'run_resumed':
      if (!has(actor, 'conductor')) return 'Only a Test Conductor can resume the run.';
      if (state.status !== 'paused') return 'The run is not paused.';
      return null;
    case 'run_completed': {
      if (!has(actor, 'conductor')) return 'Only a Test Conductor can close the run.';
      if (state.status !== 'in_progress') return 'Resume the run before closing it.';
      if (state.counts.remaining > 0) return `${state.counts.remaining} step(s) are not finished. Complete, skip or fail every step before closing.`;
      if (state.counts.openRedlines > 0) return 'Approve or reject every open redline before closing the run.';
      return null;
    }
    case 'run_aborted':
      if (!has(actor, 'conductor')) return 'Only a Test Conductor can abort the run.';
      return null;
  }
}

/** Which role an approver would be approving a redline in (prefers the role still missing). */
export function redlineApprovalRole(r: RedlineState, actor: Actor): 'conductor' | 'qa' | null {
  const hasC = r.approvals.some((a) => a.role === 'conductor');
  const hasQ = r.approvals.some((a) => a.role === 'qa');
  const canC = actor.roles.includes('conductor');
  const canQ = actor.roles.includes('qa');
  if (!hasQ && canQ) return 'qa';
  if (!hasC && canC) return 'conductor';
  return null;
}

export function stepWorkable(state: RunState, st: StepState): string | null {
  if (st.deleted) return 'This step was deleted by a redline.';
  if (st.status === 'complete') return 'This step is complete. Repeat the step to change it.';
  if (st.status === 'skipped' || st.status === 'failed') return `This step was ${st.status}. Repeat the step to work it again.`;
  if (st.pendingRedlineIds.some((id) => state.redlineById.get(id)?.kind !== 'add'))
    return 'A change to this step is waiting for approval. Approve or reject it first.';
  const hold = blockingHoldPoint(state, st.key);
  if (hold) return `Hold point: step ${hold.number} must be completed before work continues.`;
  return null;
}

function checkValue(st: StepState, action: Extract<Action, { type: 'value_recorded' }>): string | null {
  const f = st.step.inputs.find((i) => i.key === action.inputKey);
  if (!f) return 'Unknown field.';
  if (f.type === 'photo') return 'Photos are attached, not typed.';
  if (Object.keys(st.attempt.signatures).length) return 'This step has already been signed. Repeat the step to change its values.';
  const ev = evaluate(f, action.value);
  if (ev.state === 'invalid') return ev.message;
  const cur = currentValue(st.attempt, f.key);
  if (cur) {
    if (cur.value === action.value) return 'That value is already recorded.';
    if (!action.reason) return 'Changing a recorded value needs a reason (the original value stays in the record).';
  } else if (action.value.trim() === '') {
    return 'Enter a value.';
  }
  return null;
}

export function missingForSignoff(st: StepState): string[] {
  const missing: string[] = [];
  for (const f of st.step.inputs) {
    if (!f.required) continue;
    const ev = st.evaluations[f.key];
    if (!ev || ev.state === 'empty' || ev.state === 'invalid') missing.push(f.label);
  }
  return missing;
}

function checkSign(st: StepState, slotKey: string, actor: Actor): string | null {
  const idx = st.step.signoffs.findIndex((s) => s.key === slotKey);
  if (idx < 0) return 'Unknown sign-off.';
  const slot = st.step.signoffs[idx];
  if (st.attempt.signatures[slotKey]) return 'This sign-off is already done.';
  if (!actor.roles.includes(slot.role)) return `This sign-off needs the ${slot.role === 'qa' ? 'QA' : slot.role === 'conductor' ? 'Test Conductor' : slot.role === 'approver' ? 'Approver' : 'Operator'} role.`;
  for (let i = 0; i < idx; i++) {
    if (!st.attempt.signatures[st.step.signoffs[i].key]) return 'Sign-offs must be done in order. The previous sign-off is still open.';
  }
  if (Object.values(st.attempt.signatures).some((s) => s.id === actor.id))
    return 'You have already signed this step. A different person must make this sign-off (independent verification).';
  const missing = missingForSignoff(st);
  if (missing.length) return `Fill in required fields first: ${missing.join(', ')}.`;
  if (st.unresolvedFailures.length) {
    const labels = st.unresolvedFailures.map((k) => st.step.inputs.find((i) => i.key === k)?.label ?? k);
    return `Out of limits: ${labels.join(', ')}. Re-measure, or record a deviation with a disposition before signing.`;
  }
  return null;
}

export function inputByKey(step: Step, k: string): InputField | undefined {
  return step.inputs.find((i) => i.key === k);
}
