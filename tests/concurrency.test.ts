// Several people pressing buttons at the same moment. Most telling on a PostgreSQL server (TEST_DATABASE_URL).
import { afterAll, beforeAll, expect, it } from 'vitest';
import { openApp, ok, PW } from './helpers.ts';
import { verifyAudit } from '../src/server/integrity.ts';

let a: Awaited<ReturnType<typeof openApp>>;
let p: Awaited<ReturnType<(typeof a)['procedure']>>;
beforeAll(async () => {
  a = await openApp();
  p = await a.procedure('CC-1', '# Power\n## Test\n### Rails\n- Measure: Volts (V)\n- Measure: Amps (A)\n### Look\n- Check: No damage\n');
}, 120_000);
afterAll(() => a.close());
const times = <T>(n: number, f: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));

it('gives every run and anomaly its own number', async () => {
  const unit = (await ok(a.tc.post('/api/units', { serial: 'CC-U1', name: 'Board', kind: 'component' }))).id;
  const [anomalies, runs] = await Promise.all([
    times(12, (i) => ok(a.op.post('/api/anomalies', { title: `Scratch ${i}`, description: '', severity: i % 3 ? 'minor' : 'critical', unitId: unit }))),
    times(12, () => ok(a.tc.post('/api/runs', { versionId: p.versionId, unitId: unit }))),
    times(12, (i) => ok(a.op.post(`/api/units/${unit}/log`, { kind: 'hours', value: i + 1 }))),
  ]);
  expect(new Set(anomalies.map((x) => x.number)).size).toBe(12);
  expect(new Set(runs.map((x) => x.id)).size).toBe(12);
  expect((await verifyAudit(a.db)).ok).toBe(true);
});

it('keeps one unbroken history when people work on the same run', async () => {
  const r = (await ok(a.tc.post('/api/runs', { versionId: p.versionId }))).id;
  const s = p.steps[0];
  const done = await times(20, (i) => a.act(i % 2 ? a.op : a.tc, r, { type: 'value_recorded', stepKey: s.key, inputKey: s.inputs[i % 2].key, value: String(i + 1), reason: 'again' }));
  expect(done.map((x) => x.status)).toEqual(Array(20).fill(200));
  // The same signature pressed twice at once counts once.
  const sign = await times(4, () => a.act(a.op, r, { type: 'step_signed', stepKey: s.key, slotKey: s.signoffs[0].key }));
  expect(sign.filter((x) => x.status === 200)).toHaveLength(1);
  expect(sign.every((x) => x.status === 200 || x.status === 409)).toBe(true);
  const end = await times(3, () => a.act(a.tc, r, { type: 'run_aborted', reason: 'stop' }, PW));
  expect(end.filter((x) => x.status === 200)).toHaveLength(1);
  const run = await ok(a.tc.get(`/api/runs/${r}`));
  expect(run.events.map((e: any) => e.seq)).toEqual(run.events.map((_: any, i: number) => i + 1));
});
