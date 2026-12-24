// As-run PDF report: everything an integrator or auditor needs in one document —
// the approved version and who approved it, every step with values against limits,
// named and time-stamped signatures with their meaning, photos, deviations,
// redlines, the full event log, and the integrity (hash chain) result.
import type { Content, TDocumentDefinitions, TableCell } from 'pdfmake/interfaces';
import { describeLimits, evaluate, fmt, shiftText, type Baseline } from '../shared/limits.ts';
import { formulaToText, TIMES } from '../shared/formula.ts';
import { DISPOSITION_LABELS, PHASE_LABELS, effectiveValue, projectRun, resultLabel, type Attempt, type RunEvent, type StepState } from '../shared/run.ts';
import { ROLE_LABELS } from '../shared/schema.ts';
import type { User } from './auth.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';
import type { VerifyResult } from './integrity.ts';
import { toBase64 } from './crypto.ts';
import { platform } from './platform.ts';
import type { getRun } from './runs.ts';


type RunData = Awaited<ReturnType<typeof getRun>>;

export const COLORS = { pass: '#15803d', fail: '#b91c1c', warn: '#b45309', muted: '#64748b', border: '#cbd5e1', head: '#f1f5f9', red: '#dc2626' };

export function utc(t: string | Date | null | undefined): string {
  if (!t) return '—';
  const d = t instanceof Date ? t : new Date(t);
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
}

/** Very small Markdown → plain text conversion for printing instructions. */
export function plain(md: string): string {
  return md
    .replace(TIMES, '\u0001')
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, ''))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\u0001/g, '*')
    .trim();
}

// Images are loaded up front (storage is async) and looked up synchronously while building.
const imageCache = new Map<string, string>();
/** Can the PDF library draw this picture? It throws, sometimes later and out of reach, on damaged files. */
export async function imageOk(b: Uint8Array, mime: string): Promise<boolean> {
  try {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (mime === 'image/jpeg') {
      if (v.getUint16(0) !== 0xffd8) return false;
      for (let p = 2; p < b.length; ) {
        if (b[p] !== 0xff) return false;
        const m = b[p + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return v.getUint16(p + 5) > 0 && v.getUint16(p + 7) > 0;
        p += 2 + v.getUint16(p + 2);
      }
      return false;
    }
    if (v.getUint32(0) !== 0x89504e47 || v.getUint32(4) !== 0x0d0a1a0a) return false;
    const data: Uint8Array[] = [];
    let need = -1;
    for (let p = 8; ; ) {
      const size = v.getUint32(p);
      const type = String.fromCharCode(...b.subarray(p + 4, p + 8));
      const body = b.subarray(p + 8, p + 8 + size);
      if (body.length !== size) return false;
      if (type === 'IHDR') {
        const w = v.getUint32(p + 8);
        const h = v.getUint32(p + 12);
        const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[b[p + 17]];
        if (!w || !h || !channels || w * h > 100_000_000) return false;
        need = b[p + 20] ? 1 : (Math.ceil((w * channels * b[p + 16]) / 8) + 1) * h; // interlaced rows are counted differently
      } else if (type === 'IDAT') data.push(body);
      else if (type === 'IEND') break;
      p += 12 + size;
    }
    if (need < 0) return false;
    const reader = new Blob(data as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    let got = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return got >= need;
      got += value.length;
    }
  } catch {
    return false;
  }
}
async function preloadImages(ids: { id: string; mime: string }[]) {
  for (const { id, mime } of ids) {
    if (imageCache.has(id) || (mime !== 'image/jpeg' && mime !== 'image/png')) continue;
    const bytes = await platform().blobs.get(id);
    // A damaged picture would stop the whole report, so list it as a file instead.
    if (bytes && (await imageOk(bytes, mime))) imageCache.set(id, `data:${mime};base64,${toBase64(bytes)}`);
  }
}
function imageData(attachmentId: string, mime: string): string | null {
  if (mime !== 'image/jpeg' && mime !== 'image/png') return null;
  return imageCache.get(attachmentId) ?? null;
}

export const th = (t: string): TableCell => ({ text: t, bold: true, fillColor: COLORS.head, fontSize: 8 });
export const td = (t: string | Content, opts: Record<string, unknown> = {}): TableCell => (typeof t === 'string' ? { text: t, fontSize: 8, ...opts } : (t as TableCell));
export const tableLayout = {
  hLineColor: () => COLORS.border,
  vLineColor: () => COLORS.border,
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  paddingTop: () => 3,
  paddingBottom: () => 3,
};

function resultText(state: ReturnType<typeof projectRun>, status: string): { text: string; color: string } {
  if (state.result === 'pass') return { text: resultLabel('pass', state.deviations.length), color: state.deviations.length ? COLORS.warn : COLORS.pass };
  if (state.result === 'fail') return { text: 'FAIL', color: COLORS.fail };
  if (state.result === 'incomplete') return { text: 'INCOMPLETE', color: COLORS.warn };
  if (state.result === 'aborted') return { text: 'ABORTED', color: COLORS.fail };
  return { text: status === 'paused' ? 'PAUSED — NOT FINAL' : 'IN PROGRESS — NOT FINAL', color: COLORS.warn };
}

function evalLabel(st: StepState, key: string): { text: string; color?: string } {
  const e = st.evaluations[key];
  if (!e) return { text: '' };
  switch (e.state) {
    case 'pass':
      return { text: 'PASS', color: COLORS.pass };
    case 'fail': {
      return !st.unresolvedFailures.includes(key) ? { text: 'OUT OF LIMITS — deviation', color: COLORS.warn } : { text: 'OUT OF LIMITS', color: COLORS.fail };
    }
    case 'recorded':
      return { text: 'Recorded' };
    case 'empty':
      return { text: 'Not recorded', color: COLORS.muted };
    case 'invalid':
      return { text: 'Invalid', color: COLORS.fail };
  }
}

function attemptBlock(st: StepState, a: Attempt, isCurrent: boolean, users: Map<string, string>, baselines?: Record<string, Baseline>): Content[] {
  const out: Content[] = [];
  const step = a.step ?? st.step; // earlier attempts keep the text they were worked to
  const dataInputs = step.inputs.filter((i) => i.type !== 'photo');
  if (dataInputs.length) {
    const body: TableCell[][] = [[th('Field'), th('Value'), th('Limits'), th('Result'), th('Recorded by / at (UTC)')]];
    for (const f of dataInputs) {
      const hist = a.values[f.key] ?? [];
      const cur = f.type === 'calc' || f.type === 'timer' ? effectiveValue(step, a, f.key) : hist[hist.length - 1];
      const base = f.metric ? baselines?.[f.metric] : undefined;
      const compared = cur ? shiftText(f, evaluate(f, cur.value, base)) : '';
      const ev = isCurrent ? evalLabel(st, f.key) : cur ? { pass: { text: 'PASS', color: COLORS.pass }, fail: { text: 'OUT OF LIMITS', color: COLORS.fail }, recorded: { text: 'Recorded' }, empty: { text: '' }, invalid: { text: 'Invalid', color: COLORS.fail } }[evaluate(f, cur.value, base).state] as { text: string; color?: string } : { text: '' };
      const valueText = cur ? (f.type === 'checkbox' ? (cur.value === 'true' ? 'Confirmed' : 'Not confirmed') : f.type === 'calc' && !Number.isFinite(Number(cur.value)) ? 'cannot be calculated' : `${f.type === 'calc' ? fmt(Number(cur.value)) : cur.value}${f.unit ? ' ' + f.unit : ''}`) : '—';
      const corrections = f.type === 'timer' ? hist.map((h) => `${h.value === 'start' ? 'started' : 'stopped'} ${utc(h.at)} (${h.name})${h.reason ? `; timed again: ${h.reason}` : ''}`) : hist.slice(0, -1).map((h, i) => `was "${h.value}" (${h.name}, ${utc(h.at)}); corrected: ${hist[i + 1].reason ?? ''}`);
      body.push([
        f.type === 'calc'
          ? td({ stack: [{ text: f.label, fontSize: 8 }, { text: `= ${formulaToText(f.formula ?? '', step.inputs)}`, fontSize: 6.5, color: COLORS.muted }] } as any)
          : td(f.label + (f.required ? '' : ' (optional)')),
        td({ stack: [{ text: valueText, bold: true, fontSize: 8 }, ...(compared ? [{ text: compared, fontSize: 7, color: compared.startsWith('Shift limit not') ? COLORS.warn : COLORS.muted }] : []), ...corrections.map((c) => ({ text: c, fontSize: 7, color: COLORS.muted }))] } as any),
        td(describeLimits(f, false) || '—'),
        td(ev.text, ev.color ? { color: ev.color, bold: true } : {}),
        td(cur ? `${f.type === 'calc' ? 'Calculated' : cur.name}\n${utc(cur.at)}` : '—'),
      ]);
    }
    out.push({ table: { headerRows: 1, widths: [110, 90, 85, 70, '*'], body }, layout: tableLayout, margin: [0, 4, 0, 4] });
  }
  // photos & files
  if (a.attachments.length) {
    const imgs: Content[] = [];
    const files: string[] = [];
    for (const at of a.attachments) {
      const label = `${step.inputs.find((i) => i.key === at.inputKey)?.label ?? 'Attachment'} — ${at.filename} (${at.name}, ${utc(at.at)}) sha256:${at.attachmentId.slice(0, 12)}…`;
      const data = imageData(at.attachmentId, at.mime);
      if (data) imgs.push({ stack: [{ image: data, fit: [235, 180] }, { text: label, fontSize: 6.5, color: COLORS.muted, margin: [0, 2, 0, 6] }], width: 245 } as any);
      else files.push(label);
    }
    for (let i = 0; i < imgs.length; i += 2) out.push({ columns: imgs.slice(i, i + 2), columnGap: 10, margin: [0, 2, 0, 0] });
    for (const f of files) out.push({ text: 'File: ' + f, fontSize: 7.5, margin: [0, 1, 0, 1] });
  }
  // deviations
  for (const d of a.deviations) {
    const f = step.inputs.find((i) => i.key === d.inputKey);
    out.push({
      table: {
        widths: ['*'],
        body: [
          [
            {
              stack: [
                { text: `DEVIATION — ${f?.label ?? d.inputKey}: recorded value ${d.value}${f?.unit ? ' ' + f.unit : ''} (limits ${f ? describeLimits(f) : '?'})`, bold: true, fontSize: 8, color: COLORS.warn },
                { text: `What happened: ${d.description}`, fontSize: 8 },
                { text: `Disposition: ${DISPOSITION_LABELS[d.disposition]} — ${d.justification}`, fontSize: 8 },
                { text: `Dispositioned by ${d.name}, ${utc(d.at)}`, fontSize: 7, color: COLORS.muted },
              ],
            },
          ],
        ],
      },
      layout: { ...tableLayout, hLineColor: () => COLORS.warn, vLineColor: () => COLORS.warn },
      margin: [0, 3, 0, 3],
    });
  }
  // signatures
  const sigBody: TableCell[][] = [[th('Signature meaning'), th('Printed name'), th('Role'), th('Date / time (UTC)'), th('Authentication')]];
  for (const so of step.signoffs) {
    const s = a.signatures[so.key];
    sigBody.push(
      s
        ? [
            td(so.label || s.meaning, { bold: true }),
            td(s.name, { bold: true }),
            td(ROLE_LABELS[s.role]),
            td(utc(s.at)),
            td(s.authMethod === 'password' ? 'Password re-entered' : s.authMethod === 'sign_as' ? 'Own credentials on shared device' : 'Signed-in session'),
          ]
        : [td(so.label || ROLE_LABELS[so.role] + ' sign-off'), td('— not signed —', { color: COLORS.muted }), td(ROLE_LABELS[so.role]), td('—'), td('—')],
    );
  }
  // A signature is read together with what it signs, so the table is never split over two pages.
  out.push({ unbreakable: true, stack: [{ table: { headerRows: 1, dontBreakRows: true, widths: [110, 110, 70, 90, '*'], body: sigBody }, layout: tableLayout, margin: [0, 2, 0, 2] }] } as Content);
  if (a.outcome) {
    out.push({
      text: `Step ${a.outcome.type.toUpperCase()} by ${a.outcome.name} at ${utc(a.outcome.at)} — reason: ${a.outcome.reason}`,
      fontSize: 8,
      bold: true,
      color: a.outcome.type === 'failed' ? COLORS.fail : COLORS.warn,
      margin: [0, 2, 0, 2],
    });
  }
  void users;
  return out;
}

export async function buildRunPdf(db: Db, data: RunData, integrity: VerifyResult, generatedBy: User): Promise<Uint8Array> {
  const { run, content, events } = data;
  const state = projectRun(content, events);
  await preloadImages(events.filter((e) => e.type === 'attachment_added').map((e) => ({ id: (e.payload as any).attachmentId, mime: (e.payload as any).mime ?? 'image/png' })));
  const users = new Map<string, string>();
  const result = resultText(state, run.status);
  const started = state.started;
  const runId = `RUN-${String(run.runNo).padStart(4, '0')}`;
  const generatedAt = new Date().toISOString();

  const doc: Content[] = [];

  // ---- title block
  doc.push(
    { text: 'AS-RUN RECORD', fontSize: 9, color: COLORS.muted, bold: true },
    { text: `${run.procedureNumber}  ${run.procedureTitle}`, fontSize: 16, bold: true, margin: [0, 2, 0, 2] },
    {
      columns: [
        {
          width: '*',
          table: {
            widths: [95, '*'],
            body: [
              [th('Run'), td(`${runId}${run.title !== `${run.procedureNumber} ${run.procedureTitle}` ? ' — ' + run.title : ''}`)],
              [th('Procedure version'), td(`Version ${run.versionNo}${run.dryRun ? ' (DRY RUN — not for record)' : ''}`)],
              [th('Unit / serial under test'), td(`${run.unitSerial || '—'}${run.unitName ? ' — ' + run.unitName : ''}${run.unitPartNumber ? ' (P/N ' + run.unitPartNumber + ')' : ''}`, { bold: true })],
              ...(run.retestOf
                ? [[th('Retest for'), td(`AR-${String(run.retestAnomalyNumber).padStart(4, '0')}: ${run.retestAnomalyTitle ?? ''}`)] as TableCell[]]
                : []),
              ...(started?.phase ? [[th('Test phase'), td(PHASE_LABELS[started.phase])] as TableCell[]] : []),
              ...(started?.baseline ? [[th('Compared with'), td(`RUN-${String(started.baseline.runNo).padStart(4, '0')} (baseline run of this unit)`)] as TableCell[]] : []),
              [th('Started'), td(`${utc(run.startedAt)} by ${run.startedByName}`)],
              [th('Ended'), td(state.ended ? `${utc(state.ended.at)} by ${state.ended.name}` : '—')],
              [th('Procedure content hash'), td(run.contentHash, { fontSize: 6.5 })],
            ],
          },
          layout: tableLayout,
        },
        {
          width: 120,
          stack: [
            { text: 'RESULT', fontSize: 8, color: COLORS.muted, alignment: 'center' },
            { text: result.text, fontSize: result.text.length > 8 ? 11 : 22, bold: true, color: result.color, alignment: 'center', margin: [0, 4, 0, 4] },
            { text: `${state.counts.complete} complete · ${state.counts.skipped} skipped · ${state.counts.failed} failed${state.counts.remaining ? ` · ${state.counts.remaining} open` : ''}`, fontSize: 7.5, alignment: 'center' },
          ],
          margin: [10, 10, 0, 0],
        },
      ],
      margin: [0, 4, 0, 8],
    },
  );

  // ---- approvals of the version
  doc.push({ text: 'Approved procedure', style: 'h2' });
  if (data.versionApprovals.length) {
    doc.push({
      table: {
        headerRows: 1,
        widths: [160, 100, '*'],
        body: [[th('Approved by'), th('Role'), th('Signed (UTC)')], ...data.versionApprovals.map((a) => [td(a.userName, { bold: true }), td(a.role === 'qa' ? 'QA' : 'Approver'), td(utc(a.signedAt))])],
      },
      layout: tableLayout,
    });
    doc.push({ text: 'Approvals are electronic signatures over the procedure content hash shown above.', fontSize: 7, color: COLORS.muted, margin: [0, 2, 0, 0] });
  } else {
    doc.push({ text: run.dryRun ? 'This was a dry run of an unreleased version; it has no approvals.' : 'No approvals found for this content.', fontSize: 8, color: COLORS.warn });
  }

  // ---- equipment
  doc.push({ text: 'Test equipment', style: 'h2' });
  const eq = state.equipment;
  doc.push(
    eq.length
      ? {
          table: { headerRows: 1, widths: ['*', 120, 100], body: [[th('Equipment'), th('ID / asset no.'), th('Calibration due')], ...eq.map((e) => [td(`${e.name}${e.addedBy ? `\nAdded during the run by ${e.addedBy}, ${utc(e.addedAt)}` : ''}`), td(e.id || '—'), e.calOverride ? td(`${e.calDue || 'unknown'}\nAccepted by QA (${e.calOverrideBy}): ${e.calOverride}`, { color: COLORS.warn }) : td(e.calDue || '—')])] },
          layout: tableLayout,
        }
      : { text: 'No test equipment was recorded.', fontSize: 8, color: COLORS.muted },
  );

  // ---- summary
  doc.push({ text: 'Summary of deviations and changes', style: 'h2' });
  const approvedRedlines = state.redlines.filter((r) => r.status === 'approved');
  const clean = state.deviations.length === 0 && approvedRedlines.length === 0 && state.counts.skipped === 0 && state.counts.failed === 0;
  const summaryLines: Content[] = [
    { text: `Deviations (out-of-limit values dispositioned): ${state.deviations.length}`, fontSize: 9 },
    { text: `Redlines / bluelines approved during the run: ${approvedRedlines.length} (rejected: ${state.redlines.filter((r) => r.status === 'rejected').length})`, fontSize: 9 },
    { text: `Steps skipped: ${state.counts.skipped}   Steps failed: ${state.counts.failed}   Steps repeated: ${state.steps.filter((s) => s.previousAttempts.length).length}`, fontSize: 9 },
  ];
  if (clean && (run.status === 'completed')) summaryLines.push({ text: 'No deviations from the approved procedure were recorded.', fontSize: 9, bold: true, color: COLORS.pass, margin: [0, 3, 0, 0] });
  doc.push({ stack: summaryLines });

  // ---- steps
  doc.push({ text: 'Procedure as run', style: 'h2', pageBreak: 'before' });
  let currentSection = '';
  for (const st of state.steps) {
    const section = content.sections.find((s) => s.key === st.sectionKey);
    if (section && section.key !== currentSection) {
      currentSection = section.key;
      doc.push({ text: `${content.sections.indexOf(section) + 1}. ${section.title}`, style: 'h3' });
    }
    const badges: string[] = [];
    if (st.step.holdPoint) badges.push('HOLD POINT');
    if (st.step.hazardous) badges.push('HAZARDOUS');
    if (st.origin === 'redline_added') badges.push('ADDED BY REDLINE');
    if (st.originalStep) badges.push('MODIFIED BY REDLINE');
    if (st.deleted) badges.push('DELETED BY REDLINE');
    const statusColor = st.status === 'complete' ? COLORS.pass : st.status === 'failed' ? COLORS.fail : st.status === 'skipped' || st.status === 'deleted' ? COLORS.warn : COLORS.muted;
    const block: Content[] = [
      {
        columns: [
          { text: [{ text: `${st.number}  `, bold: true }, { text: st.step.title, bold: true, decoration: st.deleted ? 'lineThrough' : undefined }], fontSize: 10 },
          { text: st.status.replace('_', ' ').toUpperCase(), width: 90, alignment: 'right', fontSize: 8, bold: true, color: statusColor },
        ],
      },
    ];
    if (badges.length) block.push({ text: badges.join('  ·  '), fontSize: 7, bold: true, color: COLORS.red, margin: [0, 1, 0, 1] });
    if (st.step.verifies?.length) block.push({ text: `Verifies ${st.step.verifies.join(', ')}`, fontSize: 7.5, color: COLORS.muted, margin: [0, 1, 0, 1] });
    if (st.step.body) block.push({ text: plain(st.step.body), fontSize: 8.5, margin: [0, 2, 0, 2] });
    for (const co of st.step.callouts) block.push({ text: `${co.level.toUpperCase()}: ${co.text}`, fontSize: 8, bold: co.level !== 'note', color: co.level === 'warning' ? COLORS.fail : co.level === 'caution' ? COLORS.warn : '#1e3a8a', margin: [0, 1, 0, 1] });
    if (st.originalStep) block.push({ text: `Original step title: "${st.originalStep.title}". Changed by redline (see Redlines section).`, fontSize: 7.5, italics: true, color: COLORS.muted });
    const touched = [...st.previousAttempts, st.attempt].some((a) => Object.keys(a.values).length || a.attachments.length || Object.keys(a.signatures).length || a.outcome);
    if (!st.deleted || touched) {
      st.previousAttempts.forEach((a, i) => {
        block.push({ text: `Attempt ${i + 1} (superseded — ${(st.previousAttempts[i + 1] ?? st.attempt).repeatReason?.startsWith('step changed by redline') ? '' : 'step repeated: '}${(st.previousAttempts[i + 1] ?? st.attempt).repeatReason ?? ''})`, fontSize: 8, bold: true, color: COLORS.muted, margin: [0, 3, 0, 0] });
        block.push(...attemptBlock(st, a, false, users, started?.baseline?.values));
      });
      if (st.previousAttempts.length) block.push({ text: `Attempt ${st.previousAttempts.length + 1} (current)`, fontSize: 8, bold: true, margin: [0, 3, 0, 0] });
      block.push(...attemptBlock(st, st.attempt, true, users, started?.baseline?.values));
    }
    for (const cmt of st.comments) block.push({ text: `Comment — ${cmt.name}, ${utc(cmt.at)}: ${cmt.text}`, fontSize: 7.5, color: '#334155', margin: [0, 1, 0, 1] });
    doc.push({ stack: block, margin: [0, 4, 0, 8], unbreakable: false });
    doc.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 0.3, lineColor: COLORS.border }] });
  }

  // ---- redlines
  doc.push({ text: 'Redlines and bluelines', style: 'h2', pageBreak: 'before' });
  if (!state.redlines.length) doc.push({ text: 'None proposed during this run.', fontSize: 8.5 });
  for (const r of state.redlines) {
    const target = state.byKey.get(r.targetStepKey);
    doc.push({
      table: {
        widths: [110, '*'],
        body: [
          [th('Change'), td(`${r.lineType === 'redline' ? 'REDLINE (permanent — carried into next version)' : 'BLUELINE (this run only)'} — ${r.kind.toUpperCase()} ${r.kind === 'add' ? 'after' : ''} step ${target?.number ?? '?'}`, { bold: true })],
          [th('Status'), td(r.status.toUpperCase(), { bold: true, color: r.status === 'approved' ? COLORS.pass : r.status === 'rejected' ? COLORS.fail : COLORS.warn })],
          [th('Reason'), td(r.reason)],
          [th('Proposed by'), td(`${r.proposedBy.name}, ${utc(r.proposedBy.at)}`)],
          [th('Approvals'), td(r.approvals.map((a) => `${a.name} (${a.role === 'qa' ? 'QA' : 'Test Conductor'}) ${utc(a.at)}`).join('\n') || '—')],
          ...(r.rejected ? [[th('Rejected'), td(`${r.rejected.name}, ${utc(r.rejected.at)}: ${r.rejected.reason}`)]] : []),
          ...(r.newStep ? [[th('New step content'), td(`${r.newStep.title}\n${plain(r.newStep.body)}${r.newStep.inputs.length ? '\nFields: ' + r.newStep.inputs.map((i) => `${i.label}${describeLimits(i) ? ' [' + describeLimits(i) + ']' : ''}`).join('; ') : ''}`)]] : []),
        ],
      },
      layout: tableLayout,
      margin: [0, 3, 0, 6],
    });
  }

  // ---- run-level comments & closure
  doc.push({ text: 'Run comments and closure', style: 'h2' });
  for (const cmt of state.comments) doc.push({ text: `${cmt.name}, ${utc(cmt.at)}: ${cmt.text}`, fontSize: 8.5, margin: [0, 1, 0, 1] });
  if (state.pausedReason) doc.push({ text: `Currently paused: ${state.pausedReason}`, fontSize: 8.5, color: COLORS.warn });
  if (state.ended) {
    doc.push({
      text: run.status === 'aborted' ? `Run ABORTED by ${state.ended.name} at ${utc(state.ended.at)} — ${state.ended.reason}` : `Run closed by ${state.ended.name} (Test Conductor) at ${utc(state.ended.at)}${state.ended.comment ? ' — ' + state.ended.comment : ''}`,
      fontSize: 9,
      bold: true,
      margin: [0, 4, 0, 0],
    });
  } else doc.push({ text: 'The run has not been closed. This report is not final.', fontSize: 9, bold: true, color: COLORS.warn });

  // ---- integrity
  doc.push({ text: 'Record integrity', style: 'h2' });
  doc.push({
    table: {
      widths: [140, '*'],
      body: [
        [th('Hash-chain verification'), td(integrity.ok ? `VERIFIED — ${integrity.checked} events, chain intact` : `PROBLEMS FOUND: ${integrity.problems.join(' ')}`, { bold: true, color: integrity.ok ? COLORS.pass : COLORS.fail })],
        [th('Procedure content hash'), td(run.contentHash, { fontSize: 7 })],
        [th('Record fingerprint (chain head)'), td(integrity.headHash, { fontSize: 7, bold: true })],
        [th('Generated'), td(`${utc(generatedAt)} by ${generatedBy.name} — ${config.appName}`)],
      ],
    },
    layout: tableLayout,
  });
  doc.push({
    text:
      'Each event in this record stores a SHA-256 hash of its contents and of the previous event, starting from the hash of the approved procedure text. ' +
      'Any later change to the record breaks the chain. To check a printed copy, compare the record fingerprint above with the value shown for this run in the application (Run → Verify integrity). ' +
      'Signatures are made by individual named user accounts; QA sign-offs, redline approvals and run closure require the signer to re-enter their password.',
    fontSize: 7.5,
    color: COLORS.muted,
    margin: [0, 3, 0, 0],
  });

  // ---- event log appendix
  doc.push({ text: 'Appendix: complete event log', style: 'h2', pageBreak: 'before' });
  const logBody: TableCell[][] = [[th('#'), th('Server time (UTC)'), th('Event'), th('Step'), th('By'), th('Details'), th('Hash')]];
  for (const e of events) logBody.push([td(String(e.seq)), td(utc(e.serverTime)), td(e.type.replace(/_/g, ' ')), td(e.stepKey ? state.byKey.get(e.stepKey)?.number ?? '' : ''), td(e.actorName + (e.auth?.method === 'sign_as' ? ` (on ${e.auth.deviceUserName}'s device)` : '')), td(eventDetails(e, state), { fontSize: 7 }), td(e.hash.slice(0, 10), { fontSize: 6.5 })]);
  doc.push({ table: { headerRows: 1, widths: [14, 66, 58, 24, 62, '*', 40], body: logBody }, layout: tableLayout });

  const watermark = run.dryRun ? 'DRY RUN — NOT FOR RECORD' : run.status === 'completed' || run.status === 'aborted' ? undefined : 'NOT FINAL — RUN IN PROGRESS';
  const def: TDocumentDefinitions = {
    pageSize: 'LETTER',
    pageMargins: [40, 50, 40, 50],
    info: { title: `${runId} ${run.procedureNumber} as-run record`, author: config.appName, subject: `As-run record, chain head ${integrity.headHash}` },
    watermark: watermark ? { text: watermark, opacity: 0.08, bold: true, fontSize: 48 } : undefined,
    header: (page) =>
      page === 1
        ? ''
        : { text: `${runId} · ${run.procedureNumber} v${run.versionNo} · ${run.unitSerial || 'no serial'} · ${result.text}`, fontSize: 7, color: COLORS.muted, margin: [40, 25, 40, 0] },
    footer: (page, pages) => ({
      columns: [
        { text: `${config.appName} · generated ${utc(generatedAt)} · fingerprint ${integrity.headHash.slice(0, 16)}…`, fontSize: 6.5, color: COLORS.muted },
        { text: `Page ${page} of ${pages}`, alignment: 'right', fontSize: 7, color: COLORS.muted },
      ],
      margin: [40, 15, 40, 0],
    }),
    content: doc,
    styles: {
      h2: { fontSize: 11.5, bold: true, margin: [0, 10, 0, 4] },
      h3: { fontSize: 10.5, bold: true, margin: [0, 8, 0, 2], color: '#0f172a' },
    },
    defaultStyle: { font: 'Roboto', fontSize: 9, lineHeight: 1.15 },
  };

  return platform().renderPdf(def);
}

function eventDetails(e: RunEvent, state: ReturnType<typeof projectRun>): string {
  const p = e.payload ?? {};
  const st = e.stepKey ? state.byKey.get(e.stepKey) : undefined;
  const steps = st ? [st.step, ...(st.originalStep ? [st.originalStep] : []), ...st.previousAttempts.flatMap((a) => (a.step ? [a.step] : []))] : [];
  const field = (k: string) => steps.flatMap((s) => s.inputs).find((f) => f.key === k)?.label ?? k;
  const slot = (k: string) => { const s = steps.flatMap((x) => x.signoffs).find((f) => f.key === k); return s ? s.label || ROLE_LABELS[s.role] : k; };
  switch (e.type) {
    case 'run_started':
      return `v${p.versionNo}${p.dryRun ? ' dry run' : ''}, serial ${p.unitSerial || '—'}`;
    case 'value_recorded':
      return `${field(p.inputKey)} = ${p.value}${p.reason ? ` (correction: ${p.reason})` : ''}`;
    case 'attachment_added':
      return `${p.filename} sha256:${String(p.attachmentId).slice(0, 10)}…`;
    case 'step_signed':
      return `${slot(p.slotKey)}${e.auth?.method === 'password' ? ', password re-entered' : ''}`;
    case 'deviation_recorded':
      return `${field(p.inputKey)}: ${DISPOSITION_LABELS[p.disposition as keyof typeof DISPOSITION_LABELS] ?? p.disposition}`;
    case 'equipment_added':
      return p.equipment.map((x: any) => `${x.name} ${x.id}`.trim()).join(', ');
    case 'redline_proposed':
      return `${p.lineType} ${p.kind}: ${p.reason}`;
    case 'redline_approved':
      return `as ${p.role === 'qa' ? 'QA' : 'TC'}`;
    default:
      return p.reason ?? p.text ?? p.comment ?? '';
  }
}
