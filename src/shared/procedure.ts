// Procedure-level helpers: comparing two versions, and folding run redlines
// back into the next draft.
import { ProcedureContent as ProcedureContentSchema, canonicalJson, findStep, stepNumbers, type ProcedureContent, type Step } from './schema.ts';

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
  verifies: 'requirements verified',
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
  /** The step in the run just before this change. Without it the whole step is replaced. */
  baseStep?: Step;
}

const same = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

// These say together what a field asks for. A limit from one side with a unit from the other would be a new, wrong requirement.
const MEANING = ['type', 'unit', 'min', 'max', 'nominal', 'expected', 'options', 'formula', 'maxShiftPct'];

/** Put the change from `base` to `next` into `draft`, which may have been changed since. `clash` names what both changed. */
export function mergeStep(draft: Step, base: Step, next: Step): { step: Step; clash: string[] } {
  const clash: string[] = [];
  const fields = (d: any, b: any, n: any, name: (k: string) => string): any => {
    const out: any = { ...d };
    const groups = new Map<string, string[]>();
    for (const k of new Set([...Object.keys(b), ...Object.keys(n), ...Object.keys(d)])) {
      if (k === 'inputs' || k === 'signoffs') continue;
      const g = MEANING.includes(k) ? 'type' : k;
      groups.set(g, [...(groups.get(g) ?? []), k]);
    }
    for (const [g, keys] of groups) {
      const alike = (x: any, y: any) => keys.every((k) => same(x[k], y[k]));
      if (alike(b, n) || alike(d, n)) continue;
      if (!alike(d, b)) clash.push(name(g));
      else for (const k of keys) {
        if (n[k] === undefined) delete out[k];
        else out[k] = structuredClone(n[k]);
      }
    }
    return out;
  };
  const list = (d: any[], b: any[], n: any[], label: (x: any) => string, what: string) => {
    const at = (l: any[], k: string) => l.find((x) => x.key === k);
    const kept = new Map<string, any>();
    for (const x of n) {
      const was = at(b, x.key), now = at(d, x.key);
      if (now) kept.set(x.key, was ? fields(now, was, x, () => label(x)) : now);
      else if (!was) kept.set(x.key, structuredClone(x));
      else if (!same(was, x)) clash.push(label(x)); // changed here, removed in the draft
      if (now && !was && !same(now, x)) clash.push(label(x));
    }
    for (const x of d) {
      if (at(n, x.key)) continue;
      const was = at(b, x.key);
      if (!was) kept.set(x.key, x); // added in the draft
      else if (!same(was, x)) clash.push(label(x)); // removed here, changed in the draft
    }
    // The draft's order stays, unless only the redline moved things.
    const order = (l: any[]) => l.map((x) => x.key).filter((k) => at(b, k) && at(d, k) && at(n, k)).join('\n');
    const moved = order(n) !== order(b);
    if (moved && order(d) !== order(b) && order(d) !== order(n)) clash.push(what);
    const [first, second] = moved ? [n, d] : [d, n];
    const out = first.filter((x) => kept.has(x.key)).map((x) => kept.get(x.key));
    second.forEach((x, i) => {
      if (!kept.has(x.key) || at(first, x.key)) return;
      const before = i ? out.findIndex((o) => o.key === second[i - 1].key) : -1;
      out.splice(i && before < 0 ? out.length : before + 1, 0, kept.get(x.key));
    });
    return out;
  };
  const step = fields(draft, base, next, (k) => FIELD_LABELS[k] ?? k) as Step;
  step.inputs = list(draft.inputs, base.inputs, next.inputs, (x) => `“${x.label}”`, 'order of the fields');
  step.signoffs = list(draft.signoffs, base.signoffs, next.signoffs, () => 'sign-offs', 'order of the sign-offs');
  return { step: { ...step, key: draft.key }, clash: [...new Set(clash)] };
}

/** Can this redline be applied automatically to the given draft? */
export function redlineApplicable(content: ProcedureContent, r: CarriedRedline): { ok: true } | { ok: false; reason: string } {
  const target = findStep(content, r.targetStepKey);
  if (!target) return { ok: false, reason: 'The step this redline refers to is no longer in the draft. Incorporate it by hand, or decline it.' };
  if (r.kind === 'add' && r.newStep && findStep(content, r.newStep.key)) return { ok: false, reason: 'This added step is already in the draft.' };
  if (r.kind === 'modify' && r.newStep && r.baseStep) {
    const { clash } = mergeStep(target.step, r.baseStep, r.newStep);
    if (clash.length) return { ok: false, reason: `The draft and this redline both changed the ${clash.join(', ')} of this step. Edit the step by hand, then mark the redline as incorporated, or decline it.` };
  }
  const check = ProcedureContentSchema.safeParse(applied(content, r, []));
  if (!check.success) return { ok: false, reason: `Together with the draft this redline gives a step that cannot work (${[...new Set(check.error.issues.map((i) => i.message))].slice(0, 3).join('; ')}). Edit the step by hand, then mark the redline as incorporated, or decline it.` };
  return { ok: true };
}

/** Returns a new content object with the redline applied. Throws if not applicable. `earlier`: redlines approved before this one, so that added steps keep the order they had in the run. */
export function applyRedlineToContent(content: ProcedureContent, r: CarriedRedline, earlier: CarriedRedline[] = []): ProcedureContent {
  const check = redlineApplicable(content, r);
  if (!check.ok) throw new Error(check.reason);
  return applied(content, r, earlier);
}

function applied(content: ProcedureContent, r: CarriedRedline, earlier: CarriedRedline[]): ProcedureContent {
  const next: ProcedureContent = structuredClone(content);
  const { section, index } = findStep(next, r.targetStepKey)!;
  if (r.kind === 'modify' && r.newStep) {
    section.steps[index] = r.baseStep ? mergeStep(section.steps[index], r.baseStep, r.newStep).step : { ...structuredClone(r.newStep), key: r.targetStepKey };
  } else if (r.kind === 'delete') {
    section.steps.splice(index, 1);
  } else if (r.kind === 'add' && r.newStep) {
    const after = new Map(earlier.filter((x) => x.kind === 'add' && x.newStep).map((x) => [x.newStep!.key, x.targetStepKey]));
    const follows = (key: string) => {
      const seen = new Set<string>();
      for (let k: string | undefined = after.get(key); k && !seen.has(k); k = after.get(k)) {
        if (k === r.targetStepKey) return true;
        seen.add(k);
      }
      return false;
    };
    let i = index + 1;
    while (section.steps[i] && follows(section.steps[i].key)) i++;
    section.steps.splice(i, 0, structuredClone(r.newStep));
  }
  return next;
}
