// The browser demo must never keep a half-built database: with accounts missing, every
// sign-in fails with "Email or password is incorrect" on that device for good.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openPglite, type Db } from '../src/server/db.ts';
import { findUserByEmail } from '../src/server/auth.ts';
import { seedDemo } from '../src/server/seed.ts';
import { demoState, markSetupFinished, markSetupStarted } from '../src/web/demo/demo-state.ts';
import { setPlatform } from '../src/server/platform.ts';

const files = new Map<string, Uint8Array>();
let db: Db;
beforeEach(async () => {
  setPlatform({
    kind: 'browser',
    blobs: { put: async (id: string, d: Uint8Array) => void files.set(id, d), get: async (id: string) => files.get(id) ?? null },
  } as any);
  db = await openPglite();
});
afterEach(async () => {
  await db.close();
});

/** Runs the real demo setup but stops it when `stop` says so, like a tab being closed. */
async function interrupted(stop: (sql: string) => boolean) {
  const cut = async () => {
    throw new Error('tab closed');
  };
  const query = (sql: string, params?: any[]) => (stop(sql) ? cut() : db.query(sql, params));
  const partial = { ...db, query, tx: (fn: any) => db.tx((q) => fn({ query: (s: string, p?: any[]) => (stop(s) ? cut() : q.query(s, p)) })) } as unknown as Db;
  await expect(seedDemo(partial, { quiet: true })).rejects.toThrow('tab closed');
}

describe('browser demo setup', () => {
  it('starts empty and is ready only once setup has finished', async () => {
    expect(await demoState(db)).toBe('empty');
    await markSetupStarted(db);
    expect(await demoState(db)).toBe('empty');
    await seedDemo(db, { quiet: true });
    expect(await demoState(db)).toBe('partial');
    await markSetupFinished(db);
    expect(await demoState(db)).toBe('ready');
  });

  it('creates all the accounts together or not at all', async () => {
    let users = 0;
    await interrupted((sql) => /INSERT INTO users/.test(sql) && ++users === 3);
    expect(await findUserByEmail(db, 'admin@example.org')).toBeNull();
    expect(await demoState(db)).toBe('empty');
  });

  it('spots a setup that stopped after the accounts, with or without the marker', async () => {
    await interrupted((sql) => /INSERT INTO runs/.test(sql));
    expect(await findUserByEmail(db, 'operator@example.org')).not.toBeNull();
    expect(await demoState(db)).toBe('partial'); // left by an older version of the demo
    await markSetupStarted(db);
    expect(await demoState(db)).toBe('partial');
  });

  it('keeps a finished demo from before the marker, which may hold the visitor’s own work', async () => {
    await seedDemo(db, { quiet: true });
    expect(await demoState(db)).toBe('ready');
  });
});
