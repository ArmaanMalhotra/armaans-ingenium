// One process at a time may open the embedded database: a second one damages it, even if it
// exits straight away. The lock is a local socket, so it disappears by itself after a crash
// or power cut (a lock file with a process ID would not, and IDs are reused in containers).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

function candidates(dir: string): string[] {
  const id = createHash('sha256').update(fs.realpathSync(dir)).digest('hex').slice(0, 16);
  if (process.platform === 'win32') return [`\\\\.\\pipe\\ingenium-${id}`];
  const inside = path.join(fs.realpathSync(dir), 'server.lock');
  // Socket paths have a short limit, and some shared folders do not support them.
  return [...(inside.length < 100 ? [inside] : []), path.join(os.tmpdir(), `ingenium-${id}.lock`)];
}
const listen = (at: string) =>
  new Promise<net.Server>((resolve, reject) => {
    const s = net.createServer((c) => c.end());
    s.once('error', reject);
    s.listen(at, () => (s.unref(), resolve(s)));
  });
const answers = (at: string) =>
  new Promise<boolean>((resolve) => {
    const c = net.connect(at);
    c.once('connect', () => (c.destroy(), resolve(true)));
    c.once('error', () => resolve(false));
  });

/** Returns a function that releases the lock. Throws when another process has the folder open. */
export async function lockDataDir(dir: string): Promise<() => void> {
  for (const at of candidates(dir)) {
    for (let i = 0; i < 2; i++) {
      try {
        const s = await listen(at);
        return () => s.close();
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') break; // sockets do not work here: try the next place
        if (await answers(at)) throw new Error(`Another copy of the app is already using ${dir}. Use that one, or stop it first. Nothing was opened or changed.`);
        fs.rmSync(at, { force: true }); // left behind by a crash
      }
    }
  }
  console.warn('Could not check whether another copy of the app is using this data folder. Never start two on the same folder.');
  return () => {};
}
