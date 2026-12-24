// The offline outbox: run actions made while a tablet has no connection.
// Rules, because these are test records:
//  - nothing leaves the outbox until the server has it, or its author discards it;
//  - an action is only ever sent by the person who made it, even if someone else
//    signs in on the same tablet afterwards;
//  - actions are sent in the order they were made.
import type { Action } from '../../../shared/run.ts';

export interface Queued {
  clientEventId: string;
  deviceTime: string;
  action: Action;
  userId?: string; // absent only in queues saved by older versions
  userName?: string;
  /** A photo or file taken offline. It is uploaded just before its action is sent. */
  file?: { blob: Blob; name: string };
  /** The last entry this device had seen for the step. A signature only counts for what the signer saw. */
  seenSeq?: number;
  seenIds?: string[];
  /** Set when the server refused it. Kept so the reading is not silently lost. */
  refused?: string;
}

export interface OutboxStore {
  get(): Promise<Queued[] | undefined>;
  set(q: Queued[]): Promise<void>;
  /** Read and write in one step, so two tabs on one device cannot overwrite each other. */
  update?(fn: (q: Queued[] | undefined) => Queued[]): Promise<void>;
}

export type SendResult = { ok: true } | { ok: false; status: number; message: string };

/** Only these mean "the server looked at this action and will never accept it". */
const REFUSED = new Set([400, 404, 409, 413, 422]);

/** What a person decides after looking at the whole step. */
const BUILDS_ON = new Set(['step_signed', 'step_failed', 'step_skipped', 'step_repeated', 'deviation_recorded']);

export class Outbox {
  private chain: Promise<unknown> = Promise.resolve();
  private flushing: Promise<boolean> | null = null;
  private store: OutboxStore;
  private userId: string;
  private send: (item: Queued) => Promise<SendResult>;
  private onChange: (q: Queued[]) => void;

  constructor(store: OutboxStore, userId: string, send: (item: Queued) => Promise<SendResult>, onChange: (q: Queued[]) => void = () => {}) {
    this.store = store;
    this.userId = userId;
    this.send = send;
    this.onChange = onChange;
  }

  /** One read-modify-write at a time, so an action added during a flush is never overwritten. */
  private update(fn: (q: Queued[]) => Queued[]): Promise<Queued[]> {
    const next = this.chain.then(async () => {
      let q: Queued[] = [];
      if (this.store.update) await this.store.update((old) => (q = fn(old ?? [])));
      else await this.store.set((q = fn((await this.store.get()) ?? [])));
      this.onChange(q);
      return q;
    });
    this.chain = next.catch(() => {});
    return next;
  }

  load() {
    return this.update((q) => q);
  }
  add(item: Queued) {
    return this.update((q) => [...q, { ...item, userId: this.userId }]);
  }
  discard(clientEventId: string) {
    return this.update((q) => q.filter((x) => x.clientEventId !== clientEventId || !x.refused || x.userId !== this.userId));
  }
  isMine(x: Queued) {
    return x.userId === this.userId;
  }

  /** Send everything of mine that is waiting. Resolves true if nothing of mine is left waiting. */
  flush(): Promise<boolean> {
    this.flushing ??= this.run().finally(() => (this.flushing = null));
    return this.flushing;
  }
  private async run(): Promise<boolean> {
    for (;;) {
      await this.chain;
      const item = ((await this.store.get()) ?? []).find((x) => this.isMine(x) && !x.refused);
      if (!item) return true;
      const r = await this.send(item);
      if (r.ok) await this.update((q) => q.filter((x) => x.clientEventId !== item.clientEventId));
      else if (REFUSED.has(r.status))
        // Later signatures and outcomes on this step were based on the refused entry, so they must not go through without it.
        await this.update((q) => {
          const at = q.findIndex((x) => x.clientEventId === item.clientEventId);
          const step = (item.action as any).stepKey;
          return q.map((x, i) => {
            if (i === at) return { ...x, refused: r.message };
            if (i > at && this.isMine(x) && !x.refused && step && (x.action as any).stepKey === step && BUILDS_ON.has(x.action.type)) return { ...x, refused: 'Not sent, because an earlier entry on this step was not accepted. Check the step, then do this again.' };
            return x;
          });
        });
      else return false; // offline, signed out, server restarting: keep it and try again later
    }
  }
}

/** The last event before the first gap. Later ones may hide a change that has not arrived yet. */
export function wholeUpTo(events: { seq: number }[]): number {
  let n = 0;
  for (const e of events) {
    if (e.seq > n + 1) break;
    n = Math.max(n, e.seq);
  }
  return n;
}
