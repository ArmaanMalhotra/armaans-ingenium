// Runs: starting a run from a released version, accepting actions, and the
// append-only, hash-chained event log that is the as-run record.
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { Equipment, ProcedureContent } from '../shared/schema.ts';
import {
  ActionSchema,
  checkAction,
  needsReauth,
  projectRun,
  redlineApprovalRole,
  type Action,
  type RunEvent,
  type RunStartedPayload,
} from '../shared/run.ts';
import { resolveSigner, type User } from './auth.ts';
import { sha256, uuid } from './crypto.ts';
import type { Db, Queryable } from './db.ts';
import { audit, runEventHash, type RunEventRow } from './integrity.ts';
import { platform } from './platform.ts';
import { hub } from './realtime.ts';
import { unitEvent } from './units.ts';

const fail = (status: 400 | 403 | 404 | 409, message: string) => new HTTPException(status, { message });

export function eventOut(r: RunEventRow): RunEvent {
  return {
    seq: r.seq,
    type: r.type as RunEvent['type'],
    stepKey: r.step_key,
    actorId: r.actor_id,
    actorName: r.actor_name,
    payload: r.payload,
    auth: r.auth as RunEvent['auth'],
    deviceTime: r.device_time,
    serverTime: r.server_time instanceof Date ? r.server_time.toISOString() : new Date(r.server_time).toISOString(),
    clientEventId: r.client_event_id,
    prevHash: r.prev_hash,
    hash: r.hash,
  };
}

export async function loadRunEvents(q: Queryable, runId: string, afterSeq = 0): Promise<RunEvent[]> {
  const rows = await q.query<RunEventRow>('SELECT * FROM run_events WHERE run_id = $1 AND seq > $2 ORDER BY seq', [runId, afterSeq]);
  return rows.map(eventOut);
}

export const StartRunInput = z.object({
  versionId: z.string().min(1),
  title: z.string().trim().max(200).optional(),
  unitSerial: z.string().trim().max(100).default(''),
  unitId: z.string().max(100).optional(),
  /** Anomaly this run re-tests. */
  retestOf: z.string().max(100).optional(),
  equipment: z.array(Equipment).max(30).default([]),
  dryRun: z.boolean().default(false),
});

async function appendEvent(
  q: Queryable,
  run: { id: string; head_seq: number; head_hash: string },
  e: { clientEventId: string; type: string; stepKey: string | null; actor: { id: string; name: string }; payload: unknown; auth: unknown; deviceTime: string | null },
): Promise<RunEventRow> {
  const base = {
    run_id: run.id,
    seq: run.head_seq + 1,
    client_event_id: e.clientEventId,
    type: e.type,
    step_key: e.stepKey,
    actor_id: e.actor.id,
    actor_name: e.actor.name,
    // round-trip through JSON so what we hash is exactly what JSONB will give back
    payload: JSON.parse(JSON.stringify(e.payload ?? {})),
    auth: JSON.parse(JSON.stringify(e.auth ?? {})),
    device_time: e.deviceTime,
    server_time: new Date().toISOString(),
  };
  const hash = runEventHash(run.head_hash, base);
  await q.query(
    `INSERT INTO run_events (run_id, seq, client_event_id, type, step_key, actor_id, actor_name, payload, auth, device_time, server_time, prev_hash, hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [base.run_id, base.seq, base.client_event_id, base.type, base.step_key, base.actor_id, base.actor_name, JSON.stringify(base.payload), JSON.stringify(base.auth), base.device_time, base.server_time, run.head_hash, hash],
  );
  return { ...base, prev_hash: run.head_hash, hash };
}

export async function startRun(db: Db, user: User, raw: unknown) {
  const input = StartRunInput.parse(raw);
  const created = await db.tx(async (q) => {
    const [v] = await q.query(
      `SELECT v.*, p.title AS procedure_title, p.number AS procedure_number FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id WHERE v.id = $1`,
      [input.versionId],
    );
    if (!v) throw fail(404, 'Version not found.');
    let dryRun = input.dryRun;
    if (v.status !== 'released') {
      if (!input.dryRun) throw fail(409, `Version ${v.version_no} is ${v.status.replace('_', ' ')}. Only released versions can be run for record — start a dry run instead.`);
      dryRun = true;
    }
    if (v.status === 'superseded' && !dryRun) throw fail(409, 'This version has been superseded. Run the current released version.');
    const content = ProcedureContent.parse(v.content);
    const [{ next }] = await q.query('SELECT coalesce(max(run_no), 0)::int + 1 AS next FROM runs');
    const id = uuid();
    let unit: any = null;
    if (input.unitId) {
      [unit] = await q.query('SELECT * FROM units WHERE id = $1', [input.unitId]);
      if (!unit) throw fail(404, 'Unit not found.');
    } else if (input.unitSerial) {
      [unit] = await q.query('SELECT * FROM units WHERE lower(serial) = lower($1)', [input.unitSerial]);
    }
    if (unit && (unit.status === 'scrapped')) throw fail(409, `Unit ${unit.serial} is scrapped.`);
    const unitSerial = unit ? unit.serial : input.unitSerial;
    let retest: any = null;
    if (input.retestOf) {
      [retest] = await q.query('SELECT * FROM anomalies WHERE id = $1', [input.retestOf]);
      if (!retest) throw fail(404, 'Anomaly not found.');
    }
    const startedAt = new Date().toISOString();
    const title = input.title || `${v.procedure_number} ${v.procedure_title}`;
    await q.query(
      `INSERT INTO runs (id, run_no, procedure_id, version_id, version_no, title, unit_serial, dry_run, content, content_hash, started_by, started_at, head_seq, head_hash, unit_id, retest_of)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,0,$13,$14,$15)`,
      [id, next, v.procedure_id, v.id, v.version_no, title, unitSerial, dryRun, JSON.stringify(content), v.content_hash, user.id, startedAt, v.content_hash, unit?.id ?? null, retest?.id ?? null],
    );
    const payload: RunStartedPayload = { versionId: v.id, versionNo: v.version_no, contentHash: v.content_hash, unitSerial, dryRun, equipment: input.equipment };
    const ev = await appendEvent(
      q,
      { id, head_seq: 0, head_hash: v.content_hash },
      { clientEventId: uuid(), type: 'run_started', stepKey: null, actor: user, payload, auth: { method: 'session' }, deviceTime: null },
    );
    await q.query('UPDATE runs SET head_seq = $1, head_hash = $2 WHERE id = $3', [ev.seq, ev.hash, id]);
    await audit(q, user, 'run.started', 'run', id, { runNo: next, versionNo: v.version_no, dryRun, unitSerial });
    if (unit) {
      await unitEvent(q, unit.id, 'run_started', user, { runId: id, runNo: next, procedure: v.procedure_number, versionNo: v.version_no, dryRun });
      if (!dryRun && ['in_work', 'integrated', 'ready'].includes(unit.status)) {
        await q.query(`UPDATE units SET status = 'in_test', updated_at = now() WHERE id = $1`, [unit.id]);
        await unitEvent(q, unit.id, 'status_changed', user, { from: unit.status, to: 'in_test', reason: `Run RUN-${String(next).padStart(4, '0')} started` });
      }
    }
    if (retest) {
      await q.query('UPDATE anomalies SET retest_run_id = $1, updated_at = now() WHERE id = $2', [id, retest.id]);
      await q.query(`INSERT INTO anomaly_events (id, anomaly_id, type, actor_id, actor_name, details) VALUES ($1,$2,'retest_started',$3,$4,$5)`, [uuid(), retest.id, user.id, user.name, JSON.stringify({ runId: id, runNo: next })]);
    }
    return { id, runNo: next };
  });
  return created;
}

export async function getRun(db: Db, runId: string) {
  const [r] = await db.query(
    `SELECT r.*, p.number AS procedure_number, p.title AS procedure_title, u.name AS started_by_name,
            un.name AS unit_name, un.part_number AS unit_part_number, an.number AS retest_anomaly_number, an.title AS retest_anomaly_title
     FROM runs r JOIN procedures p ON p.id = r.procedure_id JOIN users u ON u.id = r.started_by
     LEFT JOIN units un ON un.id = r.unit_id LEFT JOIN anomalies an ON an.id = r.retest_of WHERE r.id = $1`,
    [runId],
  );
  if (!r) throw fail(404, 'Run not found.');
  const events = await loadRunEvents(db, runId);
  const approvals = await db.query('SELECT user_name, role, decision, signed_at, content_hash, review_round FROM approvals WHERE version_id = $1 ORDER BY signed_at', [r.version_id]);
  const [ver] = await db.query('SELECT status, review_round FROM procedure_versions WHERE id = $1', [r.version_id]);
  return {
    run: {
      id: r.id,
      runNo: r.run_no,
      title: r.title,
      unitSerial: r.unit_serial,
      unitId: r.unit_id,
      unitName: r.unit_name,
      unitPartNumber: r.unit_part_number,
      retestOf: r.retest_of,
      retestAnomalyNumber: r.retest_anomaly_number,
      retestAnomalyTitle: r.retest_anomaly_title,
      dryRun: r.dry_run,
      procedureId: r.procedure_id,
      procedureNumber: r.procedure_number,
      procedureTitle: r.procedure_title,
      versionId: r.version_id,
      versionNo: r.version_no,
      versionStatus: ver?.status,
      contentHash: r.content_hash,
      startedAt: r.started_at,
      startedByName: r.started_by_name,
      status: r.status,
      result: r.result,
      endedAt: r.ended_at,
      headSeq: r.head_seq,
      headHash: r.head_hash,
    },
    content: r.content as ProcedureContent,
    events,
    versionApprovals: approvals
      .filter((a: any) => a.decision === 'approve' && a.content_hash === r.content_hash)
      .map((a: any) => ({ userName: a.user_name, role: a.role, signedAt: a.signed_at })),
  };
}

export async function listRuns(db: Db, filter: { active?: boolean; unitId?: string } = {}) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.active) where.push(`r.status IN ('in_progress','paused')`);
  if (filter.unitId) {
    params.push(filter.unitId);
    where.push(`r.unit_id = $${params.length}`);
  }
  const rows = await db.query(
    `SELECT r.id, r.run_no, r.title, r.unit_serial, r.unit_id, r.retest_of, r.dry_run, r.version_no, r.status, r.result, r.started_at, r.ended_at, r.procedure_id,
            p.number AS procedure_number, p.title AS procedure_title, u.name AS started_by_name
     FROM runs r JOIN procedures p ON p.id = r.procedure_id JOIN users u ON u.id = r.started_by
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY r.run_no DESC LIMIT 500`,
    params,
  );
  return rows;
}

export const SubmitInput = z.object({
  clientEventId: z.string().min(8).max(64),
  deviceTime: z.string().max(40).nullable().optional(),
  action: z.unknown(),
  password: z.string().max(200).optional(),
  signAs: z.object({ email: z.string().max(200), password: z.string().max(200) }).optional(),
});

/**
 * Accept one action on a run. Idempotent on clientEventId, so a tablet that lost
 * its connection can safely resend queued actions.
 */
export async function submitAction(db: Db, sessionUser: User, runId: string, raw: unknown): Promise<{ event: RunEvent; duplicate: boolean }> {
  const input = SubmitInput.parse(raw);
  const parsed = ActionSchema.safeParse(input.action);
  if (!parsed.success) throw fail(400, parsed.error.issues.map((i) => i.message).join('; '));
  const action: Action = parsed.data;

  const dup = await db.query<RunEventRow>('SELECT * FROM run_events WHERE client_event_id = $1', [input.clientEventId]);
  if (dup[0]) {
    if (dup[0].run_id !== runId) throw fail(409, 'Duplicate action id.');
    return { event: eventOut(dup[0]), duplicate: true };
  }

  // Work out who is signing before taking the lock (password checks are slow on purpose).
  const pre = await db.query('SELECT content FROM runs WHERE id = $1', [runId]);
  if (!pre[0]) throw fail(404, 'Run not found.');
  const preState = projectRun(pre[0].content, await loadRunEvents(db, runId));
  if (!input.signAs) {
    // Report rule problems (wrong role, out of order...) before asking for a password.
    const early = checkAction(preState, action, sessionUser);
    if (early) throw fail(409, early);
  }
  const { signer, method } = await resolveSigner(db, sessionUser, {
    password: input.password,
    signAs: input.signAs,
    requirePassword: needsReauth(action, preState),
  });

  const row = await db.tx(async (q) => {
    const [run] = await q.query('SELECT id, run_no, content, head_seq, head_hash, status, unit_id, dry_run FROM runs WHERE id = $1 FOR UPDATE', [runId]);
    const events = await loadRunEvents(q, runId);
    const state = projectRun(run.content, events);
    const err = checkAction(state, action, signer);
    if (err) throw fail(409, err);
    const { type, ...payload } = action as any;
    if (type === 'redline_approved') {
      payload.role = redlineApprovalRole(state.redlineById.get(payload.redlineId)!, signer);
    }
    if (type === 'attachment_added') {
      const att = await q.query('SELECT 1 FROM attachments WHERE id = $1', [payload.attachmentId]);
      if (!att.length) throw fail(400, 'Upload the file before attaching it.');
    }
    const stepKey = payload.stepKey ?? payload.targetStepKey ?? null;
    const ev = await appendEvent(q, run, {
      clientEventId: input.clientEventId,
      type,
      stepKey,
      actor: signer,
      payload,
      auth: method === 'sign_as' ? { method, deviceUserId: sessionUser.id, deviceUserName: sessionUser.name } : { method },
      deviceTime: input.deviceTime ?? null,
    });
    // keep the summary columns on the run in step with the log
    const after = projectRun(run.content, [...events, eventOut(ev)]);
    await q.query(
      `UPDATE runs SET head_seq = $1, head_hash = $2, status = $3, result = $4, ended_at = CASE WHEN $3 IN ('completed','aborted') THEN now() ELSE ended_at END WHERE id = $5`,
      [ev.seq, ev.hash, after.status, after.result, runId],
    );
    if (type === 'run_completed' || type === 'run_aborted') {
      await audit(q, signer, type === 'run_completed' ? 'run.completed' : 'run.aborted', 'run', runId, { result: after.result, headHash: ev.hash });
      if (run.unit_id) {
        await unitEvent(q, run.unit_id, type === 'run_completed' ? 'run_completed' : 'run_aborted', signer, { runId, runNo: run.run_no, result: after.result, dryRun: run.dry_run });
      }
    }
    return ev;
  });
  const event = eventOut(row);
  hub.publish(runId, { kind: 'event', data: event });
  return { event, duplicate: false };
}

// ---------------------------------------------------------------------------
// Attachments: content-addressed (file name = SHA-256 of the bytes), never overwritten.
// ---------------------------------------------------------------------------
const INLINE_SAFE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/csv']);

export async function saveAttachment(db: Db, user: User, file: File) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const id = sha256(buf);
  await platform().blobs.put(id, buf);
  const filename = (file.name || 'file').replace(/[\\/\0]/g, '_').slice(0, 200);
  const mime = (file.type || 'application/octet-stream').slice(0, 100);
  await db.query(
    `INSERT INTO attachments (id, filename, mime, size, uploaded_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
    [id, filename, mime, buf.length, user.id],
  );
  return { id, filename, mime, size: buf.length };
}

export async function readAttachment(db: Db, id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw fail(404, 'Not found.');
  const [a] = await db.query('SELECT * FROM attachments WHERE id = $1', [id]);
  if (!a) throw fail(404, 'Not found.');
  const bytes = await platform().blobs.get(id);
  if (!bytes) throw fail(404, 'File missing from storage.');
  return { meta: a, bytes, inline: INLINE_SAFE.has(a.mime) };
}
