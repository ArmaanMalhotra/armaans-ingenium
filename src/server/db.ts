// Database access. Two interchangeable back ends behind one small interface:
//  - PGlite: real PostgreSQL compiled to WebAssembly, stored in a folder (or in the
//    browser's IndexedDB for the demo). Zero setup.
//  - PostgreSQL server (DATABASE_URL), see db-pg.ts.
// Everything else goes through `query` and `tx`, written in plain SQL.
import type { PGlite } from '@electric-sql/pglite';
import { MIGRATIONS } from './migrations.ts';

export interface Queryable {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Queryable {
  kind: 'pglite' | 'postgres';
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** PGlite only: a gzip'd tarball of the whole database. */
  dump?: () => Promise<Blob>;
}

/** Take turns choosing the next number, until this transaction ends. Not a row lock, so it cannot deadlock with one. */
export async function lockNumbering(q: Queryable, what: 'runs' | 'anomalies') {
  await q.query(`SELECT pg_advisory_xact_lock(${what === 'runs' ? 7101 : 7102})`);
}

export function wrapPglite(lite: PGlite): Db {
  return {
    kind: 'pglite',
    async query(sql, params) {
      const r = await lite.query(sql, params as any[]);
      return r.rows as any[];
    },
    async tx(fn) {
      return lite.transaction(async (t) => fn({ query: async (s, p) => (await t.query(s, p as any[])).rows as any[] }));
    },
    close: () => lite.close(),
    dump: () => lite.dumpDataDir('gzip') as Promise<Blob>,
  };
}

/** Open an embedded database. `dataDir` is a folder path (Node), "idb://name" (browser) or undefined (in memory). */
export async function openPglite(dataDir?: string, loadDump?: Blob): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = dataDir ? new PGlite(dataDir, { loadDataDir: loadDump }) : new PGlite({ loadDataDir: loadDump });
  await lite.waitReady;
  const db = wrapPglite(lite);
  await migrate(db);
  return db;
}

export async function migrate(db: Db) {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (id integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await db.query<{ id: number }>('SELECT id FROM schema_migrations')).map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.tx(async (q) => {
      for (const stmt of m.sql.split(/;\s*--\s*next\s*$/m)) {
        if (stmt.trim()) await q.query(stmt);
      }
      await q.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [m.id, m.name]);
    });
  }
}
