// Procedure-level helpers: comparing two versions, and folding run redlines
// back into the next draft.
import { canonicalJson, findStep, stepNumbers, type ProcedureContent, type Step } from './schema.ts';

export type StepChange =
  | { kind: 'added'; key: string; number: string; title: string }
  | { kind: 'removed'; key: string; number: string; title: string }
  | { kind: 'modified'; key: string; number: string; oldNumber: string; title: string; fields: string[] }
  | { kind: 'moved'; key: string; number: string; oldNumber: string; title: string };

export interface ContentDiff {
  changes: StepChange[];
  sectionsAdded: string[];
  sectionsRemoved: string[];
  sectionsRenamed: { from: string; to: string }[];
}

const FIELD_LABELS: Record<string, string> = {
  title: 'title',
  body: 'instructions',
  callouts: 'notes/cautions/warnings',
  inputs: 'data fields or limits',
  signoffs: 'sign-offs',
  holdPoint: 'hold point',
  hazardous: 'hazard flag',
};

export function diffContent(oldC: ProcedureContent, newC: ProcedureContent): ContentDiff {
  const oldNums = stepNumbers(oldC);
  const newNums = stepNumbers(newC);
  const oldSteps = new Map<string, Step>();
  oldC.sections.forEach((s) => s.steps.forEach((st) => oldSteps.set(st.key, st)));
  const newSteps = new Map<string, Step>();
  newC.sections.forEach((s) => s.steps.forEach((st) => newSteps.set(st.key, st)));

  const changes: StepChange[] = [];
  for (const [k, st] of newSteps) {
    const prev = oldSteps.get(k);
    if (!prev) {
      changes.push({ kind: 'added', key: k, number: newNums.get(k)!, title: st.title });
      continue;
    }
    const fields = (Object.keys(FIELD_LABELS) as (keyof Step)[]).filter((f) => canonicalJson(prev[f] ?? null) !== canonicalJson(st[f] ?? null)).map((f) => FIELD_LABELS[f]);
    if (fields.length) changes.push({ kind: 'modified', key: k, number: newNums.get(k)!, oldNumber: oldNums.get(k)!, title: st.title, fields });
    else if (oldNums.get(k) !== newNums.get(k)) changes.push({ kind: 'moved', key: k, number: newNums.get(k)!, oldNumber: oldNums.get(k)!, title: st.title });
  }
  for (const [k, st] of oldSteps) if (!newSteps.has(k)) changes.push({ kind: 'removed', key: k, number: oldNums.get(k)!, title: st.title });

  const oldSec = new Map(oldC.sections.map((s) => [s.key, s.title]));
  const newSec = new Map(newC.sections.map((s) => [s.key, s.title]));
  const sectionsAdded = [...newSec].filter(([k]) => !oldSec.has(k)).map(([, t]) => t);
  const sectionsRemoved = [...oldSec].filter(([k]) => !newSec.has(k)).map(([, t]) => t);
  const sectionsRenamed = [...newSec].filter(([k, t]) => oldSec.has(k) && oldSec.get(k) !== t).map(([k, t]) => ({ from: oldSec.get(k)!, to: t }));

  const order = (c: StepChange) => c.number.split('.').map(Number);
  changes.sort((a, b) => {
    const x = order(a);
    const y = order(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
    return 0;
  });
  return { changes, sectionsAdded, sectionsRemoved, sectionsRenamed };
}

export interface CarriedRedline {
  redlineId: string;
  kind: 'modify' | 'add' | 'delete';
  targetStepKey: string;
  newStep?: Step;
}

/** Can this redline be applied automatically to the given draft? */
export function redlineApplicable(content: ProcedureContent, r: CarriedRedline): { ok: true } | { ok: false; reason: string } {
  const target = findStep(content, r.targetStepKey);
  if (!target) return { ok: false, reason: 'The step this redline refers to is no longer in the draft. Incorporate it by hand, or decline it.' };
  if (r.kind === 'add' && r.newStep && findStep(content, r.newStep.key)) return { ok: false, reason: 'This added step is already in the draft.' };
  return { ok: true };
}

/** Returns a new content object with the redline applied. Throws if not applicable. */
export function applyRedlineToContent(content: ProcedureContent, r: CarriedRedline): ProcedureContent {
  const check = redlineApplicable(content, r);
  if (!check.ok) throw new Error(check.reason);
  const next: ProcedureContent = structuredClone(content);
  const loc = findStep(next, r.targetStepKey)!;
  if (r.kind === 'modify' && r.newStep) {
    loc.section.steps[loc.index] = { ...structuredClone(r.newStep), key: r.targetStepKey };
  } else if (r.kind === 'delete') {
    loc.section.steps.splice(loc.index, 1);
  } else if (r.kind === 'add' && r.newStep) {
    loc.section.steps.splice(loc.index + 1, 0, structuredClone(r.newStep));
  }
  return next;
}
