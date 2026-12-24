// npm run restore -- <backup.zip> <new data folder>
import fs from 'node:fs';
import path from 'node:path';
import { readStoredZip, type Source } from './backup.ts';
import { config } from './config.ts';
import { sha256 } from './crypto.ts';
import { openPglite } from './db.ts';
import { verifyAudit, verifyRun } from './integrity.ts';
import { nodePlatform, pgliteDir } from './platform-node.ts';
import { setPlatform } from './platform.ts';

const [file, dir] = process.argv.slice(2);
if (!file || !dir) {
  console.error('Usage: npm run restore -- <backup.zip> <new, empty data folder>');
  process.exit(2);
}
if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
  console.error(`${dir} is not empty. Restore into a new folder, so nothing is overwritten.`);
  process.exit(2);
}
// Read piece by piece: a backup with years of photos is larger than what fits in memory.
const fd = fs.openSync(file, 'r');
const source: Source = {
  size: fs.fstatSync(fd).size,
  read(at, length) {
    const b = new Uint8Array(length);
    for (let got = 0; got < length; ) {
      const n = fs.readSync(fd, b, got, Math.min(length - got, 2 ** 30), at + got);
      if (!n) throw new Error('This is not a complete backup file. The download may have been cut short.');
      got += n;
    }
    return b;
  },
};
config.dataDir = path.resolve(dir);
setPlatform(nodePlatform);
fs.mkdirSync(config.dataDir, { recursive: true });
let n = 0;
const held = new Set<string>();
const hurt = new Set<string>();
let dump: Uint8Array | null = null;
try {
  for (const { name, data } of readStoredZip(source)) {
    if (name === 'database.tar.gz') dump = data;
    else if (name.startsWith('uploads/') && sha256(data) === name.slice(8)) (await nodePlatform.blobs.put(name.slice(8), data), held.add(name.slice(8)), n++);
    else if (/^(uploads|damaged)\//.test(name)) hurt.add(name.split('/')[1]); // it was already wrong when the backup was made
  }
  if (!dump) throw new Error('This backup has no database in it (see its README.txt).');
} catch (e) {
  fs.rmSync(path.join(config.dataDir, 'uploads'), { recursive: true, force: true }); // only what was written just now
  console.error(`Nothing was restored. ${(e as Error).message}`);
  process.exit(1);
}
const db = await openPglite(pgliteDir(), new Blob([dump as BlobPart], { type: 'application/x-gzip' }));
const runs = await db.query('SELECT id, run_no FROM runs ORDER BY run_no');
const bad: string[] = [];
for (const r of runs) {
  const v = await verifyRun(db, r.id);
  if (!v.ok) bad.push(`RUN-${String(r.run_no).padStart(4, '0')}: ${v.problems.join(' ')}`);
}
const a = await verifyAudit(db);
if (!a.ok) bad.push(`Audit log: ${a.problems.join(' ')}`);
const lost = (await db.query('SELECT id, filename FROM attachments ORDER BY filename')).filter((f) => !held.has(f.id));
await db.close();
console.log(`Restored ${runs.length} runs and ${n} files into ${config.dataDir}`);
if (lost.length) {
  console.error(`${lost.length} file(s) in the records could not be restored, because the backup does not hold a good copy:`);
  for (const f of lost) console.error(`  ${f.filename} (${hurt.has(f.id) ? 'damaged' : 'missing'}; SHA-256 ${f.id})`);
  console.error('Everything else was restored and can be used. If you find a file, put it back as uploads/<first two characters>/<SHA-256>.');
}
if (bad.length) {
  console.error('Integrity problems:\n' + bad.join('\n'));
  process.exit(1);
}
if (lost.length) process.exit(1);
console.log(`Every run passed its integrity check. Start with: DATA_DIR=${JSON.stringify(dir)} npm start`);
