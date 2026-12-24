// Problems found by an independent review, each reproduced before it was fixed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fullBackup, readStoredZip } from '../src/server/backup.ts';
import { unusual } from '../src/server/baseline.ts';
import { config } from '../src/server/config.ts';
import { csvLines } from '../src/server/csv.ts';
import { mergeStep } from '../src/shared/procedure.ts';
import { projectRun } from '../src/shared/run.ts';
import { wholeUpTo } from '../src/web/pages/run/outbox.ts';
import { ok, openApp, PW } from './helpers.ts';

let a: Awaited<ReturnType<typeof openApp>>;
let p: Awaited<ReturnType<(typeof a)['procedure']>>;
let n = 0;
beforeAll(async () => {
  a = await openApp();
  p = await a.procedure('R4-1', '# X\n## S\n### Volts\n- Measure: Bus = 7..8 V\n- Measure: Cur = 1..2 A\n- Sign: operator, qa\n### Last\n- Check: Done\n');
}, 120_000);
afterAll(() => a.close());

const unit = async (x: any = {}) => (await ok(a.tc.post('/api/units', { serial: `R4-U${++n}`, name: 'Board', kind: 'component', ...x }))).id as string;
const start = async (e: any = {}) => (await ok(a.tc.post('/api/runs', { versionId: p.versionId, ...e }))).id as string;
const val = (w: any, r: string, i: number, value: string, e: any = {}) => a.act(w, r, { type: 'value_recorded', stepKey: p.steps[0].key, inputKey: p.steps[0].inputs[i].key, value, ...e });
const sign = (w: any, r: string, i: number, x: any = {}) => a.act(w, r, { type: 'step_signed', stepKey: p.steps[0].key, slotKey: p.steps[0].signoffs[i].key }, x);
const run = async (r: string) => { const d = await ok(a.tc.get(`/api/runs/${r}`)); return { d, s: projectRun(d.content, d.events) }; };
const pack = async (u: string) => {
  const z = new Uint8Array(await (await a.tc.raw('GET', `/api/units/${u}/package.zip`)).arrayBuffer());
  return [...readStoredZip({ size: z.length, read: (at, l) => z.slice(at, at + l) })].map((f) => ({ name: f.name.replace(/^[^/]+\//, ''), text: new TextDecoder().decode(f.data) }));
};
const file = async (t: string) => ({ attachmentId: (await a.op.upload(new Blob([t], { type: 'text/plain' }), t)).id, filename: t });

describe('folding redlines back', () => {
  const both = () => { const base = structuredClone(p.steps[0]) as any; return { base, draft: structuredClone(base), next: structuredClone(base) }; };
  it('never joins a limit from one side with a unit or limit from the other', () => {
    const { base, draft, next } = both();
    Object.assign(draft.inputs[0], { unit: 'mV', min: 7000, max: 8000 });
    next.inputs[0].min = 7.2;
    expect(mergeStep(draft, base, next).clash).toEqual(['“Bus”']);
    const o = both();
    o.draft.inputs[0].min = 7.9;
    o.next.inputs[0].max = 7.5;
    expect(mergeStep(o.draft, o.base, o.next).clash).toEqual(['“Bus”']);
    const l = both();
    l.draft.inputs[0].label = 'Bus voltage';
    l.next.inputs[0].max = 7.5;
    const m = mergeStep(l.draft, l.base, l.next);
    expect([m.clash, m.step.inputs[0]]).toEqual([[], { ...l.base.inputs[0], label: 'Bus voltage', max: 7.5 }]);
  });
  it('keeps the draft’s order unless only the redline moved things', () => {
    const { base, draft, next } = both();
    draft.signoffs.reverse();
    draft.inputs.reverse();
    next.title = 'New title';
    next.inputs.push({ ...next.inputs[0], key: 'new', label: 'New' });
    const m = mergeStep(draft, base, next);
    expect([m.clash, m.step.title, m.step.signoffs.map((s) => s.role), m.step.inputs.map((x) => x.label)]).toEqual([[], 'New title', ['qa', 'operator'], ['Cur', 'New', 'Bus']]);
    const o = both();
    o.next.inputs.reverse();
    expect(mergeStep(o.draft, o.base, o.next).step.inputs.map((x) => x.label)).toEqual(['Cur', 'Bus']);
  });
  it.each([[[0, 1, 2]], [[2, 0, 1]]])('puts added steps in the order they had in the run, folded in as %j', async (order) => {
    const q = await a.procedure(`R4-F${++n}`, '# X\n## S\n### Volts\n- Measure: Bus = 7..8 V\n### Last\n- Check: Done\n');
    const r = await start({ versionId: q.versionId });
    const ids: string[] = [];
    const add = async (title: string, after: string) => {
      const redlineId = crypto.randomUUID();
      ids.push(redlineId);
      await ok(a.act(a.op, r, { type: 'redline_proposed', redlineId, kind: 'add', lineType: 'redline', targetStepKey: after, reason: 'x', newStep: { ...structuredClone(q.steps[1]), key: `add${ids.length}`, title } }));
      for (const w of [a.tc, a.qa]) await ok(a.act(w, r, { type: 'redline_approved', redlineId }, PW));
    };
    await add('Ground', q.steps[0].key);
    await add('Clip', 'add1');
    await add('Power', q.steps[0].key);
    const inRun = (await run(r)).s.steps.map((s) => s.step.title);
    expect(inRun).toEqual(['Volts', 'Ground', 'Clip', 'Power', 'Last']);
    const d = await ok(a.author.post(`/api/procedures/${q.id}/drafts`, {}));
    // "Clip" goes after "Ground", so it can only follow it.
    for (const i of order) await ok(a.author.post(`/api/versions/${d.id}/redlines/${ids[i]}`, { decision: 'incorporated', apply: true }));
    expect((await ok(a.author.get(`/api/versions/${d.id}`))).version.content.sections[0].steps.map((s: any) => s.title)).toEqual(inRun);
  });
});

describe('a signature covers what was on the screen', () => {
  it('stops at the first gap in what arrived', () => {
    expect([[], [1, 2, 3], [1, 2, 4], [1, 1, 2]].map((l) => wholeUpTo(l.map((seq) => ({ seq }))))).toEqual([0, 3, 2, 2]);
  });
  it('accepts entries this device had not sent yet, but not a change by someone else', async () => {
    const r = await start();
    await ok(val(a.op, r, 0, '7.5'));
    const seen = (await ok(val(a.op, r, 1, '1.5'))).event.seq;
    const mine = (await ok(sign(a.op, r, 0))).event.clientEventId; // was waiting on the tablet when QA pressed Sign
    const qa = { signAs: { email: 'qa@example.org', ...PW }, seenSeq: seen, seenIds: [mine] };
    const other = await start();
    await ok(val(a.op, other, 0, '7.5'));
    const last = (await ok(val(a.op, other, 1, '1.5'))).event.seq;
    const own = (await ok(val(a.op, other, 1, '1.6', { reason: 'again' }))).event.clientEventId;
    await ok(a.act(a.tc, other, { type: 'value_recorded', stepKey: p.steps[0].key, inputKey: p.steps[0].inputs[0].key, value: '7.1', reason: 'misread' }));
    expect((await sign(a.op, r, 1, qa)).status).toBe(200);
    expect((await sign(a.op, other, 1, { ...qa, seenSeq: last, seenIds: [own] })).status).toBe(409);
  });
});

describe('the data package', () => {
  it('has runs that started with a typed serial number, and says so', async () => {
    const r = await start({ unitSerial: 'Free-1' });
    await ok(a.act(a.tc, r, { type: 'run_aborted', reason: 'smoke' }, PW));
    const u = await unit({ serial: 'FREE-1' });
    const f = await pack(u);
    expect(f.find((x) => x.name === 'README.txt')!.text).toMatch(/Runs for record: 1\.[\s\S]*NOTE: RUN-\d+ started with a typed serial number/);
    expect(f.filter((x) => x.name.endsWith('as-run-report.pdf'))).toHaveLength(1);
    expect((await ok(a.tc.get(`/api/units/${u}`))).runs).toMatchObject([{ id: r, typed_serial: true }]);
  });
  it('has anomalies found in its runs but filed elsewhere, and each file once', async () => {
    const sat = await unit(), rack = await unit();
    const r = await start({ unitId: sat });
    const ar = await ok(a.op.post('/api/anomalies', { title: 'Rack trip', runId: r, unitId: rack }));
    const f1 = await file('same.txt');
    for (let i = 0; i < 2; i++) await ok(a.op.post(`/api/anomalies/${ar.id}/files`, f1));
    const f = await pack(sat);
    expect(f.find((x) => x.name === '05_anomalies.csv')!.text).toMatch(/Rack trip/);
    expect(f.filter((x) => x.name.endsWith('same.txt'))).toHaveLength(1);
  });
  it('gives spreadsheets numbers as numbers and anything else as text', () => {
    expect(csvLines([["-1+cmd|' /C calc'!A0", '-.5', '-5', '+5', '-1e-5', '=1+1', '-2+HYPERLINK(1)', '-']]).trim().replace('\uFEFF', '')).toBe("'-1+cmd|' /C calc'!A0,-.5,-5,+5,-1e-5,'=1+1,'-2+HYPERLINK(1),'-");
  });
});

it('marks the odd board when the others all read the same, but not a last-digit difference', () => {
  const odd = (l: number[]) => l.filter((_, i) => unusual(l)[i]);
  expect(odd([5, 5, 5, 5, 5, 3])).toEqual([3]);
  expect(odd([3.3, 3.3, 3.3, 3.3, 3.29, 2.5])).toEqual([2.5]);
  expect(odd([3.3, 3.3, 3.3, 3.3, 3.31])).toEqual([]);
  expect(odd([5, 5, 5, 5, 5])).toEqual([]);
});

it('does not list an instrument twice, or lose a note on a second-person check', async () => {
  const e = await ok(a.tc.post('/api/equipment', { assetId: 'R4-DMM', name: 'DMM', calDue: '2099-01-01' }));
  const u = await unit();
  const r = await start({ unitId: u, equipment: [{ equipmentId: e.id, name: 'DMM' }] });
  expect(await a.act(a.op, r, { type: 'equipment_added', equipment: [{ name: 'dmm', id: 'r4-dmm' }] })).toMatchObject({ status: 409, body: { error: expect.stringMatching(/already listed/) } });
  const m = await ok(a.op.post(`/api/units/${u}/log`, { kind: 'mate', item: 'J1' }));
  expect((await a.qa.post(`/api/units/${u}/log`, { kind: 'check', refId: m.id, note: 'pin 3 looks bent' })).status).toBe(400);
  await ok(a.qa.post(`/api/units/${u}/log`, { kind: 'check', refId: m.id }));
});

it('says when the retest was only a dry run', async () => {
  const u = await unit();
  const ar = await ok(a.qa.post('/api/anomalies', { title: 'Bus low', unitId: u }));
  await ok(a.qa.patch(`/api/anomalies/${ar.id}`, { status: 'dispositioned', disposition: 'retest', rootCause: 'loose' }));
  // this anomaly did not come from a run, so the procedure is chosen by hand
  await start({ unitId: u, retestOf: ar.id, dryRun: true });
  expect((await ok(a.tc.get(`/api/anomalies/${ar.id}`))).anomaly).toMatchObject({ retestRunDryRun: true });
  await start({ unitId: u, retestOf: ar.id });
  expect((await ok(a.tc.get(`/api/anomalies/${ar.id}`))).anomaly).toMatchObject({ retestRunDryRun: false });
});

it.skipIf(!!process.env.TEST_DATABASE_URL)('restores everything it can when a stored file is damaged or missing, and names the file', async () => {
  const u = await unit();
  const [bad, gone, good] = [await file('photo-bad.txt'), await file('cert-gone.txt'), await file('fine.txt')];
  for (const f of [bad, gone, good]) await ok(a.op.post(`/api/units/${u}/files`, f));
  const at = (dir: string, id: string) => path.join(dir, 'uploads', id.slice(0, 2), id);
  fs.rmSync(at(config.dataDir, gone.attachmentId));
  fs.writeFileSync(at(config.dataDir, bad.attachmentId), 'bit rot');
  const dir = fs.mkdtempSync('/tmp/aig-r4-');
  try {
    const b = await fullBackup(a.db, { id: (await a.db.query('SELECT id FROM users LIMIT 1'))[0].id, name: 'x' } as any);
    fs.writeFileSync(path.join(dir, 'b.zip'), new Uint8Array(await new Response(b.stream).arrayBuffer()));
    let out = '';
    try {
      execFileSync(process.execPath, ['src/server/restore-cli.ts', path.join(dir, 'b.zip'), path.join(dir, 'new')], { encoding: 'utf8', stdio: 'pipe' });
    } catch (e: any) {
      out = e.stdout + e.stderr;
      expect(e.status).toBe(1);
    }
    expect(out).toMatch(/Restored \d+ runs/);
    expect(out).toMatch(/2 file\(s\)/);
    expect(out).toMatch(/cert-gone\.txt \(missing/);
    expect(out).toMatch(/photo-bad\.txt \(damaged/);
    expect(fs.existsSync(at(path.join(dir, 'new'), good.attachmentId))).toBe(true);
    expect(fs.existsSync(at(path.join(dir, 'new'), bad.attachmentId))).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
