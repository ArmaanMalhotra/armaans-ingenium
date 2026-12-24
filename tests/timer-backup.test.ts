import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkAction, projectRun, type RunEvent } from '../src/shared/run.ts';
import { ProcedureContent } from '../src/shared/schema.ts';
import { importMarkdown } from '../src/shared/import.ts';
import { readStoredZip } from '../src/server/backup.ts';
import { openPglite, type Db } from '../src/server/db.ts';
import { setPlatform } from '../src/server/platform.ts';
import { nodePlatform } from '../src/server/platform-node.ts';
import { createApp } from '../src/server/app.ts';
import { seedDemo, DEMO_PASSWORD } from '../src/server/seed.ts';
import { config } from '../src/server/config.ts';

describe('timer', () => {
  const im = importMarkdown('# T\n## S\n### Dwell\n- Timer: Dwell time >= 30 min\n- Metric: tv.dwell\n- Timer: Wrong >= 3 weeks\n');
  const content = im.content!;
  const step = content.sections[0].steps[0];
  const f = step.inputs[0];
  const op = { id: 'u', name: 'Op', roles: ['operator'] as any };
  const ev = (seq: number, minute: number, value: string, reason?: string): RunEvent => ({ seq, type: 'value_recorded', stepKey: step.key, actorId: 'u', actorName: 'Op', payload: { stepKey: step.key, inputKey: f.key, value, reason }, auth: { method: 'session' }, deviceTime: '1999-01-01T00:00:00Z', serverTime: new Date(Date.UTC(2027, 0, 1, 0, minute)).toISOString(), clientEventId: String(seq), prevHash: '', hash: '' }) as any;
  const act = (value: string, reason?: string) => ({ type: 'value_recorded', stepKey: step.key, inputKey: f.key, value, ...(reason ? { reason } : {}) }) as any;
  const st = (...e: RunEvent[]) => projectRun(content, e);

  it('imports, and refuses a unit it cannot count', () => {
    expect(f).toMatchObject({ type: 'timer', unit: 'min', min: 30, metric: 'tv.dwell' });
    expect(step.inputs).toHaveLength(1);
    expect(im.warnings.join()).toMatch(/weeks/);
    expect(ProcedureContent.safeParse({ sections: [{ key: 'a', title: 'a', steps: [{ ...step, inputs: [{ ...f, unit: 'V' }] }] }] }).success).toBe(false);
  });
  it('uses the server clock, in order, and keeps the first time', () => {
    expect(checkAction(st(), act('stop'), op)).toMatch(/not running/);
    expect(checkAction(st(), act('45'), op)).toMatch(/Start and Stop/);
    expect(checkAction(st(), act('start'), op)).toBeNull();
    const a = ev(1, 0, 'start');
    expect(checkAction(st(a), act('start'), op)).toMatch(/already running/);
    expect(st(a).steps[0].evaluations[f.key].state).toBe('empty'); // still running, so it cannot be signed
    const short = st(a, ev(2, 20, 'stop'));
    expect(short.steps[0].evaluations[f.key]).toMatchObject({ state: 'fail', numeric: 20 });
    expect(checkAction(short, act('start'), op)).toMatch(/reason/);
    expect(checkAction(short, act('start', 'stopped early'), op)).toBeNull();
    const again = st(a, ev(2, 20, 'stop'), ev(3, 25, 'start', 'stopped early'), ev(4, 60, 'stop'));
    expect(again.steps[0].evaluations[f.key]).toMatchObject({ state: 'pass', numeric: 35 });
  });
});

describe('complete backup', () => {
  let db: Db;
  const dir = fs.mkdtempSync('/tmp/aig-bk-');
  beforeAll(async () => {
    config.dataDir = path.join(dir, 'src');
    setPlatform(nodePlatform);
    db = await openPglite();
    await seedDemo(db, { quiet: true });
  }, 60_000);
  afterAll(async () => {
    await db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it('restores to a working server with every photo, and never into a folder in use', async () => {
    const app = createApp(db);
    const login = async (email: string) => {
      const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost' }, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
      return r.headers.get('set-cookie')!.split(';')[0];
    };
    expect((await app.request('/api/admin/backups/full.zip', { headers: { cookie: await login('qa@example.org') } })).status).toBe(403);
    const res = await app.request('/api/admin/backups/full.zip', { headers: { cookie: await login('admin@example.org') } });
    const zip = new Uint8Array(await res.arrayBuffer());
    const file = path.join(dir, 'b.zip');
    fs.writeFileSync(file, zip);
    const read = (b: Uint8Array) => [...readStoredZip({ size: b.length, read: (at, n) => b.slice(at, at + n) })];
    expect(() => read(zip.subarray(0, zip.length - 100))).toThrow(/cut short/);
    const hurt = zip.slice();
    hurt[2000] ^= 1;
    expect(() => read(hurt)).toThrow(/damaged/);
    const cli = (to: string) => execFileSync(process.execPath, ['src/server/restore-cli.ts', file, to], { encoding: 'utf8', stdio: 'pipe' });
    const out = cli(path.join(dir, 'new'));
    expect(out).toMatch(/Restored 4 runs and [1-9]\d* files/);
    expect(out).toMatch(/Every run passed/);
    expect(() => cli(path.join(dir, 'new'))).toThrow(/not empty/);
  }, 60_000);
});
