import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { compressImage } from '../../files.ts';
import { StepText } from '../procedure/ContentView.tsx';
import { api, openBlob } from '../../api.ts';
import { useTelemetry } from '../../live.ts';
import { hasRole, ROLE_LABELS, type User } from '../../session.tsx';
import {
  ACCEPTING_DISPOSITIONS,
  checkAction,
  currentValue,
  DISPOSITION_LABELS,
  DISPOSITIONS,
  effectiveValue,
  isQaGate,
  needsReauth,
  signatureMeaning,
  stepWorkable,
  timerRunning,
  type Action,
  type Attempt,
  type RunState,
  type StepState,
} from '../../../shared/run.ts';
import { ambiguousComma, describeLimits, evaluate, fmt, shiftText } from '../../../shared/limits.ts';
import { formulaToText } from '../../../shared/formula.ts';
import { TIMER_UNITS, type InputField, type Step } from '../../../shared/schema.ts';
import { AttachmentImage, Avatar, Badge, Button, cx, ErrorText, Field, fmtTime, Input, Modal, Select, SignatureDialog, StatusBadge, Textarea } from '../../ui.tsx';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import type { Presence } from './useRun.ts';

export type Submit = (action: Action, auth?: { password?: string; signAs?: { email: string; password: string }; online?: boolean; file?: { blob: Blob; name: string } }) => Promise<unknown>;

const CALLOUT: Record<string, string> = {
  note: 'border-sky-200 bg-sky-50 text-sky-900',
  caution: 'border-amber-300 bg-amber-50 text-amber-900',
  warning: 'border-red-300 bg-red-50 text-red-900',
};

function EvalBadge({ state }: { state: string }) {
  if (state === 'pass') return <Badge color="green">PASS</Badge>;
  if (state === 'fail') return <Badge color="red">OUT OF LIMITS</Badge>;
  if (state === 'invalid') return <Badge color="red">Invalid</Badge>;
  if (state === 'recorded') return <Badge color="gray">Recorded</Badge>;
  return null;
}


function SourceBadge({ source }: { source?: { kind: string; name: string; channel?: string } }) {
  if (!source) return null;
  const label = source.kind === 'telemetry' ? 'Telemetry' : source.kind === 'instrument' ? 'Instrument' : source.kind === 'serial' ? 'Serial' : 'Script';
  return (
    <Badge color="indigo" className="font-normal">
      ⚡ {label}: {source.name}
      {source.channel ? ` · ${source.channel}` : ''}
    </Badge>
  );
}

function InputRow({
  field,
  st,
  state,
  user,
  submit,
  locked,
  onError,
  onAnomaly,
}: {
  field: InputField;
  st: StepState;
  state: RunState;
  user: User;
  submit: Submit;
  locked: string | null;
  onError: (e: unknown) => void;
  onAnomaly: () => void;
}) {
  const hist = st.attempt.values[field.key] ?? [];
  const cur = field.type === 'calc' || field.type === 'timer' ? effectiveValue(st.step, st.attempt, field.key) : currentValue(st.attempt, field.key);
  const baseline = field.metric ? state.started?.baseline?.values[field.metric] : undefined;
  const earlier = field.type === 'number' && field.metric && !cur ? earlierValue(state, st, field) : null;
  const ev = st.evaluations[field.key] ?? { state: 'empty' };
  const [draft, setDraft] = useState(cur?.value ?? '');
  const [busy, setBusy] = useState(false);
  const [reasonFor, setReasonFor] = useState<{ value: string; source?: any } | null>(null);
  const [reason, setReason] = useState('');
  const [devOpen, setDevOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const anyRef = useRef<HTMLInputElement>(null);
  const tlm = useTelemetry();
  const live = field.channel ? tlm.get(field.channel) : undefined;
  const liveAge = live ? (Date.now() - Date.parse(live.at)) / 1000 : Infinity;

  useEffect(() => {
    setDraft(cur?.value ?? '');
  }, [cur?.value]);

  const record = async (value: string, source?: any, why?: string, live = false) => {
    if (cur && !why && field.type !== 'timer') {
      if (cur.value === value) return;
      setReason('');
      setReasonFor({ value, source });
      return;
    }
    setBusy(true);
    try {
      await submit({ type: 'value_recorded', stepKey: st.key, inputKey: field.key, value, ...(why ? { reason: why } : {}), ...(source ? { source } : {}) }, live || field.type === 'timer' ? { online: true } : {});
    } catch (e) {
      onError(e);
      setDraft(cur?.value ?? '');
    } finally {
      setBusy(false);
    }
  };

  // Many tablets have only a comma on the number pad. 7,9 can only mean 7.9, but 3,135 has two readings.
  const comma = field.type === 'number' && ambiguousComma(draft) ? draft.trim().replace(',', '.') : null;
  const twoReadings = comma !== null && /,\d{3}$/.test(draft.trim());
  const typed = comma !== null && !twoReadings ? comma : draft.trim();
  const draftEval = field.type === 'number' || field.type === 'text' ? evaluate(field, typed, baseline) : ev;
  const disabled = !!locked || busy;
  const photos = st.attempt.attachments.filter((a) => a.inputKey === field.key);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        const blob = await compressImage(f);
        const name = blob === f ? f.name : f.name.replace(/\.\w+$/, '') + '.jpg';
        // The ID is the file's own fingerprint, so it is known before the server has the file.
        const id = bytesToHex(sha256(new Uint8Array(await blob.arrayBuffer())));
        await submit({ type: 'attachment_added', stepKey: st.key, inputKey: field.key, attachmentId: id, filename: name, mime: blob.type || 'application/octet-stream', size: blob.size }, { file: { blob, name } });
      }
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
      if (anyRef.current) anyRef.current.value = '';
    }
  };

  const canDeviate = ev.state === 'fail' && st.unresolvedFailures.includes(field.key) && hasRole(user, 'qa', 'conductor');

  return (
    <div className={cx('rounded-lg border px-3 py-2.5', ev.state === 'fail' ? (st.unresolvedFailures.includes(field.key) ? 'border-red-300 bg-red-50/50' : 'border-amber-300 bg-amber-50/40') : 'border-slate-200 bg-white')}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-medium text-slate-800">
          {field.label}
          {!field.required && <span className="ml-1 text-xs font-normal text-slate-400">(optional)</span>}
        </span>
        {describeLimits(field) && <span className="text-xs text-slate-500">{describeLimits(field)}</span>}
        <span className="ml-auto flex items-center gap-1.5">
          {cur?.source && <SourceBadge source={cur.source} />}
          <EvalBadge state={ev.state} />
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {field.type === 'number' || field.type === 'text' ? (
          <>
            <div className="relative min-w-0 flex-1 basis-40">
              <Input
                inputMode={field.type === 'number' ? 'decimal' : 'text'}
                value={draft}
                disabled={disabled}
                placeholder={field.type === 'number' ? (field.nominal !== undefined ? `nominal ${field.nominal}` : 'Enter value') : 'Enter text'}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && typed && !twoReadings && draftEval.state !== 'invalid') record(typed);
                }}
                className={cx('pr-14 text-base tabular-nums', draftEval.state === 'fail' && draft !== '' ? 'ring-red-400' : draftEval.state === 'pass' && draft !== '' ? 'ring-emerald-400' : '')}
              />
              {field.unit && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">{field.unit}</span>}
            </div>
            {draft.trim() !== '' && typed !== (cur?.value ?? '') && !twoReadings && (
              <Button variant="primary" busy={busy} disabled={!!locked || draftEval.state === 'invalid'} onClick={() => record(typed)}>
                {cur ? 'Correct' : 'Record'}
              </Button>
            )}
            {twoReadings &&
              [comma!, draft.trim().replace(',', '')].map((v) => (
                <Button key={v} disabled={disabled} onClick={() => setDraft(v)}>
                  I mean {v}
                </Button>
              ))}
            {cur && field.type === 'number' && typed === cur.value && !locked && st.attempt.deviations.some((d) => d.inputKey === field.key) && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => (setReason(''), setReasonFor({ value: cur.value }))}>
                Same reading again
              </Button>
            )}
          </>
        ) : field.type === 'timer' ? (
          <TimerField field={field} running={timerRunning(st.attempt, field.key)?.at} value={cur?.value} disabled={disabled} onStart={() => (cur ? (setReason(''), setReasonFor({ value: 'start' })) : record('start', undefined, undefined, true))} onStop={() => record('stop', undefined, undefined, true)} />
        ) : field.type === 'calc' ? (
          <div className="text-sm">
            <span className="text-base font-semibold tabular-nums text-slate-900">{cur && ev.state !== 'invalid' ? `${fmt(Number(cur.value))}${field.unit ? ' ' + field.unit : ''}` : '—'}</span>
            <span className="ml-2 font-mono text-xs text-slate-500">= {formulaToText(field.formula ?? '', st.step.inputs)}</span>
            {!cur && <div className="text-xs text-slate-400">Calculated when the values above are recorded.</div>}
            {cur && ev.state === 'invalid' && <div className="text-xs text-red-600">Cannot be calculated from these values (division by zero?).</div>}
          </div>
        ) : field.type === 'checkbox' ? (
          <button
            disabled={disabled}
            onClick={() => record(cur?.value === 'true' ? 'false' : 'true')}
            className={cx(
              'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-inset transition disabled:opacity-60',
              cur?.value === 'true' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50',
            )}
          >
            <span className={cx('flex h-5 w-5 items-center justify-center rounded border', cur?.value === 'true' ? 'border-white' : 'border-slate-400')}>{cur?.value === 'true' ? '✓' : ''}</span>
            {cur?.value === 'true' ? 'Confirmed' : 'Confirm'}
          </button>
        ) : field.type === 'select' ? (
          <div className="flex flex-wrap gap-1.5">
            {(field.options ?? []).map((o) => (
              <button
                key={o}
                disabled={disabled}
                onClick={() => record(o)}
                className={cx(
                  'rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-inset transition disabled:opacity-60',
                  cur?.value === o ? (field.expected && field.expected !== o ? 'bg-red-600 text-white ring-red-600' : 'bg-indigo-600 text-white ring-indigo-600') : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50',
                )}
              >
                {o}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {photos.map((p) => (
              <AttachmentTile key={p.attachmentId + p.seq} a={p} />
            ))}
            <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
            <Button disabled={disabled} busy={busy} onClick={() => fileRef.current?.click()}>
              📷 {photos.length ? 'Add photo' : 'Take / upload photo'}
            </Button>
            <input ref={anyRef} type="file" multiple aria-label={`Attach a file to ${field.label}`} className="hidden" onChange={(e) => upload(e.target.files)} />
            <Button disabled={disabled} onClick={() => anyRef.current?.click()} title="Plot, log, CSV, PDF…">
              📎 Attach file
            </Button>
          </div>
        )}

        {earlier && (
          <Button size="sm" disabled={disabled} onClick={() => record(earlier.value)}>
            Use {earlier.value} from step {earlier.number}
          </Button>
        )}
        {field.channel && field.type !== 'photo' && (
          <div className={cx('flex items-center gap-2 rounded-lg border px-2.5 py-1.5', live && liveAge < 10 ? 'border-indigo-200 bg-indigo-50' : 'border-slate-200 bg-slate-50')}>
            <span className={cx('h-2 w-2 rounded-full', live && liveAge < 10 ? 'animate-pulse bg-emerald-500' : 'bg-slate-300')} />
            <span className="font-mono text-xs text-slate-500">{field.channel}</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">{live ? `${live.value}${live.unit ? ' ' + live.unit : ''}` : 'no data'}</span>
            {live && (
              <Button size="sm" variant="primary" disabled={disabled || liveAge > 30} onClick={() => record(String(live.value), { kind: 'telemetry', name: live.source, channel: field.channel })}>
                Capture
              </Button>
            )}
          </div>
        )}
      </div>

      {/* a failed comparison already says all this in its message */}
      {!(ev.state === 'fail' && ev.message.startsWith('Moved ')) && (shiftText(field, ev) || (baseline && ev.state === 'empty')) && (
        <div className={cx('mt-1.5 text-xs', field.maxShiftPct !== undefined && !('shift' in ev && ev.shift) && ev.state !== 'empty' ? 'text-amber-700' : 'text-slate-500')}>
          {shiftText(field, ev) || `Baseline: ${fmt(baseline!.value)}${field.unit ? ' ' + field.unit : ''} in RUN-${String(baseline!.runNo).padStart(4, '0')}`}
        </div>
      )}
      {ev.state === 'fail' && 'message' in ev && <div className="mt-1.5 text-xs font-medium text-red-700">{ev.message}</div>}
      {draft !== '' && draft !== cur?.value && draftEval.state === 'fail' && 'message' in draftEval && <div className="mt-1.5 text-xs text-red-600">Will be out of limits: {draftEval.message}</div>}
      {comma !== null && !twoReadings && draftEval.state !== 'invalid' && <div className="mt-1.5 text-xs text-slate-500">Recorded as {comma}.</div>}
      {draft !== '' && !twoReadings && draftEval.state === 'invalid' && 'message' in draftEval && <div className="mt-1.5 text-xs text-red-600">{draftEval.message}</div>}

      {hist.length > 0 && (
        <div className="mt-2 space-y-0.5 text-xs text-slate-500">
          {hist.map((h, i) => (
            <div key={h.seq} className={cx(i < hist.length - (field.type === 'timer' ? 2 : 1) && 'line-through decoration-slate-400')}>
              <span className="font-mono text-slate-700">
                {field.type === 'checkbox' ? (h.value === 'true' ? '✓ confirmed' : '✗ unchecked') : field.type === 'timer' ? (h.value === 'start' ? 'started' : 'stopped') : h.value}
                {field.unit && field.type === 'number' ? ` ${field.unit}` : ''}
              </span>{' '}
              — {h.name}, {fmtTime(h.at, true)}
              {h.reason && <span className="no-underline"> · correction: “{h.reason}”</span>}
            </div>
          ))}
        </div>
      )}

      {st.attempt.deviations
        .filter((d) => d.inputKey === field.key)
        .map((d) => (
          <div key={d.seq} className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            <div className="font-semibold">
              Deviation · {DISPOSITION_LABELS[d.disposition]} · value {d.value}
            </div>
            <div className="mt-0.5">{d.description}</div>
            <div className="mt-0.5 italic">Justification: {d.justification}</div>
            <div className="mt-0.5 text-amber-700">
              {d.name}, {fmtTime(d.at)}
            </div>
          </div>
        ))}

      {canDeviate && !locked && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-red-700">
            {st.attempt.deviations.some((d) => d.inputKey === field.key && d.seq > (cur?.seq ?? 0)) ? 'This value was not accepted. Repeat the step after the fix, or mark the step failed.' : 'Re-measure, or record a deviation to continue.'}
          </span>
          <Button size="sm" variant="warning" onClick={() => setDevOpen(true)}>
            Record deviation
          </Button>
          <Button size="sm" onClick={onAnomaly}>
            Open anomaly
          </Button>
        </div>
      )}
      {ev.state === 'fail' && st.unresolvedFailures.includes(field.key) && !hasRole(user, 'qa', 'conductor') && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-700">
          Re-measure, or ask QA / the Test Conductor to record a deviation.
          <Button size="sm" onClick={onAnomaly}>
            Open anomaly
          </Button>
        </div>
      )}

      <Modal
        open={!!reasonFor}
        onClose={() => setReasonFor(null)}
        title={field.type === 'timer' ? 'Time this again' : 'Reason for correction'}
        footer={
          <>
            <Button onClick={() => (setReasonFor(null), setDraft(cur?.value ?? ''))}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!reason.trim()}
              onClick={() => {
                const r = reasonFor!;
                setReasonFor(null);
                record(r.value, r.source, reason.trim());
              }}
            >
              {field.type === 'timer' ? 'Start again' : 'Save correction'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {field.type === 'timer' ? (
            <>
              This starts <b>{field.label}</b> again from zero. The first time ({cur?.value} {field.unit}) stays in the record.
            </>
          ) : (
            <>
              Changing <b>{field.label}</b> from <code>{cur?.value}</code> to <code>{reasonFor?.value}</code>. The original value stays in the record.
            </>
          )}
        </p>
        <Field label="Reason">
          <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entry error — decimal point misplaced" />
        </Field>
      </Modal>

      <DeviationDialog open={devOpen} onClose={() => setDevOpen(false)} field={field} value={cur?.value ?? ''} stepKey={st.key} submit={submit} />
      {void state}
    </div>
  );
}

/** Start/Stop with a live clock. The recorded time is the server's, so a tablet with a wrong clock cannot change it. */
function TimerField({ field, running, value, disabled, onStart, onStop }: { field: InputField; running?: string; value?: string; disabled: boolean; onStart: () => void; onStop: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  const s = running ? Math.max(0, Math.floor((Date.now() - Date.parse(running)) / 1000)) : 0;
  const left = running && field.min !== undefined ? (field.min * TIMER_UNITS[field.unit ?? 'min']) / 1000 - s : null;
  const clock = (n: number) => [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60].map((x) => String(x).padStart(2, '0')).join(':');
  return (
    <div className="flex flex-wrap items-center gap-3">
      {running ? (
        <>
          <span className="font-mono text-lg font-semibold tabular-nums text-slate-900" role="timer">
            {clock(s)}
          </span>
          <Button variant={left !== null && left > 0 ? 'secondary' : 'primary'} disabled={disabled} onClick={onStop}>
            Stop
          </Button>
          {left !== null && <span className={cx('text-xs', left > 0 ? 'text-amber-700' : 'text-emerald-700')}>{left > 0 ? `${clock(Math.ceil(left))} to go` : 'Minimum time reached'}</span>}
        </>
      ) : (
        <>
          {value !== undefined && (
            <span className="text-base font-semibold tabular-nums text-slate-900">
              {value} {field.unit}
            </span>
          )}
          <Button disabled={disabled} onClick={onStart}>
            {value === undefined ? 'Start timer' : 'Time again'}
          </Button>
        </>
      )}
    </div>
  );
}

export function AttachmentTile({ a }: { a: { attachmentId: string; filename: string; mime?: string } }) {
  const open = () => openBlob(`/api/attachments/${a.attachmentId}`, a.mime?.startsWith('image/') ? undefined : a.filename).catch(() => {});
  if (a.mime && !a.mime.startsWith('image/'))
    return (
      <button onClick={open} className="flex h-20 w-28 flex-col items-center justify-center gap-1 rounded-md bg-slate-50 px-1.5 text-[11px] text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100" title={`Download ${a.filename}`}>
        <span aria-hidden className="text-lg leading-none">📄</span>
        <span className="line-clamp-2 break-all text-center leading-tight">{a.filename}</span>
      </button>
    );
  return (
    <button onClick={open} title={`Open ${a.filename}`}>
      <AttachmentImage id={a.attachmentId} alt={a.filename} className="h-20 w-28 rounded-md object-cover ring-1 ring-slate-200" />
    </button>
  );
}

/** The same named measurement recorded in an earlier step of this run, to save copying it by hand. */
function earlierValue(state: RunState, st: StepState, field: InputField): { value: string; number: string } | null {
  for (const s of state.steps.slice(0, state.steps.indexOf(st)).reverse()) {
    if (s.deleted || s.status === 'failed' || s.status === 'skipped') continue;
    for (const f of s.step.inputs) {
      if (f.metric !== field.metric || (f.unit ?? '') !== (field.unit ?? '')) continue;
      const v = effectiveValue(s.step, s.attempt, f.key);
      if (v && v.value !== 'error') return { value: v.value, number: s.number };
    }
  }
  return null;
}

function DeviationDialog({ open, onClose, field, value, stepKey, submit }: { open: boolean; onClose: () => void; field: InputField; value: string; stepKey: string; submit: Submit }) {
  const [description, setDescription] = useState('');
  const [disposition, setDisposition] = useState<(typeof DISPOSITIONS)[number]>('use_as_is');
  const [justification, setJustification] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a deviation"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="warning"
            busy={busy}
            disabled={!description.trim() || !justification.trim()}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await submit({ type: 'deviation_recorded', stepKey, inputKey: field.key, description: description.trim(), disposition, justification: justification.trim() });
                onClose();
              } catch (e) {
                setErr(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            Record deviation
          </Button>
        </>
      }
    >
      <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
        <b>{field.label}</b> = {value} {field.unit} · limit {describeLimits(field)}
      </div>
      <Field label="What happened">
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="Disposition">
        <Select value={disposition} onChange={(e) => setDisposition(e.target.value as any)}>
          {DISPOSITIONS.map((d) => (
            <option key={d} value={d}>
              {DISPOSITION_LABELS[d]}
            </option>
          ))}
        </Select>
      </Field>
      {!ACCEPTING_DISPOSITIONS.includes(disposition) && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">This records the decision but does not accept the value, so the step cannot be signed as it is. Repeat the step after the fix, or mark it failed.</p>
      )}
      <Field label="Justification">
        <Textarea value={justification} onChange={(e) => setJustification(e.target.value)} />
      </Field>
      <p className="text-xs text-slate-500">Tip: for anything that needs investigation, also open an anomaly report from the step menu.</p>
      <ErrorText error={err} />
    </Modal>
  );
}

function AttemptSummary({ a, n, step }: { a: Attempt; n: number; step: Step }) {
  const shown = step.inputs.flatMap((f) => {
    const v = f.type === 'photo' ? undefined : effectiveValue(step, a, f.key);
    return v ? [{ f, v, ev: evaluate(f, v.value) }] : [];
  });
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-xs text-slate-600">
      <div className="font-semibold text-slate-700">
        Attempt {n} {a.outcome ? `— ${a.outcome.type}: ${a.outcome.reason}` : ''} {a.repeatReason ? `(repeated: ${a.repeatReason})` : ''}
      </div>
      {shown.map(({ f, v, ev }) => (
        <div key={f.key} className={ev.state === 'fail' ? 'text-red-700' : ''}>
          {f.label}: {f.type === 'checkbox' ? (v.value === 'true' ? 'confirmed' : 'not confirmed') : v.value} {f.unit} {ev.state === 'fail' && `(out of limits: ${describeLimits(f)})`}
        </div>
      ))}
      {Object.values(a.signatures).map((s) => (
        <div key={s.slotKey}>
          {s.meaning}: {s.name} · {fmtTime(s.at)}
        </div>
      ))}
    </div>
  );
}

export function StepCard({
  st,
  state,
  user,
  submit,
  presence,
  focused,
  onFocus,
  onRedline,
  onAnomaly,
  anomalies,
  setError,
}: {
  st: StepState;
  state: RunState;
  user: User;
  submit: Submit;
  presence: Presence[];
  focused: boolean;
  onFocus: () => void;
  onRedline: (kind: 'modify' | 'add' | 'delete', st: StepState) => void;
  onAnomaly: (st: StepState) => void;
  /** Anomalies opened from this step. */
  anomalies: { id: string; code: string; title: string; status: string }[];
  setError: (e: unknown) => void;
}) {
  const [signSlot, setSignSlot] = useState<{ key: string; asOther: boolean } | null>(null);
  const [signErr, setSignErr] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [outcome, setOutcome] = useState<'step_skipped' | 'step_failed' | 'step_repeated' | 'comment' | null>(null);
  const [text, setText] = useState('');
  const closed = state.status === 'completed' || state.status === 'aborted';
  const s = st.step;

  // Can this user work the step right now? (same rules the server applies)
  const locked =
    state.status === 'paused'
      ? `The run is paused (${state.pausedReason ?? 'no reason given'}).`
      : !hasRole(user, 'operator', 'conductor', 'qa')
        ? 'You need the Operator, Test Conductor or QA role to work steps.'
        : Object.keys(st.attempt.signatures).length && st.status !== 'complete'
          ? 'Signed — values are locked. Repeat the step to change them.'
          : stepWorkable(state, st);

  const doSign = async (slotKey: string, auth: { password?: string; signAs?: { email: string; password: string } } = {}) => {
    setBusy(slotKey);
    setSignErr(null);
    try {
      await submit({ type: 'step_signed', stepKey: st.key, slotKey }, auth);
      setSignSlot(null);
    } catch (e) {
      if (signSlot) setSignErr(e);
      else setError(e);
    } finally {
      setBusy(null);
    }
  };

  const here = presence.filter((p) => p.stepKey === st.key && p.userId !== user.id);
  const pendingRedlines = st.pendingRedlineIds.map((id) => state.redlineById.get(id)!).filter(Boolean);
  const statusTone = st.status === 'complete' ? 'border-emerald-200' : st.status === 'failed' ? 'border-red-300' : st.status === 'skipped' ? 'border-slate-200 opacity-80' : focused ? 'border-indigo-300 ring-2 ring-indigo-100' : 'border-slate-200';

  if (st.deleted) {
    return (
      <div id={`step-${st.key}`} className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
        <span className="font-mono">{st.number}</span> <span className="line-through">{s.title}</span> — deleted by redline
      </div>
    );
  }

  return (
    <article id={`step-${st.key}`} onClick={onFocus} className={cx('scroll-mt-44 lg:scroll-mt-4 rounded-xl border bg-white shadow-sm transition', statusTone)}>
      <header className="flex flex-wrap items-start gap-2 border-b border-slate-100 px-4 py-3">
        <span className={cx('mt-0.5 flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 font-mono text-xs font-semibold', st.status === 'complete' ? 'bg-emerald-600 text-white' : st.status === 'failed' ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700')}>
          {st.status === 'complete' ? '✓' : st.number}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-slate-900">
            {st.status === 'complete' && <span className="mr-1.5 font-mono text-xs text-slate-400">{st.number}</span>}
            {s.title}
          </h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {st.status !== 'pending' && <StatusBadge status={st.status} />}
            {s.holdPoint && <Badge color="amber">⛔ Hold point</Badge>}
            {s.hazardous && <Badge color="red">⚠ Hazardous</Badge>}
            {s.verifies?.map((v) => (
              <Badge key={v} color="blue">
                Verifies {v}
              </Badge>
            ))}
            {st.origin === 'redline_added' && <Badge color="red">Added by redline</Badge>}
            {st.originalStep && <Badge color="red">Changed by redline</Badge>}
            {st.previousAttempts.length > 0 && <Badge color="gray">Attempt {st.previousAttempts.length + 1}</Badge>}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <div className="flex -space-x-2">
            {here.map((p) => (
              <Avatar key={p.userId} name={p.name} className="h-6 w-6 text-[10px]" />
            ))}
          </div>
          {!closed && (
            <div className="relative">
              <Button variant="ghost" size="sm" onClick={(e) => (e.stopPropagation(), setMenu(!menu))} aria-label="Step actions">
                •••
              </Button>
              {menu && (
                <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg" onMouseLeave={() => setMenu(false)}>
                  {[
                    ['Comment', () => setOutcome('comment')],
                    ['Propose change (redline)', () => onRedline('modify', st)],
                    ['Add a step after this', () => onRedline('add', st)],
                    ['Delete this step (redline)', () => onRedline('delete', st)],
                    ...(hasRole(user, 'conductor', 'qa') ? [['Mark step failed', () => setOutcome('step_failed')] as const] : []),
                    ...(isQaGate(s)
                      ? [['Waive hold point (QA)', () => (setSignErr(null), setOutcome('step_skipped'))] as const]
                      : hasRole(user, 'conductor')
                        ? [['Skip step', () => setOutcome('step_skipped')] as const]
                        : []),
                    ...(hasRole(user, 'conductor') ? [['Repeat step', () => setOutcome('step_repeated')] as const] : []),
                    ['Open anomaly report', () => onAnomaly(st)],
                  ].map(([label, fn]) => (
                    <button
                      key={label as string}
                      className="block w-full px-3 py-1.5 text-left hover:bg-slate-50 pointer-coarse:py-3"
                      onClick={() => {
                        setMenu(false);
                        setText('');
                        (fn as () => void)();
                      }}
                    >
                      {label as string}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="space-y-3 px-4 py-3">
        {pendingRedlines.map((r) => (
          <div key={r.id} className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            <b>{r.lineType === 'blueline' ? 'Blueline' : 'Redline'} pending approval</b> ({r.kind}) proposed by {r.proposedBy.name}: “{r.reason}”. See the Redlines panel.
          </div>
        ))}
        {anomalies.map((a) => (
          <Link key={a.id} to={`/anomalies/${a.id}`} className={cx('block rounded-lg border px-3 py-2 text-sm hover:underline', a.status === 'closed' ? 'border-slate-200 bg-slate-50 text-slate-600' : 'border-red-200 bg-red-50 text-red-800')}>
            <b className="font-mono">{a.code}</b> {a.title} · {a.status}
          </Link>
        ))}
        {s.callouts.map((c, i) => (
          <div key={i} className={cx('rounded-lg border px-3 py-2 text-sm', CALLOUT[c.level])}>
            <span className="mr-1 font-semibold uppercase">{c.level}:</span>
            {c.text}
          </div>
        ))}
        {s.body && (
          <div className="prose-step text-[15px] leading-relaxed text-slate-700">
            <StepText text={s.body} />
          </div>
        )}
        {st.originalStep && st.originalStep.body !== s.body && (
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer">Show original wording</summary>
            <div className="prose-step mt-1 rounded bg-slate-50 p-2 line-through decoration-red-400">
              <StepText text={st.originalStep.body} />
            </div>
          </details>
        )}

        {locked && !closed && st.status !== 'complete' && st.status !== 'skipped' && st.status !== 'failed' && /Hold point|waiting for approval|paused|role/i.test(locked) && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{locked}</div>
        )}

        {s.inputs.length > 0 && (
          <div className="space-y-2">
            {s.inputs.map((f) => (
              <InputRow key={f.key} field={f} st={st} state={state} user={user} submit={submit} locked={closed ? 'closed' : locked} onError={setError} onAnomaly={() => onAnomaly(st)} />
            ))}
          </div>
        )}

        {st.attempt.attachments.filter((a) => !a.inputKey).length > 0 && (
          <div className="flex flex-wrap gap-2">
            {st.attempt.attachments
              .filter((a) => !a.inputKey)
              .map((a) => (
                <AttachmentTile key={a.seq} a={a} />
              ))}
          </div>
        )}

        {st.attempt.outcome && (
          <div className={cx('rounded-lg px-3 py-2 text-sm', st.attempt.outcome.type === 'failed' ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-700')}>
            <b>{st.attempt.outcome.type === 'failed' ? 'Failed' : 'Skipped'}</b> by {st.attempt.outcome.name}: {st.attempt.outcome.reason}
          </div>
        )}

        {/* sign-offs */}
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {s.signoffs.map((slot) => {
            const sig = st.attempt.signatures[slot.key];
            const label = slot.label || signatureMeaning(slot.role);
            if (sig)
              return (
                <div key={slot.key} className="flex min-w-48 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                  <span className="text-emerald-600">✓</span>
                  <div className="text-xs leading-tight">
                    <div className="font-semibold text-emerald-900">{label}</div>
                    <div className="text-emerald-800">
                      {sig.name} · {fmtTime(sig.at)}
                    </div>
                    <div className="text-emerald-700">{sig.authMethod === 'password' ? 'password re-entered' : sig.authMethod === 'sign_as' ? 'signed on shared device' : 'session'}</div>
                  </div>
                </div>
              );
            const action: Action = { type: 'step_signed', stepKey: st.key, slotKey: slot.key };
            const why = closed ? null : checkAction(state, action, user as any);
            const reauth = needsReauth(action, state);
            return (
              <div key={slot.key} className="flex min-w-48 flex-col gap-1 rounded-lg border border-dashed border-slate-300 px-3 py-2">
                <div className="text-xs font-semibold text-slate-600">
                  {label} <span className="font-normal text-slate-400">({ROLE_LABELS[slot.role]})</span>
                </div>
                {!closed && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={why ? 'secondary' : 'success'}
                      disabled={!!why || busy === slot.key}
                      busy={busy === slot.key && !signSlot}
                      title={why ?? ''}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (reauth) setSignSlot({ key: slot.key, asOther: false });
                        else doSign(slot.key);
                      }}
                    >
                      Sign
                    </Button>
                    <button className="text-xs text-indigo-600 hover:underline pointer-coarse:min-h-11 pointer-coarse:px-3" onClick={(e) => (e.stopPropagation(), setSignErr(null), setSignSlot({ key: slot.key, asOther: true }))}>
                      sign as…
                    </button>
                  </div>
                )}
                {why && !closed && <div className="max-w-64 text-[11px] leading-snug text-slate-500">{why}</div>}
              </div>
            );
          })}
        </div>

        {st.comments.length > 0 && (
          <div className="space-y-1.5">
            {st.comments.map((c) => (
              <div key={c.seq} className="rounded-lg bg-slate-50 px-3 py-1.5 text-sm text-slate-700">
                💬 {c.text} <span className="text-xs text-slate-400">— {c.name}, {fmtTime(c.at)}</span>
              </div>
            ))}
          </div>
        )}
        {st.previousAttempts.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-slate-500">Earlier attempts ({st.previousAttempts.length})</summary>
            <div className="mt-2 space-y-2">
              {st.previousAttempts.map((a, i) => (
                <AttemptSummary key={i} a={a} n={i + 1} step={a.step ?? s} />
              ))}
            </div>
          </details>
        )}
      </div>

      <SignatureDialog
        open={!!signSlot}
        onClose={() => setSignSlot(null)}
        title={`Sign step ${st.number}`}
        meaning={signSlot ? `${s.signoffs.find((x) => x.key === signSlot.key)?.label || signatureMeaning(s.signoffs.find((x) => x.key === signSlot.key)!.role)}: “${s.title}”. Your signature means you performed or witnessed this step as recorded.` : ''}
        requirePassword={signSlot ? needsReauth({ type: 'step_signed', stepKey: st.key, slotKey: signSlot.key }, state) : true}
        busy={!!busy}
        error={signErr}
        onSign={(auth) => signSlot && doSign(signSlot.key, auth)}
      />

      <SignatureDialog
        open={outcome === 'step_skipped' && isQaGate(s)}
        onClose={() => setOutcome(null)}
        title={`Waive QA hold point ${st.number}`}
        meaning="QA accepts that work continues past this hold point without completing it. The waiver, the reason and your name go in the record."
        busy={busy === 'outcome'}
        error={signErr}
        onSign={async (auth) => {
          if (!text.trim()) return setSignErr(new Error('Write the reason for the waiver.'));
          setBusy('outcome');
          setSignErr(null);
          try {
            await submit({ type: 'step_skipped', stepKey: st.key, reason: text.trim() }, auth);
            setOutcome(null);
          } catch (e) {
            setSignErr(e);
          } finally {
            setBusy(null);
          }
        }}
      >
        <Field label="Reason">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </SignatureDialog>

      <Modal
        open={!!outcome && !(outcome === 'step_skipped' && isQaGate(s))}
        onClose={() => setOutcome(null)}
        title={outcome === 'comment' ? `Comment on step ${st.number}` : outcome === 'step_skipped' ? `Skip step ${st.number}` : outcome === 'step_failed' ? `Mark step ${st.number} failed` : `Repeat step ${st.number}`}
        footer={
          <>
            <Button onClick={() => setOutcome(null)}>Cancel</Button>
            <Button
              variant={outcome === 'step_failed' ? 'danger' : 'primary'}
              disabled={!text.trim()}
              busy={busy === 'outcome'}
              onClick={async () => {
                setBusy('outcome');
                try {
                  if (outcome === 'comment') await submit({ type: 'comment_added', stepKey: st.key, text: text.trim() });
                  else await submit({ type: outcome!, stepKey: st.key, reason: text.trim() } as Action);
                  setOutcome(null);
                } catch (e) {
                  setError(e);
                } finally {
                  setBusy(null);
                }
              }}
            >
              {outcome === 'comment' ? 'Post comment' : 'Confirm'}
            </Button>
          </>
        }
      >
        {outcome === 'step_repeated' && <p className="text-sm text-slate-600">The current attempt (values, photos and signatures) is kept in the record and the step starts fresh.</p>}
        <Field label={outcome === 'comment' ? 'Comment' : 'Reason'}>
          <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </Modal>
    </article>
  );
}
