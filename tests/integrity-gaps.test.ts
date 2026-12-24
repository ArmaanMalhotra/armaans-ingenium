// Ways a test record could become wrong without anyone noticing. Each of these was
// reproduced against the app before it was fixed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../src/server/db.ts';
import { openTestDb } from './test-db.ts';
import { setPlatform } from '../src/server/platform.ts';
import { nodePlatform } from '../src/server/platform-node.ts';
import { createApp } from '../src/server/app.ts';
import { seedDemo, DEMO_PASSWORD } from '../src/server/seed.ts';
import { verifyRun } from '../src/server/integrity.ts';
import { evaluate, parseNumber } from '../src/shared/limits.ts';
import { parseMeasure } from '../src/shared/import.ts';
import { config } from '../src/server/config.ts';

let db: Db;
let app: ReturnType<typeof createApp>;
let n = 0;
const cid = () => `gap-${Date.now()}-${n++}`;
async function login(email: string) {
  const headers = { 'content-type': 'application/json', origin: 'http://localhost' };
  const r = await app.request('/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  const call = async (method: string, p: string, body?: unknown) => {
    const res = await app.request(p, { method, headers: { ...headers, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as any };
  };
  return { get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b), patch: (p: string, b: unknown) => call('PATCH', p, b), call };
}
type Client = Awaited<ReturnType<typeof login>>;
const act = (who: Client, runId: string, action: any, extra: any = {}) => who.post(`/api/runs/${runId}/actions`, { clientEventId: cid(), action, ...extra });

let tc: Client, op: Client, qa: Client, admin: Client;
beforeAll(async () => {
  config.dataDir = fs.mkdtempSync('/tmp/aig-gap-');
  setPlatform(nodePlatform);
  db = await openTestDb();
  app = createApp(db);
  await seedDemo(db, { quiet: true });
  [tc, op, qa, admin] = await Promise.all(['conductor', 'operator', 'qa', 'admin'].map((x) => login(`${x}@example.org`)));
}, 120_000);
afterAll(async () => {
  await db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

describe('numbers', () => {
  it('never turns a decimal comma into a number ten times too big', () => {
    expect(parseNumber('7,9')).toBeNull();
    expect(parseNumber('3,30')).toBeNull();
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('12,345,678')).toBe(12345678);
    const field = { key: 'v', label: 'Leak', type: 'number' as const, required: true, max: 100 };
    expect(evaluate(field, '7,9')).toMatchObject({ state: 'invalid', message: expect.stringMatching(/7\.9/) });
  });
  it('does not import a limit with a decimal comma as a different limit', () => {
    const f = parseMeasure('3V3 rail = 3,135..3,465 V') as any;
    expect([f.min, f.max]).not.toEqual([3135, 3465]);
  });
});

describe('anomaly closure', () => {
  const releasedEps = async () => (await tc.get('/api/procedures')).body.find((p: any) => p.number === 'EX-EPS-001').released.id;
  const finish = async (runId: string) => {
    const data = (await tc.get(`/api/runs/${runId}`)).body;
    for (const s of data.content.sections.flatMap((x: any) => x.steps)) {
      const gate = s.holdPoint && s.signoffs.some((x: any) => x.role === 'qa');
      const r = gate ? await act(qa, runId, { type: 'step_skipped', stepKey: s.key, reason: 'test' }, { password: DEMO_PASSWORD }) : await act(tc, runId, { type: 'step_skipped', stepKey: s.key, reason: 'test' });
      expect(r.status).toBe(200);
    }
    expect((await act(tc, runId, { type: 'run_completed' }, { password: DEMO_PASSWORD })).status).toBe(200);
  };
  const openAnomaly = async () => {
    const units = (await qa.get('/api/units')).body;
    const a = (await qa.post('/api/anomalies', { title: 'Hot spot', unitId: units.find((u: any) => u.serial === 'EPS-EM-0007').id })).body;
    await qa.patch(`/api/anomalies/${a.id}`, { rootCause: 'x', disposition: 'retest' });
    await qa.patch(`/api/anomalies/${a.id}`, { status: 'dispositioned' });
    return { ...a, units };
  };
  it('a dry run does not count as the passing retest', async () => {
    const a = await openAnomaly();
    const r = (await tc.post(`/api/anomalies/${a.id}/retest`, { dryRun: true, versionId: await releasedEps() })).body;
    await finish(r.id);
    expect((await qa.patch(`/api/anomalies/${a.id}`, { status: 'closed' })).status).toBe(409);
  });
  it('a retest where every step was skipped does not count as passing', async () => {
    const a = await openAnomaly();
    const r = (await tc.post(`/api/anomalies/${a.id}/retest`, { versionId: await releasedEps() })).body;
    await finish(r.id);
    expect((await qa.patch(`/api/anomalies/${a.id}`, { status: 'closed' })).status).toBe(409);
  });
  it('a retest must be on the same unit', async () => {
    const a = await openAnomaly();
    const other = a.units.find((u: any) => u.serial === 'UHF-EM-0005');
    const r = await tc.post('/api/runs', { versionId: await releasedEps(), unitId: other.id, retestOf: a.id });
    expect(r.status).toBe(409);
  });
});

describe('verification of the record', () => {
  it('notices when the stored result disagrees with the event log', async () => {
    const run = (await tc.get('/api/runs')).body.find((r: any) => r.status === 'in_progress');
    await db.query('ALTER TABLE runs DISABLE TRIGGER runs_guard');
    await db.query(`UPDATE runs SET status = 'completed', result = 'pass' WHERE id = $1`, [run.id]);
    const v = await verifyRun(db, run.id);
    await db.query(`UPDATE runs SET status = 'in_progress', result = NULL WHERE id = $1`, [run.id]);
    await db.query('ALTER TABLE runs ENABLE TRIGGER runs_guard');
    expect(v.ok).toBe(false);
  });
  it('notices when a photo file is replaced or missing', async () => {
    const [e] = await db.query(`SELECT run_id, payload FROM run_events WHERE type = 'attachment_added' LIMIT 1`);
    const id = e.payload.attachmentId as string;
    const find = (d: string): string | null => {
      for (const x of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, x.name);
        if (x.isDirectory()) { const r = find(p); if (r) return r; } else if (x.name.startsWith(id)) return p;
      }
      return null;
    };
    const file = find(config.dataDir)!;
    const orig = fs.readFileSync(file);
    fs.writeFileSync(file, 'swapped');
    const v = await verifyRun(db, e.run_id);
    fs.writeFileSync(file, orig);
    expect(v.ok).toBe(false);
    expect((await verifyRun(db, e.run_id)).ok).toBe(true);
  });
});

describe('who may do what', () => {
  const start = async () => {
    const eps = (await tc.get('/api/procedures')).body.find((p: any) => p.number === 'EX-EPS-001');
    return (await tc.post('/api/runs', { versionId: eps.released.id, unitSerial: 'EPS-EM-0007' })).body.id as string;
  };
  it('a Test Conductor cannot waive a QA hold point, and QA must enter a password', async () => {
    const id = await start();
    const skip = { type: 'step_skipped', stepKey: 'eps-hold', reason: 'busy' };
    expect((await act(tc, id, skip)).status).toBe(409);
    expect((await act(qa, id, skip)).status).toBe(403);
    expect((await act(qa, id, skip, { password: DEMO_PASSWORD })).status).toBe(200);
  });
  it('a redline cannot change the text under an existing signature', async () => {
    const id = await start();
    const step = (await tc.get(`/api/runs/${id}`)).body.content.sections[0].steps.find((s: any) => s.key === 'eps-visual');
    await act(op, id, { type: 'value_recorded', stepKey: 'eps-visual', inputKey: 'result', value: 'No anomalies' });
    const r = await act(tc, id, { type: 'redline_proposed', redlineId: crypto.randomUUID(), kind: 'modify', lineType: 'redline', targetStepKey: 'eps-visual', newStep: { ...step, title: 'x' }, reason: 'y' });
    expect(r.status).toBe(200); // not signed yet: allowed
    await act(op, id, { type: 'value_recorded', stepKey: 'eps-id', inputKey: 'sn', value: 'S1' });
    await act(op, id, { type: 'value_recorded', stepKey: 'eps-id', inputKey: 'cal', value: 'true' });
    // two-signature step: operator signs, then someone proposes a change
    const psu = (await db.query(`SELECT content FROM runs WHERE id = $1`, [id]))[0].content.sections[1].steps[0];
    await act(qa, id, { type: 'step_skipped', stepKey: 'eps-hold', reason: 'test' }, { password: DEMO_PASSWORD });
    for (const [k, v] of [['vpack', '7.9'], ['v1', '3.9'], ['v2', '3.9'], ['dv', '10']]) await act(op, id, { type: 'value_recorded', stepKey: psu.key, inputKey: k, value: v });
    expect((await act(op, id, { type: 'step_signed', stepKey: psu.key, slotKey: 'op' })).status).toBe(200);
    const late = await act(tc, id, { type: 'redline_proposed', redlineId: crypto.randomUUID(), kind: 'modify', lineType: 'redline', targetStepKey: psu.key, newStep: { ...psu, title: 'x' }, reason: 'y' });
    expect(late.status).toBe(409);
    expect(late.body.error).toMatch(/already signed/);
  });
  it('someone who edited a version cannot approve it, even if a colleague submits it', async () => {
    const editor = (await admin.post('/api/users', { name: 'Edie Both', email: 'edie@example.org', roles: ['author', 'approver'], password: DEMO_PASSWORD })).body;
    await db.query('UPDATE users SET must_change_password = false WHERE id = $1', [editor.id]);
    const edie = await login('edie@example.org');
    const author = await login('author@example.org');
    const p = (await author.post('/api/procedures', { number: 'IND-1', title: 'Independence' })).body;
    const v = (await author.get(`/api/versions/${p.draftVersionId}`)).body.version;
    v.content.sections[0].title = 'Edited by Edie';
    expect((await edie.call('PUT', `/api/versions/${v.id}/content`, { content: v.content })).status).toBe(200);
    await edie.call('DELETE', `/api/versions/${v.id}/lock`);
    expect((await author.post(`/api/versions/${v.id}/submit`, { changeSummary: 'first' })).status).toBe(200);
    expect((await edie.post(`/api/versions/${v.id}/decision`, { decision: 'approve', role: 'approver', password: DEMO_PASSWORD })).status).toBe(403);
  });
  it('an instrument cannot sign for a person, tick a checkbox or replace a person’s reading', async () => {
    const id = await start();
    const tok = (await admin.post('/api/admin/tokens', { name: 'Script' })).body.token;
    const send = async (body: any) => (await app.request(`/api/runs/${id}/actions`, { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify({ clientEventId: cid(), ...body }) })).status;
    expect(await send({ action: { type: 'value_recorded', stepKey: 'eps-esd', inputKey: 'strap', value: 'true' } })).toBe(409);
    await act(op, id, { type: 'value_recorded', stepKey: 'eps-esd', inputKey: 'strap', value: 'true' });
    expect(await send({ action: { type: 'step_signed', stepKey: 'eps-esd', slotKey: 'op' }, signAs: { email: 'operator@example.org', password: DEMO_PASSWORD } })).toBe(403);
    await act(op, id, { type: 'value_recorded', stepKey: 'eps-env', inputKey: 'temp', value: '21' });
    expect(await send({ action: { type: 'value_recorded', stepKey: 'eps-env', inputKey: 'temp', value: '25', reason: 'x' } })).toBe(409);
  });
});

describe('accounts', () => {
  it('reusing another person’s action id is refused, not reported as saved', async () => {
    const run = (await tc.get('/api/runs')).body.find((r: any) => r.status === 'in_progress');
    const id = cid();
    const mine = await op.post(`/api/runs/${run.id}/actions`, { clientEventId: id, action: { type: 'comment_added', text: 'from Olivia' } });
    expect(mine.status).toBe(200);
    const theirs = await qa.post(`/api/runs/${run.id}/actions`, { clientEventId: id, action: { type: 'comment_added', text: 'from Quinn' } });
    expect(theirs.status).toBe(409);
  });
  it('a temporary password must be changed before the account can sign or record', async () => {
    await admin.post('/api/users', { name: 'New Person', email: 'new@example.org', roles: ['operator'], password: DEMO_PASSWORD });
    const np = await login('new@example.org');
    const run = (await tc.get('/api/runs')).body.find((r: any) => r.status === 'in_progress');
    expect((await act(np, run.id, { type: 'comment_added', text: 'hi' })).status).toBe(403);
  });
});
