// Procedures, versions, review/approval, and folding redlines into drafts.
import { exampleSteps } from '../shared/templates.ts';
import { HTTPException } from 'hono/http-exception';
import { ProcedureContent, newKey, type VersionStatus } from '../shared/schema.ts';
import { applyRedlineToContent, diffContent, redlineApplicable, type CarriedRedline } from '../shared/procedure.ts';
import { projectRun, type RunEvent } from '../shared/run.ts';
import type { User } from './auth.ts';
import type { Db, Queryable } from './db.ts';
import { audit, contentHash } from './integrity.ts';
import { loadRunEvents } from './runs.ts';
import { uuid } from './crypto.ts';

const LOCK_MS = 120_000;
/** Roles whose approval is required to release a version (each from a different person). */
export const REQUIRED_APPROVAL_ROLES = ['approver', 'qa'] as const;

const fail = (status: 400 | 403 | 404 | 409, message: string) => new HTTPException(status, { message });
const uid = () => uuid();

export function starterContent(): ProcedureContent {
  return {
    sections: [
      {
        key: newKey('sec'),
        title: 'Preparation',
        steps: [
          {
            key: newKey('st'),
            title: 'First step',
            body: 'Describe what the operator should do.',
            callouts: [],
            inputs: [],
            signoffs: [{ key: newKey('so'), role: 'operator' }],
            holdPoint: false,
            hazardous: false,
          },
        ],
      },
    ],
  };
}

function versionSummary(v: any) {
  return {
    id: v.id,
    procedureId: v.procedure_id,
    versionNo: v.version_no,
    status: v.status as VersionStatus,
    contentHash: v.content_hash,
    changeSummary: v.change_summary,
    basedOnVersionId: v.based_on_version_id,
    createdBy: v.created_by,
    createdByName: v.created_by_name,
    createdAt: v.created_at,
    updatedAt: v.updated_at,
    submittedBy: v.submitted_by,
    submittedByName: v.submitted_by_name,
    submittedAt: v.submitted_at,
    reviewRound: v.review_round,
    releasedAt: v.released_at,
    supersededAt: v.superseded_at,
    lockedBy: v.locked_by && v.locked_at && Date.now() - new Date(v.locked_at).getTime() < LOCK_MS ? v.locked_by : null,
    lockedByName: v.locked_by && v.locked_at && Date.now() - new Date(v.locked_at).getTime() < LOCK_MS ? v.locked_by_name : null,
  };
}

const VERSION_SELECT = `SELECT v.*, cu.name AS created_by_name, su.name AS submitted_by_name, lu.name AS locked_by_name
  FROM procedure_versions v
  JOIN users cu ON cu.id = v.created_by
  LEFT JOIN users su ON su.id = v.submitted_by
  LEFT JOIN users lu ON lu.id = v.locked_by`;

export async function createProcedure(db: Db, user: User, input: { number: string; title: string; description?: string }) {
  const number = input.number.trim();
  const title = input.title.trim();
  if (!number || !title) throw fail(400, 'Procedure number and title are required.');
  return db.tx(async (q) => {
    const exists = await q.query('SELECT 1 FROM procedures WHERE lower(number) = lower($1)', [number]);
    if (exists.length) throw fail(409, `Procedure number ${number} is already used.`);
    const id = uid();
    await q.query('INSERT INTO procedures (id, number, title, description, created_by) VALUES ($1,$2,$3,$4,$5)', [id, number, title, input.description?.trim() ?? '', user.id]);
    const content = starterContent();
    const vid = uid();
    await q.query(
      `INSERT INTO procedure_versions (id, procedure_id, version_no, status, content, content_hash, created_by) VALUES ($1,$2,1,'draft',$3,$4,$5)`,
      [vid, id, JSON.stringify(content), contentHash(content), user.id],
    );
    await audit(q, user, 'procedure.created', 'procedure', id, { number, title });
    return { id, draftVersionId: vid };
  });
}

export async function updateProcedure(db: Db, user: User, id: string, input: { title?: string; description?: string }) {
  await db.tx(async (q) => {
    const [p] = await q.query('SELECT * FROM procedures WHERE id = $1', [id]);
    if (!p) throw fail(404, 'Procedure not found.');
    const title = input.title?.trim() || p.title;
    const description = input.description?.trim() ?? p.description;
    await q.query('UPDATE procedures SET title = $1, description = $2 WHERE id = $3', [title, description, id]);
    await audit(q, user, 'procedure.updated', 'procedure', id, { title, description });
  });
}

export async function listProcedures(db: Db) {
  const procs = await db.query(`SELECT p.*, u.name AS created_by_name FROM procedures p JOIN users u ON u.id = p.created_by ORDER BY p.number`);
  const versions = await db.query(`SELECT id, procedure_id, version_no, status, released_at, updated_at FROM procedure_versions ORDER BY version_no`);
  const runCounts = await db.query(`SELECT procedure_id, count(*)::int AS n, sum(CASE WHEN status IN ('in_progress','paused') THEN 1 ELSE 0 END)::int AS active FROM runs GROUP BY procedure_id`);
  return procs.map((p) => {
    const vs = versions.filter((v) => v.procedure_id === p.id);
    const released = vs.filter((v) => v.status === 'released').pop();
    const working = vs.find((v) => v.status === 'draft' || v.status === 'in_review');
    const rc = runCounts.find((r) => r.procedure_id === p.id);
    return {
      id: p.id,
      number: p.number,
      title: p.title,
      description: p.description,
      createdByName: p.created_by_name,
      released: released ? { id: released.id, versionNo: released.version_no, releasedAt: released.released_at } : null,
      working: working ? { id: working.id, versionNo: working.version_no, status: working.status, updatedAt: working.updated_at } : null,
      runs: rc?.n ?? 0,
      activeRuns: rc?.active ?? 0,
    };
  });
}

export async function getProcedure(db: Db, id: string) {
  const [p] = await db.query(`SELECT p.*, u.name AS created_by_name FROM procedures p JOIN users u ON u.id = p.created_by WHERE p.id = $1`, [id]);
  if (!p) throw fail(404, 'Procedure not found.');
  const versions = (await db.query(`${VERSION_SELECT} WHERE v.procedure_id = $1 ORDER BY v.version_no DESC`, [id])).map(versionSummary);
  const approvals = await db.query(
    `SELECT a.* FROM approvals a JOIN procedure_versions v ON v.id = a.version_id WHERE v.procedure_id = $1 ORDER BY a.signed_at`,
    [id],
  );
  const runs = await db.query(
    `SELECT r.id, r.run_no, r.title, r.unit_serial, r.dry_run, r.version_no, r.status, r.result, r.started_at, r.ended_at, u.name AS started_by_name
     FROM runs r JOIN users u ON u.id = r.started_by WHERE r.procedure_id = $1 ORDER BY r.run_no DESC`,
    [id],
  );
  // Approved permanent changes that people running the released version will not see.
  const [rel] = await db.query(`SELECT id, content FROM procedure_versions WHERE procedure_id = $1 AND status = 'released'`, [id]);
  let missing: CarriedRedlineOut[] = [];
  if (rel) {
    const waiting = await db.query(`SELECT d.redline_id FROM redline_dispositions d JOIN procedure_versions v ON v.id = d.version_id WHERE v.procedure_id = $1 AND v.status IN ('draft', 'in_review') AND d.decision = 'incorporated'`, [id]);
    missing = await carriedRedlines(db, id, rel.content, undefined, new Set(waiting.map((w) => w.redline_id)));
  }
  return {
    redlinesNotReleased: missing.map((r) => ({ runNo: r.runNo, runId: r.runId, step: r.targetNumber, reason: r.reason })),
    procedure: { id: p.id, number: p.number, title: p.title, description: p.description, createdByName: p.created_by_name, createdAt: p.created_at },
    versions: versions.map((v) => ({ ...v, approvals: approvals.filter((a) => a.version_id === v.id).map(approvalOut) })),
    runs: runs.map(runSummaryOut),
  };
}

export function runSummaryOut(r: any) {
  return {
    id: r.id,
    runNo: r.run_no,
    title: r.title,
    unitSerial: r.unit_serial,
    dryRun: r.dry_run,
    versionNo: r.version_no,
    status: r.status,
    result: r.result,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    startedByName: r.started_by_name,
    procedureNumber: r.procedure_number,
    procedureTitle: r.procedure_title,
    procedureId: r.procedure_id,
    unitId: r.unit_id ?? null,
    retestOf: r.retest_of ?? null,
    phase: r.phase ?? null,
  };
}

function approvalOut(a: any) {
  return {
    id: a.id,
    versionId: a.version_id,
    reviewRound: a.review_round,
    userId: a.user_id,
    userName: a.user_name,
    role: a.role,
    decision: a.decision,
    comment: a.comment,
    contentHash: a.content_hash,
    signedAt: a.signed_at,
  };
}

async function loadVersionRow(q: Queryable, id: string, forUpdate = false) {
  const [v] = await q.query(`SELECT * FROM procedure_versions WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`, [id]);
  if (!v) throw fail(404, 'Version not found.');
  return v;
}

export async function getVersion(db: Db, id: string) {
  const [v] = await db.query(`${VERSION_SELECT} WHERE v.id = $1`, [id]);
  if (!v) throw fail(404, 'Version not found.');
  const [p] = await db.query('SELECT id, number, title, description FROM procedures WHERE id = $1', [v.procedure_id]);
  const approvals = (await db.query('SELECT * FROM approvals WHERE version_id = $1 ORDER BY signed_at', [id])).map(approvalOut);
  // Compare against the version this was based on (or the latest released one).
  let baseline: any = null;
  if (v.based_on_version_id) [baseline] = await db.query('SELECT id, version_no, content FROM procedure_versions WHERE id = $1', [v.based_on_version_id]);
  const diff = baseline ? diffContent(baseline.content, v.content) : null;
  const carried = v.status === 'draft' || v.status === 'in_review' ? await carriedRedlines(db, v.procedure_id, v.content, v.id) : [];
  return {
    procedure: p,
    version: { ...versionSummary(v), content: v.content as ProcedureContent },
    approvals,
    requiredApprovalRoles: REQUIRED_APPROVAL_ROLES,
    baseline: baseline ? { id: baseline.id, versionNo: baseline.version_no } : null,
    diff,
    carriedRedlines: carried,
    /** Known requirement IDs, so a mistyped one can be pointed out before release. */
    requirementIds: v.status === 'draft' || v.status === 'in_review' ? (await db.query('SELECT identifier FROM requirements')).map((r) => r.identifier as string) : [],
  };
}

export async function compareVersions(db: Db, aId: string, bId: string) {
  const [a] = await db.query('SELECT id, version_no, content, procedure_id FROM procedure_versions WHERE id = $1', [aId]);
  const [b] = await db.query('SELECT id, version_no, content, procedure_id FROM procedure_versions WHERE id = $1', [bId]);
  if (!a || !b) throw fail(404, 'Version not found.');
  return { from: { id: a.id, versionNo: a.version_no }, to: { id: b.id, versionNo: b.version_no }, diff: diffContent(a.content, b.content) };
}

export async function createDraft(db: Db, user: User, procedureId: string, fromVersionId?: string) {
  return db.tx(async (q) => {
    const [p] = await q.query('SELECT * FROM procedures WHERE id = $1 FOR UPDATE', [procedureId]);
    if (!p) throw fail(404, 'Procedure not found.');
    const open = await q.query(`SELECT version_no FROM procedure_versions WHERE procedure_id = $1 AND status IN ('draft','in_review')`, [procedureId]);
    if (open.length) throw fail(409, `Version ${open[0].version_no} is already open for editing or review. Finish it first.`);
    let base: any;
    if (fromVersionId) [base] = await q.query('SELECT * FROM procedure_versions WHERE id = $1 AND procedure_id = $2', [fromVersionId, procedureId]);
    else [base] = await q.query(`SELECT * FROM procedure_versions WHERE procedure_id = $1 AND status = 'released' ORDER BY version_no DESC LIMIT 1`, [procedureId]);
    if (!base) [base] = await q.query(`SELECT * FROM procedure_versions WHERE procedure_id = $1 ORDER BY version_no DESC LIMIT 1`, [procedureId]);
    const [{ max }] = await q.query('SELECT coalesce(max(version_no), 0)::int AS max FROM procedure_versions WHERE procedure_id = $1', [procedureId]);
    const id = uid();
    const content = base ? base.content : starterContent();
    await q.query(
      `INSERT INTO procedure_versions (id, procedure_id, version_no, status, content, content_hash, based_on_version_id, created_by)
       VALUES ($1,$2,$3,'draft',$4,$5,$6,$7)`,
      [id, procedureId, max + 1, JSON.stringify(content), contentHash(content), base?.id ?? null, user.id],
    );
    await audit(q, user, 'version.draft_created', 'version', id, { procedureId, versionNo: max + 1, basedOn: base?.version_no ?? null });
    return { id };
  });
}

function lockHeldByOther(v: any, user: User): boolean {
  return !!(v.locked_by && v.locked_by !== user.id && v.locked_at && Date.now() - new Date(v.locked_at).getTime() < LOCK_MS);
}

export async function acquireLock(db: Db, user: User, versionId: string) {
  return db.tx(async (q) => {
    const v = await loadVersionRow(q, versionId, true);
    if (v.status !== 'draft') throw fail(409, 'Only drafts can be edited.');
    if (lockHeldByOther(v, user)) {
      const [u] = await q.query('SELECT name FROM users WHERE id = $1', [v.locked_by]);
      throw fail(409, `${u?.name ?? 'Someone'} is editing this draft right now.`);
    }
    await q.query('UPDATE procedure_versions SET locked_by = $1, locked_at = now() WHERE id = $2', [user.id, versionId]);
    return { ok: true };
  });
}

export async function releaseLock(db: Db, user: User, versionId: string) {
  await db.query('UPDATE procedure_versions SET locked_by = NULL, locked_at = NULL WHERE id = $1 AND locked_by = $2', [versionId, user.id]);
}

export async function saveContent(db: Db, user: User, versionId: string, rawContent: unknown, changeSummary?: string, baseHash?: string) {
  const parsed = ProcedureContent.safeParse(rawContent);
  if (!parsed.success) throw fail(400, 'The procedure has problems: ' + parsed.error.issues.map((i) => i.message).join('; '));
  const content = parsed.data;
  return db.tx(async (q) => {
    const v = await loadVersionRow(q, versionId, true);
    if (v.status !== 'draft') throw fail(409, `This version is ${v.status.replace('_', ' ')} and can no longer be edited.`);
    if (lockHeldByOther(v, user)) throw fail(409, 'Someone else is editing this draft.');
    // A laptop that slept past its lock must not put its old copy over someone else's newer work.
    if (baseHash && baseHash !== v.content_hash) throw fail(409, 'This draft was changed somewhere else after you opened it, so your last edits were not saved. Copy what you need from this page, then reload it.');
    const hash = contentHash(content);
    await q.query(
      `UPDATE procedure_versions SET content = $1, content_hash = $2, change_summary = coalesce($3, change_summary), updated_at = now(), locked_by = $4, locked_at = now() WHERE id = $5`,
      [JSON.stringify(content), hash, changeSummary ?? null, user.id, versionId],
    );
    if (hash !== v.content_hash) await audit(q, user, 'version.edited', 'version', versionId, { versionNo: v.version_no, contentHash: hash });
    return { contentHash: hash };
  });
}

export async function deleteDraft(db: Db, user: User, versionId: string) {
  await db.tx(async (q) => {
    const v = await loadVersionRow(q, versionId, true);
    if (v.status !== 'draft') throw fail(409, 'Only drafts can be discarded.');
    const used = await q.query('SELECT 1 FROM runs WHERE version_id = $1 LIMIT 1', [versionId]);
    const disp = await q.query('SELECT 1 FROM redline_dispositions WHERE version_id = $1 LIMIT 1', [versionId]);
    const appr = await q.query('SELECT 1 FROM approvals WHERE version_id = $1 LIMIT 1', [versionId]);
    if (used.length || disp.length || appr.length) throw fail(409, 'This draft has dry runs, reviews or redline decisions recorded against it, so it is kept for the record.');
    const others = await q.query('SELECT 1 FROM procedure_versions WHERE procedure_id = $1 AND id <> $2 LIMIT 1', [v.procedure_id, versionId]);
    if (!others.length) throw fail(409, 'This is the only version of the procedure.');
    await q.query('DELETE FROM procedure_versions WHERE id = $1', [versionId]);
    await audit(q, user, 'version.draft_discarded', 'version', versionId, { versionNo: v.version_no });
  });
}

export async function submitForReview(db: Db, user: User, versionId: string, changeSummary: string) {
  if (!changeSummary?.trim()) throw fail(400, 'Describe what changed in this version.');
  return db.tx(async (q) => {
    const v = await loadVersionRow(q, versionId, true);
    if (v.status !== 'draft') throw fail(409, 'Only drafts can be sent for review.');
    const content = ProcedureContent.parse(v.content);
    if (!content.sections.some((s) => s.steps.length)) throw fail(400, 'The procedure has no steps.');
    const examples = exampleSteps(content);
    if (examples.length) throw fail(409, `Some steps still have template values marked EXAMPLE: ${examples.slice(0, 5).map((t) => `"${t}"`).join(', ')}${examples.length > 5 ? ` and ${examples.length - 5} more` : ''}. Check each against your own requirement document, then delete the word EXAMPLE.`);
    // Runs are compared by measurement name, so within one procedure a name has to mean one reading.
    const names = new Map<string, string>();
    for (const s of content.sections.flatMap((x: any) => x.steps)) for (const f of s.inputs) {
      if (!f.metric) continue;
      if (names.has(f.metric)) throw fail(409, `The measurement name "${f.metric}" is used twice, in "${names.get(f.metric)}" and "${s.title}". Give each reading its own name, for example "${f.metric}.hot".`);
      names.set(f.metric, s.title);
    }
    const open = (await carriedRedlines(q, v.procedure_id, content, v.id)).filter((r) => !r.disposition);
    if (open.length) throw fail(409, `${open.length} redline(s) from earlier runs still need a decision (incorporate or decline) before review.`);
    await q.query(
      `UPDATE procedure_versions SET status = 'in_review', change_summary = $1, submitted_by = $2, submitted_at = now(), review_round = review_round + 1, locked_by = NULL, locked_at = NULL, updated_at = now() WHERE id = $3`,
      [changeSummary.trim(), user.id, versionId],
    );
    await audit(q, user, 'version.submitted', 'version', versionId, { versionNo: v.version_no, contentHash: v.content_hash, round: v.review_round + 1 });
  });
}

export async function withdrawFromReview(db: Db, user: User, versionId: string) {
  await db.tx(async (q) => {
    const v = await loadVersionRow(q, versionId, true);
    if (v.status !== 'in_review') throw fail(409, 'This version is not in review.');
    await q.query(`UPDATE procedure_versions SET status = 'draft', updated_at = now() WHERE id = $1`, [versionId]);
    await audit(q, user, 'version.withdrawn', 'version', versionId, { versionNo: v.version_no });
  });
}

/** Record an approval or rejection (an electronic signature over the content hash). */
export async function decide(
  db: Db,
  signer: User,
  versionId: string,
  input: { decision: 'approve' | 'reject'; role: string; comment?: string },
  authMethod: string,
) {
  return db.tx(async (q) => {
    const v = await loadVersionRow(q, versionId, true);
    if (v.status !== 'in_review') throw fail(409, 'This version is not waiting for review.');
    if (!(REQUIRED_APPROVAL_ROLES as readonly string[]).includes(input.role)) throw fail(400, 'Unknown approval role.');
    if (!signer.roles.includes(input.role as any)) throw fail(403, `You do not have the ${input.role === 'qa' ? 'QA' : 'Approver'} role.`);
    if (v.submitted_by === signer.id) throw fail(403, 'You submitted this version, so you cannot also approve it. Someone else must review it.');
    if (input.decision === 'approve') {
      // Independent review: anyone who changed this version's text cannot approve it, whoever submitted it.
      const edited = await q.query(`SELECT 1 FROM audit_events WHERE entity_type = 'version' AND entity_id = $1 AND actor_id = $2 AND action IN ('version.edited','redline.incorporated') LIMIT 1`, [versionId, signer.id]);
      if (edited.length) throw fail(403, 'You edited this version, so you cannot also approve it. Someone else must review it.');
    }
    if (input.decision === 'reject' && !input.comment?.trim()) throw fail(400, 'Say why you are rejecting it.');
    const round = v.review_round;
    const prior = await q.query('SELECT * FROM approvals WHERE version_id = $1 AND review_round = $2', [versionId, round]);
    if (prior.some((a) => a.user_id === signer.id)) throw fail(409, 'You have already signed this review round.');
    if (input.decision === 'approve' && prior.some((a) => a.role === input.role && a.decision === 'approve'))
      throw fail(409, `This version already has its ${input.role === 'qa' ? 'QA' : 'Approver'} approval.`);
    const signedAt = new Date().toISOString();
    const id = uid();
    await q.query(
      `INSERT INTO approvals (id, version_id, review_round, user_id, user_name, role, decision, comment, content_hash, signed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, versionId, round, signer.id, signer.name, input.role, input.decision, input.comment?.trim() ?? '', v.content_hash, signedAt],
    );
    await audit(q, signer, `version.${input.decision === 'approve' ? 'approved' : 'rejected'}`, 'version', versionId, {
      versionNo: v.version_no,
      role: input.role,
      contentHash: v.content_hash,
      round,
      authMethod,
      comment: input.comment?.trim() ?? '',
    });
    if (input.decision === 'reject') {
      await q.query(`UPDATE procedure_versions SET status = 'draft', updated_at = now() WHERE id = $1`, [versionId]);
      return { status: 'draft' as const };
    }
    const approvals = [...prior, { role: input.role, decision: 'approve', user_id: signer.id }].filter((a) => a.decision === 'approve');
    const complete = REQUIRED_APPROVAL_ROLES.every((r) => approvals.some((a) => a.role === r));
    if (!complete) return { status: 'in_review' as const };
    await q.query(`UPDATE procedure_versions SET status = 'superseded', superseded_at = now() WHERE procedure_id = $1 AND status = 'released'`, [v.procedure_id]);
    await q.query(`UPDATE procedure_versions SET status = 'released', released_at = now(), updated_at = now() WHERE id = $1`, [versionId]);
    await audit(q, null, 'version.released', 'version', versionId, { versionNo: v.version_no, contentHash: v.content_hash });
    return { status: 'released' as const };
  });
}

// ---------------------------------------------------------------------------
// Redline fold-back: approved permanent redlines from any run of this procedure
// are carried into the next draft, where the author must incorporate or decline each.
// ---------------------------------------------------------------------------
export interface CarriedRedlineOut extends CarriedRedline {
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

export async function carriedRedlines(q: Queryable, procedureId: string, draftContent: ProcedureContent, versionId?: string, undecided?: Set<string>): Promise<CarriedRedlineOut[]> {
  const runs = await q.query(`SELECT id, run_no, version_no, content, dry_run FROM runs WHERE procedure_id = $1 AND EXISTS (SELECT 1 FROM run_events e WHERE e.run_id = runs.id AND e.type = 'redline_approved') ORDER BY run_no`, [procedureId]);
  if (!runs.length) return [];
  const dispositions = await q.query(
    `SELECT d.*, v.procedure_id FROM redline_dispositions d JOIN procedure_versions v ON v.id = d.version_id WHERE v.procedure_id = $1`,
    [procedureId],
  );
  const out: CarriedRedlineOut[] = [];
  for (const run of runs) {
    const events: RunEvent[] = await loadRunEvents(q, run.id);
    const state = projectRun(run.content, events);
    for (const r of state.redlines) {
      if (r.status !== 'approved' || r.lineType !== 'redline') continue;
      const d = dispositions.find((x) => x.redline_id === r.id);
      if (d && d.version_id !== versionId && !undecided?.has(r.id)) continue; // already decided in an earlier version
      const target = state.byKey.get(r.targetStepKey);
      const carried: CarriedRedline = { redlineId: r.id, kind: r.kind, targetStepKey: r.targetStepKey, newStep: r.newStep, baseStep: r.baseStep };
      const app = redlineApplicable(draftContent, carried);
      out.push({
        ...carried,
        runId: run.id,
        runNo: run.run_no,
        runVersionNo: run.version_no,
        dryRun: run.dry_run,
        reason: r.reason,
        lineType: r.lineType,
        proposedByName: r.proposedBy.name,
        proposedAt: r.proposedBy.at,
        approvedBy: r.approvals.map((a) => `${a.name} (${a.role === 'qa' ? 'QA' : 'TC'})`),
        targetNumber: target?.number ?? '?',
        targetTitle: target?.originalStep?.title ?? target?.step.title ?? '',
        applicable: app.ok,
        notApplicableReason: app.ok ? undefined : app.reason,
        disposition: d
          ? { decision: d.decision, note: d.note, decidedByName: d.decided_by_name, decidedAt: d.decided_at, versionId: d.version_id }
          : null,
      });
    }
  }
  return out;
}

export async function dispositionRedline(
  db: Db,
  user: User,
  versionId: string,
  redlineId: string,
  input: { decision: 'incorporated' | 'declined'; note?: string; apply?: boolean },
) {
  return db.tx(async (q) => {
    const v = await loadVersionRow(q, versionId, true);
    if (v.status !== 'draft') throw fail(409, 'Redlines can only be folded into a draft.');
    if (lockHeldByOther(v, user)) throw fail(409, 'Someone else is editing this draft.');
    const all = await carriedRedlines(q, v.procedure_id, v.content, v.id);
    const r = all.find((x) => x.redlineId === redlineId);
    if (!r) throw fail(404, 'Redline not found for this procedure.');
    if (r.disposition) throw fail(409, `This redline was already ${r.disposition.decision}.`);
    if (input.decision === 'declined' && !input.note?.trim()) throw fail(400, 'Say why this redline is declined.');
    let newHash = v.content_hash;
    if (input.decision === 'incorporated' && input.apply) {
      if (!r.applicable) throw fail(409, r.notApplicableReason ?? 'This redline cannot be applied to this draft.');
      const next = applyRedlineToContent(v.content, r, all.slice(0, all.indexOf(r)));
      newHash = contentHash(next);
      await q.query(`UPDATE procedure_versions SET content = $1, content_hash = $2, updated_at = now() WHERE id = $3`, [JSON.stringify(next), newHash, versionId]);
    }
    await q.query(
      `INSERT INTO redline_dispositions (redline_id, run_id, version_id, decision, note, decided_by, decided_by_name) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [redlineId, r.runId, versionId, input.decision, input.note?.trim() ?? '', user.id, user.name],
    );
    await audit(q, user, `redline.${input.decision}`, 'version', versionId, { redlineId, runNo: r.runNo, applied: !!input.apply, contentHash: newHash });
    return { contentHash: newHash };
  });
}
