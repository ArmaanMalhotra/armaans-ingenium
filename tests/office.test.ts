import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { docxToOutline, limitOf, xlsxToOutline } from '../src/shared/office.ts';
import { importMarkdown } from '../src/shared/import.ts';
import { crc32, zipChunks } from '../src/server/zip.ts';

/** A compressed ZIP, as Word and Excel write them. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc32(raw), 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(raw.length, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(at, 42);
    parts.push(h, Buffer.from(name), data);
    central.push(c, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...central, end]));
}
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const p = (text: string, pr = '') => `<w:p w:rsidR="00A1"><w:pPr>${pr}</w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${x(text.slice(0, 3))}</w:t></w:r><w:r><w:t>${x(text.slice(3))}</w:t></w:r></w:p>`;
const style = (s: string) => `<w:pStyle w:val="${s}"/>`;
const num = (id: number, lvl = 0) => `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${id}"/></w:numPr>`;
const tbl = (rows: string[][]) => `<w:tbl><w:tblPr/>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr/>${p(c)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
const docx = (body: string) =>
  zip({
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="x"><w:body>${body}<w:sectPr/></w:body></w:document>`,
    // style IDs are translated in non-English Word; the names are not
    'word/styles.xml': `<w:styles><w:style w:styleId="Titel"><w:name w:val="Title"/></w:style><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:styleId="berschrift2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style><w:style w:styleId="Mine"><w:name w:val="My Heading"/><w:basedOn w:val="berschrift2"/></w:style><w:style w:styleId="TOC1"><w:name w:val="toc 1"/></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
  });
const steps = (text: string) => {
  const r = importMarkdown(text);
  expect(r.errors).toEqual([]);
  return r.content!.sections.flatMap((s) => s.steps.map((t) => ({ section: s.title, ...t })));
};

describe('limits in tables', () => {
  it('reads clear limits and leaves the rest alone', () => {
    expect(limitOf('3.3 V ± 5 %')).toBe('3.135..3.465 V');
    expect(limitOf('3.3 ±0.1 V')).toBe('3.2..3.4 V');
    expect(limitOf('7.0 - 8.4 V')).toBe('7..8.4 V');
    expect(limitOf('-20 to 50 °C')).toBe('-20..50 °C');
    expect(limitOf('≤ 5 A')).toBe('<= 5 A');
    expect(limitOf('min. 10 MΩ')).toBe('>= 10 MΩ');
    for (const s of ['3,3 V ± 5 %', '8.4 - 7.0 V', 'LED green', '5 V', '3 of 5', '2026-12-23', 'Rev 3 - 4 pins', '3.3 V ± 50 mV', '1-2-3']) expect([s, limitOf(s)]).toEqual([s, null]);
  });
});

describe('Word import', () => {
  it('uses headings, whatever their style is called, and skips the contents list', async () => {
    const r = await docxToOutline(
      docx(
        p('EPS Test', style('Titel')) + p('Setup ... 1', style('TOC1')) + p('Setup', style('berschrift1')) + p('Connect the supply', style('Mine')) + p('Set 8.0 V & <1 A.') + p('WARNING: Live terminals') + p('Red to plus', num(2)) +
          `<w:p><w:del><w:r><w:delText>old</w:delText><w:t>old</w:t></w:r></w:del><w:ins><w:r><w:t>new text</w:t></w:r></w:ins><w:r><w:drawing/></w:r></w:p>` +
          tbl([['Parameter', 'Min', 'Max', 'Unit', 'Actual'], ['3V3 rail', '3.135', '3.465', 'V', ''], ['Ripple', '', '50', 'mV', ''], ['Leak', '', '7,9', 'uA', '']]) +
          p('Close', style('berschrift1')) + p('Power off', style('berschrift2')),
      ),
    );
    expect(r.text.startsWith('# EPS Test\n')).toBe(true);
    const s = steps(r.text);
    expect(s.map((t) => [t.section, t.title])).toEqual([['Setup', 'Connect the supply'], ['Close', 'Power off']]);
    expect(s[0].body).toMatch(/Set 8\.0 V & <1 A\./);
    expect(s[0].body).toMatch(/new text/);
    expect(s[0].body).not.toMatch(/old/);
    expect(s[0].callouts).toEqual([{ level: 'warning', text: 'Live terminals' }]);
    expect(s[0].inputs[0]).toMatchObject({ label: '3V3 rail', min: 3.135, max: 3.465, unit: 'V' });
    expect(s[0].inputs[1]).toMatchObject({ label: 'Ripple', max: 50, unit: 'mV' });
    expect(s[0].inputs[2]).toMatchObject({ type: 'checkbox', label: expect.stringMatching(/7,9/) }); // never guessed as 79
    expect(r.notes.join(' ')).toMatch(/tracked changes.*Pictures.*comma/s);
  });
  it('uses a numbered list under single headings, and tables of steps', async () => {
    const list = await docxToOutline(docx(p('Setup', style('berschrift1')) + p('Put on the wrist strap', num(1)) + p('left hand', num(1, 1)) + p('Remove the cover', num(1))));
    expect(steps(list.text).map((t) => t.title)).toEqual(['Put on the wrist strap', 'Remove the cover']);
    const long = 'Apply power to the board. ' + 'Then watch the display closely for a while. '.repeat(5);
    const t = await docxToOutline(docx(tbl([['Step', 'Description', 'Expected result', 'Actual', 'Initials'], ['Power on', 'Power on', 'Power on', 'Power on', 'Power on'], ['1', long, 'LED green', '', ''], ['2', 'Measure the bus', '7.0 - 8.4 V', '', '']])));
    const s = steps(t.text);
    expect(s.map((q) => [q.section, q.title])).toEqual([['Power on', 'Apply power to the board…'], ['Power on', 'Measure the bus']]);
    expect(s[0].body).toMatch(/watch the display/);
    expect(s[0].inputs[0]).toMatchObject({ type: 'checkbox', label: 'LED green' });
    expect(s[1].inputs[0]).toMatchObject({ min: 7, max: 8.4, unit: 'V' });
  });
  it('reads numbers typed by hand, but not a line that happens to start with a number', async () => {
    const s = await docxToOutline(docx(tbl([['Step', 'Description', 'Limits'], ['1', 'Setup', ''], ['1.1', 'Connect the PSU', ''], ['2', 'Loads', ''], ['2.1', 'Measure 5V rail', '4.9 to 5.1 V'], ['3', 'Power off', '']])));
    expect(s.text.match(/^##.*/gm)).toEqual(['## Setup', '### Connect the PSU', '## Loads', '### Measure 5V rail', '### Power off']);
    const r = await docxToOutline(docx(p('1. Connect the load') + p('Use 4 mm leads') + p('2. Set 30 dB')));
    expect(steps(r.text).map((t) => [t.section, t.title])).toEqual([['Procedure', 'Connect the load'], ['Procedure', 'Set 30 dB']]);
    const no = await docxToOutline(docx(p('12 V supply needed') + p('30 dB attenuator needed')));
    expect(no.text).toBe('12 V supply needed\n30 dB attenuator needed\n');
  });
  it('refuses other files with a plain message', async () => {
    await expect(docxToOutline(new TextEncoder().encode('hello world, this is not a zip file at all'))).rejects.toThrow(/not a Word/);
    const chunks: Uint8Array[] = [];
    for await (const c of zipChunks((async function* () { yield { name: 'a.txt', data: new Uint8Array(3) }; })())) chunks.push(c);
    await expect(docxToOutline(new Uint8Array(Buffer.concat(chunks)))).rejects.toThrow(/not a Word document/);
  });
  it('stops at a file that unpacks to an enormous size', async () => {
    await expect(docxToOutline(zip({ 'word/document.xml': ' '.repeat(45 * 1024 * 1024) }))).rejects.toThrow(/too large/);
  });
});

describe('Excel import', () => {
  it('reads each sheet as a section', async () => {
    const strings = ['Step', 'Action', 'Limit', 'Unit', 'Reading', 'Turn on', 'Measure idle current'];
    const cell = (r: string, i: number) => `<c r="${r}" t="s"><v>${i}</v></c>`;
    const f = zip({
      'xl/workbook.xml': `<workbook><sheets><sheet name="Bench test" sheetId="1" r:id="rId1"/><sheet name="Lists" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
      'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><r><t>${s}</t></r></si>`).join('')}</sst>`,
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${cell('A1', 0)}${cell('B1', 1)}${cell('C1', 2)}${cell('D1', 3)}${cell('E1', 4)}</row><row r="2"><c r="A2"><v>1</v></c>${cell('B2', 5)}</row><row r="3"><c r="A3"><v>2</v></c>${cell('B3', 6)}<c r="C3" t="inlineStr"><is><t>40 to 120</t></is></c><c r="D3" t="str"><v>mA</v></c></row></sheetData></worksheet>`,
    });
    const r = await xlsxToOutline(f);
    const s = steps(r.text);
    expect(s.map((t) => [t.section, t.title])).toEqual([['Bench test', 'Turn on'], ['Bench test', 'Measure idle current']]);
    expect(s[1].inputs[0]).toMatchObject({ min: 40, max: 120, unit: 'mA' });
    expect(r.notes.join()).toMatch(/Hidden sheet "Lists"/);
  });
});
