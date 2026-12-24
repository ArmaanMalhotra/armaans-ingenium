// Knowing whether the browser demo finished setting itself up. The first visit creates
// accounts, procedures and runs over several seconds; if the tab is closed or reloaded
// part-way, some accounts are missing and nobody can sign in. A marker written last
// tells a finished demo from a half-built one, which is then built again.
import type { Db } from '../../server/db.ts';

export type DemoState = 'empty' | 'partial' | 'ready';

/** Call before the first example row is written. */
export async function markSetupStarted(db: Db): Promise<void> {
  await db.query('CREATE TABLE IF NOT EXISTS demo_setup (finished_at timestamptz NOT NULL)');
}

/** Call once everything has been written. */
export async function markSetupFinished(db: Db): Promise<void> {
  await db.query('INSERT INTO demo_setup (finished_at) VALUES (now())');
}

export async function demoState(db: Db): Promise<DemoState> {
  const [{ users }] = await db.query<{ users: number }>('SELECT count(*)::int AS users FROM users');
  if (users === 0) return 'empty';
  const [{ marked }] = await db.query<{ marked: boolean }>(`SELECT to_regclass('demo_setup') IS NOT NULL AS marked`);
  if (marked) {
    const [{ done }] = await db.query<{ done: number }>('SELECT count(*)::int AS done FROM demo_setup');
    return done > 0 ? 'ready' : 'partial';
  }
  // Demos created before the marker existed. All of them end with at least three runs, and
  // runs are never deleted, so fewer means setup was cut short. A finished one is kept: it
  // may hold the visitor's own work.
  const [{ runs }] = await db.query<{ runs: number }>('SELECT count(*)::int AS runs FROM runs');
  return runs >= 3 ? 'ready' : 'partial';
}
