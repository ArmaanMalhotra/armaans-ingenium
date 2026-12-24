// A complete backup in one file: the database and every photo and attachment.
// `npm run restore -- <file.zip> <new data folder>` turns it back into a working server.
import type { User } from './auth.ts';
import { sha256 } from './crypto.ts';
import type { Db } from './db.ts';
import { audit } from './integrity.ts';
import { platform } from './platform.ts';
import { crc32, toStream, zipChunks, type ZipFile } from './zip.ts';

export async function fullBackup(db: Db, user: User) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  await db.tx((q) => audit(q, user, 'backup.downloaded', 'system', 'backup', { stamp }));
  async function* files(): AsyncGenerator<ZipFile> {
    // The file list is read after the snapshot, so nothing in the snapshot can be left out.
    const dump = db.dump ? new Uint8Array(await (await db.dump()).arrayBuffer()) : null;
    if (dump) yield { name: 'database.tar.gz', data: dump };
    const rows = await db.query('SELECT id, filename FROM attachments ORDER BY id');
    const missing: string[] = [];
    const damaged: string[] = [];
    for (const r of rows) {
      const data = await platform().blobs.get(r.id);
      if (!data) missing.push(`${r.id}  ${r.filename}`);
      else if (sha256(data) === r.id) yield { name: `uploads/${r.id}`, data };
      else (damaged.push(`${r.id}  ${r.filename}`), yield { name: `damaged/${r.id}`, data });
    }
    yield {
      name: 'README.txt',
      data: new TextEncoder().encode(
        [
          `Complete backup made ${stamp}.`,
          dump ? 'To restore: npm run restore -- <this file> <new, empty data folder>, then start the server with DATA_DIR set to that folder.' : 'This server uses PostgreSQL, so this file holds only the photos and attachments. Restore the database from its own pg_dump backup, then copy uploads/ into DATA_DIR.',
          `Files: ${rows.length - missing.length - damaged.length} of ${rows.length}.`,
          ...(missing.length ? ['MISSING from storage when this backup was made:', ...missing] : []),
          ...(damaged.length ? ['DAMAGED in storage: these files changed after they were uploaded. What is left of them is in damaged/ and is not restored:', ...damaged] : []),
        ].join('\r\n') + '\r\n',
      ),
    };
  }
  return { filename: `ingenium-full-${stamp}.zip`, stream: toStream(zipChunks(files())) };
}

export interface Source {
  size: number;
  read(at: number, length: number): Uint8Array;
}

/** Read a ZIP written by zip.ts (files stored without compression) one file at a time, checking each. */
export function* readStoredZip(src: Source): Generator<ZipFile> {
  const view = (at: number, n: number) => {
    const b = src.read(at, n);
    return new DataView(b.buffer, b.byteOffset, b.byteLength);
  };
  const cut = () => new Error('This is not a complete backup file. The download may have been cut short.');
  const end = src.size - 22;
  if (end < 0) throw cut();
  const e = view(end, 22);
  if (e.getUint32(0, true) !== 0x06054b50) throw cut();
  let count = e.getUint16(10, true), size = e.getUint32(12, true), at = e.getUint32(16, true);
  if (at === 0xffffffff) {
    const far = view(end - 76, 76);
    if (far.getUint32(0, true) !== 0x06064b50) throw cut();
    count = Number(far.getBigUint64(32, true));
    size = Number(far.getBigUint64(40, true));
    at = Number(far.getBigUint64(48, true));
  }
  const dir = view(at, size);
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (dir.getUint32(p, true) !== 0x02014b50 || dir.getUint16(p + 10, true) !== 0) throw new Error('This backup file was changed by another program. Use the original download.');
    const length = dir.getUint32(p + 24, true);
    const nameLen = dir.getUint16(p + 28, true);
    const extra = dir.getUint16(p + 30, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLen));
    let from = dir.getUint32(p + 42, true);
    if (from === 0xffffffff && extra === 12) from = Number(dir.getBigUint64(p + 46 + nameLen + 4, true));
    const head = view(from, 30);
    const data = src.read(from + 30 + head.getUint16(26, true) + head.getUint16(28, true), length);
    if (crc32(data) !== dir.getUint32(p + 16, true)) throw new Error(`${name} is damaged in this backup file.`);
    yield { name, data };
    p += 46 + nameLen + extra + dir.getUint16(p + 32, true);
  }
}
