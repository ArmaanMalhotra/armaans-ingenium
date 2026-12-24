// Walks the equipment, comparison, verification and data-package screens on a demo-seeded server.
// Usage: node e2e/campaign.mjs http://127.0.0.1:3000 [screenshotDir]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { zipChunks } from '../src/server/zip.ts';
const base = process.argv[2] ?? 'http://127.0.0.1:3000';
const shots = process.argv[3] ?? 'e2e-shots';
fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
const errors = [];
let failed = 0;
const session = async (email, viewport = { width: 1400, height: 950 }) => {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const r = await ctx.request.post(base + '/api/auth/login', { data: { email, password: 'ingenium-demo' }, headers: { origin: base } });
  if (!r.ok()) throw new Error('login ' + (await r.text()));
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()} @ ${page.url()}`));
  return page;
};
const broken = new Set();
const step = async (page, name, fn) => {
  if (broken.has(page)) return console.log('skip ' + name);
  try {
    await fn();
    console.log('ok   ' + name);
  } catch (e) {
    failed++;
    broken.add(page);
    console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ')}`);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${shots}/${name.replace(/\W+/g, '-')}.png` });
};
const see = (page, t) => page.getByText(t).first().waitFor({ timeout: 5000 });
const qa = await session('qa@example.org');
const tc = await session('conductor@example.org');
const author = await session('author@example.org');
const phone = await session('operator@example.org', { width: 390, height: 844 });

await Promise.all([
  (async () => {
    await step(qa, 'equipment list', async () => {
      await qa.goto(base + '/equipment');
      await see(qa, 'Calibration expired');
    });
    await step(qa, 'equipment detail', async () => {
      await qa.getByText('LAB-DMM-05').click();
      await see(qa, /Runs that used it \([1-9]/);
    });
    await step(qa, 'verification', async () => {
      await qa.goto(base + '/verification');
      await qa.getByText('Regulated rails').click();
      await see(qa, 'Test evidence');
    });
    await step(qa, 'close requirement without test', async () => {
      await qa.getByText('Orbital lifetime').click();
      const reopen = qa.getByRole('button', { name: 'Reopen' });
      if (await reopen.isVisible()) await reopen.click(); // left closed by an earlier walk
      await qa.getByRole('button', { name: 'Close without a test…' }).click();
      await qa.getByPlaceholder(/Thermal analysis/).fill('Lifetime analysis LA-001 rev A');
      await qa.getByRole('button', { name: 'Close requirement' }).click();
      await see(qa, 'Lifetime analysis LA-001 rev A');
    });
  })(),
  (async () => {
    await step(tc, 'unit trends', async () => {
      await tc.goto(base + '/units');
      await tc.getByText('EPS-EM-0007').first().click();
      await see(tc, 'Measurements across runs');
      await tc.getByText('Measurements across runs').scrollIntoViewIfNeeded();
    });
    await step(tc, 'data package', async () => {
      const [d] = await Promise.all([tc.waitForEvent('download', { timeout: 20000 }), tc.getByRole('button', { name: 'Data package' }).click()]);
      await d.saveAs(`${shots}/package.zip`);
    });
    await step(tc, 'start run options', async () => {
      await tc.goto(base + '/procedures');
      await tc.getByText('EX-EPS-005').first().click();
      await tc.getByRole('button', { name: /start.*run/i }).first().click();
      const dlg = tc.getByRole('dialog');
      await dlg.locator('select').nth(1).selectOption({ label: 'EPS-EM-0007 — EPS board (DS-EPS-200 rev C)' });
      await dlg.locator('option', { hasText: 'Latest baseline (RUN-0001)' }).waitFor({ state: 'attached', timeout: 5000 });
      await dlg.getByLabel('Add from the equipment list').selectOption({ index: 1 });
      const ir = await dlg.getByLabel('Add from the equipment list').locator('option', { hasText: 'LAB-IR-02' }).getAttribute('value');
      await dlg.getByLabel('Add from the equipment list').selectOption(ir);
      await dlg.getByPlaceholder(/why is it acceptable/).fill('Used for indication only');
      await dlg.getByLabel('QA email').fill('qa@example.org');
      await dlg.getByLabel('QA password').fill('ingenium-demo');
    });
    await step(tc, 'start run accepted by QA', async () => {
      await tc.getByRole('dialog').getByRole('button', { name: 'Start run for record' }).click();
      await tc.waitForURL(/runs\//);
      await see(tc, /accepted by Quinn/i);
    });
    await step(tc, 'retest dialog', async () => {
      await tc.goto(base + '/anomalies');
      await tc.getByText('AR-0001').first().click();
      await tc.getByRole('button', { name: 'Start retest run' }).click();
      await see(tc, 'Start a retest for AR-0001');
    });
    await step(tc, 'hardware log', async () => {
      await tc.goto(base + '/units');
      await tc.getByText('SAT-EM-01').first().click();
      await see(tc, 'EPS J7');
      await tc.getByText('Hardware log').first().scrollIntoViewIfNeeded();
    });
    await step(tc, 'hardware log entry', async () => {
      await tc.getByRole('button', { name: 'Add entry' }).click();
      await tc.getByLabel('What happened').selectOption('torque');
      await tc.getByRole('combobox', { name: 'Fastener', exact: true }).fill('+X panel, screw 4');
      await tc.getByLabel('Measured torque').fill('0.6');
      await tc.getByLabel('Torque tool').selectOption({ label: 'LAB-TQ-03 — Torque screwdriver, 0.1 to 1.2 N·m' });
      await tc.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
      await see(tc, '+X panel, screw 4');
    });
    await step(tc, 'retest for an anomaly that did not come from a run', async () => {
      const id = await tc.evaluate(async () => {
        const units = await (await fetch('/api/units')).json();
        const unitId = units.find((u) => u.serial === 'UHF-EM-0005').id;
        const send = (method, p, b) => fetch(p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
        const a = await send('POST', '/api/anomalies', { title: 'Loose screw found at incoming inspection', unitId });
        await send('PATCH', `/api/anomalies/${a.id}`, { status: 'dispositioned', disposition: 'rework', rootCause: 'Not torqued' });
        return a.id;
      });
      const back = tc.url();
      await tc.goto(`${base}/anomalies/${id}`);
      const pick = tc.getByLabel(/^Procedure for the retest/);
      await pick.locator('option', { hasText: 'EX-COM-003' }).waitFor({ state: 'attached' });
      await pick.selectOption({ index: 1 });
      await tc.getByRole('button', { name: 'Start retest run' }).click();
      await see(tc, /Start a retest for AR-/);
      await tc.keyboard.press('Escape');
      await tc.goto(back);
    });
    await step(tc, 'document on a unit', async () => {
      await tc.getByLabel('Documents', { exact: true }).setInputFiles({ name: 'vibration-lab-report.txt', mimeType: 'text/plain', buffer: Buffer.from('report') });
      await tc.getByLabel('Note about the documents').fill('Lab report, rev A');
      await tc.getByRole('button', { name: 'Add', exact: true }).click();
      await see(tc, 'Lab report, rev A');
    });
    await step(tc, 'compare with the same part number', async () => {
      await tc.goto(base + '/units');
      await tc.getByText('EPS-EM-0007').first().click();
      await tc.getByRole('button', { name: 'Compare', exact: true }).click();
      await see(tc, 'No other unit with this part number');
    });
    await step(tc, 'run with shift (desktop)', async () => {
      await tc.goto(base + '/runs');
      await tc.getByText('RUN-0004').first().click();
      await see(tc, /Moved \+15\.1 %/);
    });
  })(),
  (async () => {
    await step(phone, 'run with shift (phone)', async () => {
      await phone.goto(base + '/runs');
      await phone.getByText('RUN-0004').first().click();
      await see(phone, /Moved \+15\.1 %/);
      await phone.getByText(/Moved \+15\.1 %/).first().scrollIntoViewIfNeeded();
    });
    await step(phone, 'nothing is wider than the phone', async () => {
      const wide = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 1) throw new Error(`the page is ${wide} px too wide`);
      await phone.getByRole('button', { name: 'All steps' }).click();
      await phone.getByRole('button', { name: /Next open step/ }).click();
    });
    await step(phone, 'comma as decimal point', async () => {
      await phone.goto(base + '/runs');
      await phone.getByText('RUN-0004').first().click();
      const box = phone.locator('input[inputmode=decimal]:enabled').first();
      await box.fill('7,9');
      await see(phone, 'Recorded as 7.9.');
      await box.fill('3,135');
      await phone.getByRole('button', { name: 'I mean 3.135' }).click();
      if ((await box.inputValue()) !== '3.135') throw new Error('comma not replaced');
      await box.fill('');
    });
    await step(phone, 'add an instrument during the run', async () => {
      await phone.getByRole('button', { name: 'Add', exact: true }).first().click();
      await phone.getByLabel('Instrument').locator('option', { hasText: 'LAB-ATT-30' }).waitFor({ state: 'attached' });
      await phone.getByLabel('Instrument').selectOption({ label: 'LAB-ATT-30 — 30 dB attenuator, 50 W' });
      await phone.getByRole('button', { name: 'Add to the run' }).click();
      await see(phone, /added by/);
    });
    await step(phone, 'anomaly with a photo from a step', async () => {
      await phone.getByRole('button', { name: 'Open anomaly' }).first().click();
      await phone.getByRole('dialog').getByLabel('Title').fill('Connector shell scratched');
      await phone.getByLabel('Photos or files').setInputFiles({ name: 'shell.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
      await phone.getByRole('dialog').getByRole('button', { name: 'Open anomaly' }).click();
      await see(phone, /AR-\d+ opened/);
      await phone.getByText('Connector shell scratched').first().click();
      await phone.getByRole('img', { name: /shell/ }).waitFor();
    });
  })(),
  (async () => {
    await step(author, 'template picker', async () => {
      await author.goto(base + '/procedures');
      await author.getByRole('button', { name: 'Use a template' }).click();
      await see(author, 'Thermal vacuum bakeout');
    });
    await step(author, 'word import', async () => {
      const p = (t, style) => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}</w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
      const row = (...c) => `<w:tr>${c.map((x) => `<w:tc>${p(x)}</w:tc>`).join('')}</w:tr>`;
      const files = {
        'word/styles.xml': '<w:styles><w:style w:styleId="H1"><w:name w:val="heading 1"/></w:style></w:styles>',
        'word/document.xml': `<w:document><w:body>${p('Bench test', 'H1')}${p('Work at an ESD bench.')}<w:tbl>${row('Step', 'Action', 'Expected', 'Actual', 'Initials')}${row('1', 'Turn on the supply', 'LED green', '', '')}${row('2', 'Measure the 3V3 rail', '3.3 V ± 5 %', '', '')}</w:tbl></w:body></w:document>`,
      };
      const parts = [];
      for await (const c of zipChunks((async function* () { for (const [name, t] of Object.entries(files)) yield { name, data: new TextEncoder().encode(t) }; })())) parts.push(c);
      await author.keyboard.press('Escape');
      await author.goto(base + '/procedures');
      await author.getByRole('button', { name: 'Import', exact: true }).click();
      await author.locator('input[type=file]').setInputFiles({ name: 'Bench test rev B.docx', mimeType: 'application/octet-stream', buffer: Buffer.concat(parts) });
      await see(author, /fill in by hand/);
      await see(author, 'Measure the 3V3 rail');
    });
    await step(author, 'template to editor', async () => {
      await author.goto(base + '/procedures');
      await author.getByRole('button', { name: 'Use a template' }).click();
      await author.getByRole('dialog').getByText('Mass and centre of gravity (3U)').click();
      await author.getByPlaceholder('e.g. PRC-ADCS-004').fill('PRC-MASS-' + (Date.now() % 100000));
      await author.getByRole('button', { name: 'Create draft' }).click();
      await author.waitForURL(/versions/);
      await see(author, 'Weigh the unit');
    });
    await step(author, 'calc editor', async () => {
      const edit = author.getByRole('button', { name: /^edit/i }).first();
      await author.waitForTimeout(500);
      if (await edit.isVisible().catch(() => false)) await edit.click();
      await author.getByText('Weigh the unit').first().click();
      await author.locator('input[placeholder^="100 * "]').scrollIntoViewIfNeeded({ timeout: 5000 });
      await see(author, 'Insert:');
    });
    await step(author, 'editor keeps edits across saves', async () => {
      // The page once went back to the text it first loaded after the first autosave.
      const saved = () => author.waitForResponse((r) => r.url().endsWith('/content') && r.request().method() === 'PUT' && r.ok(), { timeout: 6000 });
      const title = author.locator('input[value="Weigh the unit"]').first();
      await Promise.all([saved(), title.fill('Weigh the unit twice')]);
      await author.waitForTimeout(1200);
      const body = author.locator('textarea').first();
      await Promise.all([saved(), body.fill('First edit of the text.')]);
      await author.waitForTimeout(1200);
      await Promise.all([saved(), body.fill('Second edit of the text.')]);
      await author.reload();
      await see(author, 'Weigh the unit twice');
      await author.getByText('Weigh the unit twice').first().click();
      if ((await author.locator('textarea').first().inputValue()) !== 'Second edit of the text.') throw new Error('the last edit was lost');
    });
  })(),
]);
await browser.close();
for (const e of new Set(errors)) console.log('ERR  ' + e);
process.exit(failed || errors.length ? 1 : 0);
