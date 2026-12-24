import { afterAll, beforeAll, expect, it } from 'vitest';
import { openApp, ok, PW } from './helpers.ts';
import { config } from '../src/server/config.ts';
import { setSender, settled } from '../src/server/notify.ts';

let a: Awaited<ReturnType<typeof openApp>>;
beforeAll(async () => {
  a = await openApp();
}, 120_000);
afterAll(async () => {
  config.webhookUrl = config.publicUrl = '';
  await a.close();
});

it('tells the right people what is waiting, once, without values', async () => {
  const p = await a.procedure('W-1', '## S\n### Measure @channel <b>\n- Measure: V <= 5 V\n- Sign: operator, qa\n### Gate [hold]\n- Sign: qa\n### After\n- Check: Done\n');
  const r = (await ok(a.tc.post('/api/runs', { versionId: p.versionId, unitSerial: 'X' }))).id;
  const sent: any[] = [];
  let failures = 1;
  setSender(async (b) => (failures-- > 0 ? { ok: false, status: 503 } : (sent.push(JSON.parse(b)), { ok: true, status: 200 })));
  config.webhookUrl = 'https://chat.example/secret';
  config.publicUrl = 'http://lab:3000/';
  const mine = async (who: typeof a.qa) => (await ok(who.get('/api/dashboard'))).waiting.filter((w: any) => w.runId === r).map((w: any) => [w.kind, w.stepKey]);
  const v = (value: string, reason?: string) => ok(a.act(a.op, r, { type: 'value_recorded', stepKey: p.steps[0].key, inputKey: p.steps[0].inputs[0].key, value, reason }));
  expect([await mine(a.qa), await mine(a.op)]).toEqual([[], []]);
  await v('7.77');
  expect([await mine(a.qa), await mine(a.tc), await mine(a.op)]).toEqual([[['deviation', p.steps[0].key]], [['deviation', p.steps[0].key]], []]);
  await v('4', 'misread');
  expect([await mine(a.qa), await mine(a.op)]).toEqual([[], [['signature', p.steps[0].key]]]);
  await ok(a.act(a.op, r, { type: 'step_signed', stepKey: p.steps[0].key, slotKey: p.steps[0].signoffs[0].key }));
  expect([await mine(a.qa), await mine(a.op)]).toEqual([[['signature', p.steps[0].key]], []]);
  await ok(a.act(a.qa, r, { type: 'step_signed', stepKey: p.steps[0].key, slotKey: p.steps[0].signoffs[1].key }, PW));
  expect(await mine(a.qa)).toEqual([['signature', p.steps[1].key]]);
  await ok(a.act(a.tc, r, { type: 'run_paused', reason: 'lunch' }));
  expect(await mine(a.qa)).toEqual([]);
  await ok(a.act(a.tc, r, { type: 'run_aborted', reason: 'end' }, PW));
  await ok(a.qa.post('/api/anomalies', { title: 'Burnt pin' }));
  await settled();
  expect(sent.map((s) => s.event)).toEqual(['waiting', 'waiting', 'waiting', 'run_closed', 'anomaly_opened']);
  expect(sent[0].text).toMatch(/^RUN-\d+: A value is out of limits in step 1\.1, .*QA or the Test Conductor\.\nhttp:\/\/lab:3000\/runs\/.*\?step=/s);
  expect(sent[2].text).toMatch(/Hold point/);
  const all = JSON.stringify(sent);
  expect(all).not.toMatch(/7\.77|secret|<b>|@channel/);
}, 20_000);
