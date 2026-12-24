// Demo data: users, two released example procedures, one completed run (with a
// correction, a deviation and an approved redline) and one run in progress.
// Usage: `npm run seed` (only seeds an empty database).
import type { Role } from '../shared/schema.ts';
import { hashPassword, rowToUser, type User } from './auth.ts';
import { uuid } from './crypto.ts';
import type { Db } from './db.ts';
import { COMMS_TEST, DEPLOY_TEST, EPS_TEST, DEMO_REQUIREMENTS, EPS_SHORT_MARKDOWN } from './demo-content.ts';
import { createEquipment } from './equipment.ts';
import { addLog } from './hardware-log.ts';
import { saveRequirements } from './requirements.ts';

const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
import { demoPng } from './png.ts';
import { TVAC_MARKDOWN } from './demo-tvac.ts';
import { importMarkdown } from '../shared/import.ts';
import * as U from './units.ts';
import { audit } from './integrity.ts';
import * as P from './procedures.ts';
import * as R from './runs.ts';

export const DEMO_PASSWORD = 'ingenium-demo';

const DEMO_USERS: { key: string; name: string; email: string; roles: Role[] }[] = [
  { key: 'admin', name: 'Ada Admin', email: 'admin@example.org', roles: ['admin', 'author'] },
  { key: 'author', name: 'Priya Author', email: 'author@example.org', roles: ['author'] },
  { key: 'approver', name: 'Marcus Approver', email: 'approver@example.org', roles: ['approver'] },
  { key: 'qa', name: 'Quinn QA', email: 'qa@example.org', roles: ['qa'] },
  { key: 'tc', name: 'Theo Conductor', email: 'conductor@example.org', roles: ['conductor', 'operator'] },
  { key: 'op', name: 'Olivia Operator', email: 'operator@example.org', roles: ['operator'] },
  { key: 'op2', name: 'Sam Operator', email: 'operator2@example.org', roles: ['operator'] },
  { key: 'viewer', name: 'Vic Viewer', email: 'viewer@example.org', roles: ['viewer'] },
];

export async function seedDemo(db: Db, opts: { quiet?: boolean; progress?: (msg: string) => void } = {}): Promise<Record<string, User> | null> {
  const progress = opts.progress ?? (() => {});
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM users');
  if (n > 0) {
    if (!opts.quiet) console.log('Database already has users; not seeding.');
    return null;
  }
  const users: Record<string, User> = {};
  const pw = hashPassword(DEMO_PASSWORD);
  // All accounts or none: a half-made list would leave people unable to sign in.
  await db.tx(async (q) => {
    for (const u of DEMO_USERS) {
      const id = uuid();
      await q.query('INSERT INTO users (id, name, email, password_hash, roles) VALUES ($1,$2,$3,$4,$5)', [id, u.name, u.email, pw, JSON.stringify(u.roles)]);
      const [row] = await q.query('SELECT * FROM users WHERE id = $1', [id]);
      users[u.key] = rowToUser(row);
    }
    await audit(q, null, 'demo.seeded', 'system', 'demo', { users: DEMO_USERS.length });
  });

  // ---- procedures, written by Priya, approved by Marcus (Approver) + Quinn (QA)
  const release = async (number: string, title: string, description: string, content: any) => {
    const { id, draftVersionId } = await P.createProcedure(db, users.author, { number, title, description });
    await P.saveContent(db, users.author, draftVersionId, content);
    await P.submitForReview(db, users.author, draftVersionId, 'Initial release.');
    await P.decide(db, users.approver, draftVersionId, { decision: 'approve', role: 'approver', comment: 'Steps and limits match the test plan.' }, 'password');
    await P.decide(db, users.qa, draftVersionId, { decision: 'approve', role: 'qa', comment: 'QA checkpoints adequate.' }, 'password');
    return { procedureId: id, versionId: draftVersionId };
  };
  const eps = await release(
    'EX-EPS-001',
    'EPS & Battery Pack Functional Test (example)',
    'Example functional test of a CubeSat electrical power system (EPS) board and 2S Li-ion battery pack on the bench. Invented values for demonstration — not flight data.',
    EPS_TEST,
  );
  const dep = await release(
    'EX-DEP-002',
    'Antenna Deployment Burn-Wire Test (example)',
    'Example deployment test of a burn-wire antenna release. Invented values for demonstration — not flight data.',
    DEPLOY_TEST,
  );

  // ---- photos
  const photo = async (u: User, name: string, tint: number) => {
    const f = new File([demoPng(240, 160, tint) as BlobPart], name, { type: 'image/png' });
    return R.saveAttachment(db, u, f);
  };

  const com = await release(
    'EX-COM-003',
    'Flatsat UHF Communications Functional Test (example)',
    'Example integrated functional test where measurements are captured from live telemetry channels (simulated in the demo). Invented values — not flight data.',
    COMMS_TEST,
  );

  // ---- hardware: a 3U CubeSat engineering model and its parts
  progress('Creating hardware…');
  const unit = async (u: any) => (await U.createUnit(db, users.tc, u)).id;
  const sat = await unit({ serial: 'SAT-EM-01', partNumber: 'DS-3U-100', name: 'Demo-Sat 3U engineering model', kind: 'spacecraft', status: 'in_test', location: 'Clean room bench 2' });
  const epsU = await unit({ serial: 'EPS-EM-0007', partNumber: 'DS-EPS-200 rev C', name: 'EPS board', kind: 'subsystem', status: 'in_work', location: 'Electronics lab' });
  const batt = await unit({ serial: 'BAT-EM-0003', partNumber: 'DS-BAT-2S1P', name: '2S Li-ion battery pack', kind: 'assembly', parentId: epsU, location: 'Electronics lab' });
  const obc = await unit({ serial: 'OBC-EM-0002', partNumber: 'DS-OBC-300 rev B', name: 'On-board computer', kind: 'subsystem', status: 'integrated', parentId: sat });
  const uhf = await unit({ serial: 'UHF-EM-0005', partNumber: 'DS-UHF-410', name: 'UHF transceiver', kind: 'subsystem', status: 'integrated', parentId: sat });
  const ant = await unit({ serial: 'ANT-EM-0004', partNumber: 'DS-ANT-4X', name: 'Deployable UHF antenna (4 element)', kind: 'assembly', status: 'integrated', parentId: sat });
  await unit({ serial: 'SP-EM-0011', partNumber: 'DS-SP-3U', name: 'Body-mounted solar panel +X', kind: 'component', status: 'ready', parentId: sat });
  await unit({ serial: 'SP-EM-0012', partNumber: 'DS-SP-3U', name: 'Body-mounted solar panel −X', kind: 'component', status: 'ready', location: 'Storage cabinet B' });
  await unit({ serial: 'GSE-DEP-01', partNumber: 'DS-GSE-10', name: 'Deployment test GSE box', kind: 'gse', status: 'ready', location: 'Clean room bench 2' });
  await U.addUnitNote(db, users.op, uhf, 'Firmware v2.3.1 loaded; beacon interval set to 10 s for ground testing.');
  void obc;
  void batt;

  for (const [assetId, name, days, location] of [
    ['LAB-PSU-02', 'Bench power supply (Keysight E36313A)', 130, 'Electronics lab'],
    ['LAB-DMM-05', 'Digital multimeter (Fluke 87V)', 82, 'Electronics lab'],
    ['LAB-LOAD-01', 'Electronic load (Rigol DL3021)', 240, 'Electronics lab'],
    ['LAB-PM-01', 'Inline RF power meter', 190, 'RF bench'],
    ['LAB-IR-02', 'IR thermometer', -12, 'Electronics lab'],
    ['LAB-TQ-03', 'Torque screwdriver, 0.1 to 1.2 N·m', 150, 'Clean room bench 2'],
    ['LAB-ATT-30', '30 dB attenuator, 50 W', null, 'RF bench'],
    ['GS-SDR-01', 'Ground-station SDR (USRP B205mini)', null, 'RF bench'],
  ] as const) await createEquipment(db, users.qa, { assetId, name, calRequired: days !== null, calDue: days === null ? '' : inDays(days), location });
  // Connector mates and torque, as a technician would log them during integration.
  const [tq] = await db.query(`SELECT id FROM equipment WHERE asset_id = 'LAB-TQ-03'`);
  const log = (u: string, who: User, e: any) => addLog(db, who, u, e);
  const coc = await R.saveAttachment(db, users.qa, new File(['EXAMPLE certificate of conformance\nStructure DS-3U-100, engineering model\n'], 'CoC-structure-example.txt', { type: 'text/plain' }));
  await U.addUnitFile(db, users.qa, sat, { attachmentId: coc.id, filename: 'CoC-structure-example.txt', note: 'Certificate of conformance (example)' });
  await log(sat, users.op, { kind: 'mate_limit', item: 'UHF J2', value: 25, note: 'Example limit; use the one in the connector datasheet' });
  await log(sat, users.op, { kind: 'mate_limit', item: 'EPS J7', value: 5, note: 'Example limit; flight harness side' });
  for (const kind of ['mate', 'demate', 'mate', 'demate', 'mate', 'demate', 'mate']) {
    const { id } = await log(sat, users.op, { kind, item: 'EPS J7' });
    await log(sat, users.qa, { kind: 'check', refId: id });
  }
  await log(sat, users.op, { kind: 'mate', item: 'UHF J2' });
  for (const [bolt, v] of [['+X panel, screw 1', 0.61], ['+X panel, screw 2', 0.6], ['+X panel, screw 3', 0.72]] as const) await log(sat, users.op, { kind: 'torque', item: bolt, value: v, valueUnit: 'N·m', min: 0.55, max: 0.65, equipmentId: tq.id });
  await log(sat, users.op, { kind: 'hours', value: 4.5, note: 'Integrated power-on' });
  await saveRequirements(db, users.author, { rows: DEMO_REQUIREMENTS });

  // ---- RUN 1: completed EPS test
  progress('Executing example runs…');
  const run1 = await R.startRun(db, users.tc, {
    versionId: eps.versionId,
    unitSerial: 'EPS-EM-0007',
    title: 'EPS engineering model — first functional test',
    phase: 'baseline',
    equipment: [
      { name: 'Bench power supply (Keysight E36313A)', id: 'LAB-PSU-02', calDue: inDays(130) },
      { name: 'Digital multimeter (Fluke 87V)', id: 'LAB-DMM-05', calDue: inDays(82) },
      { name: 'Electronic load (Rigol DL3021)', id: 'LAB-LOAD-01', calDue: inDays(240) },
    ],
  });
  let n1 = 0;
  const act = async (runId: string, u: User, action: any, password?: string) => {
    n1++;
    return R.submitAction(db, u, runId, { clientEventId: `seed-${runId.slice(0, 8)}-${n1}`, deviceTime: new Date().toISOString(), action, password });
  };
  const sign = (runId: string, u: User, stepKey: string, slotKey: string, password?: string) => act(runId, u, { type: 'step_signed', stepKey, slotKey }, password);
  const val = (runId: string, u: User, stepKey: string, inputKey: string, value: string, reason?: string) => act(runId, u, { type: 'value_recorded', stepKey, inputKey, value, reason });
  const attach = async (runId: string, u: User, stepKey: string, inputKey: string, name: string, tint: number) => {
    const a = await photo(u, name, tint);
    return act(runId, u, { type: 'attachment_added', stepKey, inputKey, attachmentId: a.id, filename: a.filename, mime: a.mime, size: a.size });
  };
  const r1 = run1.id;
  const { op, op2, qa, tc } = users;
  await val(r1, op, 'eps-esd', 'strap', 'true');
  await sign(r1, op, 'eps-esd', 'op');
  await val(r1, op, 'eps-env', 'temp', '2.14');
  await val(r1, op, 'eps-env', 'temp', '21.4', 'Entry error — decimal point misplaced');
  await val(r1, op, 'eps-env', 'rh', '41');
  await sign(r1, op, 'eps-env', 'op');
  await val(r1, op, 'eps-id', 'sn', 'EPS-EM-0007');
  await val(r1, op, 'eps-id', 'cal', 'true');
  await sign(r1, op, 'eps-id', 'op');
  await val(r1, op, 'eps-visual', 'result', 'No anomalies');
  await attach(r1, op, 'eps-visual', 'photo-top', 'eps-top.png', 0);
  await attach(r1, op, 'eps-visual', 'photo-bottom', 'eps-bottom.png', 30);
  await sign(r1, op, 'eps-visual', 'op');
  await sign(r1, qa, 'eps-visual', 'qa', DEMO_PASSWORD);
  await sign(r1, qa, 'eps-hold', 'qa', DEMO_PASSWORD);
  await val(r1, op2, 'eps-ocv', 'vpack', '7.92');
  await val(r1, op2, 'eps-ocv', 'v1', '3.97');
  await val(r1, op2, 'eps-ocv', 'v2', '3.95');
  await sign(r1, op2, 'eps-ocv', 'op');
  await sign(r1, qa, 'eps-ocv', 'qa', DEMO_PASSWORD);
  await val(r1, op2, 'eps-inhibit', 'r', '5000');
  await val(r1, op2, 'eps-inhibit', 'sw', 'Depressed (inhibited)');
  await sign(r1, op2, 'eps-inhibit', 'op');
  await sign(r1, tc, 'eps-inhibit', 'tc');
  // Redline: the 0.5 A limit trips on inrush; raise to 0.6 A and the inrush limit with it.
  const rid = uuid();
  const base = EPS_TEST.sections[2].steps[0];
  await act(r1, op2, {
    type: 'redline_proposed',
    redlineId: rid,
    kind: 'modify',
    lineType: 'redline',
    targetStepKey: 'eps-psu',
    reason: 'Supply current limit of 0.5 A trips during inrush on this EM unit (bulk capacitance is higher than on the prototype). Board datasheet allows up to 0.6 A inrush.',
    newStep: {
      ...base,
      body: 'Set the bench supply to **8.0 V** with a **0.6 A** current limit. Output OFF. Connect to the EPS external power input J1 (red = +, black = return).',
      inputs: [{ key: 'set', label: 'Supply set to 8.0 V / 0.6 A limit, output OFF', type: 'checkbox', required: true }],
    },
  });
  await act(r1, tc, { type: 'redline_approved', redlineId: rid }, DEMO_PASSWORD);
  await act(r1, qa, { type: 'redline_approved', redlineId: rid }, DEMO_PASSWORD);
  await val(r1, op2, 'eps-psu', 'set', 'true');
  await sign(r1, op2, 'eps-psu', 'op');
  await val(r1, op2, 'eps-inrush', 'peak', '0.41');
  await val(r1, op2, 'eps-inrush', 'iss', '86');
  await sign(r1, op2, 'eps-inrush', 'op');
  await sign(r1, tc, 'eps-inrush', 'tc');
  await val(r1, op, 'eps-rails', 'v33', '3.302');
  await val(r1, op, 'eps-rails', 'v5', '5.018');
  await val(r1, op, 'eps-rails', 'vbat', '7.91');
  await sign(r1, op, 'eps-rails', 'op');
  await sign(r1, qa, 'eps-rails', 'qa', DEMO_PASSWORD);
  await val(r1, op, 'eps-load', 'v5load', '4.96');
  await val(r1, op, 'eps-load', 'tboard', '63.5');
  await act(r1, qa, {
    type: 'deviation_recorded',
    stepKey: 'eps-load',
    inputKey: 'tboard',
    description: 'Hot-spot on the 5 V buck converter reached 63.5 °C (limit 60 °C). The bench fixture has no thermal path; the flight chassis provides a conductive path to the structure.',
    disposition: 'use_as_is',
    justification: 'Converter rated to 125 °C junction. Re-verify in thermal-vacuum with flight thermal interface. Tracked as action item EPS-AI-04.',
  }, DEMO_PASSWORD);
  await sign(r1, op, 'eps-load', 'op');
  await val(r1, op, 'eps-hk', 'tlmv', '7.88');
  await val(r1, op, 'eps-hk', 'diff', '30');
  await val(r1, op, 'eps-hk', 'crc', 'Valid');
  await sign(r1, op, 'eps-hk', 'op');
  await act(r1, op, { type: 'comment_added', stepKey: 'eps-hk', text: 'Telemetry matches DMM within 30 mV — good agreement.' });
  await val(r1, op, 'eps-off', 'off', 'true');
  await sign(r1, op, 'eps-off', 'op');
  await val(r1, op, 'eps-rbf', 'rbf', 'true');
  await attach(r1, op, 'eps-rbf', 'rbfphoto', 'rbf-installed.png', 60);
  await sign(r1, op, 'eps-rbf', 'op');
  await sign(r1, qa, 'eps-rbf', 'qa', DEMO_PASSWORD);
  await sign(r1, qa, 'eps-accept', 'qa', DEMO_PASSWORD);
  await act(r1, tc, { type: 'run_completed', comment: 'Unit accepted with one deviation (board temperature on bench). One redline to fold into the next revision.' }, DEMO_PASSWORD);

  // ---- RUN 2: deployment test, in progress
  const run2 = await R.startRun(db, users.tc, {
    versionId: dep.versionId,
    unitSerial: 'SAT-EM-01',
    equipment: [{ name: 'Deployment GSE box', id: 'GSE-DEP-01', calDue: '' }, { name: 'Digital multimeter (Fluke 87V)', id: 'LAB-DMM-05', calDue: inDays(82) }],
  });
  const r2 = run2.id;
  await attach(r2, op, 'dep-mount', 'photo', 'fixture.png', 90);
  await sign(r2, op, 'dep-mount', 'op');
  await val(r2, op, 'dep-res', 'r', '10.2');
  await sign(r2, op, 'dep-res', 'op');

  // ---- the board-temperature deviation becomes an anomaly report, worked to a retest disposition
  progress('Opening anomaly reports…');
  const ar1 = await U.createAnomaly(db, users.qa, {
    title: 'EPS 5 V buck converter hot-spot 63.5 °C on bench (limit 60 °C)',
    description: 'During RUN-0001 step 3.4 the 5 V buck converter reached 63.5 °C after 60 s at 1 A. Bench fixture has no conductive thermal path. Deviation dispositioned use-as-is for the run; tracking here until verified with the flight thermal interface.',
    severity: 'minor',
    runId: r1,
    stepKey: 'eps-load',
    stepNumber: '3.4',
  });
  await U.updateAnomaly(db, users.qa, ar1.id, { status: 'investigating', comment: 'Requested thermal pad + aluminium heat-spreader for the bench fixture.' });
  await U.updateAnomaly(db, users.tc, ar1.id, {
    rootCause: 'Bench fixture provides no conduction path from the converter to a heat sink; the flight chassis does.',
    correctiveAction: 'Add thermal pad and heat-spreader to the bench fixture; repeat the load test.',
    disposition: 'retest',
  });
  await U.updateAnomaly(db, users.qa, ar1.id, { status: 'dispositioned' });
  const ar2 = await U.createAnomaly(db, users.op, {
    title: 'Antenna element 3 burn-wire resistance reads 12.4 Ω (expected 9–11 Ω)',
    description: 'Found during receiving inspection of ANT-EM-0004. Possible poor crimp on the burn-wire lead. Unit placed on hold until inspected.',
    severity: 'major',
    unitId: ant,
  });
  void ar2;

  // ---- RUN 3: live-telemetry functional test on the integrated spacecraft, in progress
  const run3 = await R.startRun(db, users.tc, {
    versionId: com.versionId,
    unitId: sat,
    title: 'Flatsat comms functional — EM',
    equipment: [
      { name: 'Ground-station SDR (USRP B205mini)', id: 'GS-SDR-01', calDue: '' },
      { name: 'Inline RF power meter', id: 'LAB-PM-01', calDue: inDays(190) },
      { name: '30 dB attenuator, 50 W', id: 'LAB-ATT-30', calDue: '' },
    ],
  });
  const r3 = run3.id;
  await val(r3, op, 'com-config', 'atten', 'true');
  await val(r3, op, 'com-config', 'bridge', 'true');
  await sign(r3, op, 'com-config', 'op');

  // ---- RUN 4: the same board after vibration. Every value is in limits, but idle current moved
  // 15 % since the baseline run, so the step cannot be signed until someone looks into it.
  {
    const imported = importMarkdown(EPS_SHORT_MARKDOWN);
    if (!imported.content || imported.warnings.length) throw new Error('EPS short test failed to import: ' + [...imported.errors, ...imported.warnings].join('; '));
    const short = await release('EX-EPS-005', imported.title!, 'Example short test repeated after vibration and thermal vacuum, with each value compared to the baseline run. Invented values — not flight data.', imported.content);
    const run4 = await R.startRun(db, users.tc, {
      versionId: short.versionId,
      unitId: epsU,
      title: 'EPS engineering model — after vibration',
      phase: 'post_vibe',
      equipment: [
        { name: 'Bench power supply (Keysight E36313A)', id: 'LAB-PSU-02', calDue: inDays(130) },
        { name: 'Digital multimeter (Fluke 87V)', id: 'LAB-DMM-05', calDue: inDays(82) },
      ],
    });
    const first = imported.content.sections[0].steps[0];
    for (const [i, v] of ['99', '3.301', '5.016'].entries()) await val(run4.id, op, first.key, first.inputs[i].key, v);
  }

  // ---- a TVAC checkout imported from plain text, waiting for review
  {
    const imported = importMarkdown(TVAC_MARKDOWN);
    if (!imported.content) throw new Error('TVAC example failed to import: ' + imported.errors.join('; '));
    const { draftVersionId } = await P.createProcedure(db, users.author, {
      number: 'EX-TVAC-004',
      title: imported.title ?? 'Thermal Vacuum Functional Checkout (example)',
      description: 'Example thermal-vacuum checkout, imported from a plain-text outline. Measurements bind to chamber and spacecraft telemetry. Invented values — not flight data.',
    });
    await P.saveContent(db, users.author, draftVersionId, imported.content);
    await P.submitForReview(db, users.author, draftVersionId, 'First issue for the EM thermal-vacuum campaign.');
  }

  // ---- next revision of the EPS test in work: the RUN-0001 redline is carried into it
  progress('Starting the next procedure revision…');
  await P.createDraft(db, users.author, eps.procedureId);

  if (!opts.quiet) {
    console.log(`\nDemo data created. Every demo account uses the password: ${DEMO_PASSWORD}\n`);
    for (const u of DEMO_USERS) console.log(`  ${u.email.padEnd(24)} ${u.name.padEnd(18)} ${u.roles.join(', ')}`);
    console.log('');
  }
  return users;
}
