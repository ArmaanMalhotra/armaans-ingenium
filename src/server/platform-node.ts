// Node implementation of the platform: files on disk, pdfmake's Node printer,
// database snapshots in data/backups.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { printable } from './pdf-text.ts';
import type { BackupInfo, Platform } from './platform.ts';

const require = createRequire(import.meta.url);

export const uploadsDir = () => path.resolve(config.dataDir, 'uploads');
export const backupsDir = () => path.resolve(config.dataDir, 'backups');
export const pgliteDir = () => path.resolve(config.dataDir, 'db');

let printer: any = null;
function getPrinter() {
  if (!printer) {
    const PdfPrinter = require('pdfmake');
    const vfs: Record<string, string> = require('pdfmake/build/vfs_fonts.js');
    const f = (n: string) => Buffer.from(vfs[n], 'base64');
    printer = new PdfPrinter({
      ...(config.pdfFont ? { Site: Object.fromEntries(['normal', 'bold', 'italics', 'bolditalics'].map((k) => [k, config.pdfFont])) } : {}),
      Roboto: { normal: f('Roboto-Regular.ttf'), bold: f('Roboto-Medium.ttf'), italics: f('Roboto-Italic.ttf'), bolditalics: f('Roboto-MediumItalic.ttf') },
    });
  }
  return printer;
}

function blobPath(id: string) {
  return path.join(uploadsDir(), id.slice(0, 2), id);
}

function listBackupsSync(): BackupInfo[] {
  const dir = backupsDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.tar.gz') || f.endsWith('.sql.gz') || f.endsWith('.sql'))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { file: f, bytes: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const nodePlatform: Platform = {
  kind: 'node',
  blobs: {
    async put(id, data) {
      const p = blobPath(id);
      if (fs.existsSync(p)) return;
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const tmp = p + '.tmp-' + Math.random().toString(16).slice(2);
      fs.writeFileSync(tmp, data);
      fs.renameSync(tmp, p);
    },
    async get(id) {
      try {
        return new Uint8Array(fs.readFileSync(blobPath(id)));
      } catch {
        return null;
      }
    },
  },
  renderPdf(def: TDocumentDefinitions) {
    const doc = getPrinter().createPdfKitDocument(config.pdfFont ? { ...def, defaultStyle: { ...def.defaultStyle, font: 'Site' } } : printable(def));
    return new Promise<Uint8Array>((resolve, reject) => {
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
      doc.on('error', reject);
      doc.end();
    });
  },
  async listBackups() {
    return listBackupsSync();
  },
  async createBackup(db: Db) {
    if (!db.dump) throw new Error('With a PostgreSQL server, backups are made by the "backup" container (see docker-compose.yml).');
    const dir = backupsDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
    const file = `db-${stamp}.tar.gz`;
    const buf = Buffer.from(await (await db.dump()).arrayBuffer());
    const tmp = path.join(dir, file + '.tmp');
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, path.join(dir, file));
    for (const old of listBackupsSync().filter((b) => b.file.startsWith('db-')).slice(config.backupKeep)) fs.rmSync(path.join(dir, old.file), { force: true });
    return { file, bytes: buf.length };
  },
};

export function scheduleBackups(db: Db) {
  if (!db.dump || config.backupEveryHours <= 0) return;
  const check = async () => {
    const last = listBackupsSync().find((b) => b.file.startsWith('db-'));
    const ageH = last ? (Date.now() - new Date(last.createdAt).getTime()) / 3600_000 : Infinity;
    if (ageH >= config.backupEveryHours) {
      try {
        const r = await nodePlatform.createBackup(db);
        console.log(`[backup] wrote ${r.file} (${Math.round(r.bytes / 1024)} KB)`);
      } catch (e) {
        console.error('[backup] failed', e);
      }
    }
  };
  setTimeout(check, 30_000).unref();
  setInterval(check, 30 * 60_000).unref();
}
