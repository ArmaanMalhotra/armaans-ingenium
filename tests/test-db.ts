// A new, empty database for a test. Normally in memory. With TEST_DATABASE_URL set to a
// PostgreSQL server you can create databases on, the same tests run against that server.
import pg from 'pg';
import { openPglite, type Db } from '../src/server/db.ts';
import { openPostgres } from '../src/server/db-pg.ts';

export async function openTestDb(): Promise<Db> {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) return openPglite();
  const name = `aig_test_${process.pid}_${Math.random().toString(36).slice(2, 10)}`;
  const run = async (sql: string) => {
    const c = new pg.Client({ connectionString: server });
    await c.connect();
    await c.query(sql).finally(() => c.end());
  };
  await run(`CREATE DATABASE ${name}`);
  const url = new URL(server);
  url.pathname = `/${name}`;
  const db = await openPostgres(url.href);
  return { ...db, close: async () => (await db.close(), await run(`DROP DATABASE ${name}`)) };
}
