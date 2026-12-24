// Browser implementation of the server platform (GitHub Pages demo): files in
// IndexedDB, PDFs rendered with pdfmake's browser build, backups as downloads.
import { createStore, get, set } from 'idb-keyval';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import type { Db } from '../../server/db.ts';
import { printable } from '../../server/pdf-text.ts';
import type { Platform } from '../../server/platform.ts';

const store = createStore('armaans-ingenium-files', 'blobs');

let pdfMakePromise: Promise<any> | null = null;
function loadPdfMake() {
  pdfMakePromise ??= (async () => {
    const pm: any = await import('pdfmake/build/pdfmake');
    const fonts: any = await import('pdfmake/build/vfs_fonts');
    const pdfMake = pm.default ?? pm;
    const vfs = fonts.default?.pdfMake?.vfs ?? fonts.default ?? fonts.pdfMake?.vfs ?? fonts;
    if (pdfMake.addVirtualFileSystem) pdfMake.addVirtualFileSystem(vfs);
    else pdfMake.vfs = vfs;
    return pdfMake;
  })();
  return pdfMakePromise;
}

export const browserPlatform: Platform = {
  kind: 'browser',
  blobs: {
    async put(id, data) {
      if ((await get(id, store)) === undefined) await set(id, data, store);
    },
    async get(id) {
      const v = await get(id, store);
      return v ? new Uint8Array(v as ArrayBuffer | Uint8Array) : null;
    },
  },
  async renderPdf(def: TDocumentDefinitions) {
    const pdfMake = await loadPdfMake();
    return new Promise<Uint8Array>((resolve, reject) => {
      try {
        pdfMake.createPdf(printable(def)).getBuffer((buf: ArrayBuffer | Uint8Array) => resolve(new Uint8Array(buf)));
      } catch (e) {
        reject(e);
      }
    });
  },
  async listBackups() {
    return [];
  },
  async createBackup(db: Db) {
    if (!db.dump) throw new Error('Backups are not available.');
    const blob = await db.dump();
    const file = `ingenium-demo-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.tar.gz`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return { file, bytes: blob.size };
  },
};

export async function clearBlobs() {
  const { clear } = await import('idb-keyval');
  await clear(store);
}
