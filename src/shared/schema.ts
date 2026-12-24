// Shared data shapes for procedures, used by both the server and the browser.
// A procedure version's content is one JSON document: sections -> steps.
// Every section/step/input/sign-off has a stable `key` that survives edits and
// new versions, so diffs, redlines and run records can follow a step over time.
import { z } from 'zod';
import { checkFormula } from './formula.ts';

export const ROLES = ['admin', 'author', 'approver', 'conductor', 'operator', 'qa', 'viewer', 'instrument'] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  author: 'Author',
  approver: 'Approver',
  conductor: 'Test Conductor',
  operator: 'Operator',
  qa: 'QA',
  viewer: 'Viewer',
  instrument: 'Instrument / script',
};

/** Roles that can fill a sign-off slot on a step. */
export const SIGNOFF_ROLES = ['operator', 'conductor', 'qa', 'approver'] as const;
export const SignoffRole = z.enum(SIGNOFF_ROLES);
export type SignoffRole = z.infer<typeof SignoffRole>;

const key = z.string().min(1).max(64);
const finite = z.number().finite();

export const InputType = z.enum(['number', 'text', 'checkbox', 'select', 'photo', 'calc', 'timer']);
/** A timer's unit, in milliseconds. Its value is the server's clock between Start and Stop. */
export const TIMER_UNITS: Record<string, number> = { s: 1000, min: 60_000, h: 3600_000 };
export type InputType = z.infer<typeof InputType>;

export const InputField = z
  .object({
    key,
    label: z.string().min(1).max(200),
    type: InputType,
    required: z.boolean().default(true),
    unit: z.string().max(20).optional(),
    min: finite.optional(),
    max: finite.optional(),
    nominal: finite.optional(),
    options: z.array(z.string().min(1).max(100)).max(50).optional(),
    expected: z.string().max(100).optional(), // for select: the expected (passing) option
    channel: z.string().max(100).optional(), // live telemetry / instrument channel that can fill this field
    formula: z.string().max(500).optional(), // for calc: arithmetic over this step's numbers, e.g. "{v} * {i}"
    // Stable name for this quantity (e.g. "eps.vbat.rest"), so it can be compared across runs and procedures.
    metric: z.string().max(100).regex(/^[\w.:/-]+$/, 'Measurement names may use letters, digits and . _ : / -').optional(),
    maxShiftPct: finite.positive().max(1000).optional(), // fail if it moves more than this from the baseline run
  })
  .superRefine((f, ctx) => {
    if (f.min !== undefined && f.max !== undefined && f.min > f.max) {
      ctx.addIssue({ code: 'custom', message: `"${f.label}": min is greater than max` });
    }
    if (f.type === 'select' && (!f.options || f.options.length === 0)) {
      ctx.addIssue({ code: 'custom', message: `"${f.label}": a choice list needs at least one option` });
    }
    if (f.type === 'select' && f.expected && f.options && !f.options.includes(f.expected)) {
      ctx.addIssue({ code: 'custom', message: `"${f.label}": expected option is not in the list` });
    }
    if (f.type === 'calc') {
      const r = checkFormula(f.formula ?? '');
      if ('error' in r) ctx.addIssue({ code: 'custom', message: `"${f.label}": ${f.formula ? r.error : 'a calculated field needs a formula'}` });
    }
    if (f.type === 'timer' && !Object.hasOwn(TIMER_UNITS, f.unit ?? '')) ctx.addIssue({ code: 'custom', message: `"${f.label}": a timer counts in s, min or h` });
    if (f.maxShiftPct !== undefined && !f.metric) ctx.addIssue({ code: 'custom', message: `"${f.label}": a shift limit needs a measurement name to find the baseline by` });
  });
export type InputField = z.infer<typeof InputField>;

export const Signoff = z.object({
  key,
  role: SignoffRole,
  label: z.string().max(100).optional(),
});
export type Signoff = z.infer<typeof Signoff>;

export const Callout = z.object({
  level: z.enum(['note', 'caution', 'warning']),
  text: z.string().min(1).max(2000),
});
export type Callout = z.infer<typeof Callout>;

export const Step = z
  .object({
  key,
  title: z.string().min(1).max(300),
  body: z.string().max(20000).default(''),
  callouts: z.array(Callout).max(10).default([]),
  inputs: z.array(InputField).max(50).default([]),
  signoffs: z.array(Signoff).min(1, 'Every step needs at least one sign-off').max(6),
  holdPoint: z.boolean().default(false),
  hazardous: z.boolean().default(false),
    /** Requirement IDs this step gives evidence for, e.g. ["SYS-001"]. */
    verifies: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  })
  .superRefine((s, ctx) => {
    // Two sign-offs with one key would both be closed by one signature.
    const local = new Set<string>();
    for (const k of [...s.inputs, ...s.signoffs].map((x) => x.key)) {
      if (local.has(k)) ctx.addIssue({ code: 'custom', message: `Step "${s.title}" has duplicate field key "${k}"` });
      local.add(k);
    }
    // A calculated field may use the step's numbers and calculated fields above it (so there are no loops).
    const usable = new Set(s.inputs.filter((i) => i.type === 'number').map((i) => i.key));
    for (const f of s.inputs) {
      if (f.type !== 'calc') continue;
      const r = checkFormula(f.formula ?? '');
      if ('refs' in r) {
        if (!r.refs.length) ctx.addIssue({ code: 'custom', message: `"${f.label}": the formula does not use any field` });
        for (const k of r.refs) if (!usable.has(k)) ctx.addIssue({ code: 'custom', message: `"${f.label}": {${k}} is not a number field in this step` });
      }
      usable.add(f.key);
    }
  });
export type Step = z.infer<typeof Step>;

export const Section = z.object({
  key,
  title: z.string().min(1).max(300),
  steps: z.array(Step).max(500),
});
export type Section = z.infer<typeof Section>;

export const ProcedureContent = z
  .object({
    sections: z.array(Section).max(100),
  })
  .superRefine((c, ctx) => {
    const seen = new Set<string>();
    const dup = (k: string, what: string) => {
      if (seen.has(k)) ctx.addIssue({ code: 'custom', message: `Duplicate ${what} key "${k}"` });
      seen.add(k);
    };
    for (const s of c.sections) {
      dup(s.key, 'section');
      for (const st of s.steps) {
        dup(st.key, 'step');
      }
    }
  });
export type ProcedureContent = z.infer<typeof ProcedureContent>;

export const VERSION_STATUSES = ['draft', 'in_review', 'released', 'superseded'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

export const RUN_STATUSES = ['in_progress', 'paused', 'completed', 'aborted'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const Equipment = z.object({
  name: z.string().min(1).max(200),
  id: z.string().trim().max(100).default(''),
  calDue: z.string().trim().max(40).default(''),
  /** Set when picked from the equipment list; the other fields are then filled in by the server. */
  equipmentId: z.string().max(100).optional(),
  /** QA's reason for allowing an instrument whose calibration is expired or unknown. */
  calOverride: z.string().trim().max(500).optional(),
  calOverrideBy: z.string().max(200).optional(),
});
export type Equipment = z.infer<typeof Equipment>;

/** Short random key for new sections/steps/fields (browser and Node both have crypto). */
export function newKey(prefix = 'k'): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return prefix + '_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Deterministic JSON (sorted object keys) so the same content always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return 'null';
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) return '[' + value.map((v) => canonicalJson(v === undefined ? null : v)).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

/** Step numbers like "3.2"; steps added by a redline after 3.2 become "3.2.1", "3.2.2". */
export function stepNumbers(content: ProcedureContent): Map<string, string> {
  const m = new Map<string, string>();
  content.sections.forEach((s, i) => s.steps.forEach((st, j) => m.set(st.key, `${i + 1}.${j + 1}`)));
  return m;
}

export function allSteps(content: ProcedureContent): Step[] {
  return content.sections.flatMap((s) => s.steps);
}

export function findStep(content: ProcedureContent, stepKey: string): { section: Section; step: Step; index: number } | null {
  for (const section of content.sections) {
    const index = section.steps.findIndex((s) => s.key === stepKey);
    if (index >= 0) return { section, step: section.steps[index], index };
  }
  return null;
}
