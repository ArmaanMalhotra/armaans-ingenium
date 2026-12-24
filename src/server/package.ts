// The unit data package: one ZIP with everything a launch integrator, customer or
// review board asks for about one unit and the parts installed in it.
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { describeLimits, fmt, fmtPct } from '../shared/limits.ts';
import { PHASE_LABELS, projectRun, type Phase } from '../shared/run.ts';
import { DISPOSITION_LABELS, resultLabel } from '../shared/run.ts';
import type { User } from './auth.ts';
import { getLog } from './hardware-log.ts';
import { torqueOk } from '../shared/hardware-log.ts';
import { unitTrends } from './baseline.ts';
import { config } from './config.ts';
import { sha256 } from './crypto.ts';
import { csvLines, runCsv } from './csv.ts';
import type { Db } from './db.ts';
import { audit, verifyRun, type VerifyResult } from './integrity.ts';
import { buildRunPdf, COLORS, tableLayout, td, th, utc } from './pdf.ts';
import { platform } from './platform.ts';
import { unitTree, verificationMatrix, type Matrix } from './requirements.ts';
import { getRun } from './runs.ts';
import { getAnomaly, listAnomalies, unitDocuments } from './units.ts';
import { toStream, zipChunks, type ZipFile } from './zip.ts';

const runCode = (n: number) => `RUN-${String(n).padStart(4, '0')}`;
const safe = (s: string) => {
  const t = s.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '_') || '_';
  const ext = /\.\w{1,8}$/.exec(t)?.[0] ?? '';
  return t.length <= 80 ? t : t.slice(0, 80 - ext.length) + ext;
};
/** {"from":"in_work","to":"ready"} as words, for people who read the CSV. */
const readable = (d: any): string =>
  (d && 'from' in d && 'to' in d ? [`${String(d.from || '(empty)').replace(/_/g, ' ')} -> ${String(d.to || '(empty)').replace(/_/g, ' ')}`] : []).concat(Object.entries(d ?? {})
    .filter(([k, v]) => k !== 'from' && k !== 'to' && v !== null && v !== '' && !/id$/i.test(k))
    .map(([k, v]: [string, any]) => `${k.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/_/g, ' ')}: ${v && typeof v === 'object' ? ('to' in v ? `${v.from || '(empty)'} -> ${v.to || '(empty)'}` : readable(v)) : String(v).replace(/^([a-z]+)_([a-z_]+)$/, (m) => m.replace(/_/g, ' '))}`))
    .join('; ');
export const STATUS_TEXT: Record<string, string> = {
  verified: 'Verified',
  deviation: 'Verified with deviation',
  partial: 'Partly verified',
  failed: 'Failed or open anomaly',
  running: 'Test running',
  open: 'Not verified',
  waived: 'Waived',
  not_applicable: 'Not applicable',
};

export function matrixCsv(m: Matrix): string {
  return csvLines([
    ['requirement', 'title', 'text', 'source', 'methods', 'status', 'evidence', 'closed_without_test', 'closed_by', 'closed_at_utc', 'why_only_partly_verified', 'tests_without_a_passing_result'],
    ...m.rows.map((r) => [
      r.identifier,
      r.title,
      r.text,
      r.source,
      r.methods.join(' + '),
      STATUS_TEXT[r.status],
      r.evidence.filter((e) => !e.superseded && e.state !== 'not_done').map((e) => `${runCode(e.runNo)} step ${e.stepNumber} (${e.unitSerial || 'no serial'}): ${e.state}`).join('; '),
      r.closure ? `${STATUS_TEXT[r.closure.closure]}: ${r.closure.note}` : '',
      r.closure?.by ?? '',
      r.closure ? utc(r.closure.at) : '',
      r.gaps.join(' '),
      r.planned.filter((p) => !p.done).map((p) => `${p.procedureNumber} step ${p.stepNumber}`).join('; '),
    ]),
  ]);
}

export async function buildUnitPackage(db: Db, unitId: string, user: User) {
  const tree = await unitTree(db, unitId);
  const matrix = await verificationMatrix(db, unitId); // also refuses an unknown unit
  const ids = tree.map((u) => u.id);
  const top = tree[0];
  // A run can be started with a typed serial number before the unit is registered. It is not linked, but it is still evidence about this unit.
  const mine = '(unit_id = ANY($1) OR (unit_id IS NULL AND lower(trim(unit_serial)) = ANY($2)))';
  const whose = [ids, tree.map((u) => u.serial.trim().toLowerCase())];
  const list = await db.query(`SELECT id, run_no, unit_id FROM runs WHERE ${mine} AND NOT dry_run ORDER BY run_no`, whose);
  const loose = list.filter((r) => !r.unit_id).map((r) => runCode(r.run_no)).join(', ');
  const [{ n: dryRuns }] = await db.query(`SELECT count(*)::int AS n FROM runs WHERE ${mine} AND dry_run`, whose);
  const checks = new Map<string, VerifyResult>();
  const facts: RunFact[] = [];
  for (const r of list) {
    checks.set(r.id, await verifyRun(db, r.id));
    const d = await getRun(db, r.id);
    const s = projectRun(d.content, d.events);
    facts.push({ data: d.run, counts: s.counts, deviations: s.deviations.length, redlines: s.redlines.filter((x) => x.status === 'approved').length, equipment: s.equipment, phase: s.started?.phase, ok: checks.get(r.id)!.ok, devs: s.steps.flatMap((st) => st.attempt.deviations.map((x) => { const f = st.step.inputs.find((i) => i.key === x.inputKey); return { run: d.run.runNo, step: st.number, field: f?.label ?? x.inputKey, value: `${x.value}${f?.unit ? ' ' + f.unit : ''}`, limits: f ? describeLimits(f) : '', disposition: DISPOSITION_LABELS[x.disposition] ?? x.disposition, why: x.justification, by: x.name }; })) });
  }
  // Also what was found in these units' runs but written against something else, such as the test rack.
  const found = (await Promise.all([...ids.map((id) => listAnomalies(db, { unitId: id })), ...list.map((r) => listAnomalies(db, { runId: r.id }))])).flat();
  const anomalies = [...new Map(found.map((a) => [a.id, a])).values()].sort((a, b) => a.number - b.number);
  const trends: ({ unit: (typeof tree)[number] } & Awaited<ReturnType<typeof unitTrends>>)[] = [];
  for (const u of tree) trends.push({ unit: u, ...(await unitTrends(db, u.id)) });
  const logs: ({ unit: (typeof tree)[number] } & Awaited<ReturnType<typeof getLog>>)[] = [];
  for (const u of tree) logs.push({ unit: u, ...(await getLog(db, u.id)) });
  const history = await db.query('SELECT e.id, e.unit_id, e.at, u.serial, e.type, e.actor_name, e.details FROM unit_events e JOIN units u ON u.id = e.unit_id WHERE e.unit_id = ANY($1) ORDER BY e.at, e.id', [ids]);
  const documents = unitDocuments(history).map((d) => ({ ...d, serial: tree.find((u) => u.id === d.unitId)!.serial as string, path: `09_documents/${safe(tree.find((u) => u.id === d.unitId)!.serial)}/${d.attachmentId.slice(0, 8)}_${safe(d.filename)}` }));
  const generatedAt = new Date();
  const enc = new TextEncoder();
  const root = `${safe(top.serial)}_data-package_${generatedAt.toISOString().slice(0, 10)}`;

  async function* contents(): AsyncGenerator<ZipFile> {
    const open = facts.filter((f) => f.data.status !== 'completed' && f.data.status !== 'aborted').length;
    yield text(
      'README.txt',
      [
        `Data package for ${top.serial} ${top.name}`,
        `Made ${utc(generatedAt)} by ${user.name} with ${config.appName}`,
        '',
        '01_summary.pdf                 start here: status, tests, comparison, anomalies, parts, equipment',
        '02_verification_matrix.csv     each requirement and the evidence for it',
        '03_measurements.csv            every named measurement in every run, with the change from the baseline',
        '04_runs/                       for each run: signed as-run report, values, event log, photos and files',
        '05_anomalies.csv, .json        every anomaly, including closed ones; photos and files in 05_anomaly_files/',
        '06_configuration.csv           installed parts; 06_history.csv has every change',
        '07_equipment.csv               instruments used and their calibration at the time',
        '08_hardware_log.csv            connector mates, torque and operating hours',
        '09_documents/                  certificates, lab reports and other files people added to these units',
        'MANIFEST.sha256                fingerprint of every file. To check them: shasum -a 256 -c MANIFEST.sha256',
        '',
        `Runs for record: ${facts.length}${open ? ` (${open} not finished: those reports are not final)` : ''}. Dry runs left out: ${dryRuns}.`,
        ...(loose ? [`NOTE: ${loose} started with a typed serial number, before the unit was registered. The reports are in 04_runs/, but their results are not counted in 02 and 03.`] : []),
        ...(facts.some((f) => !f.ok) ? ['WARNING: at least one run record failed its integrity check. See 01_summary.pdf.'] : []),
      ].join('\r\n') + '\r\n',
    );
    yield { name: '01_summary.pdf', data: await platform().renderPdf(summaryPdf({ top, tree, matrix, facts, anomalies, trends, logs, documents, dryRuns, loose, user, generatedAt })) };
    yield text('02_verification_matrix.csv', matrixCsv(matrix));
    const m: unknown[][] = [['unit_serial', 'measurement_name', 'label', 'run', 'phase', 'step', 'value', 'unit', 'result', 'change_from_baseline_pct', 'recorded_at_utc', 'step_marked_failed']];
    for (const t of trends) for (const row of t.metrics) for (const r of t.runs) {
      const p = row.points[r.runId];
      if (p) m.push([t.unit.serial, row.metric, p.label, runCode(r.runNo), r.phase ? PHASE_LABELS[r.phase] : '', p.stepNumber, p.value, row.unit, p.state, p.shiftPct ?? '', p.at, p.stepFailed ? 'yes' : '']);
    }
    yield text('03_measurements.csv', csvLines(m));
    for (const r of list) {
      const d = await getRun(db, r.id);
      const dir = `04_runs/${runCode(r.run_no)}_${safe(d.run.procedureNumber)}_${safe(d.run.unitSerial)}/`;
      yield { name: `${dir}as-run-report.pdf`, data: await buildRunPdf(db, d, checks.get(r.id)!, user) };
      yield text(`${dir}values.csv`, runCsv(d));
      yield text(`${dir}record.json`, JSON.stringify({ run: d.run, procedure: d.content, approvals: d.versionApprovals, events: d.events }, null, 2));
      const seen = new Set<string>();
      for (const e of d.events) {
        const p = e.payload as any;
        if (e.type !== 'attachment_added' || seen.has(p.attachmentId)) continue;
        seen.add(p.attachmentId);
        const bytes = await platform().blobs.get(p.attachmentId);
        // never leave a hole in the package without saying so
        if (bytes) yield { name: `${dir}files/${p.attachmentId.slice(0, 8)}_${safe(p.filename)}`, data: bytes };
        else yield text(`${dir}files/MISSING_${p.attachmentId.slice(0, 8)}_${safe(p.filename)}.txt`, `This file is missing from storage. Its SHA-256 in the record is ${p.attachmentId}.\r\n`);
      }
    }
    yield text('05_anomalies.csv', csvLines([
      ['number', 'title', 'severity', 'status', 'unit_serial', 'run', 'step', 'description', 'root_cause', 'corrective_action', 'disposition', 'retest_run', 'retest_result', 'opened_by', 'opened_at_utc', 'closed_by', 'closed_at_utc'],
      ...anomalies.map((a) => [a.code, a.title, a.severity, a.status, a.unitSerial ?? '', a.runNo ? runCode(a.runNo) : '', a.stepNumber ?? '', a.description, a.rootCause, a.correctiveAction, a.disposition ?? '', a.retestRunNo ? runCode(a.retestRunNo) : '', a.retestRunResult ? `${a.retestRunResult}${a.retestRunDryRun ? ' (dry run)' : ''}` : '', a.openedBy, utc(a.openedAt), a.closedBy ?? '', a.closedAt ? utc(a.closedAt) : '']),
    ]));
    const full = await Promise.all(anomalies.map((a) => getAnomaly(db, a.id)));
    yield text('05_anomalies.json', JSON.stringify(full, null, 2));
    const sent = new Set<string>();
    for (const a of full)
      for (const e of a.events.filter((x: any) => x.type === 'attachment')) {
        const name = `05_anomaly_files/${a.anomaly.code}_${e.details.attachmentId.slice(0, 8)}_${safe(e.details.filename)}`;
        if (!sent.has(name)) yield await stored(name, e.details.attachmentId);
        sent.add(name);
      }
    yield text('06_configuration.csv', csvLines([['level', 'serial', 'part_number', 'name', 'status', 'installed_in'], ...tree.map((u) => [u.depth, u.serial, u.part_number, u.name, u.status, tree.find((p) => p.id === u.parent_id)?.serial ?? ''])]));
    yield text('06_history.csv', csvLines([['at_utc', 'serial', 'change', 'by', 'details'], ...history.map((h) => [utc(h.at), h.serial, h.type.replace(/_/g, ' '), h.actor_name, readable(h.details)])]));
    yield text('07_equipment.csv', csvLines([
      ['run', 'asset_id', 'name', 'calibration_due_at_the_time', 'accepted_out_of_calibration_by', 'reason'],
      ...facts.flatMap((f) => f.equipment.map((e) => [runCode(f.data.runNo), e.id, e.name, e.calDue, e.calOverrideBy ?? '', e.calOverride ?? ''])),
    ]));
    yield text('08_hardware_log.csv', csvLines([
      ['unit_serial', 'at_utc', 'entry', 'item', 'value', 'unit', 'target_min', 'target_max', 'in_range', 'rework', 'tool', 'tool_calibration_due', 'note', 'run', 'by', 'checked_by', 'struck_out', 'photos'],
      ...logs.flatMap((l) => [...l.lines].reverse().map((e) => [l.unit.serial, utc(e.at), e.kind, e.item, e.value ?? '', e.valueUnit, e.min ?? '', e.max ?? '', e.kind === 'torque' ? ({ true: 'yes', false: 'NO', null: '' } as any)[String(torqueOk(e))] : '', e.rework ? 'yes' : '', e.equipment?.id ?? '', e.equipment?.calDue ?? '', e.note, e.runNo ? runCode(e.runNo) : '', e.actorName, e.checkedBy ?? '', e.voided ? `${e.voided.by}: ${e.voided.reason}` : '', e.files.map((f) => `08_hardware_log_files/${f.attachmentId.slice(0, 8)}_${safe(f.filename)}`).join(' ')])),
    ]));
    for (const f of logs.flatMap((l) => l.lines.flatMap((e) => e.files))) {
      const name = `08_hardware_log_files/${f.attachmentId.slice(0, 8)}_${safe(f.filename)}`;
      if (!sent.has(name)) yield await stored(name, f.attachmentId);
      sent.add(name);
    }
    for (const d of documents) {
      if (!sent.has(d.path)) yield await stored(d.path, d.attachmentId);
      sent.add(d.path);
    }
  }
  /** Bytes from storage, or a note in their place: a package never has a silent hole. */
  async function stored(name: string, id: string): Promise<ZipFile> {
    const data = await platform().blobs.get(id);
    return data ? { name, data } : text(`${name}.MISSING.txt`, `This file is missing from storage. Its SHA-256 in the record is ${id}.\r\n`);
  }
  function text(name: string, body: string): ZipFile {
    return { name, data: enc.encode(name.endsWith('.csv') ? '\uFEFF' + body : body) }; // the mark makes Excel read µ and ° correctly
  }
  async function* withManifest(): AsyncGenerator<ZipFile> {
    const lines: string[] = [];
    for await (const f of contents()) {
      lines.push(`${sha256(f.data)}  ${f.name}`);
      yield { name: `${root}/${f.name}`, data: f.data };
    }
    const manifest = enc.encode(lines.join('\n') + '\n');
    await audit(db, user, 'unit.package_exported', 'unit', unitId, { serial: top.serial, files: lines.length, manifestSha256: sha256(manifest) });
    yield { name: `${root}/MANIFEST.sha256`, data: manifest };
  }
  return { filename: `${root}.zip`, stream: toStream(zipChunks(withManifest(), generatedAt)) };
}

interface RunFact {
  data: Awaited<ReturnType<typeof getRun>>['run'];
  counts: ReturnType<typeof projectRun>['counts'];
  deviations: number;
  redlines: number;
  equipment: { name: string; id: string; calDue: string; calOverride?: string; calOverrideBy?: string }[];
  phase?: Phase;
  ok: boolean;
  devs: { run: number; step: string; field: string; value: string; limits: string; disposition: string; why: string; by: string }[];
}

function summaryPdf(x: { top: any; tree: any[]; matrix: Matrix; facts: RunFact[]; anomalies: any[]; trends: any[]; logs: any[]; documents: { serial: string; filename: string; note: string; by: string; at: any; path: string }[]; dryRuns: number; loose: string; user: User; generatedAt: Date }): TDocumentDefinitions {
  const { top, tree, matrix, facts, anomalies } = x;
  const doc: Content[] = [];
  const table = (widths: (string | number)[], body: TableCell[][]): Content => ({ table: { headerRows: 1, keepWithHeaderRows: 1, widths, body, dontBreakRows: true }, layout: tableLayout });
  const none = (t: string): Content => ({ text: t, fontSize: 8.5, color: COLORS.muted });
  const h = (t: string) => doc.push({ text: t, style: 'h2' });
  const openAr = anomalies.filter((a) => a.status !== 'closed');
  const tone = (s: string) => (s === 'verified' || s === 'pass' ? COLORS.pass : s === 'failed' || s === 'fail' ? COLORS.fail : s === 'waived' || s === 'not_applicable' ? COLORS.muted : COLORS.warn);

  doc.push({ text: 'UNIT DATA PACKAGE', fontSize: 9, bold: true, color: COLORS.muted }, { text: `${top.serial}  ${top.name}`, fontSize: 16, bold: true, margin: [0, 2, 0, 6] });
  const c = matrix.counts;
  const total = matrix.rows.length;
  const settled = c.verified + c.deviation + c.waived + c.not_applicable;
  doc.push({
    table: {
      widths: [130, '*'],
      body: [
        [th('Part number'), td(top.part_number || '—')],
        [th('Status'), td(top.status.replace('_', ' '))],
        [th('Requirements closed'), td(total ? `${settled} of ${total} (${c.verified} verified, ${c.deviation} with deviation, ${c.waived} waived, ${c.not_applicable} not applicable)` : 'No requirement list was loaded')],
        [th('Requirements still open'), td(total ? `${total - settled} (${c.failed} failed or with an open anomaly, ${c.partial} partly verified, ${c.running} running, ${c.open} not verified)` : '—', total - settled ? { color: COLORS.warn, bold: true } : {})],
        [th('Runs for record'), td(`${facts.length} (${facts.filter((f) => f.data.result === 'pass').length} passed). Dry runs left out: ${x.dryRuns}.${x.loose ? ` ${x.loose} started with a typed serial number, before the unit was registered: reported here, but not counted as evidence or in the comparison.` : ''}`)],
        [th('Anomalies'), td(`${anomalies.length}, of which ${openAr.length} open`, openAr.length ? { color: COLORS.fail, bold: true } : {})],
        [th('Record integrity'), td(facts.every((f) => f.ok) ? 'Every run record and its files passed the integrity check' : `FAILED for ${facts.filter((f) => !f.ok).map((f) => runCode(f.data.runNo)).join(', ')}`, { bold: true, color: facts.every((f) => f.ok) ? COLORS.pass : COLORS.fail })],
        [th('Generated'), td(`${utc(x.generatedAt)} by ${x.user.name} — ${config.appName}`)],
      ],
    },
    layout: tableLayout,
  });

  h('1. Verification matrix');
  doc.push(
    total
      ? table(
          [62, '*', 60, 80, 130],
          [
            [th('Requirement'), th('Text'), th('Method'), th('Status'), th('Evidence')],
            ...matrix.rows.map((r) => [
              td({ stack: [{ text: r.identifier, bold: true, fontSize: 8 }, { text: r.source, fontSize: 6.5, color: COLORS.muted }] } as any),
              td({ stack: [{ text: r.title, fontSize: 8 }, ...(r.text && r.text !== r.title ? [{ text: r.text, fontSize: 7, color: COLORS.muted }] : [])] } as any),
              td(r.methods.join(', ') || '—'),
              td(STATUS_TEXT[r.status], { bold: true, color: tone(r.status) }),
              td([...r.evidence.filter((e) => !e.superseded && e.state !== 'not_done').map((e) => `${runCode(e.runNo)} step ${e.stepNumber}: ${e.state}`), ...(r.closure ? [`${r.closure.note} (${r.closure.by}, ${utc(r.closure.at)})`] : []), ...(r.status === 'partial' ? r.gaps : r.planned.filter((p) => !p.done).map((p) => `No passing result yet: ${p.procedureNumber} step ${p.stepNumber}`))].join('\n') || '—'),
            ]),
          ],
        )
      : none('No requirement list was loaded.'),
  );

  if (matrix.looseAnomalies.length)
    doc.push({ text: `Open anomalies that are not tied to a step, so no requirement above shows them: ${matrix.looseAnomalies.map((a) => `${a.code} ${a.title}`).join('; ')}.`, fontSize: 8, bold: true, color: COLORS.warn, margin: [0, 4, 0, 0] });

  h('2. Tests');
  doc.push(
    facts.length
      ? table(
          [44, '*', 62, 54, 58, 88],
          [
            [th('Run'), th('Procedure'), th('Unit'), th('Phase'), th('Result'), th('Started / notes')],
            ...facts.map((f) => [
              td(runCode(f.data.runNo), { bold: true }),
              td(`${f.data.procedureNumber} v${f.data.versionNo}\n${f.data.title}`),
              td(f.data.unitSerial || '—'),
              td(f.phase ? PHASE_LABELS[f.phase] : '—'),
              td(resultLabel(f.data.result ?? f.data.status, f.deviations), { bold: true, color: f.data.result === 'pass' && f.deviations ? COLORS.warn : tone(f.data.result ?? '') }),
              td([utc(f.data.startedAt), f.deviations && f.data.result !== 'pass' ? `${f.deviations} deviation(s)` : '', f.redlines ? `${f.redlines} approved change(s)` : '', f.counts.skipped ? `${f.counts.skipped} step(s) skipped` : '', f.ok ? '' : 'INTEGRITY CHECK FAILED'].filter(Boolean).join('\n')),
            ]),
          ],
        )
      : none('No runs for record.'),
  );

  h('3. Measurements before and after');
  let any = false;
  for (const t of x.trends) {
    if (!t.metrics.length) continue;
    any = true;
    const ref = [...t.runs].reverse().find((r: any) => r.phase === 'baseline' && r.result === 'pass') ?? t.runs[0];
    // A page fits the reference and five more; the CSV has all of them.
    const shown = [ref, ...t.runs.filter((r: any) => r !== ref).slice(-5)].sort((a: any, b: any) => a.runNo - b.runNo);
    doc.push({ text: `${t.unit.serial} — change is against ${runCode(ref.runNo)}${ref.phase === 'baseline' ? ' (baseline)' : ' (first run)'}${t.runs.length > shown.length ? `. ${t.runs.length - shown.length} more run(s) are in 03_measurements.csv` : ''}`, fontSize: 8, margin: [0, 4, 0, 2] });
    doc.push(
      table(
        ['*', ...shown.map(() => 64)],
        [
          [th('Measurement'), ...shown.map((r: any) => th(`${runCode(r.runNo)}\n${r.phase ? PHASE_LABELS[r.phase as Phase] : r.status === 'completed' ? '' : r.status.replace('_', ' ')}`))],
          ...t.metrics.map((m: any) => [
            td(`${m.label}\n${m.metric}`),
            ...shown.map((r: any) => {
              const p = m.points[r.runId];
              const b = m.points[ref.runId];
              if (!p) return td('—', { color: COLORS.muted });
              const pct = b && b.value !== 0 && r !== ref ? `\n${fmtPct(((p.value - b.value) / Math.abs(b.value)) * 100)}` : '';
              return td(`${fmt(p.value)} ${m.unit}${pct}${p.state === 'fail' ? '\nout of limits' : ''}`, p.state === 'fail' ? { color: COLORS.fail, bold: true } : {});
            }),
          ]),
        ],
      ),
    );
  }
  if (!any) doc.push(none('No named measurements were recorded, so runs cannot be compared.'));

  h('4. Deviations');
  const devs = facts.flatMap((f) => f.devs);
  doc.push(devs.length ? table([44, '*', 55, 75, 70, 100, 55], [[th('Run / step'), th('Measurement'), th('Value'), th('Limits'), th('Decision'), th('Reason'), th('By')], ...devs.map((d) => [td(`${runCode(d.run)}\n${d.step}`), td(d.field), td(d.value), td(d.limits), td(d.disposition), td(d.why), td(d.by)])]) : none('None.'));

  h('5. Anomalies');
  doc.push(
    anomalies.length
      ? table(
          [42, '*', 50, 60, 130],
          [
            [th('Number'), th('Title'), th('Severity'), th('Status'), th('Decision, cause and action')],
            ...anomalies.map((a) => [td(a.code, { bold: true }), td(`${a.title}${a.runNo ? `\n${runCode(a.runNo)}${a.stepNumber ? ` step ${a.stepNumber}` : ''}` : ''}`), td(a.severity), td(a.status, { bold: true, color: a.status === 'closed' ? COLORS.pass : COLORS.fail }), td([a.disposition?.replace(/_/g, ' '), a.rootCause && `Cause: ${a.rootCause}`, a.correctiveAction && `Action: ${a.correctiveAction}`, a.closedBy && `Closed by ${a.closedBy}, ${utc(a.closedAt)}`, a.retestRunNo ? `Retest ${runCode(a.retestRunNo)}: ${a.retestRunResult ?? a.retestRunStatus}` : ''].filter(Boolean).join('\n') || '—')]),
          ],
        )
      : none('None recorded.'),
  );

  h('6. Configuration when this package was made');
  doc.push(table(['*', 110, 130, 70], [[th('Serial'), th('Part number'), th('Name'), th('Status')], ...tree.map((u) => [td({ text: u.serial, fontSize: 8, margin: [u.depth * 10, 0, 0, 0] } as any), td(u.part_number || '—'), td(u.name), td(u.status.replace('_', ' '))])]));

  h('7. Connectors, fasteners and operating hours');
  const con = x.logs.flatMap((l) => l.connectors.map((c: any) => ({ ...c, serial: l.unit.serial })));
  const fas = x.logs.flatMap((l) => l.fasteners.map((f: any) => ({ ...f, serial: l.unit.serial })));
  const hrs = x.logs.filter((l) => l.hours > 0);
  if (!con.length && !fas.length && !hrs.length) doc.push(none('Nothing was logged.'));
  if (hrs.length) doc.push({ text: `Operating hours: ${hrs.map((l) => `${l.unit.serial} ${l.hours} h`).join(', ')}`, fontSize: 8.5, margin: [0, 0, 0, 4] });
  if (con.length) doc.push(table(['*', 110, 90, 70, 110], [[th('Unit'), th('Connector'), th('Mates'), th('Now'), th('Last change checked')], ...con.map((c: any) => [td(c.serial), td(c.item), td(`${c.mates}${c.limit !== null ? ` of ${c.limit}` : ''}`, c.limit !== null && c.mates > c.limit ? { color: COLORS.fail, bold: true } : {}), td(c.mated ? 'Mated' : 'Demated'), td(c.unchecked ? 'No second person' : 'Yes', c.unchecked ? { color: COLORS.warn } : {})])]));
  if (fas.length) doc.push({ text: '', margin: [0, 3, 0, 0] }, table(['*', 130, 90, 70, 60], [[th('Unit'), th('Fastener'), th('Last torque'), th('In range'), th('Rework')], ...fas.map((f: any) => [td(f.serial), td(f.item), td(`${f.value} ${f.valueUnit}`), td(f.ok === null ? 'no target' : f.ok ? 'Yes' : 'NO', f.ok === false ? { color: COLORS.fail, bold: true } : {}), td(f.rework ? 'Yes' : 'No')])]));

  h('8. Test equipment used');
  const eq = new Map<string, { id: string; name: string; due: string; runs: number[]; note: string }>();
  for (const f of facts)
    for (const e of f.equipment) {
      const k = `${e.id}|${e.name}|${e.calDue}|${e.calOverride ?? ''}`;
      const cur = eq.get(k) ?? { id: e.id, name: e.name, due: e.calDue, runs: [], note: e.calOverride ? `Accepted by ${e.calOverrideBy}: ${e.calOverride}` : '' };
      cur.runs.push(f.data.runNo);
      eq.set(k, cur);
    }
  doc.push(eq.size ? table([80, '*', 90, 130], [[th('Asset ID'), th('Name'), th('Calibration due'), th('Runs')], ...[...eq.values()].map((e) => [td(e.id || '—'), td(e.name), td(`${e.due || '—'}${e.note ? '\n' + e.note : ''}`, e.note ? { color: COLORS.warn } : {}), td(e.runs.map(runCode).join(', '))])]) : none('None recorded.'));

  h('9. Documents');
  doc.push(x.documents.length ? table([90, '*', 130, 110], [[th('Unit'), th('Document'), th('Note'), th('Added by')], ...x.documents.map((d) => [td(d.serial), td(`${d.filename}\n${d.path}`), td(d.note || '—'), td(`${d.by}\n${utc(d.at)}`)])]) : none('None were added.'));

  h('10. Release');
  doc.push({
    unbreakable: true,
    stack: [
      { text: 'Signing here says that you have reviewed this package. The signatures for each step are in the run reports.', fontSize: 8, color: COLORS.muted, margin: [0, 0, 0, 4] },
      table(['*', 150, 150, 80], [[th('Role'), th('Printed name'), th('Signature'), th('Date')], ...['Prepared by', 'Test or integration lead', 'Quality', 'Customer or launch provider'].map((r) => [td(r, { margin: [0, 7, 0, 7] }), td(''), td(''), td('')])]),
    ],
  } as Content);

  return {
    pageSize: 'LETTER',
    pageMargins: [40, 45, 40, 45],
    info: { title: `${top.serial} data package`, author: config.appName },
    footer: (p, n) => ({ columns: [{ text: `${top.serial} data package · ${utc(x.generatedAt)}`, fontSize: 6.5, color: COLORS.muted }, { text: `Page ${p} of ${n}`, alignment: 'right', fontSize: 7, color: COLORS.muted }], margin: [40, 15, 40, 0] }),
    content: doc,
    styles: { h2: { fontSize: 11.5, bold: true, margin: [0, 12, 0, 4] } },
    defaultStyle: { font: 'Roboto', fontSize: 9, lineHeight: 1.15 },
  };
}
