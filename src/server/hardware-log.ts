import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { checkLogEntry, summariseLog, type LogEntry } from '../shared/hardware-log.ts';
import type { User } from './auth.ts';
import { uuid } from './crypto.ts';
import type { Db, Queryable } from './db.ts';
import { calState } from './equipment.ts';
import { audit } from './integrity.ts';

const fail = (status: 400 | 403 | 404 | 409, message: string) => new HTTPException(status, { message });
const num = z.number().finite();
const item = z.string().trim().min(1, 'Give the connector or fastener an ID').max(100);
const files = z.array(z.object({ attachmentId: z.string().regex(/^[a-f0-9]{64}$/), filename: z.string().trim().min(1).max(255) })).max(10).default([]);
const base = { files, note: z.string().trim().max(1000).default(''), runId: z.string().max(100).nullable().optional() };
const Input = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['mate', 'demate']), item, ...base }),
  z.object({ kind: z.literal('mate_limit'), item, value: num.int().positive().max(100000), ...base }),
  z.object({ kind: z.literal('torque'), item, value: num.nonnegative(), valueUnit: z.string().trim().min(1, 'Unit is required').max(20), min: num.nullable().default(null), max: num.nullable().default(null), rework: z.boolean().default(false), equipmentId: z.string().max(100), ...base }),
  z.object({ kind: z.literal('hours'), value: num.positive().max(100000), ...base }),
  z.object({ kind: z.literal('check'), refId: z.string().max(100), runId: base.runId }).strict(), // a note or photo belongs in an entry of its own, where it is shown
  z.object({ kind: z.literal('void'), refId: z.string().max(100), note: z.string().trim().min(3, 'Give the reason').max(1000), runId: base.runId }),
]);

export async function loadLog(q: Queryable, unitId: string): Promise<LogEntry[]> {
  const rows = await q.query('SELECT l.*, r.run_no FROM hardware_log l LEFT JOIN runs r ON r.id = l.run_id WHERE l.unit_id = $1 ORDER BY l.seq', [unitId]);
  return rows.map((r) => ({
    id: r.id, seq: r.seq, at: new Date(r.at).toISOString(), kind: r.kind, item: r.item, value: r.value, valueUnit: r.value_unit, min: r.min, max: r.max, rework: r.rework,
    equipment: r.equipment, note: r.note, files: r.files, refId: r.ref_id, runId: r.run_id, runNo: r.run_no ?? null, actorId: r.actor_id, actorName: r.actor_name,
  }));
}
export const getLog = async (q: Queryable, unitId: string) => summariseLog(await loadLog(q, unitId));

/** The unit's log, with the number of reworked fasteners on it and on every part inside it. */
export async function getLogPage(q: Queryable, unitId: string) {
  const parts = await q.query(`WITH RECURSIVE t AS (SELECT id FROM units WHERE id = $1 UNION SELECT u.id FROM units u JOIN t ON u.parent_id = t.id) SELECT DISTINCT l.unit_id FROM hardware_log l JOIN t ON t.id = l.unit_id WHERE l.rework`, [unitId]);
  let reworked = 0;
  for (const p of parts) reworked += (await getLog(q, p.unit_id)).fasteners.filter((f) => f.rework).length;
  return { ...(await getLog(q, unitId)), reworked };
}

export async function addLog(db: Db, user: User, unitId: string, raw: unknown) {
  if (!['operator', 'conductor', 'qa'].some((r) => user.roles.includes(r as any))) throw fail(403, 'You need the Operator, Test Conductor or QA role to add to the hardware log.');
  const e = Input.parse(raw);
  return db.tx(async (q) => {
    // Locking the unit puts entries in one order, so two people cannot both "mate" J4.
    const [unit] = await q.query('SELECT id, serial FROM units WHERE id = $1 FOR UPDATE', [unitId]);
    if (!unit) throw fail(404, 'Unit not found.');
    if (e.runId && !(await q.query('SELECT 1 FROM runs WHERE id = $1 AND unit_id = $2', [e.runId, unitId])).length) throw fail(409, 'That run is not on this unit.');
    const now = await loadLog(q, unitId);
    const name = 'item' in e ? e.item : '';
    const problem = checkLogEntry(summariseLog(now), { kind: e.kind, item: name, refId: 'refId' in e ? e.refId : null, actorId: user.id });
    if (problem) throw fail(409, problem);
    let equipment: LogEntry['equipment'] = null;
    if (e.kind === 'torque') {
      if (e.min !== null && e.max !== null && e.min > e.max) throw fail(400, 'The minimum is above the maximum.');
      const [t] = await q.query('SELECT * FROM equipment WHERE id = $1', [e.equipmentId]);
      if (!t) throw fail(404, 'Choose the torque tool from the equipment list.');
      const cal = calState({ calRequired: t.cal_required, calDue: t.cal_due });
      if (t.retired || cal === 'expired' || cal === 'unknown') throw fail(409, `${t.asset_id} is ${t.retired ? 'retired' : cal === 'expired' ? `out of calibration since ${t.cal_due}` : 'missing its calibration date'}. Torque needs a calibrated tool.`);
      equipment = { id: t.asset_id, name: t.name, calDue: t.cal_required ? t.cal_due : 'not required' };
    }
    const attached: LogEntry['files'] = [];
    for (const f of 'files' in e ? e.files : []) {
      const [a] = await q.query('SELECT mime FROM attachments WHERE id = $1', [f.attachmentId]);
      if (!a) throw fail(400, 'Upload the photo before adding it to the log.');
      attached.push({ ...f, mime: a.mime });
    }
    const id = uuid();
    const v = e as any;
    await q.query(
      `INSERT INTO hardware_log (id, unit_id, seq, kind, item, value, value_unit, min, max, rework, equipment, note, ref_id, run_id, actor_id, actor_name, files) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [id, unitId, (now.at(-1)?.seq ?? 0) + 1, e.kind, name, v.value ?? null, e.kind === 'hours' ? 'h' : (v.valueUnit ?? ''), v.min ?? null, v.max ?? null, v.rework ?? false, equipment ? JSON.stringify(equipment) : null, 'note' in e ? e.note : '', v.refId ?? null, e.runId ?? null, user.id, user.name, JSON.stringify(attached)],
    );
    await audit(q, user, `hardware_log.${e.kind}`, 'unit', unitId, { serial: unit.serial, entryId: id, ...e });
    return { id };
  });
}
