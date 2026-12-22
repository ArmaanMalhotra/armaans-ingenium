// Demo: "Simulate a teammate" — Sam Operator works steps while you watch.
// Usage: node e2e/demo-teammate.mjs <demo url> [shotDir]
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:5288/armaans-ingenium/';
const shots = process.argv[3] ?? 'e2e-shots';
(await import('node:fs')).mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
await page.goto(base);
await page.getByText('Theo Conductor').first().click({ timeout: 120_000 });
await page.getByText('Hello, Theo').waitFor();
await page.goto(base + '#/runs');
await page.getByText('RUN-0003').first().click();
await page.getByRole('button', { name: /Simulate a teammate/ }).click();
await page.waitForTimeout(4500);
await page.screenshot({ path: `${shots}/t1-teammate-working.png` });
await page.getByText(/Sam (filled|signed|finished|stopped)|No open steps/).first().waitFor({ timeout: 60_000 });
const toast = await page.getByText(/Sam (filled|signed|finished|stopped)|No open steps/).first().textContent();
await page.screenshot({ path: `${shots}/t2-teammate-done.png` });
const complete = await page.locator('nav button:has(span:text("✓"))').count();
console.log('toast:', toast);
console.log('steps complete in navigator:', complete);
console.log(complete >= 3 ? 'ok   teammate simulation' : 'FAIL teammate simulation');
await browser.close();
