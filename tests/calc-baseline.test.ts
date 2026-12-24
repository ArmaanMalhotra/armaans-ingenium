import { describe, expect, it } from 'vitest';
import { calculate, checkFormula } from '../src/shared/formula.ts';
import { evaluate } from '../src/shared/limits.ts';
import { importMarkdown } from '../src/shared/import.ts';
import { checkAction, projectRun, type Action, type Actor, type RunEvent } from '../src/shared/run.ts';
import { ProcedureContent, type InputField } from '../src/shared/schema.ts';

const val = (src: string, v: Record<string, number> = {}) => calculate(src, (k) => v[k]);

describe('formulas', () => {
  it.each([
    ['2 + 3 * 4', 14], ['(2 + 3) * 4', 20], ['2 ^ 3 ^ 2', 512], ['-2 ^ 2', -4], ['2 ^ -1', 0.5], ['10 - 4 - 3', 3], ['24 / 4 / 2', 3],
    ['1e-3 * 5', 0.005], ['0.1 + 0.2', 0.3], ['max(1, 5, 3) - min(4, 2)', 3], ['avg(2, 4, 9)', 5], ['10 * log10(1000)', 30], ['sqrt(16) + abs(-3)', 7],
  ])('%s = %d', (src, want) => expect((val(src) as any).value).toBeCloseTo(want, 10));
  it('converter efficiency', () => expect(val('100 * {vo} * {io} / ({vi} * {ii})', { vo: 5, io: 1, vi: 8, ii: 0.7 })).toEqual({ value: 89.2857142857 }));
  it('waits for missing inputs, and reports impossible results', () => {
    expect(val('{a} / {b}', { a: 1 })).toBeNull();
    expect(val('{a} / {b}', { a: 1, b: 0 })).toMatchObject({ error: expect.any(String) });
    expect(val('sqrt({a})', { a: -1 })).toMatchObject({ error: expect.any(String) });
  });
  it.each(['', '2 +', '(1', '1)', 'foo(1)', 'constructor(1)', '{a} {b}', '1;2', 'abs(1, 2)', '('.repeat(5000), '-'.repeat(5000) + '1'])('refuses %.20s', (src) => expect(checkFormula(src)).toHaveProperty('error'));
});

const freq: InputField = { key: 'f', label: 'First mode', type: 'number', required: true, unit: 'Hz', metric: 'sc.mode1', maxShiftPct: 10 };
describe('baseline comparison', () => {
  const base = { value: 100, runNo: 4, unit: 'Hz' };
  it.each([['100', 'pass'], ['110', 'pass'], ['90', 'pass'], ['110.1', 'fail'], ['89.9', 'fail']])('%s Hz against 100 Hz at 10 %% -> %s', (v, want) => expect(evaluate(freq, v, base).state).toBe(want));
  it('does not claim a pass when there is no baseline', () => expect(evaluate(freq, '100').state).toBe('recorded'));
  it('still applies the absolute limits', () => expect(evaluate({ ...freq, min: 105 }, '101', base)).toMatchObject({ state: 'fail', message: expect.stringMatching(/minimum/) }));
  it('refuses to compare different units, or a percentage of zero', () => {
    expect(evaluate(freq, '100', { ...base, unit: 'kHz' }).state).toBe('fail');
    expect(evaluate(freq, '1', { ...base, value: 0 }).state).toBe('fail');
    expect(evaluate(freq, '0', { ...base, value: 0 }).state).toBe('pass');
  });
  it('handles negative baselines', () => {
    expect(evaluate(freq, '-105', { ...base, value: -100 })).toMatchObject({ state: 'pass', shift: { pct: -5 } });
    expect(evaluate(freq, '-111', { ...base, value: -100 }).state).toBe('fail');
  });
});

const MD = `## Power
### Converter efficiency
- Measure: Vin (V)
- Measure: Iin (A)
- Measure: Vout = 4.9..5.1 V
- Measure: Iout (A)
- Calc: Efficiency = 100 * [Vout] * [Iout] / ([Vin] * [Iin]) | 85..100 %
- Metric: eps.eff5v
- Shift: 2 %
`;
describe('in a procedure', () => {
  const r = importMarkdown(MD);
  const step = r.content!.sections[0].steps[0];
  const op: Actor = { id: 'o', roles: ['operator'] };
  const qa: Actor = { id: 'q', roles: ['qa'] };
  function harness(baseline?: any) {
    const ev: RunEvent[] = [];
    const push = (a: string, type: any, payload: any) => ev.push({ seq: ev.length + 1, type, stepKey: payload.stepKey ?? null, actorId: a, actorName: a, payload, auth: { method: 'session' }, deviceTime: null, serverTime: new Date(ev.length * 1000).toISOString(), clientEventId: `c${ev.length}`, prevHash: '', hash: '' });
    push('t', 'run_started', { versionId: 'v', versionNo: 1, contentHash: '', unitSerial: '', dryRun: false, equipment: [], rules: 2, baseline });
    const state = () => projectRun(r.content!, ev);
    const act = (who: Actor, a: Action) => { const e = checkAction(state(), a, who); if (e) return e; const { type, ...p } = a as any; push(who.id, type, p); return null; };
    const set = (label: string, value: string, reason?: string) => act(op, { type: 'value_recorded', stepKey: step.key, inputKey: step.inputs.find((i) => i.label === label)!.key, value, ...(reason ? { reason } : {}) });
    return { state, act, set, st: () => state().byKey.get(step.key)! };
  }
  const eff = step.inputs.find((i) => i.type === 'calc')!;
  const sign: Action = { type: 'step_signed', stepKey: step.key, slotKey: step.signoffs[0].key };

  it('imports the calculation, its limits, name and shift rule', () => {
    expect(r.warnings).toEqual([]);
    expect(eff).toMatchObject({ label: 'Efficiency', min: 85, max: 100, unit: '%', metric: 'eps.eff5v', maxShiftPct: 2 });
  });
  it('blocks sign-off until it can be calculated, then checks it like a measurement', () => {
    const h = harness();
    h.set('Vin', '8'); h.set('Iin', '0.8'); h.set('Vout', '5');
    expect(h.act(op, sign)).toMatch(/Iout.*Efficiency/);
    h.set('Iout', '1');
    expect(h.st().evaluations[eff.key].state).toBe('fail'); // 78.1 %
    expect(h.act(op, sign)).toMatch(/Out of limits: Efficiency/);
  });
  it('a deviation covers the calculated value only until one of its inputs changes', () => {
    const h = harness();
    h.set('Vin', '8'); h.set('Iin', '0.8'); h.set('Vout', '5'); h.set('Iout', '1');
    expect(h.act(qa, { type: 'deviation_recorded', stepKey: step.key, inputKey: eff.key, description: 'low', disposition: 'use_as_is', justification: 'ok' })).toBeNull();
    expect(h.state().deviations[0].value).toBe('78.125');
    expect(h.st().unresolvedFailures).toEqual([]);
    h.set('Iin', '0.9', 'misread');
    expect(h.st().unresolvedFailures).toEqual([eff.key]);
  });
  it('compares with the baseline copied into the run', () => {
    const h = harness({ runId: 'x', runNo: 3, values: { 'eps.eff5v': { value: 92, runNo: 3, unit: '%' } } });
    h.set('Vin', '8'); h.set('Iin', '0.7'); h.set('Vout', '5'); h.set('Iout', '1'); // 89.3 %: inside limits, but down 2.95 %
    expect(h.st().evaluations[eff.key]).toMatchObject({ state: 'fail', message: expect.stringMatching(/Moved -2\.95 % .*RUN-0003/) });
  });
  it('cannot be typed over', () => expect(harness().act(op, { type: 'value_recorded', stepKey: step.key, inputKey: eff.key, value: '99' })).toMatch(/calculated/));
  it('refuses formulas that use unknown, later or circular fields', () => {
    const make = (inputs: any[]) => ProcedureContent.safeParse({ sections: [{ key: 's', title: 'S', steps: [{ key: 'a', title: 'A', inputs, signoffs: [{ key: 'op', role: 'operator' }] }] }] }).success;
    const n = { key: 'n', label: 'N', type: 'number' };
    expect(make([n, { key: 'c', label: 'C', type: 'calc', formula: '{n} * 2' }])).toBe(true);
    expect(make([n, { key: 'c', label: 'C', type: 'calc', formula: '{zzz}' }])).toBe(false);
    expect(make([n, { key: 'c', label: 'C', type: 'calc', formula: '{c} + 1' }])).toBe(false);
    expect(make([n, { key: 'c', label: 'C', type: 'calc', formula: '{d}' }, { key: 'd', label: 'D', type: 'calc', formula: '{c}' }])).toBe(false);
  });
  it('says so when a calculation could not be imported', () => {
    const bad = importMarkdown('## S\n### T\n- Measure: A (V)\n- Calc: X = [A] * [Nope]\n');
    expect(bad.warnings.join()).toMatch(/NOT imported.*Nope/);
  });
});
