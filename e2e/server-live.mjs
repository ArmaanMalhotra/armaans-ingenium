// Two people on the same run against a real server: what one records appears on
// the other's screen live (Server-Sent Events). Usage: node e2e/server-live.mjs http://localhost:3000 [shotDir]
import { chromium } from '@playwright/test';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const shots = process.argv[3] ?? 'e2e-shots';
(await import('node:fs')).mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();

async function person(name, hello) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${hello}] pageerror: ${e.message}`));
  await page.goto(base + '/');
  await page.getByText(name).first().click();
  await page.getByText(`Hello, ${hello}`).waitFor({ timeout: 20_000 });
  return page;
}

const tc = await person('Theo Conductor', 'Theo');
const op = await person('Olivia Operator', 'Olivia');
const runs = await (await tc.request.get(base + '/api/runs')).json();
const com = runs.find((r) => r.procedureNumber === 'EX-COM-003' && r.status === 'in_progress');
await tc.goto(`${base}/runs/${com.id}`);
await op.goto(`${base}/runs/${com.id}`);
await tc.locator('#step-com-power').waitFor();
await op.locator('#step-com-power').waitFor();
await op.waitForTimeout(2500);

// presence: Theo should see Olivia on the run
const presence = await tc.locator('[title*="Olivia"]').count();
console.log(presence ? 'ok   presence: conductor sees operator on the run' : 'FAIL presence not shown');

const card = op.locator('#step-com-power');
await card.locator('input').first().fill('7.88');
await card.getByRole('button', { name: 'Record' }).first().click();
const t0 = Date.now();
try {
  await tc.locator('#step-com-power').getByText('Olivia Operator', { exact: false }).first().waitFor({ timeout: 5000 });
  console.log(`ok   live update reached the conductor in ${Date.now() - t0} ms (no reload)`);
} catch {
  console.log('FAIL live update did not arrive');
}
await tc.screenshot({ path: `${shots}/s1-conductor-live.png` });

// telemetry is live on the server too (SIM_TELEMETRY=true)
const live = await tc.locator('#step-com-power').getByText('eps.vbat').count();
console.log(live ? 'ok   telemetry channel shown on bound input' : 'FAIL no telemetry badge');

// PDF over HTTP
const pdf = await tc.request.get(`${base}/api/runs/${runs.find((r) => r.status === 'completed').id}/report.pdf`);
const body = await pdf.body();
console.log(pdf.status() === 200 && body.subarray(0, 5).toString() === '%PDF-' ? `ok   PDF ${body.length} bytes` : 'FAIL pdf');
await browser.close();
