// The few things that differ between running on a server (Node) and running
// entirely inside a browser (the GitHub Pages demo): where files are stored,
// how PDFs are rendered, backups, and generating demo photos.
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import type { Db } from './db.ts';

export interface BackupInfo {
  file: string;
  bytes: number;
  createdAt: string;
}

export interface Platform {
  kind: 'node' | 'browser';
  blobs: {
    put(id: string, data: Uint8Array): Promise<void>;
    get(id: string): Promise<Uint8Array | null>;
  };
  renderPdf(def: TDocumentDefinitions): Promise<Uint8Array>;
  listBackups(): Promise<BackupInfo[]>;
  createBackup(db: Db): Promise<{ file: string; bytes: number }>;
}

let current: Platform | null = null;

export function setPlatform(p: Platform) {
  current = p;
}

export function platform(): Platform {
  if (!current) throw new Error('Platform not initialised');
  return current;
}
