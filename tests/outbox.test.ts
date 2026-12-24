import { describe, expect, it } from 'vitest';
import { Outbox, type Queued, type SendResult } from '../src/web/pages/run/outbox.ts';

const item = (id: string): Queued => ({ clientEventId: id, deviceTime: '2026-01-01T00:00:00Z', action: { type: 'comment_added', text: id } });
function setup(reply: (i: Queued) => SendResult | Promise<SendResult>, shared: { q: Queued[] } = { q: [] }, user = 'olivia') {
  const sent: string[] = [];
  const store = { get: async () => structuredClone(shared.q), set: async (q: Queued[]) => void (shared.q = structuredClone(q)) };
  const box = new Outbox(store, user, async (i) => { const r = await reply(i); if (r.ok) sent.push(i.clientEventId); return r; });
  return { box, sent, shared };
}
const ok = { ok: true } as const;
const err = (status: number) => ({ ok: false, status, message: `error ${status}` }) as const;

describe('offline outbox', () => {
  it('sends in order and empties', async () => {
    const t = setup(() => ok);
    for (const k of ['a', 'b', 'c']) await t.box.add(item(k));
    expect(await t.box.flush()).toBe(true);
    expect(t.sent).toEqual(['a', 'b', 'c']);
    expect(t.shared.q).toEqual([]);
  });
  it.each([0, 401, 403, 429, 500, 503])('keeps the action when the server answers %i', async (status) => {
    const t = setup(() => err(status));
    await t.box.add(item('a'));
    expect(await t.box.flush()).toBe(false);
    expect(t.shared.q.map((x) => [x.clientEventId, x.refused])).toEqual([['a', undefined]]);
  });
  it('keeps a refused action visible until its author discards it, and sends the rest', async () => {
    const t = setup((i) => (i.clientEventId === 'a' ? err(409) : ok));
    await t.box.add(item('a'));
    await t.box.add(item('b'));
    expect(await t.box.flush()).toBe(true);
    expect(t.sent).toEqual(['b']);
    expect(t.shared.q.map((x) => x.refused)).toEqual(['error 409']);
    await t.box.discard('a');
    expect(t.shared.q).toEqual([]);
  });
  it('does not lose an action added while a flush is in progress', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const t = setup(async (i) => { if (i.clientEventId === 'a') await gate; return ok; });
    await t.box.add(item('a'));
    const f = t.box.flush();
    await new Promise((r) => setTimeout(r, 5));
    await t.box.add(item('b'));
    release();
    await f;
    expect(t.sent).toEqual(['a', 'b']);
    expect(t.shared.q).toEqual([]);
  });
  it('never sends one person’s readings as another person', async () => {
    const shared = { q: [] as Queued[] };
    const a = setup(() => err(0), shared, 'olivia');
    await a.box.add(item('from-olivia'));
    await a.box.flush();
    const b = setup(() => ok, shared, 'sam');
    await b.box.add(item('from-sam'));
    await b.box.flush();
    expect(b.sent).toEqual(['from-sam']);
    expect(shared.q.map((x) => x.clientEventId)).toEqual(['from-olivia']);
    const again = setup(() => ok, shared, 'olivia');
    await again.box.flush();
    expect(again.sent).toEqual(['from-olivia']);
  });
});
