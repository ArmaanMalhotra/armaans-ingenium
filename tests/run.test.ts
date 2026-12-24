import { describe, expect, it } from 'vitest';
import { ProcedureContent } from '../src/shared/schema.ts';
import { evaluate, describeLimits, parseNumber } from '../src/shared/limits.ts';
import { checkAction, isQaGate, projectRun, type Action, type Actor, type RunEvent } from '../src/shared/run.ts';
import { applyRedlineToContent, diffContent } from '../src/shared/procedure.ts';

const content = ProcedureContent.parse({
  sections: [
    {
      key: 'sec1',
      title: 'Setup',
      steps: [
        { key: 's1', title: 'Record room temperature', inputs: [{ key: 't', label: 'Temp', type: 'number', unit: '°C', min: 15, max: 30 }], signoffs: [{ key: 'op', role: 'operator' }] },
        { key: 's2', title: 'QA hold point', holdPoint: true, signoffs: [{ key: 'qa', role: 'qa' }] },
      ],
    },
    {
      key: 'sec2',
      title: 'Test',
      steps: [
        {
          key: 's3',
          title: 'Measure battery voltage',
          inputs: [
            { key: 'v', label: 'Battery voltage', type: 'number', unit: 'V', min: 7.0, max: 8.4 },
            { key: 'p', label: 'Photo of DMM', type: 'photo' },
          ],
          signoffs: [
            { key: 'op', role: 'operator' },
            { key: 'qa', role: 'qa' },
          ],
        },
        { key: 's4', title: 'Power down', signoffs: [{ key: 'op', role: 'operator' }] },
      ],
    },
  ],
});

const alice: Actor = { id: 'alice', roles: ['operator'] };
const bob: Actor = { id: 'bob', roles: ['operator', 'conductor'] };
const quinn: Actor = { id: 'quinn', roles: ['qa'] };
const viewer: Actor = { id: 'vic', roles: ['viewer'] };

/** Tiny in-memory "server": validates each action with the shared rules and appends events. */
function harness() {
  const events: RunEvent[] = [
    { seq: 1, type: 'run_started', stepKey: null, actorId: 'bob', actorName: 'bob', payload: { versionId: 'v', versionNo: 1, contentHash: 'h', unitSerial: 'SN1', dryRun: false, equipment: [] }, auth: { method: 'session' }, deviceTime: null, serverTime: new Date(0).toISOString(), clientEventId: 'c1', prevHash: '', hash: '' },
  ];
  const state = () => projectRun(content, events);
  const act = (actor: Actor, action: Action) => {
    const err = checkAction(state(), action, actor);
    if (err) return err;
    const { type, ...payload } = action as any;
    if (type === 'redline_approved') {
      const r = state().redlineById.get(payload.redlineId)!;
      const hasQ = r.approvals.some((a) => a.role === 'qa');
      payload.role = !hasQ && actor.roles.includes('qa') ? 'qa' : 'conductor';
    }
    events.push({ seq: events.length + 1, type, stepKey: payload.stepKey ?? payload.targetStepKey ?? null, actorId: actor.id, actorName: actor.id, payload, auth: { method: 'session' }, deviceTime: null, serverTime: new Date(events.length * 1000).toISOString(), clientEventId: 'c' + (events.length + 1), prevHash: '', hash: '' });
    return null;
  };
  return { events, state, act };
}

const photo = (stepKey: string, inputKey: string): Action => ({ type: 'attachment_added', stepKey, inputKey, attachmentId: 'a'.repeat(64), filename: 'dmm.jpg', mime: 'image/jpeg', size: 1000 });

describe('limits', () => {
  it('parses numbers strictly', () => {
    expect(parseNumber('7.9')).toBe(7.9);
    expect(parseNumber(' 1e-5 ')).toBe(1e-5);
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('7.9V')).toBeNull();
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });
  it('evaluates inclusive limits', () => {
    const f = content.sections[1].steps[0].inputs[0];
    expect(evaluate(f, '7.0').state).toBe('pass');
    expect(evaluate(f, '8.4').state).toBe('pass');
    expect(evaluate(f, '8.41').state).toBe('fail');
    expect(evaluate(f, '6.99').state).toBe('fail');
    expect(evaluate(f, 'x').state).toBe('invalid');
    expect(evaluate(f, '').state).toBe('empty');
    expect(describeLimits(f)).toBe('7 to 8.4 V');
  });
});

describe('run rules', () => {
  it('happy path: values, photo, two-person sign-off, completion', () => {
    const h = harness();
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21.5' })).toBeNull();
    expect(h.act(alice, { type: 'step_signed', stepKey: 's1', slotKey: 'op' })).toBeNull();
    expect(h.act(quinn, { type: 'step_signed', stepKey: 's2', slotKey: 'qa' })).toBeNull();
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's3', inputKey: 'v', value: '7.92' })).toBeNull();
    expect(h.act(alice, photo('s3', 'p'))).toBeNull();
    expect(h.act(alice, { type: 'step_signed', stepKey: 's3', slotKey: 'op' })).toBeNull();
    expect(h.act(quinn, { type: 'step_signed', stepKey: 's3', slotKey: 'qa' })).toBeNull();
    expect(h.act(alice, { type: 'step_signed', stepKey: 's4', slotKey: 'op' })).toBeNull();
    expect(h.act(bob, { type: 'run_completed' })).toBeNull();
    const s = h.state();
    expect(s.status).toBe('completed');
    expect(s.result).toBe('pass');
    expect(s.counts.complete).toBe(4);
    expect(h.act(alice, { type: 'comment_added', text: 'late' })).toMatch(/closed/);
  });

  it('enforces the hold point', () => {
    const h = harness();
    h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21' });
    h.act(alice, { type: 'step_signed', stepKey: 's1', slotKey: 'op' });
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's3', inputKey: 'v', value: '7.9' })).toMatch(/Hold point: step 1.2/);
  });

  it('requires roles, sequence and independent verification', () => {
    const h = harness();
    expect(h.act(viewer, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21' })).toMatch(/role/);
    expect(h.act(alice, { type: 'step_signed', stepKey: 's1', slotKey: 'op' })).toMatch(/required fields/);
    h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21' });
    h.act(alice, { type: 'step_signed', stepKey: 's1', slotKey: 'op' });
    expect(h.act(alice, { type: 'step_signed', stepKey: 's2', slotKey: 'qa' })).toMatch(/QA role/);
    h.act(quinn, { type: 'step_signed', stepKey: 's2', slotKey: 'qa' });
    h.act(bob, { type: 'value_recorded', stepKey: 's3', inputKey: 'v', value: '7.9' });
    h.act(bob, photo('s3', 'p'));
    expect(h.act(quinn, { type: 'step_signed', stepKey: 's3', slotKey: 'qa' })).toMatch(/in order/);
    h.act(bob, { type: 'step_signed', stepKey: 's3', slotKey: 'op' });
    const bobAsQa: Actor = { id: 'bob', roles: ['qa'] };
    expect(h.act(bobAsQa, { type: 'step_signed', stepKey: 's3', slotKey: 'qa' })).toMatch(/different person/);
    expect(h.act(quinn, { type: 'step_signed', stepKey: 's3', slotKey: 'qa' })).toBeNull();
  });

  it('keeps corrections in history and needs a reason', () => {
    const h = harness();
    h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '2.15' });
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21.5' })).toMatch(/reason/);
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21.5', reason: 'Entry error' })).toBeNull();
    const st = h.state().byKey.get('s1')!;
    expect(st.attempt.values.t.map((v) => v.value)).toEqual(['2.15', '21.5']);
    expect(st.evaluations.t.state).toBe('pass');
  });

  it('blocks sign-off on out-of-limit values until a deviation is recorded', () => {
    const h = harness();
    h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '35' });
    expect(h.state().byKey.get('s1')!.unresolvedFailures).toEqual(['t']);
    expect(h.act(alice, { type: 'step_signed', stepKey: 's1', slotKey: 'op' })).toMatch(/Out of limits/);
    expect(h.act(alice, { type: 'deviation_recorded', stepKey: 's1', inputKey: 't', description: 'Hot', disposition: 'use_as_is', justification: 'x' })).toMatch(/Test Conductor or QA/);
    expect(h.act(quinn, { type: 'deviation_recorded', stepKey: 's1', inputKey: 't', description: 'Lab HVAC down', disposition: 'use_as_is', justification: 'Not temperature sensitive' })).toBeNull();
    expect(h.act(alice, { type: 'step_signed', stepKey: 's1', slotKey: 'op' })).toBeNull();
    expect(h.state().deviations).toHaveLength(1);
  });

  it('locks values after signing; repeat keeps the earlier attempt', () => {
    const h = harness();
    h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21' });
    h.act(alice, { type: 'step_signed', stepKey: 's1', slotKey: 'op' });
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '22', reason: 'x' })).toMatch(/complete/);
    expect(h.act(alice, { type: 'step_repeated', stepKey: 's1', reason: 'redo' })).toMatch(/Test Conductor/);
    expect(h.act(bob, { type: 'step_repeated', stepKey: 's1', reason: 'Sensor was not settled' })).toBeNull();
    const st = h.state().byKey.get('s1')!;
    expect(st.status).toBe('pending');
    expect(st.previousAttempts).toHaveLength(1);
    expect(st.previousAttempts[0].values.t[0].value).toBe('21');
  });

  it('redlines: two-person approval, blocked step until approved, add numbering', () => {
    const h = harness();
    const rid = '11111111-1111-4111-8111-111111111111';
    const newStep = { ...content.sections[0].steps[0], title: 'Record room temperature and humidity', inputs: [...content.sections[0].steps[0].inputs, { key: 'rh', label: 'RH', type: 'number' as const, unit: '%', max: 60, required: true }] };
    expect(h.act(alice, { type: 'redline_proposed', redlineId: rid, kind: 'modify', lineType: 'redline', targetStepKey: 's1', newStep, reason: 'Need humidity' })).toBeNull();
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21' })).toMatch(/waiting for approval/);
    expect(h.act(alice, { type: 'redline_approved', redlineId: rid })).toMatch(/Test Conductor or QA/);
    expect(h.act(bob, { type: 'redline_approved', redlineId: rid })).toBeNull();
    expect(h.state().redlineById.get(rid)!.status).toBe('proposed');
    expect(h.act(bob, { type: 'redline_approved', redlineId: rid })).toMatch(/already approved/);
    expect(h.act(quinn, { type: 'redline_approved', redlineId: rid })).toBeNull();
    const s = h.state();
    expect(s.redlineById.get(rid)!.status).toBe('approved');
    expect(s.byKey.get('s1')!.step.inputs.map((i) => i.key)).toEqual(['t', 'rh']);
    expect(s.byKey.get('s1')!.originalStep!.title).toBe('Record room temperature');

    const rid2 = '22222222-2222-4222-8222-222222222222';
    const added = { key: 'new1', title: 'Ground strap check', body: '', callouts: [], inputs: [], signoffs: [{ key: 'op', role: 'operator' as const }], holdPoint: false, hazardous: false };
    h.act(alice, { type: 'redline_proposed', redlineId: rid2, kind: 'add', lineType: 'blueline', targetStepKey: 's1', newStep: added, reason: 'Forgot ESD' });
    h.act(bob, { type: 'redline_approved', redlineId: rid2 });
    h.act(quinn, { type: 'redline_approved', redlineId: rid2 });
    const s2 = h.state();
    expect(s2.steps.map((x) => x.number)).toEqual(['1.1', '1.1.1', '1.2', '2.1', '2.2']);
    expect(s2.counts.total).toBe(5);
  });

  it('cannot close with unfinished steps; skip needs a conductor, and QA for a QA hold point', () => {
    const h = harness();
    expect(h.act(bob, { type: 'run_completed' })).toMatch(/not finished/);
    expect(h.act(alice, { type: 'step_skipped', stepKey: 's1', reason: 'n/a' })).toMatch(/Test Conductor/);
    const held = h.state().steps.filter((s) => isQaGate(s.step)).map((s) => s.key);
    expect(held.length).toBeGreaterThan(0);
    for (const k of held) {
      expect(h.act(bob, { type: 'step_skipped', stepKey: k, reason: 'busy' })).toMatch(/QA hold point/);
      expect(h.act(quinn, { type: 'step_skipped', stepKey: k, reason: 'waived' })).toBeNull();
    }
    for (const k of ['s1', 's2', 's3', 's4'].filter((k) => !held.includes(k))) expect(h.act(bob, { type: 'step_skipped', stepKey: k, reason: 'dry run' })).toBeNull();
    expect(h.act(bob, { type: 'run_completed' })).toBeNull();
  });

  it('paused runs refuse work but accept comments', () => {
    const h = harness();
    h.act(bob, { type: 'run_paused', reason: 'Lunch' });
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21' })).toMatch(/paused/);
    expect(h.act(alice, { type: 'comment_added', text: 'back at 1pm' })).toBeNull();
    h.act(bob, { type: 'run_resumed' });
    expect(h.act(alice, { type: 'value_recorded', stepKey: 's1', inputKey: 't', value: '21' })).toBeNull();
  });
});

describe('versions', () => {
  it('diffs by stable key and folds redlines back', () => {
    const next = applyRedlineToContent(content, {
      redlineId: 'r',
      kind: 'add',
      targetStepKey: 's3',
      newStep: { key: 'x', title: 'Extra', body: '', callouts: [], inputs: [], signoffs: [{ key: 'op', role: 'operator' }], holdPoint: false, hazardous: false },
    });
    const next2 = applyRedlineToContent(next, { redlineId: 'r2', kind: 'delete', targetStepKey: 's4' });
    const d = diffContent(content, next2);
    expect(d.changes.map((c) => `${c.kind}:${c.key}`)).toEqual(['added:x', 'removed:s4']);
    const mod = structuredClone(content);
    mod.sections[0].steps[0].inputs[0].max = 28;
    expect(diffContent(content, mod).changes[0]).toMatchObject({ kind: 'modified', key: 's1', fields: ['data fields or limits'] });
  });
});
