// Browser test of the authoring + approval cycle and the detail pages, against
// the in-browser demo. Usage: node e2e/demo-authoring.mjs <demo url> [shotDir]
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:5288/armaans-ingenium/';
const shots = process.argv[3] ?? 'e2e-shots';
(await import('node:fs')).mkdirSync(shots, { recursive: true });
const PW = 'ingenium-demo';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
page.on('dialog', (d) => d.accept());
const shot = (n) => page.screenshot({ path: `${shots}/${n}.png` });
let failed = 0;
const step = async (name, fn) => {
  const t = Date.now();
  try {
    await fn();
    console.log(`ok   ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    await shot('fail-' + name.replace(/\W+/g, '-'));
  }
};
const loginAs = async (who, hello) => {
  await page.evaluate(() => localStorage.removeItem('aig-demo-session'));
  await page.goto(base);
  await page.reload();
  await page.getByText(who).first().click();
  await page.getByText(`Hello, ${hello}`).waitFor({ timeout: 30_000 });
};
const signDialog = async () => {
  const dlg = page.getByRole('dialog');
  await dlg.locator('input[type=password]').fill(PW);
  await dlg.getByRole('button', { name: 'Sign' }).click();
};

await step('boot', async () => {
  await page.goto(base);
  await page.getByText('Priya Author').waitFor({ timeout: 120_000 });
});

let draftUrl = '';
await step('author opens v2 draft with carried redline', async () => {
  await loginAs('Priya Author', 'Priya');
  await page.goto(base + '#/procedures');
  await page.getByText('EX-EPS-001').first().click();
  await page.getByRole('link', { name: /v2/ }).first().click();
  await page.getByText('Incorporate (apply change)').waitFor({ timeout: 15_000 });
  draftUrl = page.url();
  await shot('a1-draft');
});
await step('incorporate redline and submit for review', async () => {
  await page.getByText('Incorporate (apply change)').first().click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Submit for review' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('textarea, input').first().fill('Raise PSU current limit to 0.6 A per RUN-0001 redline.');
  await dlg.getByRole('button', { name: /Submit/ }).click();
  await page.getByText(/In review/).first().waitFor({ timeout: 10_000 });
  await shot('a2-submitted');
});
await step('approver approves', async () => {
  await loginAs('Marcus Approver', 'Marcus');
  await page.goto(draftUrl);
  await page.getByRole('button', { name: /Approve as/ }).first().click();
  await signDialog();
  await page.waitForTimeout(1500);
  await shot('a3-approver');
});
await step('QA approves → released', async () => {
  await loginAs('Quinn QA', 'Quinn');
  await page.goto(draftUrl);
  await page.getByRole('button', { name: /Approve as/ }).first().click();
  await signDialog();
  await page.getByText('Released').first().waitFor({ timeout: 10_000 });
  await shot('a4-released');
});
await step('anomaly detail', async () => {
  await page.goto(base + '#/anomalies');
  await page.getByText('AR-0001').first().click();
  await page.getByText(/root cause/i).first().waitFor({ timeout: 10_000 });
  await shot('a5-anomaly');
});
await step('unit detail with history', async () => {
  await page.goto(base + '#/units');
  await page.getByText('EPS-EM-0007').first().click();
  await page.getByText(/history/i).first().waitFor({ timeout: 10_000 });
  await shot('a6-unit');
});
await step('admin pages', async () => {
  await loginAs('Ada Admin', 'Ada');
  for (const tab of ['', '?tab=tokens', '?tab=audit', '?tab=integrity']) {
    await page.goto(base + '#/admin' + tab);
    await page.waitForTimeout(1200);
  }
  await shot('a7-admin-integrity');
});
await step('conductor starts a run from the procedure page', async () => {
  await loginAs('Theo Conductor', 'Theo');
  await page.goto(base + '#/procedures');
  await page.getByText('EX-DEP-002').first().click();
  await page.getByRole('button', { name: /Start run/ }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor();
  await shot('a8-start-dialog');
  await dlg.getByRole('button', { name: /Start/ }).last().click();
  await page.getByText('Mount and fixture').first().waitFor({ timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (!/#\/runs\//.test(page.url())) throw new Error('did not navigate to run: ' + page.url());
  await shot('a9-new-run');
});

await step('author imports a procedure from text', async () => {
  await loginAs('Priya Author', 'Priya');
  await page.goto(base + '#/procedures');
  await page.getByRole('button', { name: 'Import from text' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText('Load an example').click();
  await dlg.getByPlaceholder('e.g. PRC-ADCS-004').fill('PRC-ADCS-004');
  await page.waitForTimeout(500);
  await shot('a10-import');
  await dlg.getByRole('button', { name: 'Create draft' }).click();
  await page.waitForURL(/#\/versions\//, { timeout: 15_000 });
  await page.getByText('Spin-up to 3000 rpm').first().waitFor({ timeout: 10_000 });
  await shot('a11-imported-draft');
});

console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].slice(0, 20).join('\n') : 'no page errors');
console.log(failed ? `${failed} step(s) failed` : 'all steps passed');
await browser.close();
