// PostgreSQL server back end (Node only).
import pg from 'pg';
import { migrate, type Db } from './db.ts';

export async function openPostgres(url: string): Promise<Db> {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // An idle connection dropped by the server (a restart, a network fault) is replaced on the next
  // query. Without a listener it would stop the whole app.
  pool.on('error', (e) => console.error(`Database connection lost: ${e.message}`));
  const db: Db = {
    kind: 'postgres',
    async query(sql, params) {
      return (await pool.query(sql, params as any[])).rows;
    },
    async tx(fn) {
      // When two transactions wait for each other the server cancels one of them, and nothing of it
      // is kept. Running it again is safe, and better than telling a technician that it failed.
      for (let attempt = 1; ; attempt++) {
        const client = await pool.connect();
        let lost: Error | undefined;
        const onLost = (e: Error) => (lost = e);
        client.on('error', onLost); // the query in progress reports it; this keeps the app running
        try {
          await client.query('BEGIN');
          const out = await fn({ query: async (s, p) => (await client.query(s, p as any[])).rows });
          await client.query('COMMIT');
          return out;
        } catch (e: any) {
          await client.query('ROLLBACK').catch(() => {});
          if (attempt >= 4 || !['40P01', '40001'].includes(e?.code)) throw e;
        } finally {
          client.off('error', onLost);
          client.release(lost);
        }
      }
    },
    close: () => pool.end(),
  };
  await migrate(db);
  return db;
}
