// Equipment calibration, baseline comparison, verification matrix and the data package.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Db } from '../src/server/db.ts';
import { openTestDb } from './test-db.ts';
import { setPlatform } from '../src/server/platform.ts';
import { nodePlatform } from '../src/server/platform-node.ts';
import { createApp } from '../src/server/app.ts';
import { seedDemo, DEMO_PASSWORD } from '../src/server/seed.ts';
import { calState } from '../src/server/equipment.ts';
import { parseCsv, parseRequirements } from '../src/shared/requirements.ts';
import { formulaFromText, formulaToText } from '../src/shared/formula.ts';
import { exampleSteps, TEMPLATES } from '../src/shared/templates.ts';
import { importMarkdown } from '../src/shared/import.ts';
import { config } from '../src/server/config.ts';

let db: Db;
let app: ReturnType<typeof createApp>;
let n = 0;
async function login(email: string) {
  const headers = { 'content-type': 'application/json', origin: 'http://localhost' };
  const r = await app.request('/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  const raw = (method: string, p: string, body?: unknown) => app.request(p, { method, headers: { ...headers, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const call = async (method: string, p: string, body?: unknown) => {
    const res = await raw(method, p, body);
    return { status: res.status, body: (await res.json()) as any };
  };
  return { raw, get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b), put: (p: string, b: unknown) => call('PUT', p, b), patch: (p: string, b: unknown) => call('PATCH', p, b), del: (p: string) => call('DELETE', p) };
}
type Client = Awaited<ReturnType<typeof login>>;
const act = (who: Client, runId: string, action: any, extra: any = {}) => who.post(`/api/runs/${runId}/actions`, { clientEventId: `c-${Date.now()}-${n++}`, action, ...extra });
const ok = async <T extends { status: number; body: any }>(p: Promise<T>) => {
  const r = await p;
  if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

const PROCEDURE = `# Power check
## Test
### Rails
- Verifies: TST-001
- Measure: Input voltage = 7..9 V
- Metric: t.vin
- Measure: Input current <= 2 A
- Calc: Input power = [Input voltage] * [Input current] | <= 10 W
- Metric: t.pin
- Shift: 10 %
### Look at it
- Verifies: TST-002
- Check: No damage
`;
let tc: Client, op: Client, qa: Client, author: Client, approver: Client;
let versionId: string, unitId: string;
let steps: any[];

async function run(v: string, i: string, extra: any = {}, failSecond = false) {
  const r = await ok(tc.post('/api/runs', { versionId, unitId, ...extra }));
  await ok(act(op, r.id, { type: 'value_recorded', stepKey: steps[0].key, inputKey: steps[0].inputs[0].key, value: v }));
  await ok(act(op, r.id, { type: 'value_recorded', stepKey: steps[0].key, inputKey: steps[0].inputs[1].key, value: i }));
  const s = await act(op, r.id, { type: 'step_signed', stepKey: steps[0].key, slotKey: steps[0].signoffs[0].key });
  if (failSecond) await ok(act(tc, r.id, { type: 'step_failed', stepKey: steps[1].key, reason: 'crack' }));
  else {
    await ok(act(op, r.id, { type: 'value_recorded', stepKey: steps[1].key, inputKey: steps[1].inputs[0].key, value: 'true' }));
    await ok(act(op, r.id, { type: 'step_signed', stepKey: steps[1].key, slotKey: steps[1].signoffs[0].key }));
  }
  const end = s.status === 200 ? await act(tc, r.id, { type: 'run_completed' }, { password: DEMO_PASSWORD }) : null;
  return { ...r, sign: s, end };
}

beforeAll(async () => {
  config.dataDir = fs.mkdtempSync('/tmp/aig-camp-');
  setPlatform(nodePlatform);
  db = await openTestDb();
  app = createApp(db);
  await seedDemo(db, { quiet: true });
  [tc, op, qa, author, approver] = await Promise.all(['conductor', 'operator', 'qa', 'author', 'approver'].map((x) => login(`${x}@example.org`)));
  const im = importMarkdown(PROCEDURE);
  expect([im.errors, im.warnings]).toEqual([[], []]);
  const p = await ok(author.post('/api/procedures', { number: 'T-PWR-1', title: 'Power check', description: '' }));
  versionId = p.draftVersionId;
  await ok(author.post(`/api/versions/${versionId}/lock`));
  await ok(author.put(`/api/versions/${versionId}/content`, { content: im.content, changeSummary: 'x' }));
  await ok(author.del(`/api/versions/${versionId}/lock`));
  await ok(author.post(`/api/versions/${versionId}/submit`, { changeSummary: 'first' }));
  for (const [who, role] of [[qa, 'qa'], [approver, 'approver']] as const) await ok(who.post(`/api/versions/${versionId}/decision`, { role, decision: 'approve', password: DEMO_PASSWORD, comment: '' }));
  steps = im.content!.sections[0].steps;
  unitId = (await ok(tc.post('/api/units', { serial: 'CAMP-1', name: 'Test board', kind: 'subsystem' }))).id;
}, 120_000);
afterAll(async () => {
  await db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

describe('equipment', () => {
  it('is usable through its due date', () => {
    const e = (calDue: string, calRequired = true) => calState({ calDue, calRequired }, '2027-05-01');
    expect([e('2027-05-01'), e('2027-04-30'), e('2027-05-31'), e('2027-06-01'), e(''), e('', false)]).toEqual(['due_soon', 'expired', 'due_soon', 'ok', 'unknown', 'not_required']);
  });
  it('blocks an expired instrument for record, even when its ID is typed by hand', async () => {
    const e = await ok(tc.post('/api/equipment', { assetId: 'DMM-9', name: 'Meter', calDue: '2020-01-01' }));
    expect((await op.post('/api/equipment', { assetId: 'X', name: 'X' })).status).toBe(403);
    expect((await tc.post('/api/equipment', { assetId: 'dmm-9', name: 'Other' })).status).toBe(409);
    expect((await tc.post('/api/equipment', { assetId: 'BAD', name: 'Bad date', calDue: '2027-02-31' })).status).toBe(400);
    expect((await tc.post('/api/equipment', { assetId: 'NODATE', name: 'No date yet', calDue: '' })).status).toBe(200);
    const start = (who: Client, eq: any, extra = {}) => who.post('/api/runs', { versionId, unitId, equipment: [eq], ...extra });
    expect((await start(tc, { name: 'Meter', equipmentId: e.id })).status).toBe(409);
    expect((await start(tc, { name: 'lies', id: 'dmm-9', calDue: '2099-01-01' })).status).toBe(409);
    expect((await start(tc, { name: 'Meter', equipmentId: e.id, calOverride: 'fine' })).status).toBe(403);
    expect((await start(tc, { name: 'Meter', equipmentId: e.id }, { dryRun: true })).status).toBe(200);
    await ok(tc.patch(`/api/equipment/${e.id}`, { calDue: '2099-01-01' }));
    const r = await ok(start(tc, { name: 'wrong name', equipmentId: e.id, calDue: '1999-01-01', calOverrideBy: 'Nobody' }));
    const started = (await ok(tc.get(`/api/runs/${r.id}`))).events[0].payload.equipment[0];
    expect(started).toEqual({ equipmentId: e.id, name: 'Meter', id: 'DMM-9', calDue: '2099-01-01' });
    await ok(tc.patch(`/api/equipment/${e.id}`, { assetId: 'DMM-9B' }));
    const use = await ok(tc.get(`/api/equipment/${e.id}`));
    expect(use.runs.map((x: any) => x.runNo)).toContain(r.runNo);
    expect(use.history.some((h: any) => h.changes?.calDue?.from === '2020-01-01')).toBe(true);
    await ok(act(tc, r.id, { type: 'run_aborted', reason: 'test' }, { password: DEMO_PASSWORD }));
  });
});

describe('baseline comparison', () => {
  it('blocks sign-off when a calculated value moved too far from the baseline run', async () => {
    const a = await run('8', '1', { phase: 'baseline' });
    expect(a.end!.status).toBe(200);
    const good = await run('8', '1.05', { phase: 'post_vibe' });
    expect(good.end!.status).toBe(200);
    const bad = await run('8', '1.2', { phase: 'post_vibe' });
    expect(bad.sign.status).toBe(409);
    expect(bad.sign.body.error).toMatch(/Input power/);
    // compared with the baseline, not with the run before it
    expect((await ok(tc.get(`/api/runs/${bad.id}`))).events[0].payload.baseline).toMatchObject({ runId: a.id, values: { 't.pin': { value: 8 }, 't.vin': { value: 8 } } });
    const t = await ok(tc.get(`/api/units/${unitId}/trends`));
    const pin = t.metrics.find((m: any) => m.metric === 't.pin');
    expect(pin.points[good.id]).toMatchObject({ value: 8.4, shiftPct: 5, state: 'pass' });
    expect(pin.points[bad.id]).toMatchObject({ value: 9.6, state: 'fail' }); // out of limits: the history shows it, but never as a good value
    const csv = await (await tc.raw('GET', `/api/runs/${good.id}/values.csv`)).text();
    expect(csv).toMatch(/Input power,8\.4,W,.*t\.pin,8,RUN-\d+,5/);
    await ok(act(tc, bad.id, { type: 'run_aborted', reason: 'test' }, { password: DEMO_PASSWORD }));
  });
  it('refuses a baseline from another unit or an unfinished run, and lets you choose none', async () => {
    const other = (await ok(tc.post('/api/units', { serial: 'CAMP-2', name: 'Other', kind: 'subsystem' }))).id;
    const base = (await ok(tc.get(`/api/units/${unitId}`))).runs.find((r: any) => r.phase === 'baseline');
    expect((await tc.post('/api/runs', { versionId, unitId: other, baselineRunId: base.id })).status).toBe(409);
    const r = await ok(tc.post('/api/runs', { versionId, unitId, baselineRunId: null }));
    expect((await ok(tc.get(`/api/runs/${r.id}`))).events[0].payload.baseline).toBeUndefined();
    expect((await tc.post('/api/runs', { versionId, unitId, baselineRunId: r.id })).status).toBe(409);
    await ok(act(tc, r.id, { type: 'run_aborted', reason: 'test' }, { password: DEMO_PASSWORD }));
    await expect(db.query(`UPDATE runs SET phase = 'final' WHERE id = $1`, [r.id])).rejects.toThrow(/cannot change/);
  });
});

describe('requirements', () => {
  it('reads CSV and Satsheet files', () => {
    expect(parseCsv('a;b\r\n"x;1";"say ""hi""\nthere"\r\n')).toEqual([['a', 'b'], ['x;1', 'say "hi"\nthere']]);
    const r = parseRequirements('Req ID,Title,Requirement,Verification Method,Source\nSYS-1,Mass,"Mass, total, shall be < 6 kg",T/I,ICD rev B\nSYS-1,Again,x,,\nbad id,x,y,,\n');
    expect(r.rows).toEqual([{ identifier: 'SYS-1', title: 'Mass', text: 'Mass, total, shall be < 6 kg', source: 'ICD rev B', methods: ['test', 'inspection'] }]);
    expect(r.warnings).toHaveLength(2);
    expect(parseRequirements('foo,bar\n1,2').errors).toHaveLength(1);
    const s = parseRequirements(JSON.stringify({ schemaVersion: 1, name: 'Sat', requirements: [{ id: 'x', identifier: 'TST-001', title: 'Mass', text: 'Mass < {{m}}', verification: ['analysis', 'auto', 'test'] }] }));
    expect(s.rows[0]).toMatchObject({ identifier: 'TST-001', methods: ['analysis', 'test'], source: 'Satsheet: Sat' });
    expect(s.warnings).toHaveLength(1);
  });
  it('takes its status from the records', async () => {
    const rows = [
      { identifier: 'tst-001', title: 'Input power', text: 'Power shall be below 10 W' },
      { identifier: 'TST-002', title: 'No damage' },
      { identifier: 'TST-003', title: 'Orbit life', methods: ['analysis'] },
    ];
    expect((await op.post('/api/requirements', { rows })).status).toBe(403);
    expect(await ok(author.post('/api/requirements', { rows }))).toMatchObject({ added: 3 });
    expect(await ok(author.post('/api/requirements', { rows }))).toMatchObject({ unchanged: 3 });
    const get = async (id: string, u = unitId) => (await ok(tc.get(`/api/requirements?unitId=${u}`))).rows.find((r: any) => r.identifier.toLowerCase() === id);
    // the last reading was out of limits (in a run that was then aborted), so the earlier pass does not stand
    expect((await get('tst-001')).status).toBe('failed');
    await run('8', '1');
    expect((await get('tst-001')).status).toBe('verified');
    // a rerun that is still going does not undo a finished result
    const again = await ok(tc.post('/api/runs', { versionId, unitId }));
    await ok(act(op, again.id, { type: 'value_recorded', stepKey: steps[0].key, inputKey: steps[0].inputs[0].key, value: '8' }));
    expect((await get('tst-001')).status).toBe('verified');
    await ok(act(tc, again.id, { type: 'run_aborted', reason: 'test' }, { password: DEMO_PASSWORD }));
    expect((await get('tst-003')).status).toBe('open');
    // another unit has no evidence of its own
    const other = (await ok(tc.get('/api/units'))).find((u: any) => u.serial === 'CAMP-2').id;
    expect((await get('tst-001', other)).status).toBe('open');
    // a later failure on the same step replaces the earlier pass
    const f = await run('8', '1', {}, true);
    expect((await get('tst-002')).status).toBe('failed');
    expect((await get('tst-001')).status).toBe('verified');
    // ... until the anomaly is closed as acceptable, or a retest passes
    const a = await ok(qa.post('/api/anomalies', { title: 'Crack', runId: f.id, stepKey: steps[1].key }));
    expect((await get('tst-002')).status).toBe('failed');
    await run('8', '1');
    expect((await get('tst-002')).status).toBe('verified');
    expect((await get('tst-002')).evidence.filter((e: any) => !e.superseded && e.state !== 'not_done')).toHaveLength(1);
    void a;
    // closing without a test needs QA and a stated reason, and does not survive a change of wording
    const id = (await get('tst-003')).id;
    expect((await author.post(`/api/requirements/${id}/closure`, { closure: 'verified', note: 'report' })).status).toBe(403);
    expect((await qa.post(`/api/requirements/${id}/closure`, { closure: 'verified', note: '' })).status).toBe(400);
    await ok(qa.post(`/api/requirements/${id}/closure`, { closure: 'verified', note: 'Life analysis rev 2' }));
    expect((await get('tst-003')).status).toBe('verified');
    expect(await ok(author.post('/api/requirements', { rows: [{ identifier: 'TST-003', title: 'Orbit life', text: '5 years', methods: ['analysis'] }] }))).toMatchObject({ reopened: 1 });
    expect((await get('tst-003')).status).toBe('open');
  });
});

describe('templates', () => {
  it('all import without a warning, and cannot go to review until EXAMPLE values are checked', async () => {
    for (const t of TEMPLATES) {
      const r = importMarkdown(t.text);
      expect([t.id, r.errors, r.warnings]).toEqual([t.id, [], []]);
      expect(t.id === 'tvac' || exampleSteps(r.content!).length > 0).toBe(true);
    }
    const mass = importMarkdown(TEMPLATES.find((t) => t.id === 'mass')!.text).content!;
    const p = await ok(author.post('/api/procedures', { number: 'T-MASS', title: 'Mass', description: '' }));
    const v = `/api/versions/${p.draftVersionId}`;
    await ok(author.post(`${v}/lock`));
    await ok(author.put(`${v}/content`, { content: mass, changeSummary: 'x' }));
    const no = await author.post(`${v}/submit`, { changeSummary: 'first' });
    expect([no.status, no.body.error]).toEqual([409, expect.stringMatching(/Weigh the unit/)]);
    const fixed = JSON.parse(JSON.stringify(mass).replaceAll('EXAMPLE limit', 'Limit'));
    await ok(author.put(`${v}/content`, { content: fixed, changeSummary: 'x' }));
    await ok(author.post(`${v}/submit`, { changeSummary: 'first' }));
  });
});

describe('formula text', () => {
  const f = [{ key: 'a', label: 'V in', type: 'number' }, { key: 'b', label: 'Same', type: 'number' }, { key: 'c', label: 'same', type: 'number' }, { key: 'd', label: 'Out', type: 'calc' }];
  it('converts both ways and never guesses between fields with one name', () => {
    expect(formulaToText('{a} * {b}', f)).toBe('[V in] * {b}');
    expect(formulaFromText('[v in] * {b}', f, 3)).toEqual({ formula: '{a} * {b}', unknown: [] });
    expect(formulaFromText('[Same] + [Out]', f, 3).unknown).toEqual(['Same', 'Out']);
  });
});

describe('hardware log', () => {
  it('counts mates, needs a second person and a calibrated tool, and never deletes', async () => {
    const url = `/api/units/${unitId}/log`;
    const add = (who: Client, b: any) => who.post(url, b);
    await ok(add(op, { kind: 'mate_limit', item: 'J7', value: 2 }));
    const first = await ok(add(op, { kind: 'mate', item: 'J7' }));
    expect((await add(op, { kind: 'mate', item: ' j7 ' })).status).toBe(409);
    expect((await add(op, { kind: 'check', refId: first.id })).status).toBe(409);
    await ok(add(qa, { kind: 'check', refId: first.id }));
    // two people pressing at once: exactly one entry wins
    const race = await Promise.all([add(op, { kind: 'demate', item: 'J7' }), add(tc, { kind: 'demate', item: 'J7' })]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    const wrong = await ok(add(op, { kind: 'mate', item: 'J7' }));
    expect((await add(op, { kind: 'void', refId: wrong.id, note: '' })).status).toBe(400);
    await ok(add(op, { kind: 'void', refId: wrong.id, note: 'wrong connector' }));
    const tool = (await ok(tc.post('/api/equipment', { assetId: 'TQ-1', name: 'Torque wrench', calDue: '2020-01-01' }))).id;
    const torque = { kind: 'torque', item: 'Bolt 3', value: 0.9, valueUnit: 'N·m', min: 0.6, max: 0.8, rework: true, equipmentId: tool };
    expect((await add(op, torque)).status).toBe(409);
    await ok(tc.patch(`/api/equipment/${tool}`, { calDue: '2099-01-01' }));
    await ok(add(op, torque));
    await ok(add(op, { kind: 'hours', value: 1.5 }));
    const d = await ok(tc.get(url));
    expect(d.connectors).toMatchObject([{ item: 'J7', mates: 1, limit: 2, mated: false }]);
    expect(d.fasteners).toMatchObject([{ item: 'Bolt 3', ok: false, rework: true }]);
    expect(d.hours).toBe(1.5);
    expect(d.lines.find((l: any) => l.id === wrong.id).voided.reason).toBe('wrong connector');
    await expect(db.query('DELETE FROM hardware_log')).rejects.toThrow();
  });
});

describe('data package', () => {
  it('is a valid ZIP whose manifest checks out', async () => {
    const res = await tc.raw('GET', `/api/units/${unitId}/package.zip`);
    expect(res.status).toBe(200);
    const dir = fs.mkdtempSync('/tmp/aig-zip-');
    try {
      fs.writeFileSync(path.join(dir, 'p.zip'), Buffer.from(await res.arrayBuffer()));
      expect(execFileSync('unzip', ['-t', 'p.zip'], { cwd: dir }).toString()).toMatch(/No errors detected/);
      execFileSync('unzip', ['-q', 'p.zip'], { cwd: dir });
      const root = path.join(dir, fs.readdirSync(dir).find((x) => x.startsWith('CAMP-1'))!);
      execFileSync('shasum', ['-a', '256', '-c', 'MANIFEST.sha256'], { cwd: root });
      expect(fs.readFileSync(path.join(root, '01_summary.pdf')).subarray(0, 5).toString()).toBe('%PDF-');
      expect(fs.readdirSync(path.join(root, '04_runs')).length).toBeGreaterThanOrEqual(5);
      expect(fs.readFileSync(path.join(root, '02_verification_matrix.csv'), 'utf8')).toMatch(/tst-001,Input power.*Verified,RUN-/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    expect((await tc.raw('GET', '/api/units/nope/package.zip')).status).toBe(404);
  });
});
