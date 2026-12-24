// One test for each way the record could go wrong that a stress test found.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readStoredZip } from '../src/server/backup.ts';
import { config } from '../src/server/config.ts';
import { hashPassword } from '../src/server/crypto.ts';
import { lockDataDir } from '../src/server/lock.ts';
import { printable } from '../src/server/pdf-text.ts';
import { plain } from '../src/server/pdf.ts';
import { platform, setPlatform } from '../src/server/platform.ts';
import { DEMO_PASSWORD } from '../src/server/seed.ts';
import { zipChunks } from '../src/server/zip.ts';
import { importMarkdown } from '../src/shared/import.ts';
import { evaluate } from '../src/shared/limits.ts';
import { limitOf } from '../src/shared/office.ts';
import { mergeStep } from '../src/shared/procedure.ts';
import { currentValue, projectRun } from '../src/shared/run.ts';
import { Outbox, type Queued } from '../src/web/pages/run/outbox.ts';
import { ok, openApp, PW } from './helpers.ts';

let a: Awaited<ReturnType<typeof openApp>>;
let p: Awaited<ReturnType<(typeof a)['procedure']>>;
let n = 0;
beforeAll(async () => {
  a = await openApp();
  p = await a.procedure('RF-1', `# X
## S
### Volts
- Measure: Bus = 7..8 V
- Check: Cover removed
- Sign: operator, qa
### Soak
- Timer: Soak = 0..0.02 min
### Last
- Check: Done
`);
}, 120_000);
afterAll(() => a.close());

const S = (i: number) => p.steps[i];
const unit = async () => (await ok(a.tc.post('/api/units', { serial: `RF-U${++n}`, name: 'Board', kind: 'component' }))).id as string;
const start = async (extra: any = {}) => (await ok(a.tc.post('/api/runs', { versionId: p.versionId, unitId: await unit(), ...extra }))).id as string;
const val = (who: any, r: string, s: number, i: number, value: string, extra: any = {}) => a.act(who, r, { type: 'value_recorded', stepKey: S(s).key, inputKey: S(s).inputs[i].key, value, ...extra });
const sign = (who: any, r: string, s: number, i: number, extra: any = {}) => a.act(who, r, { type: 'step_signed', stepKey: S(s).key, slotKey: S(s).signoffs[i].key }, extra);
const state = async (r: string) => {
  const d = await ok(a.tc.get(`/api/runs/${r}`));
  return projectRun(d.content, d.events);
};
const redline = async (r: string, s: number, change: (x: any) => void, by: any[] = [a.tc, a.qa]) => {
  const newStep = structuredClone((await state(r)).byKey.get(S(s).key)!.step) as any;
  change(newStep);
  const redlineId = crypto.randomUUID();
  let last = await a.act(a.op, r, { type: 'redline_proposed', redlineId, kind: 'modify', lineType: 'redline', targetStepKey: S(s).key, newStep, reason: 'fix' });
  for (const w of last.status === 200 ? by : []) last = await a.act(w, r, { type: 'redline_approved', redlineId }, PW);
  return { redlineId, last };
};
const person = async (email: string, roles: string[]) => {
  await a.db.query(`INSERT INTO users (id,name,email,password_hash,roles) VALUES ($1,$2,$3,$4,$5)`, [crypto.randomUUID(), email, `${email}@example.org`, hashPassword(DEMO_PASSWORD), JSON.stringify(roles)]);
  const headers = { 'content-type': 'application/json', origin: 'http://localhost' };
  const l = await a.app.request('/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ email: `${email}@example.org`, password: DEMO_PASSWORD }) });
  const cookie = l.headers.get('set-cookie')!.split(';')[0];
  const call = (method: string) => async (u: string, b: any = {}) => {
    const x = await a.app.request(u, { method, headers: { ...headers, cookie }, body: JSON.stringify(b) });
    return { status: x.status, body: (await x.json()) as any };
  };
  return { post: call('POST'), put: call('PUT'), del: call('DELETE') } as any;
};

describe('signatures', () => {
  it('do not land on a value the signer had not seen', async () => {
    const r = await start();
    await ok(val(a.op, r, 0, 0, '7.5'));
    await ok(val(a.op, r, 0, 1, 'true'));
    const seenSeq = (await state(r)).lastSeq ?? 3;
    await ok(val(a.tc, r, 0, 0, '7.0', { reason: 'misread' }));
    const s = await sign(a.op, r, 0, 0, { seenSeq });
    expect([s.status, s.body.error]).toEqual([409, expect.stringMatching(/changed this step while you were signing/)]);
    expect((await sign(a.op, r, 0, 0, { seenSeq: seenSeq + 1 })).status).toBe(200);
  });
  it('made offline are held back when the reading before them was refused', async () => {
    const r = await start();
    let q: Queued[] = [];
    const me = (await ok(a.op.get('/api/auth/me'))).user;
    const box = new Outbox({ get: async () => structuredClone(q), set: async (x) => void (q = structuredClone(x)) }, me.id, async (i) => {
      const x = await a.op.post(`/api/runs/${r}/actions`, { clientEventId: i.clientEventId, deviceTime: i.deviceTime, action: i.action });
      return x.status === 200 ? { ok: true } : { ok: false, status: x.status, message: x.body.error };
    });
    const step = S(0);
    for (const action of [
      { type: 'value_recorded', stepKey: step.key, inputKey: step.inputs[0].key, value: '7.1' },
      { type: 'value_recorded', stepKey: step.key, inputKey: step.inputs[1].key, value: 'true' },
      { type: 'step_signed', stepKey: step.key, slotKey: step.signoffs[0].key },
    ] as any[]) await box.add({ clientEventId: crypto.randomUUID(), deviceTime: new Date().toISOString(), action });
    await ok(val(a.tc, r, 0, 0, '7.9'));
    await box.flush();
    expect((await state(r)).steps[0].attempt.signatures).toEqual({});
    expect(q.map((x) => [x.action.type, !!x.refused])).toEqual([['value_recorded', true], ['step_signed', true]]);
  });
  it('from two tabs both stay in the queue', async () => {
    let disk: Queued[] = [];
    const store = () => ({ get: async () => structuredClone(disk), set: async () => { throw new Error('not atomic'); }, update: async (fn: any) => { await new Promise((r) => setTimeout(r, 2)); disk = fn(structuredClone(disk)); } });
    const send = async () => ({ ok: true }) as const;
    const entry = (id: string): Queued => ({ clientEventId: id, deviceTime: '', action: { type: 'comment_added', text: id } });
    await Promise.all([new Outbox(store(), 'u', send).add(entry('1')), new Outbox(store(), 'u', send).add(entry('2'))]);
    expect(disk).toHaveLength(2);
  });
});

describe('runs', () => {
  it('let a running timer be stopped during a pause or while a change waits', async () => {
    const r = await start();
    await ok(val(a.op, r, 1, 0, 'start'));
    await redline(r, 1, (s) => (s.title = 'Soak (typo fixed)'), []);
    await ok(a.act(a.tc, r, { type: 'run_paused', reason: 'lunch' }));
    await ok(val(a.op, r, 1, 0, 'stop'));
    expect((await val(a.op, r, 1, 0, 'start')).status).toBe(409);
  });
  it('ask for a new tick when the words beside the box change', async () => {
    const r = await start();
    await ok(val(a.op, r, 0, 0, '7.5'));
    await ok(val(a.op, r, 0, 1, 'true'));
    expect((await redline(r, 0, (s) => (s.inputs[1].label = 'All 8 bolts torqued to 5 Nm'))).last.status).toBe(200);
    const at = (await state(r)).steps[0].attempt;
    expect([currentValue(at, S(0).inputs[0].key)?.value, currentValue(at, S(0).inputs[1].key)]).toEqual(['7.5', undefined]);
  });
  it('do not lose a failure when the field is taken out of the step', async () => {
    const r = await start();
    await ok(val(a.op, r, 0, 0, '3'));
    const { last } = await redline(r, 0, (s) => s.inputs.splice(0, 1));
    expect([last.status, last.body.error]).toEqual([409, expect.stringMatching(/out of limits, so a change cannot remove it/)]);
  });
  it('refuse two sign-offs with one key', async () => {
    const r = await start();
    expect((await redline(r, 2, (s) => (s.signoffs = [{ key: 'x', role: 'operator' }, { key: 'x', role: 'qa' }]))).last.status).toBe(400);
  });
  it('accept redline approvals in either order from someone who is both conductor and QA', async () => {
    const both = await person('both', ['conductor', 'qa']);
    for (const other of [a.qa, a.tc]) for (const order of [[both, other], [other, both]]) {
      const r = await start();
      const { last } = await redline(r, 2, (s) => (s.title = 'z'), order);
      expect(last.body.error).toBeUndefined();
      const x = (await state(r)).redlines[0];
      expect([x.status, x.approvals.map((q) => q.role).sort()]).toEqual(['approved', ['conductor', 'qa']]);
    }
    const r = await start();
    expect((await redline(r, 2, (s) => (s.title = 'z'), [both, both])).last.status).toBe(409); // still two people
  });
  it('record a second reading that gives the same number, with a reason', async () => {
    const r = await start();
    await ok(val(a.op, r, 0, 0, '7.5'));
    expect((await val(a.op, r, 0, 0, '7.5')).status).toBe(409);
    await ok(val(a.op, r, 0, 0, '7.5', { reason: 'measured again after reseating the probe' }));
  });
});

describe('anomalies', () => {
  it('stay closable after a practice run or an aborted retest, but not after a newer failed one', async () => {
    const u = await unit();
    const first = await start({ unitId: u });
    const ar = await ok(a.qa.post('/api/anomalies', { title: 'Bus low', runId: first, stepKey: S(0).key, unitId: u }));
    await ok(a.qa.patch(`/api/anomalies/${ar.id}`, { status: 'dispositioned', disposition: 'retest', rootCause: 'loose' }));
    const retest = async (body = {}) => (await ok(a.tc.post(`/api/anomalies/${ar.id}/retest`, body))).id as string;
    const work = async (r: string, fail: boolean) => {
      await ok(val(a.op, r, 0, 0, fail ? '3' : '7.5'));
      await ok(val(a.op, r, 0, 1, 'true'));
      if (fail) await ok(a.act(a.tc, r, { type: 'step_failed', stepKey: S(0).key, reason: 'low' }));
      else (await ok(sign(a.op, r, 0, 0)), await ok(sign(a.qa, r, 0, 1, PW)));
      for (const i of [1, 2]) await ok(a.act(a.tc, r, { type: 'step_skipped', stepKey: S(i).key, reason: 'na' }));
      await ok(a.act(a.tc, r, { type: 'run_completed' }, PW));
    };
    await work(await retest(), false);
    await work(await retest(), true);
    expect((await a.qa.patch(`/api/anomalies/${ar.id}`, { status: 'closed' })).status).toBe(409);
    const good = await retest();
    await work(good, false);
    await ok(a.act(a.tc, await retest(), { type: 'run_aborted', reason: 'started by mistake' }, PW));
    await retest({ dryRun: true });
    await ok(a.qa.patch(`/api/anomalies/${ar.id}`, { status: 'closed' }));
    expect((await ok(a.tc.get(`/api/anomalies/${ar.id}`))).anomaly.retestRunId).toBe(good);
  });
  it('keep the text that someone replaces', async () => {
    const ar = await ok(a.op.post('/api/anomalies', { title: 'Noise', description: 'Heard a click, bus dropped to 6.1 V' }));
    await ok(a.qa.patch(`/api/anomalies/${ar.id}`, { description: 'Noise' }));
    expect(JSON.stringify((await ok(a.tc.get(`/api/anomalies/${ar.id}`))).events)).toMatch(/6\.1 V/);
  });
});

describe('drafts', () => {
  it('keep both changes when two redlines of one step are folded in, and stop when they disagree', async () => {
    const ids: string[] = [];
    for (const change of [(s: any) => (s.inputs[0].max = 7.5), (s: any) => (s.title = 'Volts and amps'), (s: any) => (s.inputs[0].max = 7.2)]) ids.push((await redline(await start(), 0, change)).redlineId);
    const d = await ok(a.author.post(`/api/procedures/${p.id}/drafts`, {}));
    const fold = (id: string) => a.author.post(`/api/versions/${d.id}/redlines/${id}`, { decision: 'incorporated', apply: true });
    await ok(fold(ids[0]));
    await ok(fold(ids[1]));
    expect((await fold(ids[2])).status).toBe(409);
    const v = await ok(a.author.get(`/api/versions/${d.id}`));
    const s = v.version.content.sections[0].steps[0];
    expect([s.title, s.inputs[0].max]).toEqual(['Volts and amps', 7.5]);
    expect(v.carriedRedlines.find((x: any) => x.redlineId === ids[2]).notApplicableReason).toMatch(/both changed the “Bus”/);
  });
  it('merge added, removed and changed fields', () => {
    const base = structuredClone(S(0)) as any;
    const next = structuredClone(base), draft = structuredClone(base);
    next.inputs.splice(1, 1, { ...base.inputs[1], key: 'new1', label: 'New' });
    draft.inputs.push({ ...base.inputs[1], key: 'new2', label: 'Other' });
    draft.body = 'Better words';
    const m = mergeStep(draft, base, next);
    expect([m.clash, m.step.body, m.step.inputs.map((x) => x.label)]).toEqual([[], 'Better words', ['Bus', 'New', 'Other']]);
    draft.inputs[1].label = 'Cover off';
    expect(mergeStep(draft, base, next).clash).toEqual(['“Cover off”']);
  });
  it('are not overwritten from a page that is out of date', async () => {
    const q = await ok(a.author.post('/api/procedures', { number: 'RF-2', title: 'm', description: '' }));
    const v = q.draftVersionId;
    await a.write(v, p.content);
    const old = (await ok(a.author.get(`/api/versions/${v}`))).version.contentHash;
    await ok(a.author.post(`/api/versions/${v}/lock`));
    const next = structuredClone(p.content);
    next.sections[0].steps[0].inputs[0].max = 7.2;
    const saved = await ok(a.author.put(`/api/versions/${v}/content`, { content: next, baseHash: old }));
    expect((await a.author.put(`/api/versions/${v}/content`, { content: p.content, baseHash: old })).status).toBe(409);
    await ok(a.author.put(`/api/versions/${v}/content`, { content: p.content, baseHash: saved.contentHash }));
  });
});

describe('import', () => {
  const field = (l: string) => importMarkdown(`## S\n### T\n- Measure: ${l}\n`).content!.sections[0].steps[0].inputs[0];
  it('never makes a limit looser than the source', () => {
    for (const l of ['P <= 1x10^-5 mbar', 'P < 10^-5 mbar', 'P ≤ 1×10⁻⁵ mbar', 'P <= 1 x 10^-5 mbar']) {
      expect(evaluate(field(l), '1e-2').state, l).not.toBe('pass');
      expect(evaluate(field(l), '9e-6').state, l).toBe('pass');
    }
    expect(limitOf('-20..-5 °C')).toBe('-20..-5 °C');
    expect(limitOf('3.3 V ± 5 %')).toMatch(/3\.135\.\.3\.465 V/);
  });
});

describe('files', () => {
  it('PDF text keeps multiplication signs and prints symbols the font lacks', () => {
    expect(plain('Compute P = V*I*0.5, *slowly*, then **stop**')).toBe('Compute P = V*I*0.5, slowly, then stop');
    const d = printable({ content: ['Run → Verify', { table: { body: [[{ text: '✓ done' }, { image: 'data:→' }]] } }] } as any) as any;
    expect(JSON.stringify(d.content)).toBe('[["Run -> Verify",{"table":{"body":[[{"text":"[x] done"},{"image":"data:→"}]]}}]]');
    expect(JSON.stringify(printable({ content: ['写真'] } as any))).toMatch(/U\+5199/);
  });
  it('ZIP files past 4 GB can be written and read', async () => {
    const enc = new TextEncoder();
    const make = async (big?: number) => {
      const c: Uint8Array[] = [];
      for await (const x of zipChunks((async function* () { for (const k of ['a.txt', 'ü.txt', 'c.txt']) yield { name: k, data: enc.encode(k.repeat(50)) }; })(), new Date(), big)) c.push(x);
      return new Uint8Array(Buffer.concat(c));
    };
    const read = (b: Uint8Array) => [...readStoredZip({ size: b.length, read: (at, len) => b.slice(at, at + len) })].map((f) => [f.name, new TextDecoder().decode(f.data)]);
    const want = ['a.txt', 'ü.txt', 'c.txt'].map((k) => [k, k.repeat(50)]);
    expect(read(await make())).toEqual(want);
    // Real ZIP64 marks its fields with 0xffffffff, which is what `big` sets off early here.
    const far = await make(300);
    expect(read(far)).toEqual(want);
    const f = path.join(config.dataDir, 'far.zip');
    fs.writeFileSync(f, far);
    expect(execFileSync('unzip', ['-t', f], { encoding: 'utf8' })).toMatch(/No errors detected/);
  });
  it('the data package says what was decided about a rejected value and keeps file extensions', async () => {
    const real = platform();
    const defs: any[] = [];
    setPlatform({ ...real, renderPdf: async (d: any) => (defs.push(d), new Uint8Array(4)) } as any);
    try {
      const u = await unit();
      const r = await start({ unitId: u });
      const name = 'Screenshot 2026-12-01 at 10.42.31 - Thermal vacuum chamber controller main console window.txt';
      const up = await a.op.upload(new Blob(['x'], { type: 'text/plain' }), name);
      await ok(a.act(a.op, r, { type: 'attachment_added', stepKey: S(0).key, attachmentId: up.id, filename: name, mime: 'text/plain', size: 1 }));
      await ok(val(a.op, r, 0, 0, '9'));
      await ok(a.act(a.qa, r, { type: 'deviation_recorded', stepKey: S(0).key, inputKey: S(0).inputs[0].key, description: 'high', disposition: 'rework', justification: 'replace regulator' }));
      const zip = new Uint8Array(await (await a.tc.raw('GET', `/api/units/${u}/package.zip`)).arrayBuffer());
      const text = JSON.stringify(defs);
      expect(text).toMatch(/"Rework/);
      expect(text).not.toMatch(/Why it was accepted/);
      const names = [...readStoredZip({ size: zip.length, read: (at, len) => zip.slice(at, at + len) })].map((f) => f.name).filter((x) => /Screenshot/.test(x));
      expect(names.length && names.every((x) => x.endsWith('.txt'))).toBe(true);
    } finally {
      setPlatform(real);
    }
  });
  it('calibration runs out at midnight at the lab', async () => {
    const e = await ok(a.tc.post('/api/equipment', { assetId: 'CAL-J', name: 'Meter', calDue: '2027-03-31' }));
    await a.db.query(`UPDATE sessions SET expires_at = '2099-01-01'`);
    const go = () => a.tc.post('/api/runs', { versionId: p.versionId, equipment: [{ name: 'Meter', equipmentId: e.id }] });
    const zone = config.timeZone;
    try {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-04-01T00:30:00Z') });
      config.timeZone = 'America/Los_Angeles'; // 31 March, 17:30
      expect((await go()).status).toBe(200);
      vi.setSystemTime(new Date('2027-03-31T23:30:00Z'));
      config.timeZone = 'Asia/Tokyo'; // 1 April, 08:30
      expect((await go()).status).toBe(409);
    } finally {
      vi.useRealTimers();
      config.timeZone = zone;
    }
  });
});

describe('usability review', () => {
  it('instruments can be added during a run, with the same calibration rules', async () => {
    const mk = (assetId: string, calDue: string) => ok(a.tc.post('/api/equipment', { assetId, name: `Meter ${assetId}`, calDue }));
    const [good, old] = [await mk('ADD-1', '2099-01-01'), await mk('ADD-2', '2020-01-01')];
    const r = await start();
    const add = (who: any, e: any, extra = {}) => a.act(who, r, { type: 'equipment_added', equipment: [e] }, extra);
    const pick = (e: any) => ({ equipmentId: e.id, name: 'whatever the client says' });
    await ok(add(a.op, pick(good)));
    expect((await add(a.op, pick(good))).status).toBe(409);
    expect((await add(a.op, pick(old))).status).toBe(409);
    expect((await add(a.op, { ...pick(old), calOverride: 'ok' })).status).toBe(409);
    await ok(add(a.op, { ...pick(old), calOverride: 'Indication only' }, { signAs: { email: 'qa@example.org', ...PW } }));
    expect((await state(r)).equipment.map((e) => [e.id, e.name, e.addedBy, e.calOverrideBy ?? ''])).toEqual([['ADD-1', 'Meter ADD-1', 'Olivia Operator', ''], ['ADD-2', 'Meter ADD-2', expect.stringMatching(/Quinn/), expect.stringMatching(/Quinn/)]]);
    expect((await ok(a.tc.get(`/api/equipment/${good.id}`))).runs).toHaveLength(1);
    expect((await ok(a.tc.get(`/api/runs/${r}/verify`))).ok).toBe(true);
  });
  it('anomalies take photos and files, which stay in their history and in the data package', async () => {
    const u = await unit();
    const ar = await ok(a.op.post('/api/anomalies', { title: 'Scratch on panel', unitId: u }));
    const up = await a.op.upload(new Blob(['scope trace'], { type: 'text/plain' }), 'trace.txt');
    await ok(a.op.post(`/api/anomalies/${ar.id}/files`, { attachmentId: up.id, filename: 'trace.txt' }));
    expect((await a.op.post(`/api/anomalies/${ar.id}/files`, { attachmentId: '0'.repeat(64), filename: 'x' })).status).toBe(400);
    expect((await ok(a.tc.get(`/api/anomalies/${ar.id}`))).events.some((e: any) => e.type === 'attachment' && e.details.filename === 'trace.txt')).toBe(true);
    const zip = new Uint8Array(await (await a.tc.raw('GET', `/api/units/${u}/package.zip`)).arrayBuffer());
    const names = [...readStoredZip({ size: zip.length, read: (at, len) => zip.slice(at, at + len) })].map((f) => f.name);
    expect(names.some((x) => /05_anomaly_files\/AR-\d+_\w+_trace\.txt$/.test(x))).toBe(true);
  });
  it('a value that failed stays in the history of the unit but never becomes a baseline', async () => {
    const q = await a.procedure('RF-M', `# M\n## S\n### Volts\n- Measure: Bus = 7..8 V\n- Metric: bus_v\n- Sign: operator\n`);
    const s = q.steps[0];
    expect(s.inputs[0].metric).toBe('bus_v');
    const u = await unit();
    const r = (await ok(a.tc.post('/api/runs', { versionId: q.versionId, unitId: u, phase: 'baseline' }))).id;
    await ok(a.act(a.op, r, { type: 'value_recorded', stepKey: s.key, inputKey: s.inputs[0].key, value: '3' }));
    await ok(a.act(a.tc, r, { type: 'step_failed', stepKey: s.key, reason: 'low' }));
    await ok(a.act(a.tc, r, { type: 'run_completed' }, PW));
    const t = await ok(a.tc.get(`/api/units/${u}/trends`));
    expect(t.metrics[0].points[r]).toMatchObject({ value: 3, state: 'fail', stepFailed: true });
    const next = (await ok(a.tc.post('/api/runs', { versionId: q.versionId, unitId: u }))).id;
    expect((await state(next)).started!.baseline).toBeUndefined();
  });
  it('the procedure page says which approved changes the released version does not have', async () => {
    const q = await a.procedure('RF-R', `# R\n## S\n### Volts\n- Measure: Bus = 7..8 V\n- Sign: operator\n`);
    const r = (await ok(a.tc.post('/api/runs', { versionId: q.versionId }))).id;
    const redlineId = crypto.randomUUID();
    await ok(a.act(a.op, r, { type: 'redline_proposed', redlineId, kind: 'modify', lineType: 'redline', targetStepKey: q.steps[0].key, newStep: { ...q.steps[0], title: 'Bus voltage' }, reason: 'clearer' }));
    for (const w of [a.tc, a.qa]) await ok(a.act(w, r, { type: 'redline_approved', redlineId }, PW));
    const waiting = async () => (await ok(a.tc.get(`/api/procedures/${q.id}`))).redlinesNotReleased.map((x: any) => x.reason);
    expect(await waiting()).toEqual(['clearer']);
    const d = await ok(a.author.post(`/api/procedures/${q.id}/drafts`, {}));
    await ok(a.author.post(`/api/versions/${d.id}/redlines/${redlineId}`, { decision: 'incorporated', apply: true }));
    expect(await waiting()).toEqual(['clearer']); // still only in the draft
    await a.release(d.id, (await ok(a.author.get(`/api/versions/${d.id}`))).version.content);
    expect(await waiting()).toEqual([]);
  });
  it('a satellite shows the tests and open anomalies of the parts inside it', async () => {
    const sat = await unit(), board = await unit();
    await ok(a.tc.patch(`/api/units/${board}`, { parentId: sat }));
    const r = await start({ unitId: board });
    await ok(a.qa.post('/api/anomalies', { title: 'Bus low', runId: r, unitId: board }));
    const u = await ok(a.tc.get(`/api/units/${sat}`));
    expect([u.partRuns.map((x: any) => x.id), u.partAnomalies.map((x: any) => x.title)]).toEqual([[r], ['Bus low']]);
  });
});

describe('evidence for a delivery', () => {
  it('documents and fastener photos go into the data package, and a withdrawn document does not', async () => {
    const sat = await unit(), board = await unit();
    await ok(a.tc.patch(`/api/units/${board}`, { parentId: sat }));
    const file = async (name: string) => ({ attachmentId: (await a.op.upload(new Blob([name], { type: 'text/plain' }), name)).id, filename: name });
    await ok(a.op.post(`/api/units/${board}/files`, { ...(await file('CoC.txt')), note: 'Certificate of conformance' }));
    await ok(a.op.post(`/api/units/${board}/files`, await file('draft-report.txt')));
    const docs = async () => (await ok(a.tc.get(`/api/units/${board}`))).documents;
    const draft = (await docs()).find((d: any) => d.filename === 'draft-report.txt');
    expect((await a.op.post(`/api/units/${board}/files/withdraw`, { documentId: draft.id, reason: '' })).status).toBe(400);
    await ok(a.op.post(`/api/units/${board}/files/withdraw`, { documentId: draft.id, reason: 'superseded' }));
    expect((await a.op.post(`/api/units/${board}/files/withdraw`, { documentId: draft.id, reason: 'again' })).status).toBe(404);
    expect((await docs()).map((d: any) => d.filename)).toEqual(['CoC.txt']);
    const tool = await ok(a.tc.post('/api/equipment', { assetId: 'TQ-RF', name: 'Torque driver', calDue: '2099-01-01' }));
    const torque = { kind: 'torque', value: 0.6, valueUnit: 'N·m', min: 0.55, max: 0.65, equipmentId: tool.id };
    await ok(a.op.post(`/api/units/${board}/log`, { ...torque, item: 'Lid screw 1', rework: true, files: [await file('close-up.txt')] }));
    await ok(a.op.post(`/api/units/${sat}/log`, { ...torque, item: 'Panel screw 1' }));
    expect((await a.op.post(`/api/units/${sat}/log`, { ...torque, item: 'x', files: [{ attachmentId: '0'.repeat(64), filename: 'x' }] })).status).toBe(400);
    expect((await ok(a.tc.get(`/api/units/${sat}/log`))).reworked).toBe(1); // counts the parts inside
    const zip = new Uint8Array(await (await a.tc.raw('GET', `/api/units/${sat}/package.zip`)).arrayBuffer());
    const files = new Map([...readStoredZip({ size: zip.length, read: (at, len) => zip.slice(at, at + len) })].map((f) => [f.name.replace(/^[^/]+\//, ''), new TextDecoder().decode(f.data)]));
    const names = [...files.keys()];
    expect(names.filter((x) => /CoC|draft-report|close-up/.test(x)).map((x) => x.replace(/\/\w{8}_/, '/'))).toEqual(['08_hardware_log_files/close-up.txt', expect.stringMatching(/^09_documents\/RF-U\d+\/CoC\.txt$/)]);
    expect(files.get('08_hardware_log.csv')).toMatch(/08_hardware_log_files\/\w{8}_close-up\.txt/);
  });
  it('one board that is unlike the others stands out, although it is inside its limits', async () => {
    const q = await a.procedure('RF-S', `# S\n## S\n### Volts\n- Measure: Bus = 4..6 V\n- Metric: sib.bus\n- Sign: operator\n`);
    const s = q.steps[0];
    const ids: string[] = [];
    for (const [i, value] of ['5.00', '5.01', '4.99', '5.02', '5.00', '4.70'].entries()) {
      const id = (await ok(a.tc.post('/api/units', { serial: `SIB-${i}`, name: 'Board', kind: 'component', partNumber: i % 2 ? 'DS-SIB' : 'ds-sib ' }))).id;
      ids.push(id);
      const r = (await ok(a.tc.post('/api/runs', { versionId: q.versionId, unitId: id }))).id;
      await ok(a.act(a.op, r, { type: 'value_recorded', stepKey: s.key, inputKey: s.inputs[0].key, value }));
      await ok(a.act(a.op, r, { type: 'step_signed', stepKey: s.key, slotKey: s.signoffs[0].key }));
    }
    const x = await ok(a.tc.get(`/api/units/${ids[5]}/siblings`));
    expect(x.units).toHaveLength(6);
    expect(x.units[0].id).toBe(ids[5]);
    expect(ids.map((i) => x.metrics[0].values[i].unusual)).toEqual([false, false, false, false, false, true]);
  });
});

describe('one data folder, one server', () => {
  it('a second copy stops before it opens the database, and a crash leaves no lock behind', async () => {
    const dir = fs.mkdtempSync('/tmp/aig-lock-');
    // A process that takes the lock and is then killed, like a crash.
    const holder = spawn(process.execPath, ['--input-type=module', '-e', `import { lockDataDir } from ${JSON.stringify(path.resolve('src/server/lock.ts'))}; await lockDataDir(${JSON.stringify(dir)}); console.log('held'); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((r) => holder.stdout.once('data', r));
    await expect(lockDataDir(dir)).rejects.toThrow(/already using/);
    let said = '';
    try {
      execFileSync(process.execPath, ['src/server/index.ts'], { env: { ...process.env, DATA_DIR: dir, PORT: '0' }, encoding: 'utf8', stdio: 'pipe', timeout: 20_000 });
    } catch (e: any) {
      said = String(e.stderr);
    }
    expect(said).toMatch(/Another copy of the app is already using/);
    expect(fs.existsSync(path.join(dir, 'db'))).toBe(false);
    holder.kill('SIGKILL');
    await new Promise((r) => holder.once('exit', r));
    (await lockDataDir(dir))();
    fs.rmSync(dir, { recursive: true, force: true });
  }, 40_000);
});
