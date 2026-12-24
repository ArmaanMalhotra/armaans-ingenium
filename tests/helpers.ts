// A fresh in-memory app with the demo people, and short ways to call it.
import fs from 'node:fs';
import { openTestDb } from './test-db.ts';
import { setPlatform } from '../src/server/platform.ts';
import { nodePlatform } from '../src/server/platform-node.ts';
import { createApp } from '../src/server/app.ts';
import { seedDemo, DEMO_PASSWORD } from '../src/server/seed.ts';
import { importMarkdown } from '../src/shared/import.ts';
import { config } from '../src/server/config.ts';

export const PW = { password: DEMO_PASSWORD };
export async function ok<T extends { status: number; body: any }>(p: Promise<T>) {
  const r = await p;
  if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
export async function openApp() {
  config.dataDir = fs.mkdtempSync('/tmp/aig-test-');
  setPlatform(nodePlatform);
  const db = await openTestDb();
  const app = createApp(db);
  await seedDemo(db, { quiet: true });
  const headers = { 'content-type': 'application/json', origin: 'http://localhost' };
  const login = async (name: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ email: `${name}@example.org`, password: DEMO_PASSWORD }) });
    const cookie = r.headers.get('set-cookie')!.split(';')[0];
    const raw = (method: string, p: string, body?: unknown) => app.request(p, { method, headers: { ...headers, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const call = async (method: string, p: string, body?: unknown) => {
      const res = await raw(method, p, body);
      return { status: res.status, body: (await res.json()) as any };
    };
    const upload = async (blob: Blob, name: string) => {
      const f = new FormData();
      f.set('file', new File([blob], name, { type: blob.type }));
      return (await (await app.request('/api/attachments', { method: 'POST', headers: { origin: headers.origin, cookie }, body: f })).json()) as any;
    };
    return { raw, upload, get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b), put: (p: string, b: unknown) => call('PUT', p, b), patch: (p: string, b: unknown) => call('PATCH', p, b), del: (p: string) => call('DELETE', p) };
  };
  const [tc, op, qa, author, approver] = await Promise.all(['conductor', 'operator', 'qa', 'author', 'approver'].map(login));
  type Client = typeof tc;
  let n = 0;
  const act = (who: Client, runId: string, action: any, extra: any = {}) => who.post(`/api/runs/${runId}/actions`, { clientEventId: `c-${Date.now()}-${n++}`, action, ...extra });
  const write = async (vid: string, content: any) => {
    await ok(author.post(`/api/versions/${vid}/lock`));
    await ok(author.put(`/api/versions/${vid}/content`, { content, changeSummary: 'x' }));
    await ok(author.del(`/api/versions/${vid}/lock`));
  };
  const release = async (vid: string, content: any) => {
    await write(vid, content);
    await ok(author.post(`/api/versions/${vid}/submit`, { changeSummary: 'x' }));
    for (const [who, role] of [[qa, 'qa'], [approver, 'approver']] as const) await ok(who.post(`/api/versions/${vid}/decision`, { role, decision: 'approve', ...PW, comment: '' }));
  };
  /** Write a procedure in the import format and release it. */
  const procedure = async (number: string, md: string) => {
    const im = importMarkdown(md);
    if (im.errors.length || im.warnings.length) throw new Error(JSON.stringify([im.errors, im.warnings]));
    const p = await ok(author.post('/api/procedures', { number, title: number, description: '' }));
    await release(p.draftVersionId, im.content);
    return { id: p.id as string, versionId: p.draftVersionId as string, content: im.content!, steps: im.content!.sections.flatMap((s) => s.steps) };
  };
  const close = async () => {
    await db.close();
    fs.rmSync(config.dataDir, { recursive: true, force: true });
  };
  return { db, app, tc, op, qa, author, approver, act, write, release, procedure, close };
}
