// Turn a Word (.docx) or Excel (.xlsx) procedure into the plain-text outline the importer
// reads. The author sees and corrects that text before anything is saved, so this only has
// to get close, and has to say what it left out. No dependencies: both formats are ZIPs of XML.
import { ambiguousComma, parseNumber } from './limits.ts';

export interface OfficeImport {
  text: string;
  notes: string[];
}
const MAX_BYTES = 40 * 1024 * 1024; // unpacked, so a tiny file cannot fill the browser's memory

// ------------------------------------------------------------------ ZIP
export async function unzip(b: Uint8Array): Promise<(name: string) => Promise<string | null>> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 65558 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('This is not a Word (.docx) or Excel (.xlsx) file. Save an old .doc or .xls file in the new format first.');
  const files = new Map<string, { at: number; size: number; method: number }>();
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0 && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50; i--) {
    const n = v.getUint16(p + 28, true);
    files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + n)), { at: v.getUint32(p + 42, true), size: v.getUint32(p + 20, true), method: v.getUint16(p + 10, true) });
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  let budget = MAX_BYTES;
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const raw = b.subarray(from, from + f.size);
    if (f.method !== 0 && f.method !== 8) throw new Error('This file uses a compression that cannot be read. Save it again from Word or Excel.');
    const src = new Blob([raw as BlobPart]).stream();
    const reader = (f.method === 8 ? src.pipeThrough(new DecompressionStream('deflate-raw')) : src).getReader();
    const dec = new TextDecoder();
    let out = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return out + dec.decode();
      if ((budget -= value.length) < 0) throw new Error('This file is too large to import. Split it into smaller procedures.');
      out += dec.decode(value, { stream: true });
    }
  };
}

// ------------------------------------------------------------------ XML
interface El {
  n: string;
  a: Record<string, string>;
  c: (El | string)[];
}
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s: string) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{1,6});/gi, (m, e: string) => {
    if (e[0] !== '#') return ENT[e] ?? m;
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
function parseXml(src: string): El {
  const root: El = { n: '', a: {}, c: [] };
  const stack = [root];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const top = stack[stack.length - 1];
    if (lt !== i) {
      top.c.push(unesc(src.slice(i, lt < 0 ? undefined : lt)));
      if (lt < 0) break;
    }
    const skip = src.startsWith('<!--', lt) ? '-->' : src.startsWith('<?', lt) ? '?>' : '>';
    const gt = src.indexOf(skip, lt);
    if (gt < 0) break;
    i = gt + skip.length;
    const tag = src.slice(lt + 1, gt);
    if (skip !== '>' || tag[0] === '!') continue;
    if (tag[0] === '/') {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const self = tag.endsWith('/');
    const el: El = { n: tag.match(/^[^\s/>]+/)?.[0] ?? '', a: {}, c: [] };
    for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)) el.a[m[1]] = unesc(m[2].slice(1, -1));
    top.c.push(el);
    if (!self) stack.push(el);
  }
  return root;
}
const kids = (e: El | undefined, n?: string) => (e?.c.filter((x) => typeof x !== 'string' && (!n || x.n === n)) ?? []) as El[];
const kid = (e: El | undefined, n: string) => kids(e, n)[0] as El | undefined;
function* walk(e: El): Generator<El> {
  for (const k of kids(e)) {
    yield k;
    yield* walk(k);
  }
}

// ------------------------------------------------------------------ tables
const tidy = (s: string) => s.replace(/\u00ad/g, '').replace(/[\u00a0\u2007\u202f\s]+/g, ' ').trim();
const NUM = '[-+−]?(?:\\d+(?:[.,]\\d+)*|\\.\\d+)(?:[eE][-+−]?\\d+)?';
const n = (s: string) => parseNumber(s.replace(/−/g, '-'));
const r12 = (x: number) => Number(x.toPrecision(12));
const SUP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };

/** "1x10^-5", "2.5 × 10⁻⁶", "10^-5" -> "1e-5", "2.5e-6", "1e-5". */
export function powersOfTen(s: string): string {
  return s
    .replace(/10\s*([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, e: string) => '10^' + [...e].map((c) => SUP[c]).join(''))
    .replace(/(\d)\s*[x×·*]\s*10\s*(?:\^|\*\*)\s*\(?([-+−]?\d+)\)?/gi, (_, d: string, e: string) => `${d}e${e.replace('−', '-')}`)
    .replace(/(^|[^\d.,\w])10\s*(?:\^|\*\*)\s*\(?([-+−]?\d+)\)?/g, (_, b: string, e: string) => `${b}1e${e.replace('−', '-')}`);
}
/**
 * Could this be the unit after a number? "V", "°C", "mV p-p" and "g²/Hz" can. "x10-5 mbar", "000 rpm",
 * "/2 ohm" and "and <= 3.5 V" are the rest of a number or a second limit, so the limit was not understood.
 */
export const isUnit = (s: string) => s === '' || (s.length <= 40 && !/^[\d.,/^*+\-−×(]|^x\s*\d|[<>≤≥±=]|\b(and|or|to|but)\b|\d\s*[x×*]\s*\d/i.test(s));

export interface Limits {
  min?: number;
  max?: number;
  unit: string;
}
/** Numeric limits as people write them in documents. Null when it is not clearly one: a wrong limit is worse than none. */
export function limitParts(raw: string): Limits | null {
  const s = powersOfTen(tidy(raw));
  const U = '([^\\d\\s±<>≤≥=].{0,30}?)?';
  const num = (v: string) => n(v);
  const out = (min: number | null | undefined, max: number | null | undefined, ...units: (string | undefined)[]): Limits | null => {
    const u = [...new Set(units.map((x) => x?.trim()).filter((x): x is string => !!x))];
    if (min === null || max === null || u.length > 1 || !u.every(isUnit) || (min !== undefined && max !== undefined && min > max)) return null;
    return { ...(min !== undefined ? { min: r12(min) } : {}), ...(max !== undefined ? { max: r12(max) } : {}), unit: u[0] ?? '' };
  };
  let m = s.match(new RegExp(`^(${NUM})\\s*${U}\\s*(?:±|\\+/-|\\+-)\\s*(${NUM})\\s*(%)?\\s*${U}$`));
  if (m) {
    const mid = num(m[1]);
    const tol = num(m[3]);
    if (mid === null || tol === null) return null;
    // "50 ± 5 % RH" is 45 to 55, "3.3 V ± 5 %" is a share of 3.3. Without a unit on the value it could be either.
    if (m[4] && (!m[2] || m[2].trim() === '%' || m[5])) return null;
    const d = m[4] ? Math.abs(mid) * (tol / 100) : tol;
    return out(mid - d, mid + d, m[2], m[5]);
  }
  m = s.match(new RegExp(`^(${NUM})\\s*([^\\d\\s.-][^\\d\\s]{0,9})?\\s*(?:-|–|—|to|\\.\\.\\.?|…)\\s*(${NUM})\\s*${U}$`, 'i'));
  if (m) return out(num(m[1]), num(m[3]), m[2], m[4]);
  const LE = '(?:<=|≤|<)';
  const GE = '(?:>=|≥|>)';
  // ">= 3.1 and <= 3.5 V"
  m = s.match(new RegExp(`^${GE}\\s*(${NUM})\\s*${U}\\s*(?:and|,|;|&)?\\s*${LE}\\s*(${NUM})\\s*${U}$`, 'i'));
  if (m) return out(num(m[1]), num(m[3]), m[2]?.replace(/\s*(and|,|;|&)$/i, ''), m[4]);
  m = s.match(new RegExp(`^(<=|>=|≤|≥|<|>|max\\.?|min\\.?|maximum|minimum|less than|more than|at least|at most)\\s*:?\\s*(${NUM})\\s*${U}$`, 'i'));
  if (m) return /^(<|≤|max|less|at most)/i.test(m[1]) ? out(undefined, num(m[2]), m[3]) : out(num(m[2]), undefined, m[3]);
  return null;
}
const limitSpec = (l: Limits) => `${l.min !== undefined && l.max !== undefined ? `= ${l.min}..${l.max}` : l.min !== undefined ? `>= ${l.min}` : `<= ${l.max}`} ${l.unit}`.trim();
/** "3.3 V ± 5 %", "3.1 - 3.5 V", "<= 5 A" -> "3.135..3.465 V". Null when it is not clearly a numeric limit. */
export function limitOf(raw: string): string | null {
  const l = limitParts(raw);
  return l && limitSpec(l).replace(/^= /, '');
}

const COL: [string, RegExp][] = [
  ['no', /^(step|step no\.?|no\.?|#|item|nr\.?|seq\.?|id)$/i],
  ['min', /^(min|minimum|lower( limit)?|low)\b/i],
  ['max', /^(max|maximum|upper( limit)?|high)\b/i],
  ['unit', /^units?$/i],
  ['section', /^(section|phase|group|subsystem)$/i],
  ['fill', /^(actual|measured|reading|recorded|result|pass\s*\/?\s*fail|p\s*\/\s*f|initials?|sign(ed|ature|[- ]?off)?|date|time|operator|tech(nician)?|qa|done|check|✓|☐)\b/i],
  ['remark', /^(comments?|notes?|remarks?|equipment|tools?)\b/i],
  ['expect', /(expected|limit|requirement|criteri|range|nominal|spec|toleranc|accept)/i],
  ['param', /^(parameter|measurement|signal|test ?point|quantity|channel|rail)/i],
  ['action', /(action|description|instruction|procedure|operation|task|activity|test|step)/i],
];
type Columns = Record<string, number[]>;
function columns(head: string[]): Columns {
  const out: Columns = {};
  head.forEach((h, i) => {
    const t = tidy(h);
    if (!t || t.length > 40) return; // a header is short; a document title or an instruction is not one
    const hit = COL.find(([, re]) => re.test(t));
    // one merged header over two columns counts for both; "Step" twice does not make a second action
    if (hit) (out[hit[0]] ??= []).push(i);
  });
  // "Step | Action": the bare number column is not the instruction. "Step" alone is.
  if (!out.action && out.no && /^step$/i.test(tidy(head[out.no[0]]))) out.action = [out.no.shift()!];
  if (out.no && !out.no.length) delete out.no;
  return out;
}
const kinds = (c: Columns) => Object.keys(c).length;
const isHead = (c: Columns) => !!c.action || (!!c.param && !!(c.min || c.max || c.expect));

const oneLine = (s: string) => tidy(s.replace(/\n/g, ' '));
/** A step heading, and the full wording as its instructions when it is too long for a heading. */
function stepLines(text: string): string[] {
  const lines = text.split('\n').map(tidy).filter(Boolean);
  const first = lines[0] ?? 'Step';
  if (first.length <= 120) return [`### ${first}`, ...lines.slice(1).map(bodyLine)];
  const cut = first.slice(0, 117);
  const at = Math.max(cut.search(/[.;:]\s/), 0) || cut.lastIndexOf(' ');
  return [`### ${cut.slice(0, at > 20 ? at : 117).trim()}…`, ...lines.map(bodyLine)];
}
function bodyLine(s: string): string {
  const m = s.match(/^\s*(warning|caution|note|danger)\s*[:!–-]\s*(.+)$/i);
  if (m) return `> ${/danger/i.test(m[1]) ? 'WARNING' : m[1].toUpperCase()}: ${m[2]}`;
  return /^\s*#/.test(s) ? '\\' + s.trim() : s; // never let body text become a heading
}

/** Rows of a table (from either format) as outline lines, or null if it does not look like steps or limits. */
function tableLines(rows: string[][], notes: Set<string>, inStep: boolean): string[] | null {
  // The header is the row that names the most kinds of column. A sheet's title row may contain "Test" too.
  let h = -1;
  let best = 0;
  rows.forEach((r, i) => {
    const c = columns(r);
    const filled = new Set(r.map(tidy).filter(Boolean)).size;
    if (isHead(c) && kinds(c) > best && (kinds(c) > 1 || filled === 1 || rows.length === 1)) (h = i), (best = kinds(c));
  });
  if (h < 0) return null;
  let head = rows[h];
  let from = h + 1;
  // "Limits" over "Min | Max": join the second header row to the first.
  const under = rows[from] && columns(rows[from]);
  if (under && (under.min || under.max) && !(columns(head).min && columns(head).max) && !rows[from].some((x) => n(x) !== null)) {
    const sub = rows[from];
    head = Array.from({ length: Math.max(head.length, sub.length) }, (_, i) => tidy(sub[i] ?? '') || head[i] || '');
    from++;
  }
  const c = columns(head);
  const out: string[] = [];
  if (rows.slice(0, h).some((r) => r.some((x) => x.trim()))) {
    notes.add(`Rows above the table header were left out: “${rows.slice(0, h).flat().map(tidy).filter((x, i, a) => x && x !== a[i - 1]).join(' · ').slice(0, 160)}”.`);
  }
  const get = (r: string[], k: string) => (c[k] ? (r[c[k][0]] ?? '').trim() : '');
  const headUnit = (k: string) => (c[k] && tidy(head[c[k][0]] ?? '').match(/[([]([^)\]]{1,12})[)\]]\s*$/)?.[1]) || '';
  const used = new Set(['no', 'min', 'max', 'unit', 'section', 'param', 'action'].flatMap((k) => (c[k] ? [c[k][0]] : [])));
  const fill = new Set(c.fill ?? []);
  const asSteps = !!c.action;
  if (!asSteps && !inStep) out.push('### Record measurements');
  let section = '';
  const steps = rows.slice(from).filter((r) => r.some((x) => x.trim()));
  for (const r of rows.slice(from)) {
    const filled = r.filter((x) => x.trim());
    if (!filled.length) continue;
    const main = get(r, 'action');
    const sec = oneLine(get(r, 'section'));
    if (asSteps && sec && sec !== section && isNaN(Number(sec))) out.push(`## ${(section = sec)}`);
    let name = oneLine(get(r, 'param')) || (asSteps ? '' : oneLine(filled[0]));
    if (asSteps) {
      // a row that is one merged cell, such as "Power on", is a heading inside the table
      if (new Set(filled).size === 1 && (filled.length > 1 || !main) && r.length > 1) {
        out.push(`## ${oneLine(filled[0])}`);
        continue;
      }
      // "1 Setup" with "1.1", "1.2" under it is a section
      const no = get(r, 'no').match(/^(\d+)(\.0?)?$/)?.[1];
      const next = steps[steps.indexOf(r) + 1];
      if (no && main && filled.length === 2 && main.length <= 120 && next && get(next, 'no').startsWith(`${no}.`) && /\.0*[1-9]/.test(get(next, 'no'))) {
        out.push(`## ${oneLine(main)}`);
        continue;
      }
      if (main) out.push(...stepLines(main));
      else if (!name && filled.every((x) => !x.trim())) continue;
      else if (!out.some((l) => l.startsWith('### '))) out.push(`### ${name || oneLine(filled[0])}`);
    }
    if (!name && main) name = oneLine(main).replace(/^(measure|record|check|verify|read)( and record)?( that)?( the)? /i, '').replace(/[.;:].*$/, '');
    const label = (name.length > 80 ? name.slice(0, 79) + '…' : name).replace(/[=<>≤≥:±|]/g, ' ').replace(/\s+/g, ' ').trim() || 'Reading';
    const unit = oneLine(get(r, 'unit'));
    const texts: string[] = []; // whatever is not clearly a limit stays, word for word
    const found: Limits[] = [];
    const lo = oneLine(get(r, 'min'));
    const hi = oneLine(get(r, 'max'));
    const dash = (x: string) => /^(-|–|—|n\/?a|none)?$/i.test(x);
    if (!dash(lo) || !dash(hi)) {
      const one = (x: string, k: string) => {
        if (dash(x)) return undefined;
        const m = powersOfTen(x).match(new RegExp(`^(${NUM})\\s*(.*)$`));
        const v = m ? n(m[1]) : null;
        return m && v !== null && isUnit(m[2]) ? { v, u: m[2].trim() || headUnit(k) } : null;
      };
      const a = one(lo, 'min');
      const b = one(hi, 'max');
      const u = [...new Set([a?.u, b?.u, unit].filter((x): x is string => !!x))];
      if (a === null || b === null || u.length > 1 || (a && b && a.v > b.v)) {
        texts.push([!dash(lo) && `min ${lo}`, !dash(hi) && `max ${hi}`].filter(Boolean).join(', ') + (unit ? ` ${unit}` : ''));
        notes.add('Some limits could not be read with certainty. They were kept as text to confirm by hand: check each one.');
      } else found.push({ ...(a ? { min: a.v } : {}), ...(b ? { max: b.v } : {}), unit: u[0] ?? '' });
    }
    const exp = (c.expect ?? []).map((i) => ({ i, t: oneLine(r[i] ?? '') })).filter((x, i, a) => !dash(x.t) && a.findIndex((y) => y.t === x.t) === i);
    const withUnit = (l: Limits | null): Limits | null => (!l ? null : !l.unit ? { ...l, unit: unit || headUnit('expect') } : unit && l.unit !== unit ? null : l);
    // "Nominal 3.3 V | Tolerance ± 5 %"
    const tol = exp.find((x) => /^(±|\+\/-)/.test(x.t));
    const nom = tol && exp.find((x) => x !== tol && n(x.t.replace(/[^\d.,eE+-].*$/, '').trim()) !== null);
    const both = tol && nom ? withUnit(limitParts(`${nom.t}${/\d$/.test(nom.t) && unit ? ` ${unit}` : ''} ${tol.t}`)) : null;
    if (both) found.push(both);
    for (const x of exp) {
      if (both && (x === tol || x === nom)) continue;
      if (/^[A-Z][A-Z0-9_]*(-[A-Z0-9_.]+)*-\d+[A-Za-z]?$/.test(x.t)) {
        out.push(`- Verifies: ${x.t}`);
        continue;
      }
      // "50 ± 5 %" beside a "%" unit column could mean either kind of percent
      const l = unit === '%' && /±.*%/.test(x.t) ? null : withUnit(limitParts(x.t));
      if (l) found.push(l);
      else {
        texts.push(exp.length > 1 ? `${tidy(head[x.i] ?? '')}: ${x.t}` : x.t);
        if (/\d/.test(x.t)) notes.add('Some limits could not be read with certainty. They were kept as text to confirm by hand: check each one.');
      }
    }
    if ([lo, hi, ...exp.flatMap((x) => x.t.split(/\s|±/))].some((x) => ambiguousComma(x))) notes.add('Some numbers use a comma that could be a decimal point. Those limits were kept as text: check each one.');
    found.forEach((l, i) => out.push(`- Measure: ${label}${i ? ` (${i + 1})` : ''} ${limitSpec(l)}`));
    for (const t of texts) out.push(`- Check: ${found.length || !main ? (name ? `${label}: ` : '') : c.param && name ? `${label}: ` : ''}${t.replace(/\n/g, ' ')}`);
    if (!found.length && !texts.length && (unit || (c.param && get(r, 'param')) || !asSteps)) out.push(`- Measure: ${label}${unit ? ` (${unit})` : ''}`);
    r.forEach((x, i) => {
      const t = oneLine(x ?? '');
      if (!t || used.has(i) || c.expect?.includes(i)) return;
      if (fill.has(i)) {
        if (!/^[☐□_.\s-]*$/.test(t)) notes.add(`Filled-in entries were left out, for example “${t.slice(0, 60)}”.`);
        return;
      }
      const title = tidy(head[i] ?? '');
      if (t !== title && t !== oneLine(main)) out.push(bodyLine(title ? `${title}: ${t}` : t));
    });
  }
  if (fill.size) notes.add('Columns people fill in by hand (actual, initials, date…) were left out. The app records those itself.');
  return out.length ? out : null;
}

const finish = (lines: string[], notes: Set<string>, title: string | null): OfficeImport => {
  // Only keep headings the importer can use: a step needs a section above it.
  const out: string[] = title ? [`# ${title}`, ''] : [];
  let inSection = false;
  for (const l of lines) {
    if (l.startsWith('## ')) inSection = true;
    else if (l.startsWith('### ') && !inSection) (out.push('## Procedure'), (inSection = true));
    if (/^##/.test(l)) out.push('');
    out.push(l);
  }
  return { text: out.join('\n').trim() + '\n', notes: [...notes] };
};

// ------------------------------------------------------------------ Word
export async function docxToOutline(bytes: Uint8Array): Promise<OfficeImport> {
  const read = await unzip(bytes);
  const xml = await read('word/document.xml');
  if (!xml) throw new Error('This is not a Word document.');
  const styles = new Map<string, { name: string; level: number | null; num: boolean; based?: string }>();
  for (const s of kids(kid(parseXml((await read('word/styles.xml')) ?? ''), 'w:styles'), 'w:style')) {
    const pr = kid(s, 'w:pPr');
    const lvl = kid(pr, 'w:outlineLvl')?.a['w:val'];
    styles.set(s.a['w:styleId'], { name: kid(s, 'w:name')?.a['w:val'] ?? '', level: lvl === undefined ? null : Number(lvl), num: !!kid(pr, 'w:numPr'), based: kid(s, 'w:basedOn')?.a['w:val'] });
  }
  const styleOf = (id?: string) => {
    let name = '';
    let level: number | null = null;
    let num = false;
    for (let i = 0; id && i < 10; i++) {
      const s = styles.get(id);
      if (!s) break;
      name ||= s.name;
      level ??= s.level ?? (/^heading (\d)/i.test(s.name) ? Number(s.name.slice(8, 9)) - 1 : null);
      num ||= s.num;
      id = s.based;
    }
    return { name, level: level !== null && level < 9 ? level : null, num };
  };
  // Bullets and numbers use the same markup; only the numbering definition tells them apart.
  const numbering = kid(parseXml((await read('word/numbering.xml')) ?? ''), 'w:numbering');
  const bulletAbs = new Set(kids(numbering, 'w:abstractNum').filter((x) => kid(kid(x, 'w:lvl'), 'w:numFmt')?.a['w:val'] === 'bullet').map((x) => x.a['w:abstractNumId']));
  const bullets = new Set(kids(numbering, 'w:num').filter((x) => bulletAbs.has(kid(x, 'w:abstractNumId')?.a['w:val'] ?? '')).map((x) => x.a['w:numId']));

  const notes = new Set<string>();
  const textOf = (e: El): string => {
    let out = '';
    for (const k of kids(e)) {
      // "10" with a raised "-5" is 10^-5; losing that would change the number
      if (k.n === 'w:r' && kid(kid(k, 'w:rPr'), 'w:vertAlign')?.a['w:val'] === 'superscript') {
        const t = textOf(k);
        out += /^[-+−]?\d+$/.test(t.trim()) ? `^${t.trim()}` : t;
      } else if (k.n === 'w:t') out += k.c.filter((x) => typeof x === 'string').join('');
      else if (k.n === 'w:tab') out += ' ';
      else if (k.n === 'w:br' || k.n === 'w:cr') out += '\n';
      else if (k.n === 'w:noBreakHyphen') out += '-';
      else if (k.n === 'w:softHyphen') continue;
      else if (k.n === 'w:del' || k.n === 'w:moveFrom') notes.add('The document has tracked changes. They were read as if accepted.');
      else if (k.n === 'w:drawing' || k.n === 'w:pict' || k.n === 'w:object') notes.add('Pictures and drawings were not imported. Attach them or describe them in the step.');
      else if (k.n === 'mc:Fallback') continue;
      else if (k.n !== 'w:pPr' && k.n !== 'w:rPr') out += textOf(k);
    }
    return out;
  };
  type Block = { kind: 'p'; text: string; level: number | null; title: boolean; list: 'num' | 'bullet' | null; depth: number } | { kind: 't'; rows: string[][] };
  const blocks: Block[] = [];
  const visit = (body: El | undefined) => {
    for (const e of kids(body)) {
      if (e.n === 'w:sdt') visit(kid(e, 'w:sdtContent'));
      else if (e.n === 'w:tbl')
        blocks.push({
          kind: 't',
          rows: kids(e, 'w:tr').map((tr) =>
            kids(tr, 'w:tc').flatMap((tc) => {
              const text = [...walk(tc)].filter((x) => x.n === 'w:p').map((x) => textOf(x).trim()).filter(Boolean).join('\n');
              const span = Math.min(Number(kid(kid(tc, 'w:tcPr'), 'w:gridSpan')?.a['w:val'] ?? 1) || 1, 50);
              return Array.from({ length: span }, () => text);
            }),
          ),
        });
      else if (e.n === 'w:p') {
        const pr = kid(e, 'w:pPr');
        const st = styleOf(kid(pr, 'w:pStyle')?.a['w:val']);
        if (/^toc/i.test(st.name)) continue; // the table of contents repeats every heading
        const own = kid(pr, 'w:outlineLvl')?.a['w:val'];
        const np = kid(pr, 'w:numPr');
        const id = kid(np, 'w:numId')?.a['w:val'];
        const text = textOf(e).trim();
        if (text) blocks.push({ kind: 'p', text, level: own !== undefined && Number(own) < 9 ? Number(own) : st.level, title: /^title$/i.test(st.name), list: id === '0' ? null : id ? (bullets.has(id) ? 'bullet' : 'num') : st.num || /^list number/i.test(st.name) ? 'num' : /^list bullet/i.test(st.name) ? 'bullet' : null, depth: Number(kid(np, 'w:ilvl')?.a['w:val'] ?? 0) });
      }
    }
  };
  visit(kid(kid(parseXml(xml), 'w:document'), 'w:body'));

  let title = blocks.find((b) => b.kind === 'p' && b.title) as { text: string } | undefined;
  let heads = [...new Set(blocks.flatMap((b) => (b.kind === 'p' && b.level !== null && !b.title ? [b.level] : [])))].sort();
  const first = blocks.find((b) => b.kind === 'p' && b.level !== null) as (Block & { kind: 'p' }) | undefined;
  // A single top-level heading above everything else is the document's title.
  if (!title && first && heads.length > 1 && first.level === heads[0] && blocks.filter((b) => b.kind === 'p' && b.level === heads[0]).length === 1) {
    title = first;
    heads = heads.slice(1);
  }
  // Numbers typed by hand (or by another program) instead of Word's own list.
  const typed: (Block & { kind: 'p' })[] = [];
  let next = 1;
  for (const b of blocks) {
    if (b.kind !== 'p' || b.level !== null || b.list || !/^\d{1,3}[.)]?\s+\S/.test(b.text)) continue;
    const no = parseInt(b.text);
    if (no !== next && no !== 1) continue; // "30 dB attenuator" is not step 30
    typed.push(b);
    next = no + 1;
  }
  if (typed.length > 1) for (const b of typed) ((b.list = 'num'), (b.text = b.text.replace(/^\d+[.)]?\s+/, '')));
  const lists = blocks.some((b) => b.kind === 'p' && b.list === 'num' && b.level === null && b.depth === 0);
  const stepTables = blocks.some((b) => b.kind === 't' && b.rows.some((r) => isHead(columns(r)) && !!columns(r).action));
  // Where the steps are: under two heading levels, in numbered lists, or in tables.
  const headingSteps = heads.length > 1 || (heads.length === 1 && !lists && !stepTables);
  const listSteps = !headingSteps && lists;
  const lines: string[] = [];
  let inStep = false;
  for (const b of blocks) {
    if (b === title) continue;
    if (b.kind === 't') {
      const t = tableLines(b.rows, notes, inStep);
      if (t) {
        lines.push(...t);
        inStep = true;
      } else {
        for (const r of b.rows) if (r.some(Boolean)) lines.push(bodyLine([...r].map(oneLine).filter((x, i, a) => x && x !== a[i - 1]).join(' | ')));
        notes.add('A table that is not a list of steps or limits was kept as text.');
      }
    } else if (b.level !== null) {
      const step = headingSteps && (heads.length === 1 || b.level !== heads[0]);
      lines.push(...(step ? stepLines(b.text) : [`## ${oneLine(b.text)}`]));
      inStep = step;
    } else if (listSteps && b.list === 'num' && b.depth === 0) {
      lines.push(...stepLines(b.text));
      inStep = true;
    } else for (const l of b.text.split('\n')) lines.push(b.list ? `${'  '.repeat(Math.min(b.depth, 4))}${b.list === 'num' ? '1.' : '*'} ${tidy(l)}` : bodyLine(tidy(l)));
  }
  if (!lines.some((l) => l.startsWith('### '))) notes.add('No steps were found. Put "### " in front of each line that starts a step.');
  return finish(lines, notes, title ? oneLine(title.text) : null);
}

// ------------------------------------------------------------------ Excel
const colNo = (s: string) => [...s].reduce((x, ch) => x * 26 + ch.charCodeAt(0) - 64, 0) - 1;
/** The text of a cell, with raised digits as ^-5. */
function richText(e: El): string {
  const runs = kids(e, 'is').length ? kids(kid(e, 'is')) : kids(e);
  return runs
    .map((r) => {
      if (r.n === 't') return r.c.join('');
      if (r.n !== 'r') return ''; // phonetic hints are not part of the text
      const t = kids(r, 't').map((x) => x.c.join('')).join('');
      return kid(kid(r, 'rPr'), 'vertAlign')?.a.val === 'superscript' && /^[-+−]?\d+$/.test(t.trim()) ? `^${t.trim()}` : t;
    })
    .join('');
}
export async function xlsxToOutline(bytes: Uint8Array): Promise<OfficeImport> {
  const read = await unzip(bytes);
  const wb = await read('xl/workbook.xml');
  if (!wb) throw new Error('This is not an Excel workbook.');
  const strings = kids(kid(parseXml((await read('xl/sharedStrings.xml')) ?? ''), 'sst'), 'si').map(richText);
  // Excel stores 85 % as 0.85; only the cell's style says how it is shown.
  const st = kid(parseXml((await read('xl/styles.xml')) ?? ''), 'styleSheet');
  const custom = new Map(kids(kid(st, 'numFmts'), 'numFmt').map((f) => [f.a.numFmtId, f.a.formatCode ?? '']));
  const percent = kids(kid(st, 'cellXfs'), 'xf').map((x) => ['9', '10'].includes(x.a.numFmtId) || /%/.test((custom.get(x.a.numFmtId) ?? '').replace(/"[^"]*"/g, '')));
  const dates = kids(kid(st, 'cellXfs'), 'xf').map((x) => (Number(x.a.numFmtId) >= 14 && Number(x.a.numFmtId) <= 17) || /(^|[^a-z])(d{1,4}|y{2,4})([^a-z]|$)/i.test((custom.get(x.a.numFmtId) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '')));
  const rels = new Map(kids(kid(parseXml((await read('xl/_rels/workbook.xml.rels')) ?? ''), 'Relationships'), 'Relationship').map((r) => [r.a.Id, r.a.Target.replace(/^\/?(xl\/)?/, 'xl/')]));
  const notes = new Set<string>();
  const lines: string[] = [];
  for (const sh of kids(kid(kid(parseXml(wb), 'workbook'), 'sheets'), 'sheet')) {
    const name = sh.a.name ?? 'Sheet';
    if (sh.a.state === 'hidden' || sh.a.state === 'veryHidden') {
      notes.add(`Hidden sheet "${name}" was left out.`);
      continue;
    }
    const src = await read(rels.get(sh.a['r:id']) ?? '');
    const ws = kid(parseXml(src ?? ''), 'worksheet');
    const rows: string[][] = [];
    for (const r of kids(kid(ws, 'sheetData'), 'row')) {
      const cells: string[] = [];
      for (const c of kids(r, 'c')) {
        const col = colNo(c.a.r?.match(/^[A-Z]{1,3}/)?.[0] ?? '');
        const v = kid(c, 'v')?.c.join('') ?? '';
        const text = c.a.t === 's' ? (strings[Number(v)] ?? '') : c.a.t === 'inlineStr' ? richText(c) : c.a.t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : c.a.t === 'e' ? '' : c.a.t === 'str' ? v : v && Number.isFinite(Number(v)) ? (percent[Number(c.a.s)] ? `${r12(Number(v) * 100)} %` : dates[Number(c.a.s)] ? new Date(Math.round((Number(v) - 25569) * 86400_000)).toISOString().slice(0, 10) : String(r12(Number(v)))) : v;
        const at = col >= 0 ? col : cells.length;
        if (at < 200) cells[at] = text;
      }
      rows.push(Array.from(cells, (x) => x ?? ''));
    }
    // A merged row across the sheet is a heading: repeat its text, as Word's tables do.
    for (const mc of kids(kid(ws, 'mergeCells'), 'mergeCell')) {
      const m = mc.a.ref?.match(/^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/);
      if (!m || m[2] !== m[4]) continue;
      const at = kids(kid(ws, 'sheetData'), 'row').findIndex((r) => r.a.r === m[2]);
      const [a, b] = [colNo(m[1]), Math.min(colNo(m[3]), 60)];
      if (at >= 0 && rows[at][a]) for (let i = a; i <= b; i++) rows[at][i] = rows[at][a];
      if (at >= 0) rows[at] = Array.from(rows[at], (x) => x ?? '');
    }
    if (!rows.some((r) => r.some((x) => x.trim()))) continue;
    const t = tableLines(rows, notes, false);
    if (!t) {
      notes.add(`Sheet "${name}" was left out: it has no column named like "Action", "Description" or "Parameter".`);
      continue;
    }
    if (!t[0].startsWith('## ')) lines.push(`## ${oneLine(name)}`);
    lines.push(...t);
  }
  if (!lines.length) throw new Error('No steps were found. The sheet needs a header row with a column such as "Action" or "Description".');
  return finish(lines, notes, null);
}

export async function officeToOutline(name: string, bytes: Uint8Array): Promise<OfficeImport> {
  return /\.xls[xm]$/i.test(name) ? xlsxToOutline(bytes) : docxToOutline(bytes);
}
