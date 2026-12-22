// Import a procedure written as plain Markdown (e.g. pasted from a Google Doc or
// Word file) into structured content. Deliberately forgiving: anything it does
// not recognise becomes step instructions.
//
//   ## Section title
//   ### Step title [hold] [hazard]
//   Instructions in Markdown…
//   > CAUTION: Never …            (also NOTE: / WARNING:)
//   - Measure: 3V3 rail = 3.135..3.465 V     number with min..max and unit
//   - Measure: Board temperature <= 60 °C    or >= / < / > ; "≈ 5 V" sets nominal
//   - Measure: Supply current (mA)           no limits, unit in brackets
//   - Check: Wrist strap tester shows PASS   checkbox
//   - Choose: Beacon decodes (Yes|No) = Yes  choice with expected answer
//   - Text: Serial number                    free text
//   - Photo: Board top side                  photo
//   - Channel: eps.vbat                      binds the previous measurement to a telemetry channel
//   - Sign: operator, qa                     sign-off roles in order (default: operator)
import { newKey, ProcedureContent, type InputField, type SignoffRole, type Step } from './schema.ts';

export interface ImportResult {
  content: ProcedureContent | null;
  title: string | null;
  warnings: string[];
  errors: string[];
  stats: { sections: number; steps: number; inputs: number };
}

const ROLE_WORDS: Record<string, SignoffRole> = {
  operator: 'operator',
  op: 'operator',
  performer: 'operator',
  technician: 'operator',
  qa: 'qa',
  quality: 'qa',
  inspector: 'qa',
  conductor: 'conductor',
  tc: 'conductor',
  'test conductor': 'conductor',
  approver: 'approver',
};

function num(s: string): number | undefined {
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

/** Parse "Label = 3.1..3.5 V", "Label <= 60 °C", "Label (mA)", "Label ≈ 5 V". */
export function parseMeasure(spec: string): Omit<InputField, 'key'> {
  const f: any = { type: 'number', required: true };
  let label = spec.trim();
  const NUM = '[-+]?\\d[\\d,]*(?:\\.\\d+)?(?:[eE][-+]?\\d+)?';
  let m = label.match(new RegExp(`^(.*?)\\s*(?:=|:)\\s*(${NUM})\\s*(?:\\.\\.|–|—|to)\\s*(${NUM})\\s*(.*)$`));
  if (m) {
    label = m[1];
    f.min = num(m[2]);
    f.max = num(m[3]);
    if (m[4].trim()) f.unit = m[4].trim();
  } else if ((m = label.match(new RegExp(`^(.*?)\\s*(<=|≤|<|>=|≥|>)\\s*(${NUM})\\s*(.*)$`)))) {
    label = m[1];
    if (/[<≤]/.test(m[2])) f.max = num(m[3]);
    else f.min = num(m[3]);
    if (m[4].trim()) f.unit = m[4].trim();
  } else if ((m = label.match(new RegExp(`^(.*?)\\s*(?:≈|~|nominal)\\s*(${NUM})\\s*(.*)$`)))) {
    label = m[1];
    f.nominal = num(m[2]);
    if (m[3].trim()) f.unit = m[3].trim();
  } else if ((m = label.match(/^(.*?)\s*\(([^()]{1,12})\)\s*$/))) {
    label = m[1];
    f.unit = m[2].trim();
  }
  f.label = label.replace(/[:=\s]+$/, '').trim() || 'Value';
  return f;
}

export function importMarkdown(md: string): ImportResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let title: string | null = null;
  const sections: { key: string; title: string; steps: Step[] }[] = [];
  let section: (typeof sections)[number] | null = null;
  let step: (Step & { _body: string[] }) | null = null;
  let lastInput: InputField | null = null;

  const ensureSection = () => {
    if (!section) {
      section = { key: newKey('sec'), title: 'Procedure', steps: [] };
      sections.push(section);
    }
    return section;
  };
  const finishStep = () => {
    if (!step) return;
    step.body = step._body.join('\n').replace(/^\n+|\n+$/g, '');
    delete (step as any)._body;
    if (!step.signoffs.length) step.signoffs = [{ key: 'op', role: 'operator' }];
    step = null;
    lastInput = null;
  };
  const newStep = (rawTitle: string) => {
    finishStep();
    let t = rawTitle.trim();
    const hold = /\[(hold|hold point)\]/i.test(t) || /\bHOLD POINT\b/.test(t);
    const hazard = /\[(hazard|hazardous|danger)\]/i.test(t);
    t = t.replace(/\[(hold point|hold|hazardous|hazard|danger)\]/gi, '').replace(/^\d+(\.\d+)*[.)]?\s+/, '').trim();
    step = { key: newKey('s'), title: t || 'Untitled step', body: '', callouts: [], inputs: [], signoffs: [], holdPoint: hold, hazardous: hazard, _body: [] };
    ensureSection().steps.push(step);
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^#\s+(.+)/))) {
      if (!title) title = m[1].trim();
      continue;
    }
    if ((m = line.match(/^##\s+(.+)/))) {
      finishStep();
      section = { key: newKey('sec'), title: m[1].replace(/^\d+[.)]?\s+/, '').trim(), steps: [] };
      sections.push(section);
      continue;
    }
    if ((m = line.match(/^#{3,6}\s+(.+)/))) {
      newStep(m[1]);
      continue;
    }
    if (!step) {
      if (line.trim()) {
        // text before the first step: treat numbered lines as steps, ignore other preamble
        if ((m = line.match(/^\s*\d+[.)]\s+(.+)/))) newStep(m[1]);
        else if (line.trim() && !/^\s*[-*]/.test(line)) warnings.push(`Ignored text before the first step: "${line.trim().slice(0, 60)}"`);
      }
      if (!step) continue;
      continue;
    }
    const s: Step & { _body: string[] } = step;
    if ((m = line.match(/^\s*>\s*(NOTE|CAUTION|WARNING)\s*[:\-–]\s*(.+)/i))) {
      s.callouts.push({ level: m[1].toLowerCase() as 'note' | 'caution' | 'warning', text: m[2].trim() });
      continue;
    }
    if ((m = line.match(/^\s*[-*]\s*(?:\[\s?[xX ]?\]\s*)?(Measure|Measurement|Record|Check|Confirm|Verify|Choose|Select|Text|Photo|Picture|Channel|Sign|Signoff|Sign-off|Signoffs)\s*:\s*(.+)$/i))) {
      const kind = m[1].toLowerCase();
      const spec = m[2].trim();
      const key = () => {
        const base = spec.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'v';
        let k = base;
        let i = 2;
        while (s.inputs.some((x) => x.key === k)) k = `${base}-${i++}`;
        return k;
      };
      if (kind === 'measure' || kind === 'measurement' || kind === 'record') {
        lastInput = { key: key(), ...parseMeasure(spec) } as InputField;
        s.inputs.push(lastInput);
      } else if (kind === 'check' || kind === 'confirm' || kind === 'verify') {
        lastInput = { key: key(), label: spec, type: 'checkbox', required: true } as InputField;
        s.inputs.push(lastInput);
      } else if (kind === 'choose' || kind === 'select') {
        const cm = spec.match(/^(.*?)\s*\(([^)]+)\)\s*(?:=\s*(.+))?$/);
        if (cm) {
          const options = cm[2].split(/[|/,]/).map((x) => x.trim()).filter(Boolean);
          const expected = cm[3]?.trim();
          if (expected && !options.includes(expected)) warnings.push(`Step "${s.title}": expected answer "${expected}" is not one of the options.`);
          lastInput = { key: key(), label: cm[1].trim(), type: 'select', required: true, options, ...(expected && options.includes(expected) ? { expected } : {}) } as InputField;
        } else {
          warnings.push(`Step "${s.title}": "Choose:" needs options in brackets, e.g. Choose: Result (Pass|Fail) = Pass. Imported as text.`);
          lastInput = { key: key(), label: spec, type: 'text', required: true } as InputField;
        }
        s.inputs.push(lastInput);
      } else if (kind === 'text') {
        lastInput = { key: key(), label: spec, type: 'text', required: true } as InputField;
        s.inputs.push(lastInput);
      } else if (kind === 'photo' || kind === 'picture') {
        lastInput = { key: key(), label: spec, type: 'photo', required: true } as InputField;
        s.inputs.push(lastInput);
      } else if (kind === 'channel') {
        if (lastInput && lastInput.type === 'number') lastInput.channel = spec.split(/\s/)[0];
        else warnings.push(`Step "${s.title}": "Channel:" must follow a Measure line.`);
      } else {
        const roles: SignoffRole[] = [];
        for (const w of spec.split(/[,;+&]|\band\b|\bthen\b/)) {
          const r = ROLE_WORDS[w.trim().toLowerCase()];
          if (r) roles.push(r);
          else if (w.trim()) warnings.push(`Step "${s.title}": unknown sign-off role "${w.trim()}" (use operator, qa, conductor, approver).`);
        }
        s.signoffs = roles.map((role, i) => ({ key: `${role}${roles.slice(0, i).filter((x) => x === role).length || ''}`, role }));
      }
      continue;
    }
    if (/^\s*(HOLD POINT|\[hold\])\s*$/i.test(line)) {
      s.holdPoint = true;
      continue;
    }
    s._body.push(line);
  }
  finishStep();

  const nonEmpty = sections.filter((x) => x.steps.length);
  if (sections.length !== nonEmpty.length) warnings.push(`${sections.length - nonEmpty.length} empty section(s) were dropped.`);
  const stats = { sections: nonEmpty.length, steps: nonEmpty.reduce((n, x) => n + x.steps.length, 0), inputs: nonEmpty.reduce((n, x) => n + x.steps.reduce((k, st) => k + st.inputs.length, 0), 0) };
  if (!stats.steps) {
    errors.push('No steps found. Start each step with "### Step title" (and sections with "## Section").');
    return { content: null, title, warnings, errors, stats };
  }
  const parsed = ProcedureContent.safeParse({ sections: nonEmpty });
  if (!parsed.success) {
    errors.push(...parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    return { content: null, title, warnings, errors, stats };
  }
  return { content: parsed.data, title, warnings, errors, stats };
}

export const IMPORT_EXAMPLE = `# Reaction Wheel Functional Test

## Setup
### Verify ESD controls
Put on a grounded wrist strap and test it.
- Check: Wrist-strap tester shows PASS

### Record environment
- Measure: Room temperature = 18..28 °C
- Measure: Relative humidity = 30..60 %RH

## Test
### Spin-up to 3000 rpm [hazard]
> CAUTION: Keep hands clear of the wheel while it is spinning.
Command **RW_SET_SPEED 3000** and wait 30 s.
- Measure: Wheel speed = 2950..3050 rpm
- Channel: adcs.rw_speed
- Measure: Bus current <= 450 mA
- Choose: Abnormal noise or vibration (No|Yes) = No
- Sign: operator, qa

### Inspection [hold]
- Photo: Wheel and mounting after test
- Sign: qa
`;
