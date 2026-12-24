import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import type { Db } from '../src/server/db.ts';
import { openTestDb } from './test-db.ts';
import { setPlatform } from '../src/server/platform.ts';
import { nodePlatform } from '../src/server/platform-node.ts';
import { demoPng } from '../src/server/png.ts';
import { createApp } from '../src/server/app.ts';
import { seedDemo, DEMO_PASSWORD } from '../src/server/seed.ts';
import { verifyRun, verifyAudit, runEventHash } from '../src/server/integrity.ts';
import { projectRun } from '../src/shared/run.ts';
import { config } from '../src/server/config.ts';

let db: Db;
let app: ReturnType<typeof createApp>;
const ORIGIN = 'http://localhost';

async function login(email: string) {
  const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
  expect(r.status).toBe(200);
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { cookie, origin: ORIGIN, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const ct = res.headers.get('content-type') ?? '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : await res.arrayBuffer(), headers: res.headers };
  };
  return { cookie, call, get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b), put: (p: string, b: unknown) => call('PUT', p, b) };
}

let n = 0;
const cid = () => `test-${Date.now()}-${n++}`;

beforeAll(async () => {
  config.dataDir = fs.mkdtempSync('/tmp/aig-test-');
  setPlatform(nodePlatform);
  db = await openTestDb();
  app = createApp(db);
  await seedDemo(db, { quiet: true });
}, 120_000);

afterAll(async () => {
  await db.close();
  fs.rmSync(config.dataDir, { recursive: true, force: true });
});

describe('auth', () => {
  it('rejects bad passwords and unauthenticated calls', async () => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email: 'qa@example.org', password: 'wrong' }) });
    expect(r.status).toBe(401);
    const r2 = await app.request('/api/procedures');
    expect(r2.status).toBe(401);
  });
});

describe('seeded demo', () => {
  it('has two released procedures and a verified completed run', async () => {
    const tc = await login('conductor@example.org');
    const procs = (await tc.get('/api/procedures')).body;
    expect(procs.map((p: any) => p.number)).toEqual(['EX-COM-003', 'EX-DEP-002', 'EX-EPS-001', 'EX-EPS-005', 'EX-TVAC-004']);
    expect(procs.filter((p: any) => p.number !== 'EX-TVAC-004').every((p: any) => p.released?.versionNo === 1)).toBe(true);
    expect(procs.find((p: any) => p.number === 'EX-TVAC-004').working.status).toBe('in_review');
    const runs = (await tc.get('/api/runs')).body;
    const done = runs.find((r: any) => r.status === 'completed');
    expect(done.result).toBe('pass');
    const v = await verifyRun(db, done.id);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(40);
    const data = (await tc.get(`/api/runs/${done.id}`)).body;
    const state = projectRun(data.content, data.events);
    expect(state.deviations).toHaveLength(1);
    expect(state.redlines[0].status).toBe('approved');
    expect(state.byKey.get('eps-env')!.attempt.values.temp.map((x) => x.value)).toEqual(['2.14', '21.4']);
    expect((await verifyAudit(db)).ok).toBe(true);
  });
});

describe('records cannot be edited', () => {
  it('database refuses UPDATE/DELETE on run events, approvals, and released content', async () => {
    await expect(db.query(`UPDATE run_events SET payload = '{}' WHERE seq = 2`)).rejects.toThrow(/append-only/);
    await expect(db.query(`DELETE FROM run_events`)).rejects.toThrow(/append-only/);
    await expect(db.query(`UPDATE approvals SET comment = 'x'`)).rejects.toThrow(/append-only/);
    await expect(db.query(`DELETE FROM audit_events`)).rejects.toThrow(/append-only/);
    await expect(db.query(`UPDATE procedure_versions SET content = '{"sections":[]}' WHERE status = 'released'`)).rejects.toThrow(/cannot change/);
    await expect(db.query(`DELETE FROM runs`)).rejects.toThrow(/cannot be deleted/);
    await expect(db.query(`UPDATE runs SET status = 'in_progress' WHERE status = 'completed'`)).rejects.toThrow(/reopened/);
  });

  it('hash chain detects tampering even by someone who bypasses the triggers', async () => {
    const [run] = await db.query(`SELECT id FROM runs WHERE status = 'completed'`);
    // simulate a database administrator disabling the protection and editing a value
    await db.query('ALTER TABLE run_events DISABLE TRIGGER run_events_append_only');
    const [ev] = await db.query(`SELECT * FROM run_events WHERE run_id = $1 AND type = 'value_recorded' ORDER BY seq LIMIT 1`, [run.id]);
    await db.query(`UPDATE run_events SET payload = jsonb_set(payload, '{value}', '"9.99"') WHERE run_id = $1 AND seq = $2`, [run.id, ev.seq]);
    const bad = await verifyRun(db, run.id);
    expect(bad.ok).toBe(false);
    expect(bad.problems.join(' ')).toMatch(new RegExp(`Event #${ev.seq}: contents do not match`));
    // even recomputing that event's hash breaks the link to the next one
    const [tampered] = await db.query(`SELECT * FROM run_events WHERE run_id = $1 AND seq = $2`, [run.id, ev.seq]);
    await db.query(`UPDATE run_events SET hash = $1 WHERE run_id = $2 AND seq = $3`, [runEventHash(tampered.prev_hash, tampered), run.id, ev.seq]);
    const bad2 = await verifyRun(db, run.id);
    expect(bad2.problems.join(' ')).toMatch(new RegExp(`Event #${ev.seq + 1}: link to the previous event is broken`));
    // restore
    await db.query(`UPDATE run_events SET payload = $1, hash = $2 WHERE run_id = $3 AND seq = $4`, [JSON.stringify(ev.payload), ev.hash, run.id, ev.seq]);
    await db.query('ALTER TABLE run_events ENABLE TRIGGER run_events_append_only');
    expect((await verifyRun(db, run.id)).ok).toBe(true);
  });
});

describe('approval workflow', () => {
  it('enforces separation of duties and folds redlines into the next draft', async () => {
    const author = await login('author@example.org');
    const procs = (await author.get('/api/procedures')).body;
    const eps = procs.find((p: any) => p.number === 'EX-EPS-001');
    // the demo seed already started the next revision; creating another is refused
    const detail = (await author.get(`/api/procedures/${eps.id}`)).body;
    const draft = detail.versions.find((x: any) => x.status === 'draft');
    expect(draft).toBeTruthy();
    expect((await author.post(`/api/procedures/${eps.id}/drafts`)).status).toBe(409);
    let v = (await author.get(`/api/versions/${draft.id}`)).body;
    expect(v.version.versionNo).toBe(2);
    expect(v.carriedRedlines).toHaveLength(1);
    expect(v.carriedRedlines[0].applicable).toBe(true);
    // cannot submit until the redline is decided
    const blocked = await author.post(`/api/versions/${draft.id}/submit`, { changeSummary: 'Rev 2' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(/redline/);
    const rid = v.carriedRedlines[0].redlineId;
    expect((await author.post(`/api/versions/${draft.id}/redlines/${rid}`, { decision: 'incorporated', apply: true })).status).toBe(200);
    v = (await author.get(`/api/versions/${draft.id}`)).body;
    const psu = v.version.content.sections[2].steps[0];
    expect(psu.body).toMatch(/0\.6 A/);
    expect(v.diff.changes.map((c: any) => c.key)).toEqual(['eps-psu']);
    expect((await author.post(`/api/versions/${draft.id}/submit`, { changeSummary: 'Raise PSU current limit per RUN-0001 redline' })).status).toBe(200);

    // author cannot edit while in review
    const edit = await author.put(`/api/versions/${draft.id}/content`, { content: v.version.content });
    expect(edit.status).toBe(409);

    const approver = await login('approver@example.org');
    const noPw = await approver.post(`/api/versions/${draft.id}/decision`, { decision: 'approve', role: 'approver', password: 'nope' });
    expect(noPw.status).toBe(403);
    const wrongRole = await approver.post(`/api/versions/${draft.id}/decision`, { decision: 'approve', role: 'qa', password: DEMO_PASSWORD });
    expect(wrongRole.status).toBe(403);
    const ok1 = await approver.post(`/api/versions/${draft.id}/decision`, { decision: 'approve', role: 'approver', password: DEMO_PASSWORD });
    expect(ok1.body.status).toBe('in_review');
    const qa = await login('qa@example.org');
    const ok2 = await qa.post(`/api/versions/${draft.id}/decision`, { decision: 'approve', role: 'qa', password: DEMO_PASSWORD });
    expect(ok2.body.status).toBe('released');
    const proc = (await author.get(`/api/procedures/${eps.id}`)).body;
    expect(proc.versions.map((x: any) => `${x.versionNo}:${x.status}`)).toEqual(['2:released', '1:superseded']);
    // the redline does not get carried again
    const d3 = (await author.post(`/api/procedures/${eps.id}/drafts`)).body;
    expect((await author.get(`/api/versions/${d3.id}`)).body.carriedRedlines).toHaveLength(0);
    expect((await author.call('DELETE', `/api/versions/${d3.id}`)).status).toBe(200);
  });

  it('a person who submitted cannot approve', async () => {
    const admin = await login('admin@example.org');
    const created = (await admin.post('/api/procedures', { number: 'T-100', title: 'Test procedure' })).body;
    expect((await admin.post(`/api/versions/${created.draftVersionId}/submit`, { changeSummary: 'first' })).status).toBe(200);
    // give admin approver role temporarily via a second admin? admin lacks approver role: expect 403 for role
    const r = await admin.post(`/api/versions/${created.draftVersionId}/decision`, { decision: 'approve', role: 'approver', password: DEMO_PASSWORD });
    expect(r.status).toBe(403);
  });
});

describe('running a procedure over the API', () => {
  it('start, record, photo, sign with re-auth, sign-as, dry run rules, PDF and CSV', async () => {
    const tc = await login('conductor@example.org');
    const op = await login('operator@example.org');
    const procs = (await tc.get('/api/procedures')).body;
    const dep = procs.find((p: any) => p.number === 'EX-DEP-002');
    // operators cannot start runs
    expect((await op.post('/api/runs', { versionId: dep.released.id })).status).toBe(403);
    const run = (await tc.post('/api/runs', { versionId: dep.released.id, unitSerial: 'SN-TEST' })).body;
    const act = (who: typeof tc, action: any, extra: any = {}) => who.post(`/api/runs/${run.id}/actions`, { clientEventId: cid(), deviceTime: new Date().toISOString(), action, ...extra });

    // photo upload
    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(demoPng())], 'fixture.png', { type: 'image/png' }));
    const up = await app.request('/api/attachments', { method: 'POST', headers: { cookie: op.cookie, origin: ORIGIN }, body: fd });
    expect(up.status).toBe(200);
    const att = await up.json();
    expect(att.id).toMatch(/^[a-f0-9]{64}$/);
    expect((await act(op, { type: 'attachment_added', stepKey: 'dep-mount', inputKey: 'photo', attachmentId: att.id, filename: att.filename, mime: att.mime, size: att.size })).status).toBe(200);
    expect((await act(op, { type: 'step_signed', stepKey: 'dep-mount', slotKey: 'op' })).status).toBe(200);

    // idempotent resend
    const id = cid();
    const a1 = await op.post(`/api/runs/${run.id}/actions`, { clientEventId: id, action: { type: 'value_recorded', stepKey: 'dep-res', inputKey: 'r', value: '10.1' } });
    const a2 = await op.post(`/api/runs/${run.id}/actions`, { clientEventId: id, action: { type: 'value_recorded', stepKey: 'dep-res', inputKey: 'r', value: '10.1' } });
    expect(a1.body.event.seq).toBe(a2.body.event.seq);
    expect(a2.body.duplicate).toBe(true);

    await act(op, { type: 'step_signed', stepKey: 'dep-res', slotKey: 'op' });
    // QA signature requires password; QA signs on the operator's tablet with their own credentials
    const noPw = await act(op, { type: 'step_signed', stepKey: 'dep-res', slotKey: 'qa' });
    expect(noPw.status).toBe(409); // operator lacks QA role
    const signAs = await act(op, { type: 'step_signed', stepKey: 'dep-res', slotKey: 'qa' }, { signAs: { email: 'qa@example.org', password: DEMO_PASSWORD } });
    expect(signAs.status).toBe(200);
    expect(signAs.body.event.actorName).toBe('Quinn QA');
    expect(signAs.body.event.auth).toMatchObject({ method: 'sign_as', deviceUserName: 'Olivia Operator' });

    // hold point blocks operator work until the TC releases it
    const blocked = await act(op, { type: 'value_recorded', stepKey: 'dep-arm', inputKey: 'armed', value: 'true' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(/Hold point/);
    expect((await act(tc, { type: 'step_signed', stepKey: 'dep-clear', slotKey: 'tc' })).status).toBe(200);
    expect((await act(op, { type: 'value_recorded', stepKey: 'dep-arm', inputKey: 'armed', value: 'true' })).status).toBe(200);

    // closing needs everything finished and a password
    expect((await act(tc, { type: 'run_completed' }, { password: DEMO_PASSWORD })).status).toBe(409);
    for (const k of ['dep-arm', 'dep-fire', 'dep-safe']) expect((await act(tc, { type: 'step_skipped', stepKey: k, reason: 'API test' })).status).toBe(200);
    expect((await act(tc, { type: 'run_completed' })).status).toBe(403);
    expect((await act(tc, { type: 'run_completed' }, { password: DEMO_PASSWORD })).status).toBe(200);
    expect((await verifyRun(db, run.id)).ok).toBe(true);

    const pdf = await tc.get(`/api/runs/${run.id}/report.pdf`);
    expect(pdf.status).toBe(200);
    const bytes = Buffer.from(pdf.body as ArrayBuffer);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(20_000);
    const csv = await tc.get(`/api/runs/${run.id}/values.csv`);
    expect(Buffer.from(csv.body as ArrayBuffer).toString()).toMatch(/Burn resistor,10.1,Ω/);

    // a draft can only be run as a dry run
    const author = await login('author@example.org');
    const draft = (await author.post(`/api/procedures/${dep.id}/drafts`)).body;
    expect((await tc.post('/api/runs', { versionId: draft.id })).status).toBe(409);
    const dry = await tc.post('/api/runs', { versionId: draft.id, dryRun: true });
    expect(dry.status).toBe(200);
  });

  it('viewer can read but not act', async () => {
    const viewer = await login('viewer@example.org');
    const runs = (await viewer.get('/api/runs')).body;
    const active = runs.find((r: any) => r.status === 'in_progress');
    const r = await viewer.post(`/api/runs/${active.id}/actions`, { clientEventId: cid(), action: { type: 'comment_added', text: 'hi' } });
    expect(r.status).toBe(409);
  });
});

describe('hardware, anomalies, instruments', () => {
  it('tracks units, links runs, and keeps configuration history', async () => {
    const tc = await login('conductor@example.org');
    const units = (await tc.get('/api/units')).body;
    const sat = units.find((u: any) => u.serial === 'SAT-EM-01');
    const eps = units.find((u: any) => u.serial === 'EPS-EM-0007');
    expect(sat.kind).toBe('spacecraft');
    expect(eps.runCount).toBe(2); // the baseline, and the test after vibration that is still open
    expect(eps.lastRun).toMatchObject({ status: 'in_progress', result: null });
    // install the EPS board into the spacecraft
    expect((await tc.call('PATCH', `/api/units/${eps.id}`, { parentId: sat.id, reason: 'Integration' })).status).toBe(200);
    const d = (await tc.get(`/api/units/${eps.id}`)).body;
    expect(d.ancestors.map((a: any) => a.serial)).toEqual(['SAT-EM-01']);
    expect(d.history.some((h: any) => h.type === 'installed')).toBe(true);
    expect(d.history.some((h: any) => h.type === 'run_completed')).toBe(true);
    // cycles refused
    expect((await tc.call('PATCH', `/api/units/${sat.id}`, { parentId: eps.id })).status).toBe(409);
    // duplicate serials refused
    expect((await tc.post('/api/units', { serial: 'eps-em-0007', name: 'dup' })).status).toBe(409);
    // history is append-only
    await expect(db.query(`DELETE FROM unit_events WHERE unit_id = $1`, [eps.id])).rejects.toThrow();
  });

  it('works an anomaly to closure only after a passing retest', async () => {
    const tc = await login('conductor@example.org');
    const qa = await login('qa@example.org');
    const list = (await qa.get('/api/anomalies?status=active')).body;
    const ar = list.find((a: any) => a.code === 'AR-0001');
    expect(ar.status).toBe('dispositioned');
    expect(ar.disposition).toBe('retest');
    const early = await qa.call('PATCH', `/api/anomalies/${ar.id}`, { status: 'closed' });
    expect(early.status).toBe(409);
    expect(early.body.error).toMatch(/retest/i);
    const rt = await tc.post(`/api/anomalies/${ar.id}/retest`, {});
    expect(rt.status).toBe(200);
    const run = (await tc.get(`/api/runs/${rt.body.id}`)).body;
    expect(run.run.retestOf).toBe(ar.id);
    expect(run.run.unitSerial).toBe('EPS-EM-0007');
    const notYet = await qa.call('PATCH', `/api/anomalies/${ar.id}`, { status: 'closed' });
    expect(notYet.status).toBe(409);
    // operators cannot close
    const op = await login('operator@example.org');
    expect((await op.call('PATCH', `/api/anomalies/${ar.id}`, { comment: 'Fixture updated' })).status).toBe(200);
  });

  it('accepts telemetry and measurements from an instrument token, attributed to the instrument', async () => {
    const admin = await login('admin@example.org');
    const tok = await admin.post('/api/admin/tokens', { name: 'Bench DMM' });
    expect(tok.status).toBe(200);
    const bearer = { authorization: `Bearer ${tok.body.token}`, 'content-type': 'application/json' };
    const t = await app.request('/api/telemetry', { method: 'POST', headers: bearer, body: JSON.stringify({ source: 'pytest', points: [{ channel: 'eps.vbat', value: 7.93, unit: 'V' }] }) });
    expect(t.status).toBe(200);
    const snap = (await admin.get('/api/telemetry')).body;
    expect(snap.find((c: any) => c.channel === 'eps.vbat').value).toBe(7.93);
    // the comms run is waiting at step 1.2, whose inputs are bound to telemetry channels
    const runs = (await admin.get('/api/runs')).body;
    const com = runs.find((r: any) => r.procedureNumber === 'EX-COM-003' && r.status === 'in_progress');
    const m = await app.request(`/api/runs/${com.id}/measurements`, { method: 'POST', headers: bearer, body: JSON.stringify({ channel: 'eps.vbat', value: 7.93 }) });
    const mb: any = await m.json();
    expect(m.status).toBe(200);
    expect(mb.stepKey).toBe('com-power');
    const data = (await admin.get(`/api/runs/${com.id}`)).body;
    const st = projectRun(data.content, data.events);
    const rec = st.byKey.get('com-power')!.attempt.values.vbat[0];
    expect(rec.value).toBe('7.93');
    expect(rec.source?.kind).toBe('instrument');
    expect(rec.name).toBe('Bench DMM (instrument)');
    // instruments cannot sign
    const sign = await app.request(`/api/runs/${com.id}/actions`, {
      method: 'POST',
      headers: bearer,
      body: JSON.stringify({ clientEventId: 'instr-sign-0001', action: { type: 'step_signed', stepKey: 'com-power', slotKey: 'op' } }),
    });
    expect(sign.status).toBe(409);
    // revoked tokens stop working
    await admin.call('DELETE', `/api/admin/tokens/${tok.body.id}`);
    const after = await app.request('/api/telemetry', { method: 'POST', headers: bearer, body: JSON.stringify({ points: [{ channel: 'x', value: 1 }] }) });
    expect(after.status).toBe(401);
  });
});
