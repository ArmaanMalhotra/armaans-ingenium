// Arithmetic for calculated fields, e.g. "100 * {vout} * {iout} / ({vin} * {iin})".
// A small parser, never eval(): formulas are written by users and run on the server.
export type Refs = (key: string) => number | null | undefined;

const FUNCS: Record<string, { args: [number, number]; fn: (...a: number[]) => number }> = {
  abs: { args: [1, 1], fn: Math.abs },
  sqrt: { args: [1, 1], fn: Math.sqrt },
  ln: { args: [1, 1], fn: Math.log },
  log10: { args: [1, 1], fn: Math.log10 },
  exp: { args: [1, 1], fn: Math.exp },
  min: { args: [1, 20], fn: Math.min },
  max: { args: [1, 20], fn: Math.max },
  avg: { args: [1, 20], fn: (...a) => a.reduce((x, y) => x + y, 0) / a.length },
};

type Node = { t: 'num'; v: number } | { t: 'ref'; k: string } | { t: 'neg'; a: Node } | { t: 'op'; o: string; a: Node; b: Node } | { t: 'fn'; n: string; a: Node[] };

function parse(src: string): Node {
  const tokens = src.match(/\s+|\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?|\{[^{}]+\}|[A-Za-z]\w*|[-+*/^(),]|./g)?.filter((t) => t.trim()) ?? [];
  let i = 0;
  let depth = 0;
  const peek = () => tokens[i];
  const expect = (t: string) => {
    if (tokens[i] !== t) throw new Error(tokens[i] ? `Expected "${t}" but found "${tokens[i]}"` : `Expected "${t}" at the end`);
    i++;
  };
  const sum = (): Node => {
    if (++depth > 50) throw new Error('The formula is nested too deeply');
    let a = product();
    while (peek() === '+' || peek() === '-') a = { t: 'op', o: tokens[i++], a, b: product() };
    depth--;
    return a;
  };
  const product = (): Node => {
    let a = unary();
    while (peek() === '*' || peek() === '/') a = { t: 'op', o: tokens[i++], a, b: unary() };
    return a;
  };
  // As in written maths: -2^2 is -(2^2), and 2^-1 is allowed.
  const unary = (): Node => {
    if (peek() === '-' || peek() === '+') {
      if (++depth > 50) throw new Error('The formula is nested too deeply');
      const o = tokens[i++];
      const a = unary();
      depth--;
      return o === '-' ? { t: 'neg', a } : a;
    }
    const a = atom();
    if (peek() !== '^') return a;
    i++;
    return { t: 'op', o: '^', a, b: unary() };
  };
  const atom = (): Node => {
    const t = tokens[i++];
    if (t === undefined) throw new Error('The formula ends too early');
    if (/^[\d.]/.test(t) && Number.isFinite(Number(t))) return { t: 'num', v: Number(t) };
    if (t.startsWith('{')) return { t: 'ref', k: t.slice(1, -1).trim() };
    if (t === '(') {
      const n = sum();
      expect(')');
      return n;
    }
    if (/^[A-Za-z]/.test(t)) {
      const f = Object.hasOwn(FUNCS, t.toLowerCase()) ? FUNCS[t.toLowerCase()] : undefined;
      if (!f) throw new Error(`"${t}" is not known. Refer to fields in braces, like {${t}}; functions are ${Object.keys(FUNCS).join(', ')}`);
      expect('(');
      const a = [sum()];
      while (peek() === ',') {
        i++;
        a.push(sum());
      }
      expect(')');
      if (a.length < f.args[0] || a.length > f.args[1]) throw new Error(`${t} takes ${f.args[0] === f.args[1] ? f.args[0] : `${f.args[0]} to ${f.args[1]}`} value(s)`);
      return { t: 'fn', n: t.toLowerCase(), a };
    }
    throw new Error(`Unexpected "${t}"`);
  };
  const n = sum();
  if (i < tokens.length) throw new Error(`Unexpected "${tokens[i]}"`);
  return n;
}

function refsOf(n: Node, out = new Set<string>()): Set<string> {
  if (n.t === 'ref') out.add(n.k);
  else if (n.t === 'neg') refsOf(n.a, out);
  else if (n.t === 'op') (refsOf(n.a, out), refsOf(n.b, out));
  else if (n.t === 'fn') n.a.forEach((x) => refsOf(x, out));
  return out;
}

function run(n: Node, get: Refs): number | null {
  switch (n.t) {
    case 'num':
      return n.v;
    case 'ref':
      return get(n.k) ?? null;
    case 'neg': {
      const a = run(n.a, get);
      return a === null ? null : -a;
    }
    case 'fn': {
      const a = n.a.map((x) => run(x, get));
      return a.some((x) => x === null) ? null : FUNCS[n.n].fn(...(a as number[]));
    }
    case 'op': {
      const a = run(n.a, get);
      const b = run(n.b, get);
      if (a === null || b === null) return null;
      return n.o === '+' ? a + b : n.o === '-' ? a - b : n.o === '*' ? a * b : n.o === '/' ? a / b : a ** b;
    }
  }
}

export function checkFormula(src: string): { refs: string[] } | { error: string } {
  try {
    return { refs: [...refsOf(parse(src))] };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** null = an input is still missing; error = the result is not a number (e.g. divided by zero). */
export function calculate(src: string, get: Refs): { value: number } | { error: string } | null {
  try {
    const v = run(parse(src), get);
    if (v === null) return null;
    return Number.isFinite(v) ? { value: Number(v.toPrecision(12)) } : { error: 'The result is not a number (division by zero, or root/log of a negative?)' };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

type Named = { key: string; label: string; type: string };
const usable = (inputs: Named[], before: number) => inputs.slice(0, before).filter((f) => f.type === 'number' || f.type === 'calc');

/** "{in_a1} * 2" -> "[Bus voltage] * 2", for people. Fields that share a label keep their key. */
export function formulaToText(formula: string, inputs: Named[]): string {
  return formula.replace(/\{([^{}]+)\}/g, (whole, k: string) => {
    const f = inputs.find((x) => x.key === k.trim());
    return f && f.label.trim() && !/[[\]]/.test(f.label) && inputs.filter((x) => x.label.trim().toLowerCase() === f.label.trim().toLowerCase()).length === 1 ? `[${f.label.trim()}]` : whole;
  });
}

/** The reverse, for a field at position `at`: only numbers above it can be used. Unknown names are returned. */
export function formulaFromText(text: string, inputs: Named[], at: number): { formula: string; unknown: string[] } {
  const unknown: string[] = [];
  const formula = text.replace(/\[([^\]]*)\]/g, (whole, name: string) => {
    const hit = usable(inputs, at).filter((x) => x.label.trim().toLowerCase() === name.trim().toLowerCase());
    if (hit.length === 1) return `{${hit[0].key}}`;
    unknown.push(name.trim());
    return whole;
  });
  return { formula, unknown };
}

/** The asterisk in V*I*0.5 is a multiplication sign, not the start of italic text. */
export const TIMES = /(?<=[\w)\]])\*(?=[\w([])/g;
