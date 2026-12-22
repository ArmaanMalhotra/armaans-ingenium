// Checking entered values against the limits written in the procedure.
import type { InputField } from './schema.ts';

export type Evaluation =
  | { state: 'empty' }
  | { state: 'invalid'; message: string }
  | { state: 'pass'; numeric?: number }
  | { state: 'fail'; numeric?: number; message: string }
  | { state: 'recorded'; numeric?: number }; // valid, but there is nothing to check it against

/** Parse a typed number. Accepts "7.9", "-0.5", "1e-5", "1,234.5". Rejects anything else. */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function hasLimits(field: InputField): boolean {
  if (field.type === 'number') return field.min !== undefined || field.max !== undefined;
  if (field.type === 'select') return !!field.expected;
  if (field.type === 'checkbox') return true;
  return false;
}

export function evaluate(field: InputField, raw: string | undefined | null): Evaluation {
  if (raw === undefined || raw === null || raw.trim() === '') return { state: 'empty' };
  switch (field.type) {
    case 'number': {
      const n = parseNumber(raw);
      if (n === null) return { state: 'invalid', message: `"${raw}" is not a number` };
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
  if (abs !== 0 && (abs < 1e-3 || abs >= 1e7)) return n.toExponential(3);
  return String(Number(n.toPrecision(10)));
}

/** Human-readable limits, e.g. "7.0 to 8.4 V", "≥ 3 V", "expected PASS". Empty string if none. */
export function describeLimits(field: InputField, ascii = false): string {
  const ge = ascii ? '>=' : '≥';
  const le = ascii ? '<=' : '≤';
  const u = unit(field);
  if (field.type === 'number') {
    const parts: string[] = [];
    if (field.min !== undefined && field.max !== undefined) parts.push(`${fmt(field.min)} to ${fmt(field.max)}${u}`);
    else if (field.min !== undefined) parts.push(`${ge} ${fmt(field.min)}${u}`);
    else if (field.max !== undefined) parts.push(`${le} ${fmt(field.max)}${u}`);
    if (field.nominal !== undefined) parts.push(`nominal ${fmt(field.nominal)}${u}`);
    return parts.join(', ');
  }
  if (field.type === 'select' && field.expected) return `expected ${field.expected}`;
  if (field.type === 'checkbox') return 'must be confirmed';
  return '';
}
