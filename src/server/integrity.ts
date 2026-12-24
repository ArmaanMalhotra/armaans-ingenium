// Tamper-evidence. Every run event and every audit event stores the SHA-256 hash
// of its own contents plus the previous record's hash, forming a chain. Changing,
// inserting or deleting any past record breaks every hash after it, which
// `verifyRun` / `verifyAudit` detect. A run's chain starts from the hash of the
// procedure snapshot the run executed, binding the record to exactly that text.
import { canonicalJson, type ProcedureContent } from '../shared/schema.ts';
import type { Queryable } from './db.ts';
import { sha256 } from './crypto.ts';
import { platform } from './platform.ts';
import { projectRun, type RunEvent } from '../shared/run.ts';
export { sha256 };

export const GENESIS = '0'.repeat(64);

export function contentHash(content: ProcedureContent): string {
  return sha256(canonicalJson(content));
}

export interface RunEventRow {
  run_id: string;
  seq: number;
  client_event_id: string;
  type: string;
  step_key: string | null;
  actor_id: string;
  actor_name: string;
  payload: unknown;
  auth: unknown;
  device_time: string | null;
  server_time: Date | string;
  prev_hash: string;
  hash: string;
}

const iso = (t: Date | string) => (t instanceof Date ? t.toISOString() : new Date(t).toISOString());

export function runEventHash(prevHash: string, e: Omit<RunEventRow, 'hash' | 'prev_hash'>): string {
  return sha256(
    prevHash +
      '\n' +
      canonicalJson({
        runId: e.run_id,
        seq: e.seq,
        clientEventId: e.client_event_id,
        type: e.type,
        stepKey: e.step_key,
        actorId: e.actor_id,
        actorName: e.actor_name,
        payload: e.payload,
        auth: e.auth,
        deviceTime: e.device_time,
        serverTime: iso(e.server_time),
      }),
  );
}

export interface AuditRow {
  seq: number;
  at: Date | string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: unknown;
  prev_hash: string;
  hash: string;
}

export function auditHash(prevHash: string, a: Omit<AuditRow, 'hash' | 'prev_hash'>): string {
  return sha256(
    prevHash +
      '\n' +
      canonicalJson({
        seq: a.seq,
        at: iso(a.at),
        actorId: a.actor_id,
        actorName: a.actor_name,
        action: a.action,
        entityType: a.entity_type,
        entityId: a.entity_id,
        details: a.details,
      }),
  );
}

/** Append to the global audit chain. Must be called inside a transaction. */
export async function audit(
  q: Queryable,
  actor: { id: string; name: string } | null,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  // Locking the single head row serialises appends, so the chain can never fork.
  const [head] = await q.query<{ seq: number; hash: string }>('SELECT seq, hash FROM audit_head WHERE id = 1 FOR UPDATE');
  const row = {
    seq: head.seq + 1,
    at: new Date().toISOString(),
    actor_id: actor?.id ?? null,
    actor_name: actor?.name ?? 'system',
    action,
    entity_type: entityType,
    entity_id: entityId,
    details: JSON.parse(JSON.stringify(details)),
  };
  const hash = auditHash(head.hash, row);
  await q.query(
    `INSERT INTO audit_events (seq, at, actor_id, actor_name, action, entity_type, entity_id, details, prev_hash, hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [row.seq, row.at, row.actor_id, row.actor_name, row.action, row.entity_type, row.entity_id, JSON.stringify(row.details), head.hash, hash],
  );
  await q.query('UPDATE audit_head SET seq = $1, hash = $2 WHERE id = 1', [row.seq, hash]);
}

export interface VerifyResult {
  ok: boolean;
  checked: number;
  headHash: string;
  problems: string[];
}

export async function verifyRun(q: Queryable, runId: string): Promise<VerifyResult> {
  const [run] = await q.query<{ content: ProcedureContent; content_hash: string; head_hash: string; head_seq: number; status: string; result: string | null; unit_serial: string; unit_id: string | null; dry_run: boolean; phase: string | null; baseline_run_id: string | null; version_id: string; version_no: number }>(
    'SELECT content, content_hash, head_hash, head_seq, status, result, unit_serial, unit_id, dry_run, phase, baseline_run_id, version_id, version_no FROM runs WHERE id = $1',
    [runId],
  );
  if (!run) return { ok: false, checked: 0, headHash: '', problems: ['Run not found'] };
  const problems: string[] = [];
  if (contentHash(run.content) !== run.content_hash) problems.push('The stored procedure snapshot does not match its hash.');
  const events = await q.query<RunEventRow>('SELECT * FROM run_events WHERE run_id = $1 ORDER BY seq', [runId]);
  let prev = run.content_hash;
  events.forEach((e, i) => {
    if (e.seq !== i + 1) problems.push(`Event sequence gap: expected #${i + 1}, found #${e.seq}.`);
    if (e.prev_hash !== prev) problems.push(`Event #${e.seq}: link to the previous event is broken.`);
    const h = runEventHash(e.prev_hash, e);
    if (h !== e.hash) problems.push(`Event #${e.seq}: contents do not match their hash (altered).`);
    prev = e.hash;
  });
  if (events.length !== run.head_seq || prev !== run.head_hash) problems.push('The latest event does not match the run’s recorded head (events missing or added).');
  // The run's status and result are a summary of the log. They must agree with it.
  const state = projectRun(
    run.content,
    events.map((e) => ({ seq: e.seq, type: e.type, stepKey: e.step_key, actorId: e.actor_id, actorName: e.actor_name, payload: e.payload, auth: e.auth, deviceTime: e.device_time, serverTime: iso(e.server_time), clientEventId: e.client_event_id, prevHash: e.prev_hash, hash: e.hash }) as RunEvent),
  );
  if (state.status !== run.status || state.result !== run.result)
    problems.push(`The stored status (${run.status}, ${run.result ?? 'no result'}) does not match the event log (${state.status}, ${state.result ?? 'no result'}).`);
  // So are its unit, version and purpose: the first event says what the run was started for.
  const st = state.started;
  if (!st) problems.push('The log does not begin with the start of the run.');
  else {
    const facts: [string, unknown, unknown][] = [
      ['unit serial', run.unit_serial, st.unitSerial],
      ['dry-run flag', run.dry_run, st.dryRun],
      ['procedure version', `${run.version_id} ${run.version_no}`, `${st.versionId} ${st.versionNo}`],
      ['phase', run.phase, st.phase ?? null],
      ['baseline run', run.baseline_run_id, st.baseline?.runId ?? null],
      ...(st.unitId !== undefined ? [['unit', run.unit_id, st.unitId] as [string, unknown, unknown]] : []),
    ];
    for (const [what, now, then] of facts) if (now !== then) problems.push(`The run’s ${what} was changed after it started (the log says ${JSON.stringify(then)}, the run says ${JSON.stringify(now)}).`);
  }
  // Closing a run writes its last hash to the audit log too, so a rebuilt event chain shows up here.
  if (run.status === 'completed' || run.status === 'aborted') {
    const [closing] = await q.query<{ details: any }>(`SELECT details FROM audit_events WHERE entity_type = 'run' AND entity_id = $1 AND action IN ('run.completed', 'run.aborted') ORDER BY seq DESC LIMIT 1`, [runId]);
    if (closing?.details?.headHash !== run.head_hash) problems.push('The closing hash does not match the one written to the audit log when the run was closed.');
  }
  // Files are named by the SHA-256 of their contents, so a swapped or lost photo shows up here.
  const files = new Map<string, string>();
  for (const e of events) if (e.type === 'attachment_added') files.set((e.payload as any).attachmentId, (e.payload as any).filename);
  for (const [id, name] of files) {
    const bytes = await platform().blobs.get(id);
    if (!bytes) problems.push(`Attached file "${name}" is missing from storage.`);
    else if (sha256(bytes) !== id) problems.push(`Attached file "${name}" is not the file that was attached (contents changed).`);
  }
  return { ok: problems.length === 0, checked: events.length, headHash: prev, problems };
}

export async function verifyAudit(q: Queryable): Promise<VerifyResult> {
  const rows = await q.query<AuditRow>('SELECT * FROM audit_events ORDER BY seq');
  const [head] = await q.query<{ seq: number; hash: string }>('SELECT seq, hash FROM audit_head WHERE id = 1');
  const problems: string[] = [];
  let prev = GENESIS;
  rows.forEach((r, i) => {
    if (r.seq !== i + 1) problems.push(`Audit sequence gap at #${i + 1}.`);
    if (r.prev_hash !== prev) problems.push(`Audit #${r.seq}: link broken.`);
    if (auditHash(r.prev_hash, r) !== r.hash) problems.push(`Audit #${r.seq}: contents altered.`);
    prev = r.hash;
  });
  if (head && (head.seq !== rows.length || head.hash !== prev)) problems.push('Audit head does not match the last audit record.');
  return { ok: problems.length === 0, checked: rows.length, headHash: prev, problems };
}
