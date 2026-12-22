// Smoke test of the browser-only demo build: boots, logs in, walks the main
// screens, records a live-telemetry value, signs a step, and opens the PDF.
// Usage: node e2e/demo-smoke.mjs http://127.0.0.1:5288/armaans-ingenium/ [screenshotDir]
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:5288/armaans-ingenium/';
const shots = process.argv[3] ?? 'e2e-shots';
const fs = await import('node:fs');
fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
const shot = (n) => page.screenshot({ path: `${shots}/${n}.png`, fullPage: false });
const step = async (name, fn) => {
  const t = Date.now();
  try {
    await fn();
    console.log(`ok   ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    await shot('fail-' + name.replace(/\W+/g, '-'));
  }
};

await step('boot + seed', async () => {
  await page.goto(base);
  await page.getByText('Theo Conductor').waitFor({ timeout: 120_000 });
  await shot('01-login');
});
await step('login as conductor', async () => {
  await page.getByText('Theo Conductor').click();
  await page.getByText('Hello, Theo').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot('02-dashboard');
});
for (const [path, text, n] of [
  ['#/procedures', 'EX-EPS-001', '03-procedures'],
  ['#/units', 'SAT-EM-01', '04-units'],
  ['#/anomalies', 'AR-0001', '05-anomalies'],
  ['#/telemetry', 'eps.vbat', '06-telemetry'],
  ['#/runs', 'RUN-0001', '07-runs'],
  ['#/guide', 'demo', '08-guide'],
]) {
  await step('page ' + path, async () => {
    await page.goto(base + path);
    await page.getByText(text).first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(800);
    await shot(n);
  });
}
await step('procedure detail + version', async () => {
  await page.goto(base + '#/procedures');
  await page.getByText('EX-EPS-001').first().click();
  await page.getByText(/Versions/i).first().waitFor({ timeout: 10_000 });
  await shot('09-procedure');
});
await step('open comms run (RUN-0003)', async () => {
  await page.goto(base + '#/runs');
  await page.getByText('RUN-0003').first().click();
  await page.getByText('Power on and record bus telemetry').first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2500);
  await shot('10-run');
});
await step('log out, operator captures telemetry and signs', async () => {
  const url = page.url();
  await page.evaluate(() => localStorage.removeItem('aig-demo-session'));
  await page.goto(base);
  await page.getByText('Olivia Operator').click();
  await page.getByText('Hello, Olivia').waitFor({ timeout: 30_000 });
  await page.goto(url);
  await page.getByText('Power on and record bus telemetry').first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2000);
  const card = page.locator('#step-com-power');
  const caps = card.getByRole('button', { name: 'Capture' });
  const n = await caps.count();
  for (let i = 0; i < n; i++) {
    await caps.nth(i).click();
    await page.waitForTimeout(700);
  }
  await shot('11-captured');
  await card.getByRole('button', { name: 'Sign', exact: true }).first().click();
  await page.waitForTimeout(1500);
  await card.getByText('Performed by').first().waitFor({ timeout: 5000 });
  await shot('12-signed');
});
await step('completed run PDF renders', async () => {
  await page.goto(base + '#/runs');
  await page.getByText('RUN-0001').first().click();
  await page.getByText('Report PDF').waitFor({ timeout: 15_000 });
  await shot('13-run1');
  const size = await page.evaluate(async () => {
    const w = window;
    const r = await w.__ingenium.app.fetch(new Request(location.origin + '/api/runs/' + location.hash.split('/').pop() + '/report.pdf', { headers: { 'x-session-token': localStorage.getItem('aig-demo-session') } }));
    const b = await r.arrayBuffer();
    return [r.status, b.byteLength, new TextDecoder().decode(new Uint8Array(b).slice(0, 5))];
  });
  console.log('     pdf:', size);
  if (size[0] !== 200 || size[2] !== '%PDF-') throw new Error('bad pdf ' + size);
});
await step('mobile layout', async () => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(base + '#/');
  await page.waitForTimeout(1500);
  await shot('14-tablet-dashboard');
});

console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].slice(0, 20).join('\n') : 'no page errors');
await browser.close();
