// What a run is waiting for: signatures, decisions on out-of-limit values, and redline approvals.
import { missingForSignoff, stepWorkable, type RunState } from './run.ts';
import type { Role } from './schema.ts';

export interface Waiting {
  /** Stays the same while the same thing is waited for, so it is announced once. */
  id: string;
  kind: 'signature' | 'deviation' | 'redline';
  /** Any one of these roles can act. */
  roles: Role[];
  /** People who cannot, because they already signed or approved. */
  not: string[];
  stepKey: string;
  stepNumber: string;
  stepTitle: string;
  holdPoint: boolean;
}

export function waitingFor(state: RunState): Waiting[] {
  if (state.status !== 'in_progress') return [];
  const out: Waiting[] = [];
  const first = state.steps.find((s) => s.status === 'pending' || s.status === 'in_progress');
  for (const s of state.steps) {
    if (s.status !== 'pending' && s.status !== 'in_progress') continue;
    if (stepWorkable(state, s)) continue; // behind a hold point, or waiting for a redline
    const at = { stepKey: s.key, stepNumber: s.number, stepTitle: s.step.title, holdPoint: s.step.holdPoint };
    const n = s.previousAttempts.length;
    if (s.unresolvedFailures.length) {
      // Someone already decided against accepting it: the next move is to repeat or fail the step.
      const decided = s.unresolvedFailures.every((k) => s.attempt.deviations.some((d) => d.inputKey === k && d.seq > (s.attempt.values[k]?.at(-1)?.seq ?? 0)));
      if (!decided) out.push({ id: `${s.key}/${n}/deviation/${s.unresolvedFailures.join()}`, kind: 'deviation', roles: ['qa', 'conductor'], not: [], ...at });
      continue;
    }
    if (missingForSignoff(s).length) continue;
    const slot = s.step.signoffs.find((x) => !s.attempt.signatures[x.key]);
    const signed = Object.values(s.attempt.signatures).map((x) => x.id);
    // A step nobody has touched only waits for a signature when it is next in line.
    if (slot && (signed.length || s.status === 'in_progress' || s === first)) out.push({ id: `${s.key}/${n}/${slot.key}`, kind: 'signature', roles: [slot.role], not: signed, ...at });
  }
  for (const r of state.redlines) {
    if (r.status !== 'proposed') continue;
    const s = state.byKey.get(r.targetStepKey);
    const roles = (['conductor', 'qa'] as const).filter((x) => !r.approvals.some((a) => a.role === x));
    if (s) out.push({ id: `redline/${r.id}/${roles.join()}`, kind: 'redline', roles: [...roles], not: r.approvals.map((a) => a.id), stepKey: s.key, stepNumber: s.number, stepTitle: s.step.title, holdPoint: false });
  }
  return out;
}

const ROLE: Record<string, string> = { qa: 'QA', conductor: 'the Test Conductor', approver: 'an Approver', operator: 'an Operator' };
export function waitingText(w: Waiting): string {
  const who = w.roles.map((r) => ROLE[r] ?? r).join(' or ');
  const step = `step ${w.stepNumber}, ${w.stepTitle}`;
  if (w.kind === 'redline') return `A change to ${step} needs approval from ${who}`;
  if (w.kind === 'deviation') return `A value is out of limits in ${step}. It needs a decision from ${who}`;
  return `${w.holdPoint ? 'Hold point: s' : 'S'}${step.slice(1)} needs a signature from ${who}`;
}
