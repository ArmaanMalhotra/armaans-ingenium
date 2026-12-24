// Read-only rendering of procedure content (also used as the editor's preview).
import Markdown from 'react-markdown';
import { TIMES } from '../../../shared/formula.ts';
import type { Callout, InputField, ProcedureContent, Step } from '../../../shared/schema.ts';
import { stepNumbers } from '../../../shared/schema.ts';
import { describeLimits } from '../../../shared/limits.ts';
import { formulaToText } from '../../../shared/formula.ts';
import { ROLE_LABELS } from '../../session.tsx';
import { Badge, cx } from '../../ui.tsx';

const CALLOUT: Record<Callout['level'], { cls: string; label: string; icon: string }> = {
  note: { cls: 'border-sky-200 bg-sky-50 text-sky-900', label: 'Note', icon: 'ℹ' },
  caution: { cls: 'border-amber-300 bg-amber-50 text-amber-900', label: 'Caution', icon: '⚠' },
  warning: { cls: 'border-red-300 bg-red-50 text-red-900', label: 'Warning', icon: '⛔' },
};

export function CalloutBox({ c }: { c: Callout }) {
  const s = CALLOUT[c.level];
  return (
    <div className={cx('flex gap-2 rounded-lg border px-3 py-2 text-sm', s.cls)}>
      <span aria-hidden>{s.icon}</span>
      <div>
        <span className="font-semibold uppercase tracking-wide">{s.label}: </span>
        {c.text}
      </div>
    </div>
  );
}

/** Step text as people write it: Markdown, but V*I stays a multiplication. */
export const StepText = ({ text }: { text: string }) => <Markdown>{text.replace(TIMES, '\\*')}</Markdown>;

export function MarkdownBody({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div className="prose-step text-sm leading-relaxed text-slate-700">
      <StepText text={text} />
    </div>
  );
}

const TYPE_LABEL: Record<InputField['type'], string> = { number: 'Number', text: 'Text', checkbox: 'Checkbox', select: 'Choice', photo: 'Photo or file', calc: 'Calculated', timer: 'Timer' };

export function InputsTable({ inputs }: { inputs: InputField[] }) {
  if (!inputs.length) return null;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="min-w-full text-xs">
        <thead className="bg-slate-50 text-left text-slate-500">
          <tr>
            <th className="px-2.5 py-1.5 font-semibold">Data to record</th>
            <th className="px-2.5 py-1.5 font-semibold">Type</th>
            <th className="px-2.5 py-1.5 font-semibold">Limits / expected</th>
            <th className="px-2.5 py-1.5 font-semibold">Live channel</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {inputs.map((f) => (
            <tr key={f.key}>
              <td className="px-2.5 py-1.5 text-slate-800">
                {f.label}
                {!f.required && <span className="ml-1 text-slate-400">(optional)</span>}
                {f.type === 'calc' && <div className="font-mono text-[11px] text-slate-500">= {formulaToText(f.formula ?? '', inputs)}</div>}
                {f.metric && <div className="font-mono text-[11px] text-slate-400">{f.metric}</div>}
              </td>
              <td className="px-2.5 py-1.5 text-slate-600">
                {TYPE_LABEL[f.type]}
                {f.unit ? ` · ${f.unit}` : ''}
                {f.type === 'select' && f.options?.length ? <div className="text-slate-400">{f.options.join(' / ')}</div> : null}
              </td>
              <td className="px-2.5 py-1.5 font-medium text-slate-700">{describeLimits(f) || <span className="font-normal text-slate-400">recorded only</span>}</td>
              <td className="px-2.5 py-1.5">{f.channel ? <Badge color="indigo">📡 {f.channel}</Badge> : <span className="text-slate-300">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StepBadges({ step }: { step: Step }) {
  return (
    <>
      {step.holdPoint && <Badge color="amber">Hold point</Badge>}
      {step.hazardous && <Badge color="red">Hazardous</Badge>}
      {step.verifies?.map((v) => (
        <Badge key={v} color="blue">
          Verifies {v}
        </Badge>
      ))}
    </>
  );
}

export function SignoffList({ step }: { step: Step }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
      <span>Sign-off:</span>
      {step.signoffs.map((s) => (
        <Badge key={s.key} color={s.role === 'qa' ? 'purple' : s.role === 'conductor' ? 'blue' : 'gray'}>
          {s.label || ROLE_LABELS[s.role] || s.role}
        </Badge>
      ))}
    </div>
  );
}

export function StepView({ step, number, highlight }: { step: Step; number: string; highlight?: 'added' | 'modified' | null }) {
  return (
    <div
      className={cx(
        'rounded-xl border bg-white p-4',
        step.hazardous ? 'border-red-200' : 'border-slate-200',
        highlight === 'added' && 'ring-2 ring-emerald-300',
        highlight === 'modified' && 'ring-2 ring-amber-300',
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">{number}</span>
        <h4 className="flex-1 text-sm font-semibold text-slate-900">{step.title}</h4>
        <div className="flex gap-1">
          <StepBadges step={step} />
          {highlight === 'added' && <Badge color="green">New</Badge>}
          {highlight === 'modified' && <Badge color="amber">Changed</Badge>}
        </div>
      </div>
      {step.holdPoint && (
        <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">Hold point: later steps cannot start until this step is signed.</p>
      )}
      <div className="mt-2 space-y-2">
        {step.callouts.map((c, i) => (
          <CalloutBox key={i} c={c} />
        ))}
        <MarkdownBody text={step.body} />
        <InputsTable inputs={step.inputs} />
        <SignoffList step={step} />
      </div>
    </div>
  );
}

export function ContentView({ content, highlights }: { content: ProcedureContent; highlights?: Map<string, 'added' | 'modified'> }) {
  const nums = stepNumbers(content);
  if (!content.sections.length) return <p className="text-sm text-slate-500">This version has no sections.</p>;
  return (
    <div className="space-y-6">
      {content.sections.map((sec, si) => (
        <section key={sec.key}>
          <h3 className="mb-2 flex items-center gap-2 text-base font-semibold text-slate-900">
            <span className="text-slate-400">{si + 1}.</span> {sec.title}
          </h3>
          <div className="space-y-3">
            {sec.steps.length === 0 && <p className="text-sm text-slate-400">No steps in this section.</p>}
            {sec.steps.map((st) => (
              <StepView key={st.key} step={st} number={nums.get(st.key) ?? ''} highlight={highlights?.get(st.key) ?? null} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
