// Checking entered values against the limits written in the procedure.
import type { InputField } from './schema.ts';

export type Evaluation =
  | { state: 'empty' }
  | { state: 'invalid'; message: string }
  | { state: 'pass'; numeric?: number; shift?: Shift }
  | { state: 'fail'; numeric?: number; message: string; shift?: Shift }
  | { state: 'recorded'; numeric?: number; shift?: Shift }; // valid, but there is nothing to check it against

/** The value of the same measurement in the run this one is compared with. */
export interface Baseline {
  value: number;
  runNo: number;
  unit?: string;
}
export interface Shift {
  pct: number | null; // null when the baseline is zero, so a percentage has no meaning
  baseline: Baseline;
}

/**
 * Parse a typed number. Accepts "7.9", "-0.5", "1e-5", "1,234.5", "1,234,567".
 * A comma that could be a decimal point ("7,9", "3,135") is refused, never guessed:
 * reading 7,9 V as 79 V would put a wrong value in the record.
 */
export function parseNumber(raw: string): number | null {
  let s = raw.trim();
  if (s.includes(',')) {
    if (!/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || ambiguousComma(s)) return null;
    s = s.replace(/,/g, '');
  }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** True for "7,9" or "3,135": one comma and no decimal point, so it may mean a decimal. */
export function ambiguousComma(raw: string): boolean {
  return /^[-+]?\d*,\d+([eE][-+]?\d+)?$/.test(raw.trim());
}

export function hasLimits(field: InputField): boolean {
  if (field.type === 'number' || field.type === 'calc' || field.type === 'timer') return field.min !== undefined || field.max !== undefined;
  if (field.type === 'select') return !!field.expected;
  if (field.type === 'checkbox') return true;
  return false;
}

/** Check a value against its limits and, for a named measurement, against the baseline run. */
export function evaluate(field: InputField, raw: string | undefined | null, baseline?: Baseline): Evaluation {
  const e = evaluateLimits(field, raw);
  if (!baseline || !('numeric' in e) || e.numeric === undefined || (e.state !== 'pass' && e.state !== 'fail' && e.state !== 'recorded')) return e;
  // 8 V and 8000 mV are the same reading, so never work out a change across units.
  const sameUnit = baseline.unit === undefined || baseline.unit === (field.unit ?? '');
  if (!sameUnit && field.maxShiftPct === undefined) return e;
  const diff = e.numeric - baseline.value;
  const pct = baseline.value === 0 ? (diff === 0 ? 0 : null) : (diff / Math.abs(baseline.value)) * 100;
  const shift: Shift = { pct: pct === null ? null : Number(pct.toPrecision(6)), baseline };
  if (e.state === 'fail') return sameUnit ? { ...e, shift } : e;
  if (field.maxShiftPct === undefined) return { ...e, shift };
  const from = `the baseline ${fmt(baseline.value)}${unit(field)} (RUN-${String(baseline.runNo).padStart(4, '0')})`;
  if (!sameUnit) return { state: 'fail', numeric: e.numeric, message: `Cannot compare: ${from} was recorded in "${baseline.unit || 'no unit'}"` };
  if (pct === null) return { state: 'fail', numeric: e.numeric, shift, message: `Moved from ${from}; a percentage of zero cannot be checked` };
  // tolerate rounding in the last digits, so exactly 10 % passes a 10 % limit
  if (Math.abs(pct) > field.maxShiftPct * (1 + 1e-9)) return { state: 'fail', numeric: e.numeric, shift, message: `Moved ${fmtPct(pct)} from ${from}; the limit is ±${fmt(field.maxShiftPct)} %` };
  return { state: 'pass', numeric: e.numeric, shift };
}

export function fmtPct(p: number): string {
  const a = Math.abs(p);
  return `${p > 0 ? '+' : ''}${Number(a >= 0.01 ? p.toFixed(a < 10 ? 2 : 1) : p.toPrecision(1))} %`;
}

/** What to say about the comparison with the baseline run. Empty when the field is not compared. */
export function shiftText(field: InputField, ev: Evaluation): string {
  if ('shift' in ev && ev.shift) {
    const b = ev.shift.baseline;
    return `${ev.shift.pct === null ? 'moved from zero' : fmtPct(ev.shift.pct)} from ${fmt(b.value)}${unit(field)} in RUN-${String(b.runNo).padStart(4, '0')}`;
  }
  if (field.maxShiftPct !== undefined && (ev.state === 'pass' || ev.state === 'recorded')) return 'Shift limit not checked: there is no baseline value for this unit';
  return '';
}

function evaluateLimits(field: InputField, raw: string | undefined | null): Evaluation {
  if (raw === undefined || raw === null || raw.trim() === '') return { state: 'empty' };
  switch (field.type) {
    case 'number':
    case 'timer':
    case 'calc': {
      const n = parseNumber(raw);
      if (n === null) {
        const t = raw.trim();
        if (ambiguousComma(t)) {
          const whole = /^[-+]?\d{1,3},\d{3}$/.test(t) ? ` or ${t.replace(',', '')}` : '';
          return { state: 'invalid', message: `Use a point for decimals: type ${t.replace(',', '.')}${whole}, not ${t}` };
        }
        return { state: 'invalid', message: `"${raw}" is not a number` };
      }
      if (field.min !== undefined && n < field.min) {
        return { state: 'fail', numeric: n, message: `${fmt(n)} is below the minimum ${fmt(field.min)}${unit(field)}` };
      }
      if (field.max !== undefined && n > field.max) {
        return { state: 'fail', numeric: n, message: `${fmt(n)} is above the maximum ${fmt(field.max)}${unit(field)}` };
      }
      return hasLimits(field) ? { state: 'pass', numeric: n } : { state: 'recorded', numeric: n };
    }
    case 'checkbox':
      if (raw === 'true') return { state: 'pass' };
      if (raw === 'false') return { state: 'empty' };
      return { state: 'invalid', message: 'Checkbox value must be true or false' };
    case 'select':
      if (field.options && !field.options.includes(raw)) return { state: 'invalid', message: `"${raw}" is not one of the options` };
      if (field.expected) {
        return raw === field.expected
          ? { state: 'pass' }
          : { state: 'fail', message: `"${raw}" — expected "${field.expected}"` };
      }
      return { state: 'recorded' };
    case 'text':
      return { state: 'recorded' };
    case 'photo':
      return { state: 'recorded' };
  }
}

function unit(field: InputField): string {
  return field.unit ? ' ' + field.unit : '';
}

export function fmt(n: number): string {
  if (Number.isInteger(n)) return String(n);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e12)) return Number(n.toPrecision(10)).toExponential(); // never drop digits people may rely on
  return String(Number(n.toPrecision(12)));
}

/** Human-readable limits, e.g. "7.0 to 8.4 V", "≥ 3 V", "expected PASS". Empty string if none. */
export function describeLimits(field: InputField, ascii = false): string {
  const ge = ascii ? '>=' : '≥';
  const le = ascii ? '<=' : '≤';
  const u = unit(field);
  if (field.type === 'number' || field.type === 'calc' || field.type === 'timer') {
    const parts: string[] = [];
    if (field.min !== undefined && field.max !== undefined) parts.push(`${fmt(field.min)} to ${fmt(field.max)}${u}`);
    else if (field.min !== undefined) parts.push(`${ge} ${fmt(field.min)}${u}`);
    else if (field.max !== undefined) parts.push(`${le} ${fmt(field.max)}${u}`);
    if (field.nominal !== undefined) parts.push(`nominal ${fmt(field.nominal)}${u}`);
    if (field.maxShiftPct !== undefined) parts.push(`${ascii ? '+/-' : '±'}${fmt(field.maxShiftPct)} % of baseline`);
    return parts.join(', ');
  }
  if (field.type === 'select' && field.expected) return `expected ${field.expected}`;
  if (field.type === 'checkbox') return 'must be confirmed';
  return '';
}
