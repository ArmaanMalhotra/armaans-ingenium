// Hardware units (serial-numbered items) with an append-only configuration history,
// and anomaly reports (discrepancies) with disposition, root cause, and retest.
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { User } from './auth.ts';
import { uuid } from './crypto.ts';
import { lockNumbering, type Db, type Queryable } from './db.ts';
import { audit } from './integrity.ts';
import { projectRun } from '../shared/run.ts';
import { loadRunEvents } from './runs.ts';

const fail = (status: 400 | 403 | 404 | 409, message: string) => new HTTPException(status, { message });

export const UNIT_KINDS = ['spacecraft', 'subsystem', 'assembly', 'component', 'gse'] as const;
export const UNIT_STATUSES = ['in_work', 'in_test', 'integrated', 'ready', 'flight', 'hold', 'failed', 'scrapped'] as const;
export const SEVERITIES = ['minor', 'major', 'critical'] as const;
export const ANOMALY_STATUSES = ['open', 'investigating', 'dispositioned', 'closed'] as const;
export const ANOMALY_DISPOSITIONS = ['use_as_is', 'rework', 'repair', 'retest', 'scrap', 'return_to_vendor'] as const;

export async function unitEvent(q: Queryable, unitId: string, type: string, actor: { id: string; name: string } | null, details: Record<string, unknown> = {}) {
  await q.query('INSERT INTO unit_events (id, unit_id, type, actor_id, actor_name, details) VALUES ($1,$2,$3,$4,$5,$6)', [
    uuid(),
    unitId,
    type,
    actor?.id ?? null,
    actor?.name ?? 'system',
    JSON.stringify(details),
  ]);
}

async function anomalyEvent(q: Queryable, anomalyId: string, type: string, actor: { id: string; name: string }, details: Record<string, unknown> = {}) {
  await q.query('INSERT INTO anomaly_events (id, anomaly_id, type, actor_id, actor_name, details) VALUES ($1,$2,$3,$4,$5,$6)', [
    uuid(),
    anomalyId,
    type,
    actor.id,
    actor.name,
    JSON.stringify(details),
  ]);
}

const has = (u: User, ...roles: string[]) => roles.some((r) => u.roles.includes(r as any));

// ---------------------------------------------------------------- units
export const UnitInput = z.object({
  serial: z.string().trim().min(1, 'Serial number is required').max(100),
  partNumber: z.string().trim().max(100).default(''),
  name: z.string().trim().min(1, 'Name is required').max(200),
  kind: z.enum(UNIT_KINDS).default('component'),
  status: z.enum(UNIT_STATUSES).default('in_work'),
  parentId: z.string().max(100).nullable().optional(),
  location: z.string().trim().max(200).default(''),
  notes: z.string().max(5000).default(''),
});

export const UnitPatch = UnitInput.partial().extend({ reason: z.string().trim().max(500).optional() });

function unitOut(r: any) {
  return {
    id: r.id,
    serial: r.serial,
    partNumber: r.part_number,
    name: r.name,
    kind: r.kind,
    status: r.status,
    parentId: r.parent_id,
    parentSerial: r.parent_serial ?? null,
    location: r.location,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    openAnomalies: r.open_anomalies ?? 0,
    runCount: r.run_count ?? 0,
    lastRun: r.last_run_no ? { runNo: r.last_run_no, result: r.last_run_result, status: r.last_run_status, title: r.last_run_title } : null,
  };
}

function canEditUnits(u: User) {
  return has(u, 'admin', 'author', 'conductor', 'qa', 'operator');
}

async function checkParent(q: Queryable, unitId: string | null, parentId: string | null | undefined) {
  if (!parentId) return;
  const [p] = await q.query('SELECT id FROM units WHERE id = $1', [parentId]);
  if (!p) throw fail(400, 'Parent unit not found.');
  if (unitId) {
    // walk up from the new parent; refuse cycles
    let cur: string | null = parentId;
    for (let i = 0; cur && i < 50; i++) {
      if (cur === unitId) throw fail(409, 'A unit cannot be installed inside itself.');
      const rows: any[] = await q.query('SELECT parent_id FROM units WHERE id = $1', [cur]);
      cur = rows[0]?.parent_id ?? null;
    }
  }
}

export async function createUnit(db: Db, user: User, raw: unknown) {
  if (!canEditUnits(user)) throw fail(403, 'You do not have permission to add hardware.');
  const input = UnitInput.parse(raw);
  return db.tx(async (q) => {
    const dup = await q.query('SELECT 1 FROM units WHERE lower(serial) = lower($1)', [input.serial]);
    if (dup.length) throw fail(409, `Serial number ${input.serial} already exists.`);
    await checkParent(q, null, input.parentId);
    const id = uuid();
    await q.query(
      `INSERT INTO units (id, serial, part_number, name, kind, status, parent_id, location, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, input.serial, input.partNumber, input.name, input.kind, input.status, input.parentId ?? null, input.location, input.notes, user.id],
    );
    await unitEvent(q, id, 'created', user, { serial: input.serial, partNumber: input.partNumber, name: input.name, kind: input.kind, status: input.status });
    if (input.parentId) {
      const [p] = await q.query('SELECT serial FROM units WHERE id = $1', [input.parentId]);
      await unitEvent(q, id, 'installed', user, { parentId: input.parentId, parentSerial: p.serial });
      await unitEvent(q, input.parentId, 'child_installed', user, { childId: id, childSerial: input.serial });
    }
    await audit(q, user, 'unit.created', 'unit', id, { serial: input.serial });
    return { id };
  });
}

const FIELD_LABELS: Record<string, string> = { serial: 'Serial', partNumber: 'Part number', name: 'Name', kind: 'Kind', status: 'Status', location: 'Location', notes: 'Notes' };
const COLS: Record<string, string> = { serial: 'serial', partNumber: 'part_number', name: 'name', kind: 'kind', status: 'status', location: 'location', notes: 'notes', parentId: 'parent_id' };

export async function updateUnit(db: Db, user: User, id: string, raw: unknown) {
  if (!canEditUnits(user)) throw fail(403, 'You do not have permission to edit hardware.');
  const input = UnitPatch.parse(raw);
  return db.tx(async (q) => {
    const [u] = await q.query('SELECT * FROM units WHERE id = $1 FOR UPDATE', [id]);
    if (!u) throw fail(404, 'Unit not found.');
    const sets: string[] = [];
    const params: unknown[] = [];
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(COLS)) {
      const v = (input as any)[k];
      if (v === undefined) continue;
      const col = COLS[k];
      const old = u[col];
      if ((old ?? null) === (v ?? null)) continue;
      if (k === 'serial') {
        const dup = await q.query('SELECT 1 FROM units WHERE lower(serial) = lower($1) AND id <> $2', [v, id]);
        if (dup.length) throw fail(409, `Serial number ${v} already exists.`);
      }
      if (k === 'parentId') await checkParent(q, id, v);
      params.push(v ?? null);
      sets.push(`${col} = $${params.length}`);
      changes[k] = { from: old, to: v ?? null };
    }
    if (!sets.length) return { id, changed: false };
    params.push(id);
    await q.query(`UPDATE units SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params);
    const reason = input.reason || undefined;
    if (changes.parentId) {
      const from = changes.parentId.from as string | null;
      const to = changes.parentId.to as string | null;
      if (from) {
        const [p] = await q.query('SELECT serial FROM units WHERE id = $1', [from]);
        await unitEvent(q, id, 'removed', user, { parentId: from, parentSerial: p?.serial, reason });
        await unitEvent(q, from, 'child_removed', user, { childId: id, childSerial: u.serial, reason });
      }
      if (to) {
        const [p] = await q.query('SELECT serial FROM units WHERE id = $1', [to]);
        await unitEvent(q, id, 'installed', user, { parentId: to, parentSerial: p?.serial, reason });
        await unitEvent(q, to, 'child_installed', user, { childId: id, childSerial: input.serial ?? u.serial, reason });
      }
      delete changes.parentId;
    }
    if (changes.status) {
      await unitEvent(q, id, 'status_changed', user, { from: changes.status.from, to: changes.status.to, reason });
      delete changes.status;
    }
    if (Object.keys(changes).length) {
      await unitEvent(q, id, 'updated', user, {
        changes: Object.fromEntries(Object.entries(changes).map(([k, c]) => [FIELD_LABELS[k] ?? k, c])),
        reason,
      });
    }
    await audit(q, user, 'unit.updated', 'unit', id, { serial: u.serial });
    return { id, changed: true };
  });
}

export async function addUnitNote(db: Db, user: User, id: string, text: string) {
  if (has(user, 'viewer') && user.roles.length === 1) throw fail(403, 'Viewers cannot add notes.');
  const t = z.string().trim().min(1, 'Write a note').max(2000).parse(text);
  const [u] = await db.query('SELECT 1 FROM units WHERE id = $1', [id]);
  if (!u) throw fail(404, 'Unit not found.');
  await unitEvent(db, id, 'note', user, { text: t });
}

const UNIT_LIST_SQL = `
  SELECT u.*, p.serial AS parent_serial,
    (SELECT count(*)::int FROM anomalies a WHERE a.unit_id = u.id AND a.status <> 'closed') AS open_anomalies,
    (SELECT count(*)::int FROM runs r WHERE r.unit_id = u.id) AS run_count,
    lr.run_no AS last_run_no, lr.result AS last_run_result, lr.status AS last_run_status, lr.title AS last_run_title
  FROM units u
  LEFT JOIN units p ON p.id = u.parent_id
  LEFT JOIN LATERAL (SELECT run_no, result, status, title FROM runs r WHERE r.unit_id = u.id ORDER BY run_no DESC LIMIT 1) lr ON true`;

export async function listUnits(db: Db) {
  const rows = await db.query(`${UNIT_LIST_SQL} ORDER BY u.kind = 'spacecraft' DESC, u.serial`);
  return rows.map(unitOut);
}

export async function getUnit(db: Db, id: string) {
  const [r] = await db.query(`${UNIT_LIST_SQL} WHERE u.id = $1`, [id]);
  if (!r) throw fail(404, 'Unit not found.');
  const children = (await db.query(`${UNIT_LIST_SQL} WHERE u.parent_id = $1 ORDER BY u.serial`, [id])).map(unitOut);
  // ancestors for breadcrumb
  const ancestors: { id: string; serial: string; name: string }[] = [];
  let cur = r.parent_id as string | null;
  for (let i = 0; cur && i < 20; i++) {
    const [p] = await db.query('SELECT id, serial, name, parent_id FROM units WHERE id = $1', [cur]);
    if (!p) break;
    ancestors.unshift({ id: p.id, serial: p.serial, name: p.name });
    cur = p.parent_id;
  }
  const history = await db.query('SELECT id, at, type, actor_name, details FROM unit_events WHERE unit_id = $1 ORDER BY at DESC, id', [id]);
  const runs = await db.query(
    `SELECT r.id, r.run_no, r.title, r.status, r.result, r.dry_run, r.started_at, r.ended_at, r.version_no, r.retest_of, r.phase, p.number AS procedure_number, r.unit_id IS NULL AS typed_serial
     FROM runs r JOIN procedures p ON p.id = r.procedure_id WHERE r.unit_id = $1 OR (r.unit_id IS NULL AND lower(trim(r.unit_serial)) = lower($2)) ORDER BY r.run_no DESC`,
    [id, r.serial],
  );
  const anomalies = await db.query('SELECT id, number, title, severity, status, opened_at FROM anomalies WHERE unit_id = $1 ORDER BY number DESC', [id]);
  // What is going on with the parts inside, at every level.
  const parts = `WITH RECURSIVE t AS (SELECT id, serial FROM units WHERE parent_id = $1 UNION SELECT u.id, u.serial FROM units u JOIN t ON u.parent_id = t.id)`;
  const partAnomalies = await db.query(`${parts} SELECT a.id, a.number, a.title, a.severity, a.status, t.id AS unit_id, t.serial FROM anomalies a JOIN t ON t.id = a.unit_id WHERE a.status <> 'closed' ORDER BY a.number DESC`, [id]);
  const partRuns = await db.query(`${parts} SELECT r.id, r.run_no, r.title, r.status, r.result, r.started_at, r.phase, t.id AS unit_id, t.serial FROM runs r JOIN t ON t.id = r.unit_id WHERE NOT r.dry_run ORDER BY r.run_no DESC LIMIT 30`, [id]);
  return {
    unit: unitOut(r),
    ancestors,
    children,
    history: history.map((h: any) => ({ id: h.id, at: h.at, type: h.type, actorName: h.actor_name, details: h.details })),
    runs,
    anomalies,
    partAnomalies,
    partRuns,
    documents: unitDocuments(history),
  };
}

/** A document from outside the app that belongs with this unit: a certificate, a lab report, a drawing. */
export async function addUnitFile(db: Db, user: User, id: string, raw: unknown) {
  const input = z.object({ attachmentId: z.string().regex(/^[a-f0-9]{64}$/), filename: z.string().trim().min(1).max(255), note: z.string().trim().max(500).default('') }).parse(raw);
  if (!has(user, 'admin', 'author', 'conductor', 'qa', 'operator', 'approver')) throw fail(403, 'You do not have permission to add documents.');
  return db.tx(async (q) => {
    const [u] = await q.query('SELECT serial FROM units WHERE id = $1', [id]);
    if (!u) throw fail(404, 'Unit not found.');
    const [f] = await q.query('SELECT mime, size FROM attachments WHERE id = $1', [input.attachmentId]);
    if (!f) throw fail(400, 'Upload the file before adding it.');
    await unitEvent(q, id, 'document', user, { ...input, mime: f.mime, size: f.size });
    await audit(q, user, 'unit.document_added', 'unit', id, { serial: u.serial, ...input });
    return { id };
  });
}
/** Take a document out of the unit's list and its data package. The history keeps it. */
export async function withdrawUnitFile(db: Db, user: User, id: string, raw: unknown) {
  const input = z.object({ documentId: z.string().max(100), reason: z.string().trim().min(3, 'Give the reason').max(500) }).parse(raw);
  if (!has(user, 'admin', 'author', 'conductor', 'qa', 'operator', 'approver')) throw fail(403, 'You do not have permission to withdraw documents.');
  return db.tx(async (q) => {
    await q.query('SELECT 1 FROM units WHERE id = $1 FOR UPDATE', [id]);
    const doc = unitDocuments(await q.query('SELECT id, unit_id, at, type, actor_name, details FROM unit_events WHERE unit_id = $1 ORDER BY at, id', [id])).find((d) => d.id === input.documentId);
    if (!doc) throw fail(404, 'That document was not found, or was withdrawn already.');
    await unitEvent(q, id, 'document_withdrawn', user, { documentId: doc.id, filename: doc.filename, reason: input.reason });
    await audit(q, user, 'unit.document_withdrawn', 'unit', id, { documentId: doc.id, filename: doc.filename, reason: input.reason });
    return { id };
  });
}
export function unitDocuments(events: any[]) {
  const gone = new Set(events.filter((e) => e.type === 'document_withdrawn').map((e) => e.details.documentId));
  return events
    .filter((e) => e.type === 'document' && !gone.has(e.id))
    .map((e) => ({ id: e.id as string, unitId: e.unit_id as string, attachmentId: e.details.attachmentId as string, filename: e.details.filename as string, mime: e.details.mime as string, note: (e.details.note ?? '') as string, by: e.actor_name as string, at: e.at }));
}

// ---------------------------------------------------------------- anomalies
export const AnomalyInput = z.object({
  title: z.string().trim().min(3, 'Give the anomaly a short title').max(200),
  description: z.string().max(10000).default(''),
  severity: z.enum(SEVERITIES).default('major'),
  unitId: z.string().max(100).nullable().optional(),
  runId: z.string().max(100).nullable().optional(),
  stepKey: z.string().max(100).nullable().optional(),
  stepNumber: z.string().max(20).nullable().optional(),
});

export const AnomalyUpdate = z.object({
  status: z.enum(ANOMALY_STATUSES).optional(),
  severity: z.enum(SEVERITIES).optional(),
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().max(10000).optional(),
  disposition: z.enum(ANOMALY_DISPOSITIONS).nullable().optional(),
  rootCause: z.string().max(10000).optional(),
  correctiveAction: z.string().max(10000).optional(),
  comment: z.string().trim().max(5000).optional(),
});

function anomalyOut(r: any) {
  return {
    id: r.id,
    number: r.number,
    code: `AR-${String(r.number).padStart(4, '0')}`,
    title: r.title,
    description: r.description,
    severity: r.severity,
    status: r.status,
    unitId: r.unit_id,
    unitSerial: r.unit_serial ?? null,
    runId: r.run_id,
    runNo: r.run_no ?? null,
    stepKey: r.step_key,
    stepNumber: r.step_number,
    disposition: r.disposition,
    rootCause: r.root_cause,
    correctiveAction: r.corrective_action,
    retestRunId: r.retest_run_id,
    retestRunNo: r.retest_run_no ?? null,
    retestRunStatus: r.retest_run_status ?? null,
    retestRunResult: r.retest_run_result ?? null,
    retestRunDryRun: !!r.retest_run_dry,
    openedBy: r.opened_by_name,
    openedAt: r.opened_at,
    closedBy: r.closed_by_name ?? null,
    closedAt: r.closed_at,
    updatedAt: r.updated_at,
  };
}

const ANOMALY_SQL = `
  SELECT a.*, u.serial AS unit_serial, r.run_no, rr.run_no AS retest_run_no, rr.status AS retest_run_status, rr.result AS retest_run_result, rr.dry_run AS retest_run_dry,
         ob.name AS opened_by_name, cb.name AS closed_by_name
  FROM anomalies a
  LEFT JOIN units u ON u.id = a.unit_id
  LEFT JOIN runs r ON r.id = a.run_id
  LEFT JOIN runs rr ON rr.id = a.retest_run_id
  JOIN users ob ON ob.id = a.opened_by
  LEFT JOIN users cb ON cb.id = a.closed_by`;

export async function createAnomaly(db: Db, user: User, raw: unknown) {
  if (!has(user, 'admin', 'author', 'conductor', 'qa', 'operator', 'approver')) throw fail(403, 'You do not have permission to open anomalies.');
  const input = AnomalyInput.parse(raw);
  return db.tx(async (q) => {
    let unitId = input.unitId ?? null;
    if (input.runId) {
      const [r] = await q.query('SELECT unit_id FROM runs WHERE id = $1', [input.runId]);
      if (!r) throw fail(404, 'Run not found.');
      unitId ??= r.unit_id;
    }
    if (unitId) {
      const [u] = await q.query('SELECT 1 FROM units WHERE id = $1', [unitId]);
      if (!u) throw fail(404, 'Unit not found.');
    }
    await lockNumbering(q, 'anomalies');
    const [{ next }] = await q.query('SELECT coalesce(max(number), 0)::int + 1 AS next FROM anomalies');
    const id = uuid();
    await q.query(
      `INSERT INTO anomalies (id, number, title, description, severity, unit_id, run_id, step_key, step_number, opened_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, next, input.title, input.description, input.severity, unitId, input.runId ?? null, input.stepKey ?? null, input.stepNumber ?? null, user.id],
    );
    const code = `AR-${String(next).padStart(4, '0')}`;
    await anomalyEvent(q, id, 'opened', user, { title: input.title, severity: input.severity });
    if (unitId) {
      await unitEvent(q, unitId, 'anomaly_opened', user, { anomalyId: id, code, title: input.title, severity: input.severity });
      if (input.severity === 'critical') {
        const [u] = await q.query('SELECT status FROM units WHERE id = $1', [unitId]);
        if (!['hold', 'failed', 'scrapped'].includes(u.status)) {
          await q.query(`UPDATE units SET status = 'hold', updated_at = now() WHERE id = $1`, [unitId]);
          await unitEvent(q, unitId, 'status_changed', user, { from: u.status, to: 'hold', reason: `Critical anomaly ${code}` });
        }
      }
    }
    await audit(q, user, 'anomaly.opened', 'anomaly', id, { code, severity: input.severity });
    return { id, number: next, code };
  });
}

export async function listAnomalies(db: Db, filter: { status?: string; unitId?: string; runId?: string } = {}) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.status === 'active') where.push(`a.status <> 'closed'`);
  else if (filter.status) {
    params.push(filter.status);
    where.push(`a.status = $${params.length}`);
  }
  if (filter.unitId) {
    params.push(filter.unitId);
    where.push(`a.unit_id = $${params.length}`);
  }
  if (filter.runId) {
    params.push(filter.runId);
    where.push(`a.run_id = $${params.length}`);
  }
  const rows = await db.query(`${ANOMALY_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.number DESC`, params);
  return rows.map(anomalyOut);
}

export async function getAnomaly(db: Db, id: string) {
  const [r] = await db.query(`${ANOMALY_SQL} WHERE a.id = $1`, [id]);
  if (!r) throw fail(404, 'Anomaly not found.');
  const events = await db.query('SELECT id, at, type, actor_name, details FROM anomaly_events WHERE anomaly_id = $1 ORDER BY at, id', [id]);
  return { anomaly: anomalyOut(r), events: events.map((e: any) => ({ id: e.id, at: e.at, type: e.type, actorName: e.actor_name, details: e.details })) };
}

/** Attach a photo or file that was uploaded before. It becomes part of the anomaly's history. */
export async function addAnomalyFile(db: Db, user: User, id: string, raw: unknown) {
  const input = z.object({ attachmentId: z.string().regex(/^[a-f0-9]{64}$/), filename: z.string().trim().min(1).max(255) }).parse(raw);
  if (!has(user, 'admin', 'author', 'conductor', 'qa', 'operator', 'approver')) throw fail(403, 'You do not have permission to work anomalies.');
  return db.tx(async (q) => {
    const [a] = await q.query('SELECT id, number, status FROM anomalies WHERE id = $1 FOR UPDATE', [id]);
    if (!a) throw fail(404, 'Anomaly not found.');
    if (a.status === 'closed') throw fail(409, 'This anomaly is closed.');
    const [f] = await q.query('SELECT mime, size FROM attachments WHERE id = $1', [input.attachmentId]);
    if (!f) throw fail(400, 'Upload the file before attaching it.');
    const details = { attachmentId: input.attachmentId, filename: input.filename, mime: f.mime, size: f.size };
    await anomalyEvent(q, id, 'attachment', user, details);
    await audit(q, user, 'anomaly.file_added', 'anomaly', id, { code: `AR-${String(a.number).padStart(4, '0')}`, ...details });
    return { id };
  });
}

const NEXT_STATUS: Record<string, string[]> = {
  open: ['investigating', 'dispositioned'],
  investigating: ['open', 'dispositioned'],
  dispositioned: ['investigating', 'closed'],
  closed: [],
};

export async function updateAnomaly(db: Db, user: User, id: string, raw: unknown) {
  const input = AnomalyUpdate.parse(raw);
  return db.tx(async (q) => {
    const [a] = await q.query('SELECT * FROM anomalies WHERE id = $1 FOR UPDATE', [id]);
    if (!a) throw fail(404, 'Anomaly not found.');
    if (a.status === 'closed') throw fail(409, 'This anomaly is closed.');
    const code = `AR-${String(a.number).padStart(4, '0')}`;
    const isQa = has(user, 'qa', 'admin');
    const canWork = has(user, 'admin', 'author', 'conductor', 'qa', 'operator', 'approver');
    if (!canWork) throw fail(403, 'You do not have permission to work anomalies.');

    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (col: string, v: unknown) => {
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    };
    const changed: Record<string, unknown> = {};
    if (input.title !== undefined && input.title !== a.title) (set('title', input.title), (changed.title = { from: a.title, to: input.title }));
    if (input.description !== undefined && input.description !== a.description) (set('description', input.description), (changed.description = { from: a.description, to: input.description }));
    if (input.severity !== undefined && input.severity !== a.severity) (set('severity', input.severity), (changed.severity = { from: a.severity, to: input.severity }));
    if (input.rootCause !== undefined && input.rootCause !== a.root_cause) (set('root_cause', input.rootCause), (changed.rootCause = { from: a.root_cause, to: input.rootCause }));
    if (input.correctiveAction !== undefined && input.correctiveAction !== a.corrective_action) (set('corrective_action', input.correctiveAction), (changed.correctiveAction = { from: a.corrective_action, to: input.correctiveAction }));
    if (input.disposition !== undefined && input.disposition !== a.disposition) {
      if (!has(user, 'qa', 'conductor', 'admin')) throw fail(403, 'Only QA or a Test Conductor can disposition an anomaly.');
      set('disposition', input.disposition);
      changed.disposition = input.disposition;
    }
    let newStatus: string | null = null;
    if (input.status && input.status !== a.status) {
      if (!NEXT_STATUS[a.status].includes(input.status)) throw fail(409, `Cannot move from ${a.status} to ${input.status}.`);
      const disposition = input.disposition !== undefined ? input.disposition : a.disposition;
      if (input.status === 'dispositioned' && !disposition) throw fail(409, 'Choose a disposition first.');
      if (input.status === 'closed') {
        if (!isQa) throw fail(403, 'Only QA can close an anomaly.');
        const rootCause = input.rootCause ?? a.root_cause;
        if (!rootCause.trim()) throw fail(409, 'Record the root cause before closing.');
        if (disposition === 'retest' || disposition === 'rework' || disposition === 'repair') {
          if (!a.retest_run_id) throw fail(409, `Disposition "${disposition}" needs a passing retest run before closure. Start a retest from this anomaly.`);
          // The latest retest for record decides. One that was started by mistake and aborted does not count.
          const cols = 'id, status, result, run_no, dry_run, content';
          const [latest] = await q.query(`SELECT ${cols} FROM runs WHERE retest_of = $1 AND NOT dry_run AND status <> 'aborted' ORDER BY run_no DESC LIMIT 1`, [id]);
          const rr = latest ?? (await q.query(`SELECT ${cols} FROM runs WHERE id = $1`, [a.retest_run_id]))[0];
          if (rr.id !== a.retest_run_id) set('retest_run_id', rr.id);
          const rcode = `RUN-${String(rr.run_no).padStart(4, '0')}`;
          if (rr.status !== 'completed' || rr.result !== 'pass') throw fail(409, `Retest ${rcode} has not passed yet.`);
          if (rr.dry_run) throw fail(409, `Retest ${rcode} was a dry run, which is not for record. Run the retest for record.`);
          // The step that failed has to have been done again, not skipped.
          const step = a.step_key ? projectRun(rr.content, await loadRunEvents(q, rr.id)).byKey.get(a.step_key) : undefined;
          if (step && step.status !== 'complete') throw fail(409, `Step ${step.number} (where the anomaly was found) was ${step.status.replace('_', ' ')} in retest ${rcode}. It has to be completed.`);
        }
        set('closed_by', user.id);
        sets.push('closed_at = now()');
      }
      set('status', input.status);
      newStatus = input.status;
    }
    if (sets.length) {
      params.push(id);
      await q.query(`UPDATE anomalies SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params);
    }
    if (newStatus) await anomalyEvent(q, id, 'status_changed', user, { from: a.status, to: newStatus, ...changed });
    else if (Object.keys(changed).length) await anomalyEvent(q, id, 'updated', user, changed);
    if (input.comment) await anomalyEvent(q, id, 'comment', user, { text: input.comment });
    if (newStatus === 'closed' && a.unit_id) await unitEvent(q, a.unit_id, 'anomaly_closed', user, { anomalyId: id, code, disposition: input.disposition ?? a.disposition });
    if (newStatus || Object.keys(changed).length) await audit(q, user, 'anomaly.updated', 'anomaly', id, { code, status: newStatus ?? a.status });
    return { id };
  });
}

// ---------------------------------------------------------------- dashboard helpers
export async function hardwareSummary(db: Db) {
  const [counts] = await db.query(`SELECT count(*)::int AS units,
      count(*) FILTER (WHERE status = 'hold' OR status = 'failed')::int AS on_hold,
      count(*) FILTER (WHERE status = 'in_test')::int AS in_test FROM units`);
  const [an] = await db.query(`SELECT count(*) FILTER (WHERE status <> 'closed')::int AS open,
      count(*) FILTER (WHERE status <> 'closed' AND severity = 'critical')::int AS critical FROM anomalies`);
  return { units: counts.units, onHold: counts.on_hold, inTest: counts.in_test, openAnomalies: an.open, criticalAnomalies: an.critical };
}
