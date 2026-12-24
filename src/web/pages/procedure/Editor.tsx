// Structured editor for a draft's content: sections → steps → inputs / sign-offs.
import { useEffect, useState } from 'react';
import type { Callout, InputField, ProcedureContent, Section, Signoff, Step } from '../../../shared/schema.ts';
import { SIGNOFF_ROLES, newKey, stepNumbers } from '../../../shared/schema.ts';
import { describeLimits } from '../../../shared/limits.ts';
import { checkFormula, formulaFromText, formulaToText } from '../../../shared/formula.ts';
import { ROLE_LABELS } from '../../session.tsx';
import { Badge, Button, Input, Select, Textarea, cx, inputCls } from '../../ui.tsx';
import { MarkdownBody, StepBadges } from './ContentView.tsx';

type Update = (fn: (c: ProcedureContent) => ProcedureContent) => void;

function move<T>(arr: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const a = [...arr];
  [a[i], a[j]] = [a[j], a[i]];
  return a;
}

export function newStep(): Step {
  return {
    key: newKey('st'),
    title: 'New step',
    body: '',
    callouts: [],
    inputs: [],
    signoffs: [{ key: newKey('so'), role: 'operator' }],
    holdPoint: false,
    hazardous: false,
  };
}

function IconBtn({ onClick, title, children, disabled, danger }: { onClick: () => void; title: string; children: React.ReactNode; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={cx('rounded-md px-1.5 py-1 text-sm text-slate-500 hover:bg-slate-100 disabled:opacity-30', danger ? 'hover:text-red-600' : 'hover:text-slate-900')}
    >
      {children}
    </button>
  );
}

export function ContentEditor({ content, update, disabled }: { content: ProcedureContent; update: Update; disabled?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const nums = stepNumbers(content);

  const setSection = (si: number, fn: (s: Section) => Section) => update((c) => ({ ...c, sections: c.sections.map((s, i) => (i === si ? fn(s) : s)) }));
  const setStep = (si: number, sti: number, fn: (s: Step) => Step) => setSection(si, (s) => ({ ...s, steps: s.steps.map((st, i) => (i === sti ? fn(st) : st)) }));

  const addSection = () => {
    const sec: Section = { key: newKey('sec'), title: 'New section', steps: [newStep()] };
    update((c) => ({ ...c, sections: [...c.sections, sec] }));
    setOpen(sec.steps[0].key);
  };

  const addStep = (si: number, after?: number) => {
    const st = newStep();
    setSection(si, (s) => {
      const steps = [...s.steps];
      steps.splice(after === undefined ? steps.length : after + 1, 0, st);
      return { ...s, steps };
    });
    setOpen(st.key);
  };

  const moveStepToSection = (si: number, sti: number, target: number) =>
    update((c) => {
      const st = c.sections[si].steps[sti];
      return {
        ...c,
        sections: c.sections.map((s, i) => {
          if (i === si) return { ...s, steps: s.steps.filter((_, j) => j !== sti) };
          if (i === target) return { ...s, steps: [...s.steps, st] };
          return s;
        }),
      };
    });

  return (
    <fieldset disabled={disabled} className="space-y-6">
      {content.sections.map((sec, si) => (
        <section key={sec.key} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <div className="mb-3 flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-400">{si + 1}.</span>
            <Input
              value={sec.title}
              onChange={(e) => setSection(si, (s) => ({ ...s, title: e.target.value }))}
              className="flex-1 bg-white font-semibold"
              aria-label="Section title"
            />
            <IconBtn title="Move section up" disabled={si === 0} onClick={() => update((c) => ({ ...c, sections: move(c.sections, si, -1) }))}>
              ↑
            </IconBtn>
            <IconBtn title="Move section down" disabled={si === content.sections.length - 1} onClick={() => update((c) => ({ ...c, sections: move(c.sections, si, 1) }))}>
              ↓
            </IconBtn>
            <IconBtn
              title="Duplicate section"
              onClick={() => {
                const copy: Section = { ...sec, key: newKey('sec'), title: `${sec.title} (copy)`, steps: sec.steps.map((s) => ({ ...structuredClone(s), key: newKey('st') })) };
                update((c) => ({ ...c, sections: [...c.sections.slice(0, si + 1), copy, ...c.sections.slice(si + 1)] }));
              }}
            >
              ⧉
            </IconBtn>
            <IconBtn
              title="Delete section"
              danger
              onClick={() => {
                if (sec.steps.length && !confirm(`Delete section "${sec.title}" and its ${sec.steps.length} step(s)?`)) return;
                update((c) => ({ ...c, sections: c.sections.filter((_, i) => i !== si) }));
              }}
            >
              🗑
            </IconBtn>
          </div>
          <div className="space-y-2">
            {sec.steps.map((st, sti) => (
              <StepCard
                key={st.key}
                step={st}
                number={nums.get(st.key) ?? ''}
                open={open === st.key}
                onToggle={() => setOpen(open === st.key ? null : st.key)}
                onChange={(fn) => setStep(si, sti, fn)}
                onMove={(d) => setSection(si, (s) => ({ ...s, steps: move(s.steps, sti, d) }))}
                canUp={sti > 0}
                canDown={sti < sec.steps.length - 1}
                onDelete={() => {
                  if (!confirm(`Delete step ${nums.get(st.key)} "${st.title}"?`)) return;
                  setSection(si, (s) => ({ ...s, steps: s.steps.filter((_, j) => j !== sti) }));
                }}
                onInsertAfter={() => addStep(si, sti)}
                onDuplicate={() => {
                  const copy: Step = { ...structuredClone(st), key: newKey('st'), title: `${st.title} (copy)` };
                  setSection(si, (s) => ({ ...s, steps: [...s.steps.slice(0, sti + 1), copy, ...s.steps.slice(sti + 1)] }));
                  setOpen(copy.key);
                }}
                sections={content.sections.map((s, i) => ({ index: i, title: s.title }))}
                sectionIndex={si}
                onMoveToSection={(t) => moveStepToSection(si, sti, t)}
              />
            ))}
            <Button size="sm" variant="ghost" onClick={() => addStep(si)}>
              + Add step to “{sec.title}”
            </Button>
          </div>
        </section>
      ))}
      <Button onClick={addSection}>+ Add section</Button>
    </fieldset>
  );
}

function StepCard(props: {
  step: Step;
  number: string;
  open: boolean;
  onToggle: () => void;
  onChange: (fn: (s: Step) => Step) => void;
  onMove: (d: number) => void;
  canUp: boolean;
  canDown: boolean;
  onDelete: () => void;
  onInsertAfter: () => void;
  onDuplicate: () => void;
  sections: { index: number; title: string }[];
  sectionIndex: number;
  onMoveToSection: (target: number) => void;
}) {
  const { step, number, open, onChange } = props;
  const [preview, setPreview] = useState(false);
  const set = (patch: Partial<Step>) => onChange((s) => ({ ...s, ...patch }));

  return (
    <div className={cx('rounded-xl border bg-white', open ? 'border-indigo-300 shadow-md' : 'border-slate-200')}>
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" onClick={props.onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">{number}</span>
          <span className="truncate text-sm font-medium text-slate-900">{step.title || <i className="text-slate-400">Untitled step</i>}</span>
          <StepBadges step={step} />
          {step.inputs.length > 0 && <Badge>{step.inputs.length} field{step.inputs.length > 1 ? 's' : ''}</Badge>}
          <span className="ml-auto text-xs text-slate-400">{open ? '▲' : '▼'}</span>
        </button>
        <IconBtn title="Move step up" disabled={!props.canUp} onClick={() => props.onMove(-1)}>
          ↑
        </IconBtn>
        <IconBtn title="Move step down" disabled={!props.canDown} onClick={() => props.onMove(1)}>
          ↓
        </IconBtn>
        <IconBtn title="Delete step" danger onClick={props.onDelete}>
          🗑
        </IconBtn>
      </div>
      {open && (
        <div className="space-y-4 border-t border-slate-100 px-3 pb-4 pt-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Step title</span>
            <Input value={step.title} onChange={(e) => set({ title: e.target.value })} />
          </label>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Instructions (Markdown)</span>
              <button type="button" className="text-xs text-indigo-600 hover:underline" onClick={() => setPreview(!preview)}>
                {preview ? 'Edit' : 'Preview'}
              </button>
            </div>
            {preview ? (
              <div className="min-h-[5rem] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <MarkdownBody text={step.body || '_Nothing yet._'} />
              </div>
            ) : (
              <Textarea
                rows={5}
                value={step.body}
                onChange={(e) => set({ body: e.target.value })}
                placeholder={'What should the operator do? Use **bold** for values to set, and lists for sub-steps.'}
                className="font-mono text-[13px]"
              />
            )}
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={step.holdPoint} onChange={(e) => set({ holdPoint: e.target.checked })} />
              Hold point <span className="text-xs text-slate-400">(later steps wait for this sign-off)</span>
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={step.hazardous} onChange={(e) => set({ hazardous: e.target.checked })} />
              Hazardous operation
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Requirements this step verifies</span>
            <ListInput items={step.verifies ?? []} placeholder="e.g. SYS-001, EPS-012 (leave empty if none)" onChange={(v) => set({ verifies: v.length ? v : undefined })} />
          </label>

          <CalloutsEditor callouts={step.callouts} onChange={(callouts) => set({ callouts })} />
          <InputsEditor inputs={step.inputs} onChange={(inputs) => set({ inputs })} />
          <SignoffsEditor signoffs={step.signoffs} onChange={(signoffs) => set({ signoffs })} />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              Move to section
              <Select
                className="w-auto py-1 text-xs"
                value={props.sectionIndex}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  if (t !== props.sectionIndex) props.onMoveToSection(t);
                }}
              >
                {props.sections.map((s) => (
                  <option key={s.index} value={s.index}>
                    {s.index + 1}. {s.title}
                  </option>
                ))}
              </Select>
            </div>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={props.onDuplicate}>
                ⧉ Duplicate step
              </Button>
              <Button size="sm" variant="ghost" onClick={props.onInsertAfter}>
                + Insert step after
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function SubHead({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center justify-between">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{children}</span>
      {action}
    </div>
  );
}

function CalloutsEditor({ callouts, onChange }: { callouts: Callout[]; onChange: (c: Callout[]) => void }) {
  return (
    <div>
      <SubHead
        action={
          <Button size="sm" variant="ghost" onClick={() => onChange([...callouts, { level: 'caution', text: '' }])}>
            + Note / caution / warning
          </Button>
        }
      >
        Notes, cautions &amp; warnings
      </SubHead>
      <div className="space-y-2">
        {callouts.map((c, i) => (
          <div key={i} className="flex items-start gap-2">
            <Select
              className="w-32 shrink-0"
              value={c.level}
              onChange={(e) => onChange(callouts.map((x, j) => (j === i ? { ...x, level: e.target.value as Callout['level'] } : x)))}
            >
              <option value="note">Note</option>
              <option value="caution">Caution</option>
              <option value="warning">Warning</option>
            </Select>
            <Input
              value={c.text}
              placeholder="Text"
              onChange={(e) => onChange(callouts.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
              className={cx(!c.text.trim() && 'ring-red-300')}
            />
            <IconBtn title="Remove" danger onClick={() => onChange(callouts.filter((_, j) => j !== i))}>
              ✕
            </IconBtn>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Number input that keeps the user's text while typing, emitting number | undefined. */
function NumInput({ value, onChange, placeholder, className }: { value: number | undefined; onChange: (v: number | undefined) => void; placeholder?: string; className?: string }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => {
    const parsed = text.trim() === '' ? undefined : Number(text);
    if (parsed !== value && !(Number.isNaN(parsed as number) && value === undefined)) setText(value === undefined ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const bad = text.trim() !== '' && !Number.isFinite(Number(text));
  return (
    <input
      inputMode="decimal"
      className={cx(inputCls, 'px-2 py-1.5', bad && 'ring-red-400', className)}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim();
        if (t === '') onChange(undefined);
        else if (Number.isFinite(Number(t))) onChange(Number(t));
      }}
    />
  );
}

function InputsEditor({ inputs, onChange }: { inputs: InputField[]; onChange: (i: InputField[]) => void }) {
  const setAt = (i: number, patch: Partial<InputField>) => onChange(inputs.map((x, j) => (j === i ? clean({ ...x, ...patch }) : x)));
  return (
    <div>
      <SubHead
        action={
          <Button size="sm" variant="ghost" onClick={() => onChange([...inputs, { key: newKey('in'), label: 'Measurement', type: 'number', required: true }])}>
            + Data field
          </Button>
        }
      >
        Data to record
      </SubHead>
      {inputs.length === 0 && <p className="text-xs text-slate-400">No data fields. Add measurements, checkboxes, choices, text or photos the operator must record.</p>}
      <div className="space-y-2">
        {inputs.map((f, i) => (
          <div key={f.key} className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5">
            <div className="grid grid-cols-12 gap-2">
              <Input className="col-span-12 sm:col-span-6" value={f.label} placeholder="Label, e.g. 3V3 rail (TP10)" onChange={(e) => setAt(i, { label: e.target.value })} />
              <Select className="col-span-6 sm:col-span-3" value={f.type} onChange={(e) => setAt(i, { type: e.target.value as InputField['type'] })}>
                <option value="number">Number</option>
                <option value="text">Text</option>
                <option value="checkbox">Checkbox</option>
                <option value="select">Choice list</option>
                <option value="photo">Photo or file</option>
                <option value="calc">Calculated</option>
                <option value="timer">Timer</option>
              </Select>
              <div className="col-span-6 flex items-center justify-end gap-1 sm:col-span-3">
                <label className="mr-auto flex items-center gap-1 text-xs text-slate-600 sm:mr-1">
                  <input type="checkbox" checked={f.required} onChange={(e) => setAt(i, { required: e.target.checked })} /> Required
                </label>
                <IconBtn title="Move up" disabled={i === 0} onClick={() => onChange(move(inputs, i, -1))}>
                  ↑
                </IconBtn>
                <IconBtn title="Move down" disabled={i === inputs.length - 1} onClick={() => onChange(move(inputs, i, 1))}>
                  ↓
                </IconBtn>
                <IconBtn title="Remove field" danger onClick={() => onChange(inputs.filter((_, j) => j !== i))}>
                  ✕
                </IconBtn>
              </div>
            </div>
            {f.type === 'calc' && <FormulaInput inputs={inputs} at={i} onChange={(formula) => setAt(i, { formula })} />}
            {(f.type === 'number' || f.type === 'calc' || f.type === 'timer') && (
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <LabeledMini label="Unit">
                  {f.type === 'timer' ? (
                    <Select className="w-full py-1.5" value={f.unit} onChange={(e) => setAt(i, { unit: e.target.value })}>
                      <option value="s">s</option>
                      <option value="min">min</option>
                      <option value="h">h</option>
                    </Select>
                  ) : (
                    <input className={cx(inputCls, 'px-2 py-1.5')} value={f.unit ?? ''} placeholder="V" onChange={(e) => setAt(i, { unit: e.target.value || undefined })} />
                  )}
                </LabeledMini>
                <LabeledMini label="Min">
                  <NumInput value={f.min} onChange={(v) => setAt(i, { min: v })} />
                </LabeledMini>
                <LabeledMini label="Max">
                  <NumInput value={f.max} onChange={(v) => setAt(i, { max: v })} />
                </LabeledMini>
                <LabeledMini label="Nominal">
                  <NumInput value={f.nominal} onChange={(v) => setAt(i, { nominal: v })} />
                </LabeledMini>
                {f.type === 'number' && (
                  <LabeledMini label="Live channel">
                    <input className={cx(inputCls, 'px-2 py-1.5 font-mono text-xs')} value={f.channel ?? ''} placeholder="eps.vbat" onChange={(e) => setAt(i, { channel: e.target.value.trim() || undefined })} />
                  </LabeledMini>
                )}
                <LabeledMini label="Measurement name (compares runs of one unit)" className="col-span-2 sm:col-span-3">
                  <input
                    className={cx(inputCls, 'px-2 py-1.5 font-mono text-xs')}
                    value={f.metric ?? ''}
                    placeholder="eps.3v3"
                    title="Use the same name in every procedure that measures this. Letters, digits and . _ : / -"
                    onChange={(e) => setAt(i, { metric: e.target.value.replace(/[^\w.:/-]/g, '') || undefined, ...(e.target.value ? {} : { maxShiftPct: undefined }) })}
                  />
                </LabeledMini>
                {f.metric && (
                  <LabeledMini label="Max change from baseline (%)" className="col-span-2">
                    <NumInput value={f.maxShiftPct} onChange={(v) => setAt(i, { maxShiftPct: v })} placeholder="no limit" />
                  </LabeledMini>
                )}
              </div>
            )}
            {f.type === 'select' && (
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <LabeledMini label="Options (comma-separated)" className="sm:col-span-2">
                  <OptionsInput options={f.options ?? []} onChange={(options) => setAt(i, { options, expected: f.expected && options.includes(f.expected) ? f.expected : undefined })} />
                </LabeledMini>
                <LabeledMini label="Expected (passing) option">
                  <Select className="py-1.5" value={f.expected ?? ''} onChange={(e) => setAt(i, { expected: e.target.value || undefined })}>
                    <option value="">— any (recorded only) —</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </Select>
                </LabeledMini>
              </div>
            )}
            {f.type === 'text' && (
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <LabeledMini label="Live channel">
                  <input className={cx(inputCls, 'px-2 py-1.5 font-mono text-xs')} value={f.channel ?? ''} placeholder="optional" onChange={(e) => setAt(i, { channel: e.target.value.trim() || undefined })} />
                </LabeledMini>
              </div>
            )}
            {describeLimits(f) && <p className="mt-1.5 text-xs text-slate-500">Pass criterion: {describeLimits(f)}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Drop properties that don't apply to the field's type, so the saved JSON stays tidy. */
function clean(f: InputField): InputField {
  const out: InputField = { key: f.key, label: f.label, type: f.type, required: f.required };
  if (f.type === 'calc') out.formula = f.formula ?? '';
  if (f.type === 'number' || f.type === 'calc' || f.type === 'timer') {
    if (f.metric) out.metric = f.metric;
    if (f.metric && f.maxShiftPct !== undefined) out.maxShiftPct = f.maxShiftPct;
    if (f.type === 'timer') out.unit = ['s', 'min', 'h'].includes(f.unit ?? '') ? f.unit : 'min';
    else if (f.unit) out.unit = f.unit;
    if (f.min !== undefined) out.min = f.min;
    if (f.max !== undefined) out.max = f.max;
    if (f.nominal !== undefined) out.nominal = f.nominal;
  }
  if (f.type === 'select') {
    out.options = f.options ?? [];
    if (f.expected) out.expected = f.expected;
  }
  if ((f.type === 'number' || f.type === 'text') && f.channel) out.channel = f.channel;
  return out;
}

/** A formula shown with field labels, stored with field keys, so renaming a field never breaks it. */
function FormulaInput({ inputs, at, onChange }: { inputs: InputField[]; at: number; onChange: (formula: string) => void }) {
  const stored = inputs[at].formula ?? '';
  const [text, setText] = useState(formulaToText(stored, inputs));
  const parsed = formulaFromText(text, inputs, at);
  useEffect(() => {
    if (parsed.formula !== stored) setText(formulaToText(stored, inputs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);
  const above = inputs.slice(0, at).filter((f) => f.type === 'number' || f.type === 'calc');
  const check = checkFormula(parsed.formula);
  const problem = !text.trim()
    ? ''
    : parsed.unknown.length
      ? `No number called "${parsed.unknown.join('", "')}" above this field (or two fields share that label).`
      : 'error' in check
        ? check.error
        : '';
  const put = (t: string) => {
    setText(t);
    onChange(formulaFromText(t, inputs, at).formula);
  };
  return (
    <div className="mt-2">
      <LabeledMini label="Formula">
        <input className={cx(inputCls, 'px-2 py-1.5 font-mono text-xs', problem && 'ring-red-400')} value={text} placeholder="100 * [Output power] / [Input power]" onChange={(e) => put(e.target.value)} />
      </LabeledMini>
      {problem && <p className="mt-1 text-xs text-red-600">{problem}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
        {above.length ? 'Insert:' : 'Add the measurements it uses above this field first.'}
        {above.map((f) => (
          <button key={f.key} type="button" className="rounded bg-slate-200/70 px-1.5 py-0.5 text-slate-700 hover:bg-indigo-100" onClick={() => put(`${text}${text && !text.endsWith(' ') ? ' ' : ''}${formulaToText(`{${f.key}}`, inputs)}`)}>
            {f.label}
          </button>
        ))}
        {above.length > 0 && <span>· + − * / ^ ( ) abs sqrt ln log10 exp min max avg</span>}
      </div>
    </div>
  );
}

function ListInput({ items, onChange, placeholder }: { items: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(items.join(', '));
  const split = (t: string) => [...new Set(t.split(/[,;\s]+/).filter(Boolean))];
  useEffect(() => {
    if (split(text).join(' ') !== items.join(' ')) setText(items.join(', '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  return (
    <Input
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        onChange(split(e.target.value));
      }}
    />
  );
}

function OptionsInput({ options, onChange }: { options: string[]; onChange: (o: string[]) => void }) {
  const [text, setText] = useState(options.join(', '));
  useEffect(() => {
    const parsed = text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.join('\u0000') !== options.join('\u0000')) setText(options.join(', '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options]);
  return (
    <input
      className={cx(inputCls, 'px-2 py-1.5')}
      value={text}
      placeholder="Yes, No"
      onChange={(e) => {
        setText(e.target.value);
        onChange(
          e.target.value
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}

function LabeledMini({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-0.5 block text-[11px] font-medium text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function SignoffsEditor({ signoffs, onChange }: { signoffs: Signoff[]; onChange: (s: Signoff[]) => void }) {
  return (
    <div>
      <SubHead
        action={
          signoffs.length < 6 && (
            <Button size="sm" variant="ghost" onClick={() => onChange([...signoffs, { key: newKey('so'), role: 'qa' }])}>
              + Sign-off
            </Button>
          )
        }
      >
        Sign-offs (in order)
      </SubHead>
      <div className="space-y-2">
        {signoffs.map((s, i) => (
          <div key={s.key} className="flex items-center gap-2">
            <span className="w-5 text-right text-xs text-slate-400">{i + 1}.</span>
            <Select className="w-44 shrink-0" value={s.role} onChange={(e) => onChange(signoffs.map((x, j) => (j === i ? { ...x, role: e.target.value as Signoff['role'] } : x)))}>
              {SIGNOFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
            <Input
              placeholder="Label (optional), e.g. Witness"
              value={s.label ?? ''}
              onChange={(e) => onChange(signoffs.map((x, j) => (j === i ? { ...x, label: e.target.value || undefined } : x)))}
            />
            <IconBtn title="Remove sign-off" danger disabled={signoffs.length <= 1} onClick={() => onChange(signoffs.filter((_, j) => j !== i))}>
              ✕
            </IconBtn>
          </div>
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-400">Each slot must be signed by a different person holding that role. QA signatures require password re-entry.</p>
    </div>
  );
}
