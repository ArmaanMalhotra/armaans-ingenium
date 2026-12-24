// The run engine. A run's state is never stored directly: it is rebuilt by
// replaying the run's append-only event log over the procedure content that was
// snapshotted when the run started. The server uses `checkAction` to refuse
// invalid actions before they are written; the browser uses the same code to
// render the run and to grey out buttons, so both always agree.
import { z } from 'zod';
import { Equipment, TIMER_UNITS,
  Step,
  type InputField,
  type ProcedureContent,
  type Role,
  type RunStatus,
  type SignoffRole,
  stepNumbers,
} from './schema.ts';
import { evaluate, parseNumber, type Baseline, type Evaluation } from './limits.ts';
import { calculate, checkFormula } from './formula.ts';

// ---------------------------------------------------------------------------
// Actions a client can submit (validated with zod on the server)
// ---------------------------------------------------------------------------
const key = z.string().min(1).max(64);
const text = (max = 2000) => z.string().trim().min(1, 'This field is required').max(max);

export const DISPOSITIONS = ['use_as_is', 'retest', 'rework', 'stop_test', 'other'] as const;
/** The others say the value is not acceptable, so they never let a step be signed as good. */
export const ACCEPTING_DISPOSITIONS: readonly string[] = ['use_as_is', 'other'];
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
  /** An instrument that was brought in, or left out, after the start. */
  z.object({ type: z.literal('equipment_added'), equipment: z.array(Equipment).min(1).max(10) }),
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
  if (action.type === 'step_skipped') {
    const st = state.byKey.get(action.stepKey);
    return !!st && isQaGate(st.step);
  }
  if (action.type === 'step_signed') {
    const st = state.byKey.get(action.stepKey);
    const slot = st?.step.signoffs.find((s) => s.key === action.slotKey);
    return slot?.role === 'qa';
  }
  return false;
}

/** A hold point that QA has to release. Skipping one is itself a QA decision. */
export function isQaGate(step: Step): boolean {
  return step.holdPoint && step.signoffs.some((s) => s.role === 'qa');
}

/** Result rules for new runs. 2: a run in which no step was completed is "incomplete", not a pass. */
export const RESULT_RULES = 2;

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
  /** Absent in records made before it was added. */
  unitId?: string | null;
  dryRun: boolean;
  equipment: { name: string; id: string; calDue: string; equipmentId?: string; calOverride?: string; calOverrideBy?: string }[];
  /** Which result rules apply (absent = 1). Stored so old records always re-evaluate the same way. */
  rules?: number;
  /** Where in the campaign this run sits, e.g. "baseline" or "post_vibe". */
  phase?: Phase;
  /** Values from the run this one is compared with, copied in at the start so they can never drift. */
  baseline?: { runId: string; runNo: number; values: Record<string, Baseline> };
}

export const PHASES = ['baseline', 'pre_vibe', 'post_vibe', 'tvac_hot', 'tvac_cold', 'post_tvac', 'final', 'other'] as const;
export type Phase = (typeof PHASES)[number];
export const PHASE_LABELS: Record<Phase, string> = {
  baseline: 'Baseline',
  pre_vibe: 'Before vibration',
  post_vibe: 'After vibration',
  tvac_hot: 'TVAC hot',
  tvac_cold: 'TVAC cold',
  post_tvac: 'After TVAC',
  final: 'Final / pre-ship',
  other: 'Other',
};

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
  /** Earlier attempts only: the step as it read then, because a later redline may have changed it. */
  step?: Step;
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
  unresolvedFailures: string[]; // input keys that are out of limits and not accepted by a deviation
  priorFailure: boolean; // an earlier attempt failed and none has passed since
  comments: CommentRec[];
}

export interface RedlineApproval extends Who {
  role: 'conductor' | 'qa';
  /** Both roles, when the approver holds both. */
  roles?: ('conductor' | 'qa')[];
}
export interface RedlineState {
  id: string;
  kind: 'modify' | 'add' | 'delete';
  lineType: 'redline' | 'blueline';
  targetStepKey: string;
  newStep?: Step;
  /** The step as it was just before an approved change was applied. */
  baseStep?: Step;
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
  /** Instruments listed at the start and added since. */
  equipment: (RunStartedPayload['equipment'][number] & { addedBy?: string; addedAt?: string })[];
  pausedReason?: string;
  ended?: Who & { comment?: string; reason?: string };
  result: 'pass' | 'fail' | 'incomplete' | 'aborted' | null;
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
  const equipment: RunState['equipment'] = [];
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
        equipment.push(...(p.equipment ?? []));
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
          st.previousAttempts.push({ ...st.attempt, step: st.step });
          st.attempt = { ...emptyAttempt(), repeatReason: p.reason };
        }
        break;
      case 'deviation_recorded':
        if (st) {
          const cur = effectiveValue(st.step, st.attempt, p.inputKey);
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
      case 'equipment_added':
        equipment.push(...(p.equipment as RunState['equipment']).map((e) => ({ ...e, addedBy: ev.actorName, addedAt: ev.serverTime })));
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
        r.approvals.push({ ...who(ev), role, ...(Array.isArray(p.roles) ? { roles: p.roles } : {}) });
        if (redlineFullyApproved(r)) {
          // Show the roles as they ended up being used.
          const twice = r.approvals.length === 2 && r.approvals[0].role === r.approvals[1].role;
          if (twice) {
            const flexible = r.approvals.find((a) => (a.roles?.length ?? 0) > 1);
            if (flexible) flexible.role = flexible.role === 'qa' ? 'conductor' : 'qa';
          }
          r.baseStep = byKey.get(r.targetStepKey)?.step;
          r.status = 'approved';
          r.approvedSeq = ev.seq;
          clearPending(byKey, r);
          applyRedline(r, byKey, order, started?.rules ?? 1);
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
    finaliseStep(s, started?.baseline?.values);
    const seen = new Set<number>(); // a deviation can be carried over when a redline splits an attempt
    for (const a of [...s.previousAttempts, s.attempt]) for (const d of a.deviations) if (!seen.has(d.seq) && seen.add(d.seq)) deviations.push({ ...d, stepKey: s.key, stepNumber: s.number });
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
  else if (status === 'completed') {
    // A step skipped after it failed is still a failure: work may go on, but the run did not pass.
    if (counts.failed > 0 || ((started?.rules ?? 1) >= 2 && live.some((s) => s.status === 'skipped' && s.priorFailure))) result = 'fail';
    else result = (started?.rules ?? 1) >= 2 && counts.complete === 0 ? 'incomplete' : 'pass';
  }

  return { status, started, equipment, pausedReason, ended, result, steps, byKey, redlines, redlineById, comments, deviations, counts, lastSeq };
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
    priorFailure: false,
    comments: [],
  };
}

export function redlineFullyApproved(r: Pick<RedlineState, 'approvals'>): boolean {
  // Two-person rule: a Test Conductor AND a QA approval, from two different people.
  // Someone who holds both roles counts as whichever one the other person cannot fill.
  const can = (a: RedlineApproval, role: 'conductor' | 'qa') => a.role === role || !!a.roles?.includes(role);
  return r.approvals.some((ca) => can(ca, 'conductor') && r.approvals.some((qa) => qa.id !== ca.id && can(qa, 'qa')));
}
/** What an approval record says about the roles a person could have signed in. */
export const approvalRoles = (actor: Actor) => (['conductor', 'qa'] as const).filter((x) => actor.roles.includes(x));

function clearPending(byKey: Map<string, StepState>, r: RedlineState) {
  const t = byKey.get(r.targetStepKey);
  if (t) t.pendingRedlineIds = t.pendingRedlineIds.filter((id) => id !== r.id);
}

/**
 * A redline changed the step while it was being worked. Entries still mean the same thing only
 * if their field is unchanged, so anything recorded against a changed field (another unit, type,
 * formula...) stays with the old text as an earlier attempt, and has to be entered again.
 */
function splitAttempt(st: StepState, next: Step, reason: string) {
  const old = st.step;
  const a = st.attempt;
  const def = (s: Step, k: string, ...parts: (keyof InputField)[]) => {
    const f = s.inputs.find((x) => x.key === k);
    return f && JSON.stringify(parts.map((p) => f[p] ?? null));
  };
  const meaning = ['type', 'unit', 'formula', 'options', 'metric'] as const;
  // A tick, a choice or a photo answers the words beside it, so new words need a new answer.
  const words = (k: string) => (['checkbox', 'select', 'photo'].includes(old.inputs.find((x) => x.key === k)?.type ?? '') ? (['label'] as const) : []);
  const keeps = (k: string) => def(old, k, ...meaning, ...words(k)) === def(next, k, ...meaning, ...words(k));
  const used = (k: string): string[] => {
    const f = old.inputs.find((x) => x.key === k);
    const refs = f?.type === 'calc' ? checkFormula(f.formula ?? '') : null;
    return [k, ...(refs && 'refs' in refs ? refs.refs : [])];
  };
  const values = Object.fromEntries(Object.entries(a.values).filter(([k]) => keeps(k)));
  const attachments = a.attachments.filter((x) => !x.inputKey || keeps(x.inputKey));
  // Accepting a value was a judgement against one limit, so a new limit needs a new judgement.
  const deviations = a.deviations.filter((d) => used(d.inputKey).every(keeps) && def(old, d.inputKey, 'min', 'max', 'expected', 'maxShiftPct') === def(next, d.inputKey, 'min', 'max', 'expected', 'maxShiftPct'));
  const calcChanged = old.inputs.some((f) => f.type === 'calc' && !keeps(f.key) && effectiveValue(old, a, f.key));
  if (!calcChanged && Object.keys(values).length === Object.keys(a.values).length && attachments.length === a.attachments.length && deviations.length === a.deviations.length) return;
  st.previousAttempts.push({ ...a, attachments: a.attachments.filter((x) => !attachments.includes(x)), step: old });
  st.attempt = { ...emptyAttempt(), values, attachments, deviations, repeatReason: `step changed by redline: ${reason}` };
}

function applyRedline(r: RedlineState, byKey: Map<string, StepState>, order: string[], rules: number) {
  const target = byKey.get(r.targetStepKey);
  if (!target) return;
  if (r.kind === 'modify' && r.newStep) {
    target.originalStep ??= target.step;
    if (rules >= 2) splitAttempt(target, r.newStep, r.reason);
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

/** The value of any field: the last one recorded, or for a calculated field the result of its formula. */
export function effectiveValue(step: Step, attempt: Attempt, inputKey: string, memo = new Map<string, ValueRec | undefined>()): ValueRec | undefined {
  // each field is worked out once, or a chain of formulas that use each other twice would double the work every time
  if (!memo.has(inputKey)) memo.set(inputKey, workOut(step, attempt, inputKey, memo));
  return memo.get(inputKey);
}
function workOut(step: Step, attempt: Attempt, inputKey: string, memo: Map<string, ValueRec | undefined>): ValueRec | undefined {
  const f = step.inputs.find((i) => i.key === inputKey);
  if (f?.type === 'timer') return timerValue(f, attempt);
  if (f?.type !== 'calc') return currentValue(attempt, inputKey);
  const refs = checkFormula(f.formula ?? '');
  if (!('refs' in refs)) return undefined;
  const at = step.inputs.indexOf(f);
  const used = new Map<string, ValueRec | undefined>();
  for (const k of refs.refs) {
    const i = step.inputs.findIndex((x) => x.key === k);
    const usable = i >= 0 && (step.inputs[i].type === 'number' || (step.inputs[i].type === 'calc' && i < at));
    used.set(k, usable ? effectiveValue(step, attempt, k, memo) : undefined);
  }
  const r = calculate(f.formula!, (k) => (used.get(k) ? parseNumber(used.get(k)!.value) : null));
  if (!r) return undefined;
  // attributed to whoever recorded the latest number it depends on
  const last = [...used.values()].filter((x) => !!x).sort((a, b) => b!.seq - a!.seq)[0]!;
  return { id: last.id, name: last.name, at: last.at, seq: last.seq, value: 'value' in r ? String(r.value) : 'error' };
}

/** When the timer was last started, if it is still running. */
export function timerRunning(attempt: Attempt, inputKey: string): ValueRec | undefined {
  const last = currentValue(attempt, inputKey);
  return last?.value === 'start' ? last : undefined;
}
function timerValue(f: InputField, attempt: Attempt): ValueRec | undefined {
  const h = attempt.values[f.key] ?? [];
  const stop = h[h.length - 1];
  const start = h[h.length - 2];
  if (stop?.value !== 'stop' || start?.value !== 'start') return undefined;
  const ms = Date.parse(stop.at) - Date.parse(start.at);
  return { ...stop, value: String(Number((ms / (TIMER_UNITS[f.unit ?? 'min'] ?? 60_000)).toFixed(4))) };
}

function finaliseStep(s: StepState, baselines?: Record<string, Baseline>) {
  const a = s.attempt;
  s.evaluations = {};
  s.unresolvedFailures = [];
  for (const f of s.step.inputs) {
    if (f.type === 'photo') {
      const has = a.attachments.some((x) => x.inputKey === f.key);
      s.evaluations[f.key] = has ? { state: 'recorded' } : { state: 'empty' };
      continue;
    }
    const cur = effectiveValue(s.step, a, f.key);
    const ev = evaluate(f, cur?.value, f.metric && baselines && Object.hasOwn(baselines, f.metric) ? baselines[f.metric] : undefined);
    s.evaluations[f.key] = ev;
    if (ev.state === 'fail' && !hasMatchingDeviation(a, f.key, cur)) s.unresolvedFailures.push(f.key);
  }
  s.priorFailure = false;
  for (const p of s.previousAttempts) {
    const as = p.step ?? s.step;
    if (attemptFailed(as, p, baselines)) s.priorFailure = true;
    else if (as.signoffs.length && as.signoffs.every((so) => p.signatures[so.key])) s.priorFailure = false; // passed since
  }
  if (s.deleted) s.status = 'deleted';
  else if (a.outcome) s.status = a.outcome.type;
  else if (s.step.signoffs.length > 0 && s.step.signoffs.every((so) => a.signatures[so.key])) s.status = 'complete';
  else if (Object.keys(a.values).length || a.attachments.length || Object.keys(a.signatures).length) s.status = 'in_progress';
  else s.status = 'pending';
  if (s.status === 'complete') s.priorFailure = false;
}

const evaluateIn = (step: Step, a: Attempt, f: InputField, baselines?: Record<string, Baseline>) =>
  evaluate(f, effectiveValue(step, a, f.key)?.value, f.metric && baselines && Object.hasOwn(baselines, f.metric) ? baselines[f.metric] : undefined);

/** Did this attempt end badly: marked failed, or left with a value out of limits that nobody accepted? */
export function attemptFailed(step: Step, a: Attempt, baselines?: Record<string, Baseline>): boolean {
  if (a.outcome?.type === 'failed') return true;
  return step.inputs.some((f) => f.type !== 'photo' && evaluateIn(step, a, f, baselines).state === 'fail' && !hasMatchingDeviation(a, f.key, effectiveValue(step, a, f.key)));
}

/** Deleting a step is not a way to make a failure go away. */
const failureBlocks = (st: StepState) =>
  st.unresolvedFailures.length
    ? 'A value in this step is out of limits. Accept it with a deviation, or mark the step failed.'
    : st.priorFailure
      ? 'The last attempt at this step failed. Repeat it until it passes, or mark it failed.'
      : null;

function hasMatchingDeviation(a: Attempt, inputKey: string, cur: ValueRec | undefined): boolean {
  if (!cur) return false;
  // The latest decision counts: "use as is" can follow "rework", and the other way round.
  const last = a.deviations.filter((d) => d.inputKey === inputKey && d.seq > cur.seq).pop();
  return !!last && ACCEPTING_DISPOSITIONS.includes(last.disposition);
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

/** Taking away the field that failed would take the failure away with it. New limits are fine: they are judged again. */
function droppedFailure(st: StepState, next: Step): string | null {
  const gone = st.unresolvedFailures.map((k) => st.step.inputs.find((f) => f.key === k)!).find((f) => next.inputs.find((x) => x.key === f.key)?.type !== f.type);
  return gone ? `“${gone.label}” is out of limits, so a change cannot remove it. Accept it with a deviation, or mark the step failed first.` : null;
}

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
  // The clock keeps going whatever happens to the run, so a running timer can always be stopped.
  const stopsTimer = action.type === 'value_recorded' && action.value === 'stop' && !!state.byKey.get(action.stepKey) && !!timerRunning(state.byKey.get(action.stepKey)!.attempt, action.inputKey);
  if (!isRunControl && action.type !== 'comment_added' && action.type !== 'equipment_added' && !stopsTimer && state.status === 'paused') return `The run is paused (${state.pausedReason ?? 'no reason given'}). Resume it first.`;

  switch (action.type) {
    case 'value_recorded':
    case 'attachment_added':
    case 'step_signed': {
      const st = state.byKey.get(action.stepKey);
      // An Approver may fill an Approver sign-off, and nothing else on the step.
      const approverSlot = action.type === 'step_signed' && st?.step.signoffs.find((s) => s.key === action.slotKey)?.role === 'approver';
      const allowed: Role[] = action.type === 'step_signed' ? (approverSlot ? [...EXEC_ROLES, 'approver'] : EXEC_ROLES) : [...EXEC_ROLES, 'instrument'];
      if (!has(actor, ...allowed)) return 'You need the Operator, Test Conductor or QA role to work steps.';
      if (!st) return 'Unknown step.';
      const stepErr = stepWorkable(state, st);
      if (stepErr && !(stopsTimer && !st.deleted)) return stepErr;
      if (action.type === 'value_recorded') return checkValue(st, action, actor);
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
      const st = state.byKey.get(action.stepKey);
      if (!st) return 'Unknown step.';
      if (isQaGate(st.step)) {
        if (!has(actor, 'qa')) return 'This is a QA hold point. Only QA can waive it (QA can sign on this device).';
      } else if (!has(actor, 'conductor')) return 'Only a Test Conductor can skip a step.';
      if (st.deleted) return 'This step was deleted by a redline.';
      if (st.status === 'complete' || st.status === 'skipped' || st.status === 'failed') return 'This step is already closed. Repeat it first.';
      return st.unresolvedFailures.length ? failureBlocks(st) : null;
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
        if (Object.keys(target.attempt.signatures).length)
          return 'Someone has already signed that step. Repeat it first, so their signature stays with the text they signed.';
        if (target.pendingRedlineIds.some((id) => state.redlineById.get(id)?.kind !== 'add'))
          return 'That step already has a change waiting for approval.';
        if (action.kind === 'delete' && failureBlocks(target)) return failureBlocks(target);
        const dropped = action.kind === 'modify' && action.newStep ? droppedFailure(target, action.newStep) : null;
        if (dropped) return dropped;
      }
      if ((action.kind === 'modify' || action.kind === 'add') && !action.newStep) return 'A redline that adds or changes a step needs the new step content.';
      if (action.kind === 'add' && action.newStep) {
        const keys = allStepKeys ?? new Set(state.byKey.keys());
        if (keys.has(action.newStep.key) || state.redlines.some((r) => r.newStep?.key === action.newStep!.key))
          return 'The new step needs a unique key.';
      }
      return null;
    }
    case 'equipment_added': {
      if (!has(actor, ...EXEC_ROLES)) return 'Only an Operator, a Test Conductor or QA can add test equipment.';
      const twice = action.equipment.find((e) => e.equipmentId && state.equipment.some((x) => x.equipmentId === e.equipmentId));
      if (twice) return `${twice.name} is already listed on this run.`;
      if (action.equipment.some((e) => e.calOverride) && !has(actor, 'qa')) return 'Only QA can accept equipment that is out of calibration.';
      return null;
    }
    case 'redline_approved': {
      if (!has(actor, 'conductor', 'qa')) return 'Only a Test Conductor or QA can approve a redline.';
      const r = state.redlineById.get(action.redlineId);
      if (!r) return 'Unknown redline.';
      if (r.status !== 'proposed') return `This redline is already ${r.status}.`;
      const t = state.byKey.get(r.targetStepKey);
      // things may have moved on since it was proposed
      if (t && r.kind !== 'add' && (t.deleted || t.status === 'complete' || t.status === 'skipped' || t.status === 'failed')) return 'That step has been closed since. Reject this redline, or repeat the step first.';
      if (t && r.kind === 'delete' && failureBlocks(t)) return failureBlocks(t);
      const dropped = t && r.kind === 'modify' && r.newStep ? droppedFailure(t, r.newStep) : null;
      if (dropped) return dropped;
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
  const other = (role: 'conductor' | 'qa') => r.approvals.some((a) => a.id !== actor.id && a.roles?.includes(role));
  if (canQ && other('conductor')) return 'qa';
  if (canC && other('qa')) return 'conductor';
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

function checkValue(st: StepState, action: Extract<Action, { type: 'value_recorded' }>, actor: Actor): string | null {
  const f = st.step.inputs.find((i) => i.key === action.inputKey);
  if (!f) return 'Unknown field.';
  const scripted = actor.roles.includes('instrument');
  if (scripted && f.type === 'checkbox') return 'A checkbox is a person’s confirmation. Scripts and instruments cannot tick it.';
  if (f.type === 'photo') return 'Photos are attached, not typed.';
  if (f.type === 'calc') return 'This value is calculated from the other fields.';
  if (Object.keys(st.attempt.signatures).length) return 'This step has already been signed. Repeat the step to change its values.';
  const cur = currentValue(st.attempt, f.key);
  if (f.type === 'timer') {
    if (scripted) return 'A person starts and stops a timer.';
    if (action.value !== 'start' && action.value !== 'stop') return 'Use Start and Stop for a timer.';
    if (action.value === 'stop') return cur?.value === 'start' ? null : 'The timer is not running.';
    if (cur?.value === 'start') return 'The timer is already running.';
    return cur && !action.reason ? 'Timing again needs a reason (the first time stays in the record).' : null;
  }
  const ev = evaluate(f, action.value);
  if (ev.state === 'invalid') return ev.message;
  if (cur) {
    // A second reading that gives the same number is still a second reading.
    if (cur.value === action.value && !action.reason) return 'That value is already recorded. If you measured again, give a reason.';
    if (scripted && cur.id !== actor.id) return 'Someone else recorded this value. A script or instrument cannot replace it; a person can correct it with a reason.';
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
    return `Out of limits: ${labels.join(', ')}. ${st.attempt.deviations.some((d) => st.unresolvedFailures.includes(d.inputKey)) ? 'The disposition was not to accept it. Repeat the step, or mark it failed.' : 'Re-measure, or record a deviation with a disposition before signing.'}`;
  }
  return null;
}

export function inputByKey(step: Step, k: string): InputField | undefined {
  return step.inputs.find((i) => i.key === k);
}

/** "PASS with 1 deviation": a pass that rests on an accepted out-of-limit value has to say so. */
export function resultLabel(result: string | null | undefined, deviations: number): string {
  const r = (result ?? '').replace('_', ' ').toUpperCase();
  return result === 'pass' && deviations ? `${r} with ${deviations} deviation${deviations === 1 ? '' : 's'}` : r;
}
