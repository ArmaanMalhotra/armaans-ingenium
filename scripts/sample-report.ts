// Generate a sample as-run PDF from the demo data: node scripts/sample-report.ts out.pdf
import fs from 'node:fs';
import { openPglite } from '../src/server/db.ts';
import { setPlatform } from '../src/server/platform.ts';
import { nodePlatform } from '../src/server/platform-node.ts';
import { config } from '../src/server/config.ts';
import { seedDemo } from '../src/server/seed.ts';
import * as R from '../src/server/runs.ts';
import { verifyRun } from '../src/server/integrity.ts';
import { buildRunPdf } from '../src/server/pdf.ts';

const out = process.argv[2] ?? 'sample-report.pdf';
config.dataDir = fs.mkdtempSync((process.env.TMPDIR ?? '/tmp/') + 'aig-sample-');
setPlatform(nodePlatform);
const db = await openPglite();
const users = (await seedDemo(db, { quiet: true }))!;
const runNo = Number(process.argv[3] ?? 1);
const [row] = await db.query('SELECT id FROM runs WHERE run_no = $1', [runNo]);
const data = await R.getRun(db, row.id);
const pdf = await buildRunPdf(db, data, await verifyRun(db, row.id), users.qa);
fs.writeFileSync(out, pdf);
console.log(`wrote ${out} (${pdf.length} bytes)`);
await db.close();
