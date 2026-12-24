// Requirement list and verification matrix. Test evidence is never typed in: it is read
// from runs for record, so the matrix always says what the records say.
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { ID_PATTERN, METHODS } from '../shared/requirements.ts';
import { projectRun, type StepState } from '../shared/run.ts';
import { canonicalJson, stepNumbers, type Step } from '../shared/schema.ts';
import type { User } from './auth.ts';
import { uuid } from './crypto.ts';
import type { Db, Queryable } from './db.ts';
import { audit } from './integrity.ts';
import { loadRunEvents } from './runs.ts';

const fail = (status: 400 | 403 | 404 | 409, message: string) => new HTTPException(status, { message });
const canEdit = (u: User) => ['admin', 'author', 'qa'].some((r) => u.roles.includes(r as any));

const Row = z.object({
  identifier: z.string().trim().regex(ID_PATTERN, 'Use an ID without spaces, commas or quotes'),
  title: z.string().trim().min(1, 'Title is required').max(500),
  text: z.string().trim().max(10000).default(''),
  source: z.string().trim().max(500).default(''),
  methods: z.array(z.enum(METHODS)).max(5).default([]),
});
export const CLOSURES = ['verified', 'waived', 'not_applicable'] as const;

export async function saveRequirements(db: Db, user: User, raw: unknown) {
  if (!canEdit(user)) throw fail(403, 'Only an Author, QA or an Admin can edit requirements.');
  const { rows } = z.object({ rows: z.array(Row).min(1).max(5000) }).parse(raw);
  return db.tx(async (q) => {
    const count = { added: 0, updated: 0, unchanged: 0, reopened: 0 };
    for (const r of rows) {
      const [cur] = await q.query('SELECT * FROM requirements WHERE lower(identifier) = lower($1) FOR UPDATE', [r.identifier]);
      const methods = JSON.stringify(r.methods);
      if (!cur) {
        const id = uuid();
        await q.query('INSERT INTO requirements (id, identifier, title, text, source, methods) VALUES ($1,$2,$3,$4,$5,$6)', [id, r.identifier, r.title, r.text, r.source, methods]);
        await audit(q, user, 'requirement.created', 'requirement', id, r);
        count.added++;
        continue;
      }
      const changes: Record<string, unknown> = {};
      for (const k of ['title', 'text', 'source'] as const) if (cur[k] !== r[k]) changes[k] = { from: cur[k], to: r[k] };
      if (JSON.stringify(cur.methods) !== methods) changes.methods = { from: cur.methods, to: r.methods };
      if (!Object.keys(changes).length) {
        count.unchanged++;
        continue;
      }
      // A closure was an opinion about the old wording, so it does not carry over to new wording.
      const reworded = 'text' in changes || 'title' in changes;
      const reopen = cur.closure && reworded;
      await q.query('UPDATE requirements SET title=$1, text=$2, source=$3, methods=$4, reworded_at=coalesce($5, reworded_at) WHERE id=$6', [r.title, r.text, r.source, methods, reworded ? new Date().toISOString() : null, cur.id]);
      if (reopen) {
        await q.query(`UPDATE requirements SET closure = NULL, closure_note = '', closed_by_name = NULL, closed_at = NULL WHERE id = $1`, [cur.id]);
        changes.closure = { from: cur.closure, to: null };
        count.reopened++;
      }
      await audit(q, user, 'requirement.updated', 'requirement', cur.id, { identifier: cur.identifier, changes });
      count.updated++;
    }
    return count;
  });
}

export async function closeRequirement(db: Db, user: User, id: string, raw: unknown) {
  if (!user.roles.includes('qa')) throw fail(403, 'Only QA can close a requirement without a test.');
  const { closure, note } = z.object({ closure: z.enum(CLOSURES).nullable(), note: z.string().trim().max(2000).default('') }).parse(raw);
  if (closure && note.length < 3) throw fail(400, 'Say what the evidence is, for example the analysis report and its revision.');
  return db.tx(async (q) => {
    const [cur] = await q.query('SELECT * FROM requirements WHERE id = $1 FOR UPDATE', [id]);
    if (!cur) throw fail(404, 'Requirement not found.');
    await q.query('UPDATE requirements SET closure=$1, closure_note=$2, closed_by_name=$3, closed_at=$4 WHERE id=$5', [closure, closure ? note : '', closure ? user.name : null, closure ? new Date().toISOString() : null, id]);
    await audit(q, user, 'requirement.closure', 'requirement', id, { identifier: cur.identifier, from: cur.closure, to: closure, note });
    return { id };
  });
}

export async function deleteRequirement(db: Db, user: User, id: string) {
  if (!canEdit(user)) throw fail(403, 'Only an Author, QA or an Admin can edit requirements.');
  return db.tx(async (q) => {
    const [cur] = await q.query('SELECT * FROM requirements WHERE id = $1 FOR UPDATE', [id]);
    if (!cur) throw fail(404, 'Requirement not found.');
    await q.query('DELETE FROM requirements WHERE id = $1', [id]);
    await audit(q, user, 'requirement.deleted', 'requirement', id, { identifier: cur.identifier, title: cur.title, text: cur.text });
    return { id };
  });
}

/** A unit and everything installed in it, at any depth. */
export async function unitTree(q: Queryable, unitId: string): Promise<{ id: string; serial: string; name: string; part_number: string; status: string; parent_id: string | null; depth: number }[]> {
  return q.query(
    `WITH RECURSIVE t AS (SELECT u.*, 0 AS depth FROM units u WHERE id = $1 UNION ALL SELECT u.*, t.depth + 1 FROM units u JOIN t ON u.parent_id = t.id WHERE t.depth < 20)
     SELECT id, serial, name, part_number, status, parent_id, depth FROM t ORDER BY depth, serial`,
    [unitId],
  );
}

export type EvidenceState = 'pass' | 'deviation' | 'fail' | 'anomaly' | 'running' | 'not_done';
export interface Evidence {
  runId: string;
  runNo: number;
  procedureNumber: string;
  versionNo: number;
  stepNumber: string;
  stepTitle: string;
  unitSerial: string;
  state: EvidenceState;
  at: string | null;
  /** A newer attempt at the same step on the same unit replaces this one. */
  superseded: boolean;
  /** Why a passing result does not settle the requirement by itself. */
  concerns: string[];
}
export type ReqStatus = 'verified' | 'deviation' | 'partial' | 'failed' | 'running' | 'open' | 'waived' | 'not_applicable';

/** `anomaly`: 'open', 'accepted' (closed by QA as use-as-is), or undefined. */
function stateOf(s: StepState, runStatus: string, anomaly?: string): EvidenceState {
  if (anomaly === 'open') return 'anomaly';
  // Skipping, repeating or stopping after a failure does not make the failure go away.
  if (s.status === 'failed' || s.priorFailure) return anomaly === 'accepted' ? 'deviation' : 'fail';
  if (s.status === 'skipped' || s.status === 'deleted') return s.unresolvedFailures.length ? 'fail' : 'not_done';
  if (runStatus === 'in_progress' || runStatus === 'paused') return 'running';
  if (s.unresolvedFailures.length) return 'fail';
  if (runStatus !== 'completed' || s.status !== 'complete') return 'not_done';
  return s.attempt.deviations.length ? 'deviation' : 'pass';
}

/** When a step last said something: its closing signature or outcome, or else its latest entry. */
function decidedAt(s: StepState): string | null {
  const times = (a: StepState['attempt']) => {
    const closing = [...Object.values(a.signatures), ...(a.outcome ? [a.outcome] : [])];
    return (closing.length ? closing : [...Object.values(a.values).flat(), ...a.attachments]).map((x) => x.at).sort();
  };
  for (const a of [s.attempt, ...[...s.previousAttempts].reverse()]) {
    const t = times(a).pop();
    if (t) return t;
  }
  return null;
}
/** What the step checks. Wording can improve between versions without a new test; this cannot. */
const checks = (s: Pick<Step, 'inputs'>) => canonicalJson(s.inputs.map(({ label, ...f }) => (void label, f)));

export async function verificationMatrix(q: Queryable, unitId: string | null) {
  const units = unitId ? await unitTree(q, unitId) : [];
  if (unitId && !units.length) throw fail(404, 'Unit not found.');
  const reqs = await q.query('SELECT * FROM requirements');
  reqs.sort((a, b) => a.identifier.localeCompare(b.identifier, 'en', { numeric: true, sensitivity: 'base' }));
  const runs = await q.query(
    `SELECT r.id, r.run_no, r.status, r.version_no, r.unit_id, r.unit_serial, r.phase, r.procedure_id, r.content, p.number AS procedure_number
     FROM runs r JOIN procedures p ON p.id = r.procedure_id
     WHERE NOT r.dry_run ${unitId ? 'AND r.unit_id = ANY($1)' : ''} ORDER BY r.run_no`,
    unitId ? [units.map((u) => u.id)] : [],
  );
  const anomalies = await q.query(`SELECT run_id, step_key, status, disposition FROM anomalies WHERE run_id IS NOT NULL AND step_key IS NOT NULL AND (status <> 'closed' OR disposition = 'use_as_is')`);
  const openAt = new Map<string, string>();
  for (const a of anomalies) {
    const k = `${a.run_id}\n${a.step_key}`;
    if (a.status !== 'closed') openAt.set(k, 'open');
    else if (!openAt.has(k)) openAt.set(k, 'accepted');
  }
  // Anomalies that belong to no step cannot be tied to a requirement, so they are listed beside the matrix.
  const loose = await q.query(
    `SELECT a.id, a.number, a.title, a.severity, u.serial, r.run_no FROM anomalies a LEFT JOIN units u ON u.id = a.unit_id LEFT JOIN runs r ON r.id = a.run_id
     WHERE a.status <> 'closed' AND a.step_key IS NULL ${unitId ? 'AND (a.unit_id = ANY($1) OR r.unit_id = ANY($1))' : ''} ORDER BY a.number`,
    unitId ? [units.map((u) => u.id)] : [],
  );
  const planned = new Map<string, { step: string; procedureNumber: string; versionId: string; stepNumber: string; stepTitle: string }[]>();
  const released = new Map<string, { no: number; checks: string }>();
  const versions = await q.query(`SELECT v.id, v.version_no, v.content, v.procedure_id, p.number FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id WHERE v.status = 'released' ORDER BY p.number`);
  for (const v of versions) {
    const nums = stepNumbers(v.content);
    for (const s of v.content.sections.flatMap((x: any) => x.steps)) {
      if (s.verifies?.length) released.set(`${v.procedure_id}\n${s.key}`, { no: v.version_no, checks: checks(s) });
      for (const r of s.verifies ?? []) {
        const id = r.toLowerCase();
        planned.set(id, [...(planned.get(id) ?? []), { step: `${v.procedure_id}\n${s.key}`, procedureNumber: v.number, versionId: v.id, stepNumber: nums.get(s.key) ?? '', stepTitle: s.title }]);
      }
    }
  }
  const found = new Map<string, (Evidence & { slot: string; step: string; unitId: string | null })[]>();
  for (const r of runs) {
    const events = await loadRunEvents(q, r.id);
    // redlines can add a "verifies" link, so look at the text of both
    if (!JSON.stringify(r.content).includes('"verifies"') && !events.some((e) => e.type === 'redline_proposed' && JSON.stringify(e.payload).includes('"verifies"'))) continue;
    const state = projectRun(r.content, events);
    for (const s of state.steps) {
      const anomaly = openAt.get(`${r.id}\n${s.key}`);
      if (s.status === 'pending' && !s.priorFailure && anomaly !== 'open') continue; // nothing happened, so there is nothing to say
      const concerns: string[] = [];
      const rel = released.get(`${r.procedure_id}\n${s.key}`);
      if (rel && s.step.verifies?.length && rel.checks !== checks(s.step)) concerns.push(`tested to different fields or limits than the released version ${rel.no}`);
      // The baseline run itself has nothing earlier to be compared with.
      if (r.phase !== 'baseline' && s.step.inputs.some((f) => f.maxShiftPct !== undefined && s.evaluations[f.key]?.state === 'pass' && !('shift' in s.evaluations[f.key] && (s.evaluations[f.key] as any).shift))) concerns.push('the change from the baseline was not checked, because the run had no baseline value');
      for (const v of s.step.verifies ?? []) {
        const id = v.toLowerCase();
        const step = `${r.procedure_id}\n${s.key}`;
        const list = found.get(id) ?? [];
        list.push({ runId: r.id, runNo: r.run_no, procedureNumber: r.procedure_number, versionNo: r.version_no, stepNumber: s.number, stepTitle: s.step.title, unitSerial: r.unit_serial, state: stateOf(s, r.status, anomaly), at: decidedAt(s), superseded: false, concerns, unitId: r.unit_id, slot: `${step}\n${r.unit_id ?? r.unit_serial}`, step });
        found.set(id, list);
      }
    }
  }
  const rows = reqs.map((r) => {
    const id = r.identifier.toLowerCase();
    const ev = (found.get(id) ?? []).map((e) => ({ ...e, concerns: [...e.concerns] })).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '') || a.runNo - b.runNo);
    // The latest result for each step on each unit decides, by when it was signed or failed: a
    // run with a lower number can finish later. A step that was not done says nothing, and a
    // rerun that is still going does not undo a finished result.
    const latest = new Map<string, (typeof ev)[number]>();
    for (const e of ev) if (e.state !== 'not_done' && (e.state !== 'running' || (latest.get(e.slot)?.state ?? 'running') === 'running')) latest.set(e.slot, e);
    for (const e of ev) {
      e.superseded = e.state !== 'not_done' && e.state !== 'running' && latest.get(e.slot) !== e;
      if (r.reworded_at && e.at && new Date(e.at) < new Date(r.reworded_at)) e.concerns.push('the requirement was reworded after this test');
      if (e.state !== 'pass' && e.state !== 'deviation') e.concerns = [];
    }
    const now = [...latest.values()];
    const has = (...s: EvidenceState[]) => now.some((e) => s.includes(e.state));
    const good = now.filter((e) => (e.state === 'pass' || e.state === 'deviation') && !e.concerns.length);
    const plan = planned.get(id) ?? [];
    const waiting = plan.filter((p) => !good.some((e) => e.step === p.step));
    const gaps = new Set<string>();
    for (const e of now) for (const c of e.concerns) gaps.add(`RUN-${String(e.runNo).padStart(4, '0')} step ${e.stepNumber}: ${c}.`);
    for (const p of waiting) if (!now.some((e) => e.step === p.step)) gaps.add(`${p.procedureNumber} step ${p.stepNumber} has no result yet.`);
    // Two of the same board in one satellite: testing one says nothing about the other.
    for (const e of good) {
      const part = units.find((u) => u.id === e.unitId)?.part_number.trim().toLowerCase();
      if (!part) continue;
      for (const u of units) if (u.id !== e.unitId && u.status !== 'scrapped' && u.part_number.trim().toLowerCase() === part && !good.some((g) => g.step === e.step && g.unitId === u.id)) gaps.add(`${u.serial} has the same part number as ${e.unitSerial}, but no passing result of its own.`);
    }
    // A run can show a test, inspection or demonstration. Analysis and design review need QA to record them.
    const papers = (r.methods as string[]).filter((m) => m === 'analysis' || m === 'review');
    if (good.length && papers.length) gaps.add(`It also needs ${papers.join(' and ')}. QA records that by closing the requirement.`);
    let status: ReqStatus = 'open';
    if (has('fail', 'anomaly')) status = 'failed'; // a failed test is shown even if QA closed the requirement earlier
    else if (r.closure) status = r.closure;
    else if (has('running')) status = 'running';
    else if (has('pass', 'deviation')) status = gaps.size ? 'partial' : has('deviation') ? 'deviation' : 'verified';
    return {
      id: r.id as string,
      identifier: r.identifier as string,
      title: r.title as string,
      text: r.text as string,
      source: r.source as string,
      methods: r.methods as string[],
      status,
      /** Why it is not, or only partly, verified. */
      gaps: status === 'partial' ? [...gaps] : status === 'open' ? (plan.length ? [...gaps] : ['No released procedure names this requirement.']) : [],
      closure: r.closure ? { closure: r.closure as string, note: r.closure_note as string, by: r.closed_by_name as string, at: r.closed_at as string } : null,
      evidence: ev.map(({ slot, step, unitId: u, ...e }) => (void slot, void step, void u, e)).reverse(),
      planned: plan.map(({ step, ...p }) => ({ ...p, done: !waiting.some((w) => w.step === step) })),
    };
  });
  const known = new Set(rows.map((r) => r.identifier.toLowerCase()));
  const unknown = [...new Set([...found.keys(), ...planned.keys()])].filter((k) => !known.has(k)).map((k) => k.toUpperCase()).sort();
  const counts = Object.fromEntries((['verified', 'deviation', 'partial', 'failed', 'running', 'open', 'waived', 'not_applicable'] as ReqStatus[]).map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<ReqStatus, number>;
  const looseAnomalies = loose.map((a) => ({ id: a.id as string, code: `AR-${String(a.number).padStart(4, '0')}`, title: a.title as string, severity: a.severity as string, unitSerial: (a.serial ?? '') as string, runNo: (a.run_no ?? null) as number | null }));
  return { rows, counts, unknown, looseAnomalies };
}
export type Matrix = Awaited<ReturnType<typeof verificationMatrix>>;
