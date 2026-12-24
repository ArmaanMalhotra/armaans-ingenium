// Ways a record could look better than what happened. Each one was possible before.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openApp, ok, PW } from './helpers.ts';
import { parseRequirements } from '../src/shared/requirements.ts';
import { importMarkdown } from '../src/shared/import.ts';
import { effectiveValue, projectRun } from '../src/shared/run.ts';
import { evaluate, fmt } from '../src/shared/limits.ts';
import { imageOk } from '../src/server/pdf.ts';

let a: Awaited<ReturnType<typeof openApp>>;
let p: Awaited<ReturnType<(typeof a)['procedure']>>;
let units = 0;
const MD = `# Power
## Test
### Rails
- Verifies: EV-001
- Measure: Volts (V)
- Measure: Amps (A)
- Calc: Power = [Volts] * [Amps] | <= 10 W
### Look
- Verifies: EV-002
- Check: No damage
`;
beforeAll(async () => {
  a = await openApp();
  p = await a.procedure('EV-1', MD);
  await ok(a.author.post('/api/requirements', { rows: [{ identifier: 'EV-001', title: 'Power', text: 'below 10 W' }, { identifier: 'EV-002', title: 'No damage' }] }));
}, 120_000);
afterAll(() => a.close());

const unit = async (extra: any = {}) => (await ok(a.tc.post('/api/units', { serial: `EV-U${++units}`, name: 'Board', kind: 'component', ...extra }))).id as string;
const start = async (unitId: string, extra: any = {}) => (await ok(a.tc.post('/api/runs', { versionId: p.versionId, unitId, ...extra }))).id as string;
const value = (r: string, i: number, v: string, s = 0, extra: any = {}) => a.act(a.op, r, { type: 'value_recorded', stepKey: p.steps[s].key, inputKey: p.steps[s].inputs[i].key, value: v, ...extra });
const sign = (r: string, s = 0) => a.act(a.op, r, { type: 'step_signed', stepKey: p.steps[s].key, slotKey: p.steps[s].signoffs[0].key });
const tc = (r: string, type: string, extra: any = {}, s = 0) => a.act(a.tc, r, { type, ...(type.startsWith('step') ? { stepKey: p.steps[s].key } : {}), ...extra }, PW);
const power = async (r: string, v: string, i: string) => (await ok(value(r, 0, v)), await ok(value(r, 1, i)));
const look = async (r: string) => (await ok(value(r, 0, 'true', 1)), await ok(sign(r, 1)));
const pass = async (u: string) => {
  const r = await start(u);
  await power(r, '8', '1');
  await ok(sign(r));
  await look(r);
  await ok(tc(r, 'run_completed'));
  return r;
};
const deviate = (r: string, disposition: string) => a.act(a.qa, r, { type: 'deviation_recorded', stepKey: p.steps[0].key, inputKey: p.steps[0].inputs[2].key, description: 'high', disposition, justification: 'because' });
const req = async (u: string, id = 'EV-001') => (await ok(a.tc.get(`/api/requirements?unitId=${u}`))).rows.find((r: any) => r.identifier === id);
const run = async (r: string) => ok(a.tc.get(`/api/runs/${r}`));

describe('a failure cannot be made to disappear', () => {
  it('a step with a value out of limits cannot be skipped', async () => {
    const u = await unit();
    await pass(u);
    const r = await start(u);
    await power(r, '8', '2');
    expect((await tc(r, 'step_skipped', { reason: 'later' })).status).toBe(409);
    await ok(tc(r, 'step_failed', { reason: 'high power' }));
    await ok(tc(r, 'step_repeated', { reason: 'again' }));
    expect((await req(u)).status).toBe('failed'); // the older pass does not come back while it is repeated
    await ok(tc(r, 'step_skipped', { reason: 'moving on' })); // work may go on...
    await look(r);
    await ok(tc(r, 'run_completed'));
    expect((await run(r)).run.result).toBe('fail'); // ...but this run did not pass
    expect((await req(u)).status).toBe('failed');
    await pass(u);
    expect((await req(u)).status).toBe('verified');
  });
  it('stopping the test after a failure leaves it failed', async () => {
    const u = await unit();
    await pass(u);
    const r = await start(u);
    await power(r, '8', '2');
    await ok(deviate(r, 'stop_test'));
    await ok(tc(r, 'run_aborted', { reason: 'stop' }));
    expect((await req(u)).status).toBe('failed');
  });
  it('only accepting a value lets the step be signed', async () => {
    const u = await unit();
    const r = await start(u);
    await power(r, '8', '2');
    for (const d of ['rework', 'retest', 'stop_test']) {
      await ok(deviate(r, d));
      const s = await sign(r);
      expect([s.status, s.body.error]).toEqual([409, expect.stringMatching(/not to accept it/)]);
    }
    await ok(deviate(r, 'use_as_is'));
    await ok(sign(r));
    await look(r);
    await ok(tc(r, 'run_completed'));
    expect((await req(u)).status).toBe('deviation');
  });
  it('the latest result decides, whatever the run number', async () => {
    const u = await unit();
    const first = await start(u);
    await pass(u);
    await power(first, '8', '2');
    await ok(tc(first, 'step_failed', { reason: 'high' }));
    expect((await req(u)).status).toBe('failed');
  });
});

describe('what a pass does not cover', () => {
  it('an identical board in the same satellite', async () => {
    const sat = await unit({ kind: 'spacecraft' });
    const b1 = await unit({ partNumber: 'PN-7', parentId: sat });
    const b2 = await unit({ partNumber: 'pn-7', parentId: sat });
    const installed = (await a.db.query('SELECT count(*)::int AS n FROM units WHERE parent_id = $1', [sat]))[0].n;
    if (installed !== 2) await a.db.query('UPDATE units SET parent_id = $1 WHERE id IN ($2, $3)', [sat, b1, b2]);
    await pass(b1);
    let q = await req(sat);
    expect([q.status, q.gaps]).toEqual(['partial', [expect.stringMatching(/same part number/)]]);
    await pass(b2);
    q = await req(sat);
    expect([q.status, q.gaps]).toEqual(['verified', []]);
  });
  it('an analysis the requirement also asks for', async () => {
    const u = await unit();
    await pass(u);
    await ok(a.author.post('/api/requirements', { rows: [{ identifier: 'EV-002', title: 'No damage', methods: ['inspection', 'analysis'] }] }));
    expect(await req(u, 'EV-002')).toMatchObject({ status: 'partial', gaps: [expect.stringMatching(/analysis/)] });
    await ok(a.author.post('/api/requirements', { rows: [{ identifier: 'EV-002', title: 'No damage', methods: ['inspection'] }] }));
    expect((await req(u, 'EV-002')).status).toBe('verified');
  });
  it('an anomaly with no step is listed beside the matrix', async () => {
    const u = await unit();
    const r = await pass(u);
    await ok(a.qa.post('/api/anomalies', { title: 'Dropped tool', runId: r }));
    expect((await ok(a.tc.get(`/api/requirements?unitId=${u}`))).looseAnomalies).toEqual([expect.objectContaining({ title: 'Dropped tool' })]);
  });
  it('new wording, or new limits in a new version', async () => {
    const u = await unit();
    await pass(u);
    await ok(a.author.post('/api/requirements', { rows: [{ identifier: 'EV-001', title: 'Power', text: 'below 5 W' }] }));
    expect(await req(u)).toMatchObject({ status: 'partial', gaps: [expect.stringMatching(/reworded/)] });
    await pass(u);
    expect((await req(u)).status).toBe('verified');
    const next = await ok(a.author.post(`/api/procedures/${p.id}/drafts`, {}));
    const content = structuredClone(p.content);
    content.sections[0].steps[0].inputs[2].max = 5;
    await a.release(next.id, content);
    expect(await req(u)).toMatchObject({ status: 'partial', gaps: [expect.stringMatching(/different fields or limits/)] });
    expect((await req(u, 'EV-002')).status).toBe('verified'); // its step did not change
    p = { ...p, versionId: next.id, content };
    const r = await start(u);
    await power(r, '8', '1'); // now out of limits
    await ok(tc(r, 'run_aborted', { reason: 'stop' }));
    expect((await req(u)).status).toBe('failed');
    const back = await ok(a.author.post(`/api/procedures/${p.id}/drafts`, {}));
    content.sections[0].steps[0].inputs[2].max = 10;
    await a.release(back.id, content);
    p = { ...p, versionId: back.id };
  }, 30_000);
});

describe('redlines keep what was signed and measured', () => {
  const redline = async (r: string, kind: string, change?: (s: any) => void) => {
    const newStep = structuredClone(p.content.sections[0].steps[0]);
    change?.(newStep);
    const redlineId = crypto.randomUUID();
    const q = await a.act(a.op, r, { type: 'redline_proposed', redlineId, kind, lineType: 'redline', targetStepKey: p.steps[0].key, newStep: change ? newStep : undefined, reason: 'typo' });
    const approve = async () => {
      const x = await a.act(a.tc, r, { type: 'redline_approved', redlineId }, PW);
      return x.status === 200 ? a.act(a.qa, r, { type: 'redline_approved', redlineId }, PW) : x;
    };
    return { q, approve };
  };
  it('an earlier attempt is shown with its own formula, and an accepted value is not carried to a new one', async () => {
    const r = await start(await unit());
    await power(r, '8', '1');
    await ok(sign(r));
    await ok(tc(r, 'step_repeated', { reason: 'again' }));
    await power(r, '6', '2');
    await ok(deviate(r, 'use_as_is'));
    const { q, approve } = await redline(r, 'modify', (s) => (s.inputs[2].formula += ' * 10'));
    await ok(Promise.resolve(q));
    await ok(approve());
    const d = await run(r);
    const s = projectRun(d.content, d.events).steps[0];
    expect(s.previousAttempts.map((x) => effectiveValue(x.step!, x, p.steps[0].inputs[2].key)?.value)).toEqual(['8', '12']);
    expect(effectiveValue(s.step, s.attempt, p.steps[0].inputs[2].key)?.value).toBe('120'); // volts and amps are kept
    expect(s.attempt.deviations).toHaveLength(0);
    expect((await sign(r)).status).toBe(409);
    expect(projectRun(d.content, d.events).counts.deviations).toBe(1);
    const csv = await (await a.tc.raw('GET', `/api/runs/${r}/values.csv`)).text();
    expect(csv.split('\n').filter((l) => l.includes(',Power,')).map((l) => l.split(',')[8])).toEqual(['8', '12', '120']);
    expect((await a.tc.raw('GET', `/api/runs/${r}/report.pdf`)).status).toBe(200);
  });
  it('a value is asked for again when its unit changes, but not for a change of wording', async () => {
    const r = await start(await unit());
    await power(r, '8', '1');
    await ok((await redline(r, 'modify', (s) => (s.title = 'Rails, again'))).approve());
    const at = async () => {
      const d = await run(r);
      return projectRun(d.content, d.events).steps[0];
    };
    expect([(await at()).previousAttempts.length, Object.keys((await at()).attempt.values).length]).toEqual([0, 2]);
    await ok((await redline(r, 'modify', (s) => (s.inputs[0].unit = 'mV'))).approve());
    expect([(await at()).previousAttempts.length, Object.keys((await at()).attempt.values)]).toEqual([1, [p.steps[0].inputs[1].key]]);
  });
  it('a failed step cannot be deleted', async () => {
    const r = await start(await unit());
    const early = await redline(r, 'delete');
    await ok(Promise.resolve(early.q));
    await ok(tc(r, 'step_failed', { reason: 'smoke' }));
    expect((await early.approve()).body.error).toMatch(/closed since/);
    const r2 = await start(await unit());
    await power(r2, '8', '2');
    expect((await redline(r2, 'delete')).q.status).toBe(409);
  });
});

describe('the record notices changes made behind its back', () => {
  it('unit, purpose and closing hash', async () => {
    const r = await pass(await unit());
    const check = async () => (await ok(a.tc.get(`/api/runs/${r}/verify`))).problems as string[];
    expect(await check()).toEqual([]);
    for (const t of ['runs_guard', 'runs_context_guard']) await a.db.query(`ALTER TABLE runs DISABLE TRIGGER ${t}`);
    await a.db.query(`UPDATE runs SET unit_serial = 'SN-FAKE' WHERE id = $1`, [r]);
    await a.db.query(`UPDATE runs SET unit_id = $2 WHERE id = $1`, [r, await unit()]);
    expect((await check()).join()).toMatch(/unit serial was changed.*unit was changed/);
    await a.db.query(`UPDATE runs SET head_hash = 'x' WHERE id = $1`, [r]);
    expect((await check()).join()).toMatch(/closing hash/);
    for (const t of ['runs_guard', 'runs_context_guard']) await a.db.query(`ALTER TABLE runs ENABLE TRIGGER ${t}`);
  });
});

describe('equipment', () => {
  it('cannot slip past the calibration check', async () => {
    const u = await unit();
    const e = await ok(a.tc.post('/api/equipment', { assetId: 'OLD-1', name: 'Meter', calDue: '2020-01-01' }));
    const go = (eq: any, extra: any = {}) => a.tc.post('/api/runs', { versionId: p.versionId, unitId: u, equipment: [eq], ...extra });
    expect((await go({ name: 'Meter', id: 'OLD-1 ', calDue: '2099-01-01' })).status).toBe(409);
    expect((await go({ name: 'Mine', id: 'Z', calDue: '01/01/2020' })).status).toBe(400);
    expect((await a.tc.patch(`/api/equipment/${e.id}`, { calRequired: false })).status).toBe(403);
    expect((await a.tc.post('/api/equipment', { assetId: 'N', name: 'N', calRequired: false })).status).toBe(403);
    expect((await a.qa.post('/api/equipment', { assetId: 'N', name: 'N', calRequired: false })).status).toBe(200);
    // QA accepts it on the conductor's device
    const eq = { name: 'Meter', equipmentId: e.id, calOverride: 'checked against DMM-2' };
    expect((await go(eq)).status).toBe(403);
    expect((await go(eq, { qa: { email: 'operator@example.org', ...PW } })).status).toBe(403);
    expect((await go(eq, { qa: { email: 'qa@example.org', password: 'wrong' } })).status).toBe(403);
    const r = await ok(go(eq, { qa: { email: 'qa@example.org', ...PW } }));
    const by = (await run(r.id)).events[0].payload.equipment[0].calOverrideBy;
    expect(by).toMatch(/Quinn/);
  });
});

describe('uploads and repeated sends', () => {
  it('two sends of one action at the same moment save it once', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await start(await unit());
      const body = { clientEventId: `same-id-123-${i}`, action: { type: 'value_recorded', stepKey: p.steps[0].key, inputKey: p.steps[0].inputs[0].key, value: '8' } };
      const all = await Promise.all([1, 2, 3].map(() => a.op.post(`/api/runs/${r}/actions`, body)));
      expect(all.map((x) => x.status)).toEqual([200, 200, 200]);
      expect(all.filter((x) => !x.body.duplicate)).toHaveLength(1);
    }
  });
  it('opens a file whatever its name, and a damaged picture does not stop the report', async () => {
    const r = await start(await unit());
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const broken = Buffer.concat([png.subarray(0, 45), Buffer.from('garbage garbage garbage')]);
    expect([await imageOk(png, 'image/png'), await imageOk(broken, 'image/png'), await imageOk(png, 'image/jpeg'), await imageOk(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg')]).toEqual([true, false, false, false]);
    for (const [bytes, name] of [[png, 'Écran 10.42\u202fPM "写真".png'], [broken, 'broken.png']] as const) {
      const up = await a.op.upload(new Blob([new Uint8Array(bytes)], { type: 'image/png' }), name);
      const res = await a.op.raw('GET', `/api/attachments/${up.id}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
      await ok(a.act(a.op, r, { type: 'attachment_added', stepKey: p.steps[0].key, attachmentId: up.id, filename: name, mime: 'image/png', size: 1 }));
    }
    expect((await a.tc.raw('GET', `/api/runs/${r}/report.pdf`)).status).toBe(200);
  });
});

describe('numbers', () => {
  it('are not rounded away, and units are not mixed', () => {
    expect([fmt(437123456.7), fmt(0.0001234567), fmt(0.1 + 0.2), fmt(8.4)]).toEqual(['437123456.7', '1.234567e-4', '0.3', '8.4']);
    const f = { key: 'k', label: 'x', type: 'number', required: true, unit: 'mV', metric: 'm' } as any;
    expect(evaluate(f, '8000', { value: 8, runNo: 1, unit: 'V' })).toEqual({ state: 'recorded', numeric: 8000 });
    expect(evaluate({ ...f, maxShiftPct: 5 }, '8000', { value: 8, runNo: 1, unit: 'V' }).state).toBe('fail');
  });
  it('a long chain of formulas is quick', () => {
    const inputs: any[] = [{ key: 'a', label: 'a', type: 'number' }, { key: 'b', label: 'b', type: 'number' }];
    for (let i = 0; i < 48; i++) inputs.push({ key: `c${i}`, label: `c${i}`, type: 'calc', formula: `{${inputs[i].key}} * 0.5 + {${inputs[i + 1].key}} * 0.5` });
    const v = (value: string) => [{ id: 'x', name: 'x', at: '', seq: 1, value }];
    const t = performance.now();
    expect(effectiveValue({ inputs } as any, { values: { a: v('1'), b: v('1') } } as any, 'c47')?.value).toBe('1');
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('importers never drop a limit in silence', () => {
  const step = (line: string) => {
    const r = importMarkdown(`## S\n### T\n${line}\n`);
    return { f: r.content!.sections[0].steps[0].inputs.at(-1)!, w: r.warnings };
  };
  it('procedures', () => {
    expect(step('- Measure: Bus = 7.0-8.4 V').f).toMatchObject({ label: 'Bus', min: 7, max: 8.4, unit: 'V' });
    expect(step('- Measure: Rail = 3.3 ± 0.1 V').f).toMatchObject({ min: 3.2, max: 3.4, unit: 'V' });
    expect(step('- Measure: Drop <= .5 V').f).toMatchObject({ max: 0.5, unit: 'V' });
    expect(step('- Measure: Temp = -20..-5 °C').f).toMatchObject({ min: -20, max: -5, unit: '°C' });
    expect(step('- Measure: Bus = about eight').w).toHaveLength(1);
    expect(step('- Measure: Bus = 5 V').w).toHaveLength(1);
    for (const plain of ['- Measure: Bus (V)', '- Measure: Bus ≈ 5 V', '- Measure: Bus = 1..2 V']) expect(step(plain).w).toEqual([]);
    expect(step('- Measure: V (V)\n- Measure: v (V)\n- Calc: P = [V] * 2').w.join()).toMatch(/more than one/);
    expect(importMarkdown('## S\n- Measure: Lost = 1..2 V\n### T\n').warnings.join()).toMatch(/Lost/);
    const intro = importMarkdown('Scope text\n## S\nWork at an ESD bench.\n> WARNING: Live\n### T\nDo it\n');
    expect(intro.content!.sections[0].steps[0]).toMatchObject({ body: 'Work at an ESD bench.\n\nDo it', callouts: [{ level: 'warning', text: 'Live' }] });
    expect(intro.warnings).toEqual([expect.stringMatching(/Scope text/)]);
    const t = performance.now();
    importMarkdown(`## S\n### T\n- Measure: a${' '.repeat(50_000)}b\n`);
    expect(performance.now() - t).toBeLessThan(500);
  });
  it('requirements', () => {
    expect(parseRequirements('ID,Title\nA-1,"open\nA-2,b\n').errors.join()).toMatch(/never closed/);
    expect(parseRequirements('ID,Text\nA-1,Mass, total, below 6 kg\n').warnings.join()).toMatch(/more columns/);
    const na = parseRequirements('ID,Title,Method\nA-1,x,N/A\nA-2,y,TBD\n');
    expect([na.rows.map((r) => r.methods), na.warnings]).toEqual([[[], []], []]);
    const t = performance.now();
    expect(parseRequirements('ID,Title\n' + Array.from({ length: 5000 }, (_, i) => `R-${i},t`).join('\n')).rows).toHaveLength(5000);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
