// Shared list of test equipment. A run copies the details of each instrument when it
// starts, so later edits here never change what an old record says was used.
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { User } from './auth.ts';
import { config } from './config.ts';
import { uuid } from './crypto.ts';
import type { Db, Queryable } from './db.ts';
import { audit } from './integrity.ts';

const fail = (status: 400 | 403 | 404 | 409, message: string) => new HTTPException(status, { message });
export const realDay = (d: string) => {
  const t = Date.parse(d + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(t) && new Date(t).toISOString().startsWith(d); // 31 February rolls over, so compare
};
const day = z.string().refine(realDay, 'Use a real date like 2027-05-01');

export const EquipmentInput = z.object({
  assetId: z.string().trim().min(1, 'Asset ID is required').max(100),
  name: z.string().trim().min(1, 'Name is required').max(200),
  serial: z.string().trim().max(100).default(''),
  calRequired: z.boolean().default(true),
  calDue: day.or(z.literal('')).default(''),
  location: z.string().trim().max(200).default(''),
  notes: z.string().trim().max(2000).default(''),
  retired: z.boolean().default(false),
});
const EquipmentPatch = z.object({
  assetId: EquipmentInput.shape.assetId.optional(), name: EquipmentInput.shape.name.optional(), serial: z.string().trim().max(100).optional(), calRequired: z.boolean().optional(),
  calDue: day.or(z.literal('')).optional(), location: z.string().trim().max(200).optional(), notes: z.string().trim().max(2000).optional(), retired: z.boolean().optional(),
});
const COLS = { assetId: 'asset_id', name: 'name', serial: 'serial', calRequired: 'cal_required', calDue: 'cal_due', location: 'location', notes: 'notes', retired: 'retired' } as const;

export type CalState = 'ok' | 'due_soon' | 'expired' | 'unknown' | 'not_required';
/** The calendar date at the lab, which decides whether a calibration has run out. */
export const siteDay = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
/** `today` is a calendar date; an instrument is usable through its due date. */
export function calState(e: { calRequired: boolean; calDue: string }, today = siteDay()): CalState {
  if (!e.calRequired) return 'not_required';
  if (!e.calDue) return 'unknown';
  if (e.calDue < today) return 'expired';
  return e.calDue <= new Date(Date.parse(today) + 30 * 86400_000).toISOString().slice(0, 10) ? 'due_soon' : 'ok';
}

const out = (r: any) => {
  const e = { id: r.id as string, assetId: r.asset_id as string, name: r.name as string, serial: r.serial as string, calRequired: r.cal_required as boolean, calDue: r.cal_due as string, location: r.location as string, notes: r.notes as string, retired: r.retired as boolean };
  return { ...e, cal: calState(e) };
};
/** Taking an instrument out of calibration control skips the QA check at run start, so it is QA's decision. */
const mayWaiveCal = (u: User) => u.roles.includes('qa') || u.roles.includes('admin');
const canEdit = (u: User) => ['admin', 'qa', 'conductor'].some((r) => u.roles.includes(r as any));

export async function listEquipment(db: Queryable) {
  return (await db.query('SELECT * FROM equipment ORDER BY retired, asset_id')).map(out);
}

async function assertFree(q: Queryable, assetId: string, exceptId = '') {
  if ((await q.query('SELECT 1 FROM equipment WHERE lower(asset_id) = lower($1) AND id <> $2', [assetId, exceptId])).length) throw fail(409, `Asset ID ${assetId} already exists.`);
}

export async function createEquipment(db: Db, user: User, raw: unknown) {
  if (!canEdit(user)) throw fail(403, 'Only an Admin, QA or a Test Conductor can edit the equipment list.');
  const e = EquipmentInput.parse(raw);
  if (!e.calRequired && !mayWaiveCal(user)) throw fail(403, 'Only QA or an Admin can say that an instrument needs no calibration.');
  return db.tx(async (q) => {
    await assertFree(q, e.assetId);
    const id = uuid();
    await q.query('INSERT INTO equipment (id, asset_id, name, serial, cal_required, cal_due, location, notes, retired) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, e.assetId, e.name, e.serial, e.calRequired, e.calDue, e.location, e.notes, e.retired]);
    await audit(q, user, 'equipment.created', 'equipment', id, e);
    return { id };
  });
}

export async function updateEquipment(db: Db, user: User, id: string, raw: unknown) {
  if (!canEdit(user)) throw fail(403, 'Only an Admin, QA or a Test Conductor can edit the equipment list.');
  const p = EquipmentPatch.parse(raw);
  return db.tx(async (q) => {
    const [cur] = await q.query('SELECT * FROM equipment WHERE id = $1 FOR UPDATE', [id]);
    if (!cur) throw fail(404, 'Equipment not found.');
    if (p.calRequired === false && cur.cal_required && !mayWaiveCal(user)) throw fail(403, 'Only QA or an Admin can say that an instrument needs no calibration.');
    if (p.assetId) await assertFree(q, p.assetId, id);
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [k, col] of Object.entries(COLS)) {
      const v = (p as any)[k];
      if (v === undefined || v === cur[col]) continue;
      changes[k] = { from: cur[col], to: v };
      await q.query(`UPDATE equipment SET ${col} = $1 WHERE id = $2`, [v, id]);
    }
    if (Object.keys(changes).length) await audit(q, user, 'equipment.updated', 'equipment', id, { assetId: cur.asset_id, changes });
    return { id };
  });
}

/** Every run that used an instrument: what to re-check when it comes back out of tolerance. */
export async function equipmentUse(db: Db, id: string) {
  const [e] = await db.query('SELECT * FROM equipment WHERE id = $1', [id]);
  if (!e) throw fail(404, 'Equipment not found.');
  const runs = await db.query(
    `SELECT r.id, r.run_no, r.title, r.unit_serial, r.unit_id, r.status, r.result, r.dry_run, r.started_at, x.item
     FROM runs r JOIN run_events ev ON ev.run_id = r.id AND ev.type IN ('run_started', 'equipment_added')
     CROSS JOIN LATERAL jsonb_array_elements(coalesce(ev.payload->'equipment', '[]'::jsonb)) AS x(item)
     WHERE x.item->>'equipmentId' = $1 OR (x.item->>'equipmentId' IS NULL AND lower(x.item->>'id') = lower($2)) ORDER BY r.run_no DESC`,
    [id, e.asset_id],
  );
  const history = await db.query(`SELECT at, actor_name, action, details FROM audit_events WHERE entity_type = 'equipment' AND entity_id = $1 ORDER BY seq DESC`, [id]);
  return {
    equipment: out(e),
    runs: runs.map((r) => ({ id: r.id, runNo: r.run_no, title: r.title, unitSerial: r.unit_serial, unitId: r.unit_id, status: r.status, result: r.result, dryRun: r.dry_run, startedAt: r.started_at, calDueThen: r.item.calDue ?? '', override: r.item.calOverride ?? '' })),
    history: history.map((h) => ({ at: h.at, actorName: h.actor_name, action: h.action, changes: h.details?.changes ?? null })),
  };
}
