// Reading a requirement list from a spreadsheet (CSV) or a Satsheet project file.
export const METHODS = ['test', 'analysis', 'inspection', 'demonstration', 'review'] as const;
export type Method = (typeof METHODS)[number];
export interface RequirementRow {
  identifier: string;
  title: string;
  text: string;
  source: string;
  methods: Method[];
}
export interface RequirementImport {
  rows: RequirementRow[];
  warnings: string[];
  errors: string[];
}
export const ID_PATTERN = /^[^\s,;"]{1,60}$/;

/** RFC 4180 CSV, also accepting ; or tab as the separator (common in European Excel). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') (cell += '"', i++);
      else quoted = false;
    } else if (ch === '"' && cell.trim() === '') (quoted = true, (cell = ''));
    else if (ch === sep) (row.push(cell), (cell = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  // A quote that is never closed would swallow every row after it into one cell.
  if (quoted) throw new Error(`A quotation mark is opened near row ${rows.length + 1} and never closed. Fix it in the file, then import again.`);
  if (cell !== '' || row.length) (row.push(cell), rows.push(row));
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

const COLUMN: [keyof RequirementRow, RegExp][] = [
  ['identifier', /^(id|identifier|req(uirement)?[ _.-]*(id|no|number|#)|number|tag)$/i],
  ['title', /^(title|name|short name|summary)$/i],
  ['text', /^(text|requirement|requirement text|description|statement|shall)$/i],
  ['source', /^(source|document|source document|parent document|reference|ref)$/i],
  ['methods', /^(method|methods|verification|verification method|verification methods|vm)$/i],
];

export function parseMethods(raw: string): { methods: Method[]; unknown: string[] } {
  const methods: Method[] = [];
  const unknown: string[] = [];
  const letters: Record<string, Method> = { t: 'test', a: 'analysis', i: 'inspection', d: 'demonstration', r: 'review', 'review of design': 'review', rod: 'review' };
  if (/^\s*(n\s*\/\s*a|not applicable|none|tb[cd]|-|—)?\s*$/i.test(raw)) return { methods, unknown };
  for (const w of raw.split(/[,;/&+|]|\band\b|\bor\b/i).map((x) => x.trim().toLowerCase()).filter(Boolean)) {
    const m = METHODS.find((x) => x === w) ?? letters[w];
    if (!m) unknown.push(w);
    else if (!methods.includes(m)) methods.push(m);
  }
  return { methods, unknown };
}

/** Accepts CSV text or the JSON of a Satsheet project. */
export function parseRequirements(text: string): RequirementImport {
  const out: RequirementImport = { rows: [], warnings: [], errors: [] };
  if (!text.trim()) return out;
  if (/^\s*[[{]/.test(text)) return fromJson(text, out);
  let rows: string[][];
  try {
    rows = parseCsv(text);
  } catch (e) {
    out.errors.push((e as Error).message);
    return out;
  }
  const head = rows[0] ?? [];
  const at: Partial<Record<keyof RequirementRow, number>> = {};
  for (const [k, re] of COLUMN) {
    const i = head.findIndex((h) => re.test(h.trim()));
    if (i >= 0) at[k] = i;
  }
  if (at.identifier === undefined || (at.title === undefined && at.text === undefined)) {
    out.errors.push('The first row must name the columns. "ID" and either "Title" or "Text" are needed; "Method" and "Source" are optional.');
    return out;
  }
  const get = (r: string[], k: keyof RequirementRow) => (at[k] === undefined ? '' : (r[at[k]!] ?? ''));
  rows.slice(1).forEach((r, i) => {
    const { methods, unknown } = parseMethods(get(r, 'methods'));
    const extra = r.slice(head.length).filter(Boolean);
    if (extra.length) out.warnings.push(`Row ${i + 2} has more columns than the first row, so its text may be cut off or in the wrong column (extra: "${extra.join(', ').slice(0, 60)}"). Put quotation marks around text that contains commas.`);
    if (unknown.length) out.warnings.push(`Row ${i + 2}: verification method "${unknown.join(', ')}" is not known and was left out.`);
    add(out, { identifier: get(r, 'identifier'), title: get(r, 'title'), text: get(r, 'text'), source: get(r, 'source'), methods }, `Row ${i + 2}`);
  });
  return out;
}

function fromJson(text: string, out: RequirementImport): RequirementImport {
  let d: any;
  try {
    d = JSON.parse(text);
  } catch {
    out.errors.push('This looks like JSON, but it cannot be read. Export the project from Satsheet again.');
    return out;
  }
  const list = Array.isArray(d) ? d : (d?.requirements ?? d?.project?.requirements);
  if (!Array.isArray(list)) {
    out.errors.push('No "requirements" list was found in this file.');
    return out;
  }
  const project = String(d?.name ?? d?.project?.name ?? '').trim();
  let live = 0;
  list.forEach((r: any, i: number) => {
    const { methods } = parseMethods((Array.isArray(r?.verification) ? r.verification : []).map((m: any) => (m === 'auto' ? 'analysis' : String(m))).join(','));
    const body = String(r?.text ?? '');
    if (/\{\{.*?\}\}/.test(body)) live++;
    add(out, { identifier: String(r?.identifier ?? ''), title: String(r?.title ?? ''), text: body, source: String(r?.source ?? (project ? `Satsheet: ${project}` : 'Satsheet')), methods }, `Requirement ${i + 1}`);
  });
  if (live) out.warnings.push(`${live} requirement(s) contain live Satsheet values like {{mass}}. They are kept as written; check the number in Satsheet.`);
  return out;
}

function add(out: RequirementImport, r: RequirementRow, where: string) {
  const row = { ...r, identifier: r.identifier.trim(), title: r.title.trim() || r.text.trim().slice(0, 120), text: r.text.trim(), source: r.source.trim() };
  if (!row.identifier && !row.title) return;
  if (!ID_PATTERN.test(row.identifier)) out.warnings.push(`${where}: ID "${row.identifier}" was skipped (use an ID without spaces, commas or quotes).`);
  else if (seenIn(out).has(row.identifier.toLowerCase())) out.warnings.push(`${where}: ${row.identifier} appears twice. Only the first was used.`);
  else (seenIn(out).add(row.identifier.toLowerCase()), out.rows.push(row));
}
const seen = new WeakMap<RequirementImport, Set<string>>();
const seenIn = (o: RequirementImport) => seen.get(o) ?? (seen.set(o, new Set()), seen.get(o)!);
