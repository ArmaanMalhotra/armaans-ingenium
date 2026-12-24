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
//   - Metric: eps.vbat.rest                  names the previous measurement so runs can be compared
//   - Shift: 10 %                            fail if it moves more than this from the baseline run
//   - Calc: Efficiency = 100 * [Vout] * [Iout] / ([Vin] * [Iin]) | 80..100 %
//                                            calculated from measurements above it, with optional limits
//   - Timer: Dwell >= 3 h                    Start and Stop buttons; the elapsed time is checked
//   - Verifies: SYS-001, EPS-012            requirement IDs this step gives evidence for
//   - Sign: operator, qa                     sign-off roles in order (default: operator)
import { newKey, ProcedureContent, type InputField, type SignoffRole, type Step } from './schema.ts';
import { ambiguousComma, parseNumber } from './limits.ts';
import { checkFormula } from './formula.ts';
import { isUnit, limitParts, powersOfTen, type Limits } from './office.ts';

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
  return parseNumber(s) ?? undefined;
}

/** Parse "Label = 3.1..3.5 V", "Label <= 60 °C", "Label (mA)", "Label ≈ 5 V". */
export function parseMeasure(spec: string): Omit<InputField, 'key'> {
  const text = powersOfTen(spec.replace(/\s+/g, ' ').trim());
  const f: any = { type: 'number', required: true };
  const NUM = '[-+−]?(?:\\d[\\d,]*(?:\\.\\d+)?|\\.\\d+)(?:[eE][-+]?\\d+)?';
  const done = (label: string, l?: Limits | null) => {
    if (l?.min !== undefined) f.min = l.min;
    if (l?.max !== undefined) f.max = l.max;
    if (l?.unit) f.unit = l.unit;
    f.label = label.replace(/[:=\s]+$/, '').trim() || 'Value';
    return f;
  };
  // "3.1 V <= Vbus <= 3.5 V"
  let m = text.match(new RegExp(`^(${NUM}[^<>≤≥=]*?)\\s*(?:<=|≤|<)\\s*([^<>≤≥=]+?)\\s*(?:<=|≤|<)\\s*(${NUM}.*)$`));
  if (m) {
    const l = limitParts(`>= ${m[1]} and <= ${m[3]}`);
    if (l) return done(m[2], l);
  }
  if ((m = text.match(/^(.*?)\s*(?:[=:]\s*)?((?:<=|≤|<|>=|≥|>)\s*[-+−.\d].*)$/)) || (m = text.match(/^(.*?)\s*[=:]\s*([-+−.\d].*)$/))) {
    const l = limitParts(m[2]);
    if (l) return done(m[1], l);
    // Not understood: keep the words, so whoever runs the step still sees them.
    return done(text.replace(/[=<>≤≥]\s*$/, ''));
  }
  if ((m = text.match(new RegExp(`^(.*?)\\s*(?:≈|~|nominal)\\s*(${NUM})\\s*(.*)$`))) && isUnit(m[3].trim())) {
    f.nominal = num(m[2]);
    if (m[3].trim()) f.unit = m[3].trim();
    return done(m[1]);
  }
  if ((m = text.match(/^(.*?)\s*\(([^()]{1,12})\)\s*$/))) {
    f.unit = m[2].trim();
    return done(m[1]);
  }
  return done(text);
}

const CALLOUT = /^\s*>\s*(NOTE|CAUTION|WARNING)\s*[:\-–]\s*(.+)/i;
const FIELD = /^\s*[-*]\s*(?:\[\s?[xX ]?\]\s*)?(Measure|Measurement|Record|Check|Confirm|Verify|Choose|Select|Text|Photo|Picture|Channel|Timer|Metric|Shift|Verifies|Calc|Calculate|Sign|Signoff|Sign-off|Signoffs)\s*:\s*(.+)$/i;
export function importMarkdown(md: string): ImportResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let title: string | null = null;
  const sections: { key: string; title: string; steps: Step[] }[] = [];
  let section: (typeof sections)[number] | null = null;
  let step: (Step & { _body: string[] }) | null = null;
  let lastInput: InputField | null = null;
  let intro: string[] = []; // text between a section heading and its first step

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
    for (const l of intro) {
      const c = l.match(CALLOUT);
      if (c) step.callouts.push({ level: c[1].toLowerCase() as 'note' | 'caution' | 'warning', text: c[2].trim() });
      else step._body.push(l);
    }
    if (step._body.length) step._body.push('');
    intro = [];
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
      if (intro.length) warnings.push(`Ignored text in a section without steps: "${intro[0].slice(0, 60)}"`);
      intro = [];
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
        // An introduction such as "Work at an ESD bench" stays with the first step it applies to.
        else if (section && !FIELD.test(line)) intro.push(line);
        else if (!/^\s*[-*]\s*$/.test(line)) warnings.push(`Ignored text before the first step: "${line.trim().slice(0, 60)}"`);
      }
      if (!step) continue;
      continue;
    }
    const s: Step & { _body: string[] } = step;
    if ((m = line.match(CALLOUT))) {
      s.callouts.push({ level: m[1].toLowerCase() as 'note' | 'caution' | 'warning', text: m[2].trim() });
      continue;
    }
    if ((m = line.match(FIELD))) {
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
        // Anything after "=" was meant as a limit. If it was not read as one, say so.
        if (/[=<>≤≥±]|:\s*[-+.]?\d/.test(spec) && lastInput.min === undefined && lastInput.max === undefined && !(spec.match(/[-+]?\d[\d,.]*/g) ?? []).some((t) => ambiguousComma(t.replace(/\.+$/, '')))) warnings.push(`Step "${s.title}": the limit in "${spec}" was not understood. It was NOT imported.`);
        const comma = (spec.match(/[-+]?\d[\d,.]*/g) ?? []).find((t) => ambiguousComma(t.replace(/\.+$/, '')));
        if (comma) warnings.push(`Step "${s.title}": "${spec}" has a comma that could be a decimal point (${comma.replace(/\.+$/, '')}). That limit was NOT imported. Write decimals with a point, then check the limits.`);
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
      } else if (kind === 'timer') {
        const f: any = { ...parseMeasure(spec), type: 'timer', key: key() };
        const u = { s: 's', sec: 's', second: 's', seconds: 's', min: 'min', minute: 'min', minutes: 'min', h: 'h', hr: 'h', hour: 'h', hours: 'h' }[String(f.unit ?? 'min').toLowerCase()];
        if (!u) warnings.push(`Step "${s.title}": timer "${f.label}" counts in s, min or h, not "${f.unit}". It was NOT imported.`);
        else s.inputs.push((lastInput = { ...f, unit: u }));
      } else if (kind === 'verifies') {
        s.verifies = [...new Set([...(s.verifies ?? []), ...spec.split(/[,;\s]+/).filter(Boolean)])];
      } else if (kind === 'metric') {
        const name = spec.split(/\s/)[0];
        if (!lastInput || !['number', 'calc', 'timer'].includes(lastInput.type)) warnings.push(`Step "${s.title}": "Metric:" must follow a Measure or Calc line.`);
        else if (!/^[\w.:/-]{1,100}$/.test(name)) warnings.push(`Step "${s.title}": measurement name "${name}" was ignored (use letters, digits and . _ : / -).`);
        else lastInput.metric = name;
      } else if (kind === 'shift') {
        const pct = parseNumber(spec.replace(/^[±\s]+|\s*%.*$/g, ''));
        if (!lastInput || (lastInput.type !== 'number' && lastInput.type !== 'calc') || !lastInput.metric) warnings.push(`Step "${s.title}": "Shift:" must follow a "Metric:" line.`);
        else if (pct === null || pct <= 0 || pct > 1000) warnings.push(`Step "${s.title}": shift limit "${spec}" was not understood. It was NOT imported.`);
        else lastInput.maxShiftPct = pct;
      } else if (kind === 'calc' || kind === 'calculate') {
        const [head, limits] = spec.split('|').map((x) => x.trim());
        const eq = head.indexOf('=');
        const label = (eq < 0 ? head : head.slice(0, eq)).trim() || 'Result';
        const missing: string[] = [];
        const twice: string[] = [];
        const formula = (eq < 0 ? '' : head.slice(eq + 1)).trim().replace(/\[([^\]]+)\]/g, (_, name: string) => {
          const hits = s.inputs.filter((x) => (x.type === 'number' || x.type === 'calc') && x.label.toLowerCase() === name.trim().toLowerCase());
          const hit = hits[0];
          if (!hit) missing.push(name);
          else if (hits.length > 1) twice.push(name.trim());
          return `{${hit?.key ?? name}}`;
        });
        const bad = twice.length ? `more than one measurement is called "${twice[0]}"; give them different names` : missing.length ? `no measurement called "${missing.join('", "')}" above it in this step` : (checkFormula(formula) as { error?: string }).error;
        if (bad) {
          warnings.push(`Step "${s.title}": calculation "${label}" was NOT imported: ${bad}.`);
          lastInput = null;
        } else {
          const lim = limits ? parseMeasure(/^(<|>|≤|≥)/.test(limits) ? `x ${limits}` : `x = ${limits}`) : ({} as Partial<InputField>);
          if (limits && lim.min === undefined && lim.max === undefined) warnings.push(`Step "${s.title}": limits "${limits}" for "${label}" were not understood. They were NOT imported.`);
          lastInput = { key: key(), label, type: 'calc', required: true, formula, ...(lim.min !== undefined ? { min: lim.min } : {}), ...(lim.max !== undefined ? { max: lim.max } : {}), ...(lim.unit ? { unit: lim.unit } : {}) } as InputField;
          s.inputs.push(lastInput);
        }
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
