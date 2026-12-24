// Optional outgoing webhook (WEBHOOK_URL), in the format Slack, Mattermost and most chat tools
// accept. It sends numbers, titles and a link. Measured values never leave the server.
import { config } from './config.ts';

export type Notice = 'waiting' | 'run_closed' | 'anomaly_opened' | 'review_requested';
let send: (body: string) => Promise<{ ok: boolean; status: number }> = async (body) => {
  const r = await fetch(config.webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body, redirect: 'error', signal: AbortSignal.timeout(5000) });
  return { ok: r.ok, status: r.status };
};
/** For tests. */
export const setSender = (f: typeof send) => (send = f);

let queue: Promise<void> = Promise.resolve();
let waiting = 0;
/** Never slows down or breaks the action that caused it. */
export function notify(event: Notice, text: string, path: string): void {
  if (!config.webhookUrl || waiting >= 200) return;
  const link = config.publicUrl ? config.publicUrl.replace(/\/+$/, '') + path : '';
  // Angle brackets and @ have a meaning in chat tools; a step title should not be able to page a channel.
  const plain = text.replace(/[<>]/g, '').replace(/@/g, '@\u200b');
  const body = JSON.stringify({ event, text: link ? `${plain}\n${link}` : plain });
  waiting++;
  queue = queue.then(async () => {
    try {
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise((r) => setTimeout(r, i * 1000));
        const r = await send(body).catch(() => null);
        if (r?.ok) return;
        if (r && r.status < 500 && r.status !== 429) break; // asking again will not help
      }
      console.warn(`Webhook: "${event}" could not be delivered.`); // the address is a secret, so leave it out
    } finally {
      waiting--;
    }
  });
}
export const settled = () => queue;
