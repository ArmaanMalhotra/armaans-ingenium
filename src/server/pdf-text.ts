// The PDF font has Latin, Greek and Cyrillic letters but few symbols and no other scripts.
// Write common symbols in plain characters, and say so on the page when a letter cannot be printed.
import type { TDocumentDefinitions } from 'pdfmake/interfaces';

const PLAIN: Record<string, string> = { '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '⟶': '->', '↑': '^', '✓': '[x]', '✔': '[x]', '☑': '[x]', '☒': '[X]', '✗': '[X]', '✘': '[X]', '☐': '[ ]', '□': '[ ]', '▯': '[ ]', '■': '•', '▪': '•', '●': '•', '○': 'o', '⚠': '!', '⌀': 'Ø', '∅': 'Ø', '⟂': 'perpendicular to', '∥': 'parallel to', '∠': 'angle ', '℃': '°C', '℉': '°F', 'Ω': 'Ω', '\uFE0F': '', '\u200B': '' };
const SYMBOL = new RegExp(`[${Object.keys(PLAIN).join('')}]`, 'gu');
/** Hebrew, Arabic, Indic, Thai, Chinese, Japanese, Korean, emoji. */
const UNPRINTABLE = /[\u0530-\u1CFF\u2E80-\uD7FF\uF900-\uFDFF\uFE30-\uFFEF\u{10000}-\u{10FFFF}]/u;

export function printable(def: TDocumentDefinitions): TDocumentDefinitions {
  let sample = '';
  const text = (s: string) => {
    if (!sample) sample = UNPRINTABLE.exec(s)?.[0] ?? '';
    return s.replace(SYMBOL, (c) => PLAIN[c]);
  };
  const walk = (n: any, isText: boolean): any => {
    if (typeof n === 'string') return isText ? text(n) : n;
    if (Array.isArray(n)) return n.map((x) => walk(x, true)); // a bare string in a list is text
    if (!n || typeof n !== 'object' || Object.getPrototypeOf(n) !== Object.prototype) return n;
    const out: any = {};
    for (const [k, v] of Object.entries(n)) out[k] = k === 'text' ? walk(v, true) : typeof v === 'string' || k === 'layout' || k === 'margin' || k === 'widths' || k === 'style' ? v : walk(v, false);
    return out;
  };
  const content = walk(def.content, true);
  const note = sample ? [{ text: `This PDF font does not have some of the characters used here (for example U+${sample.codePointAt(0)!.toString(16).toUpperCase()}). They print as empty boxes, but the application shows them and the CSV files have them. An administrator can set PDF_FONT to a font that has them.`, fontSize: 7.5, color: '#b45309', margin: [0, 8, 0, 0] as [number, number, number, number] }] : [];
  return { ...def, content: [content, ...note] };
}
