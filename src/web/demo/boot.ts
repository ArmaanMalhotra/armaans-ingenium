// GitHub Pages demo: run the whole API (Hono app + PostgreSQL via PGlite) inside
// this browser tab. Requests go straight to app.fetch(); live updates come from the
// in-process hub; data persists in IndexedDB on this device.
import { setTransport, type Transport } from '../api.ts';

const DB_NAME = 'idb://armaans-ingenium-demo';
const TOKEN_KEY = 'aig-demo-session';

let lockRelease: (() => void) | null = null;

/** Only one tab may own the in-browser database at a time. */
async function takeTabLock(): Promise<boolean> {
  if (!('locks' in navigator)) return true;
  return new Promise((resolve) => {
    navigator.locks.request('armaans-ingenium-demo', { ifAvailable: true }, (lock) => {
      if (!lock) {
        resolve(false);
        return;
      }
      resolve(true);
      return new Promise<void>((r) => (lockRelease = r));
    });
  });
}

export async function bootDemo(progress: (msg: string) => void): Promise<boolean> {
  progress('Checking for other open tabs…');
  if (!(await takeTabLock())) {
    progress('The demo is already open in another tab of this browser. Close it (or use that tab) and reload.');
    return false;
  }
  progress('Starting the database (PostgreSQL in WebAssembly)…');
  const [{ config }, { openPglite }, { setPlatform }, { browserPlatform }, { createApp }, { hub }, { seedDemo }, { startSimulator }, { TELEMETRY_TOPIC }] = await Promise.all([
    import('../../server/config.ts'),
    import('../../server/db.ts'),
    import('../../server/platform.ts'),
    import('./platform-browser.ts'),
    import('../../server/app.ts'),
    import('../../server/realtime.ts'),
    import('../../server/seed.ts'),
    import('../../server/simulator.ts'),
    import('../../server/telemetry.ts'),
  ]);
  config.browserDemo = true;
  config.cookieSecure = false;
  config.maxUploadBytes = 15 * 1024 * 1024;
  setPlatform(browserPlatform);
  let db;
  try {
    db = await openPglite(DB_NAME);
  } catch (e) {
    console.error(e);
    progress('Could not start the in-browser database. Try a current Chrome, Edge, Firefox or Safari (private windows may block storage).');
    return false;
  }
  const [{ n }] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM users');
  if (n === 0) {
    progress('Creating example procedures, hardware and runs (first visit only, ~20 s)…');
    await seedDemo(db, { quiet: true, progress: (m) => progress(m) });
  }
  startSimulator();
  const app = createApp(db);

  const transport: Transport = {
    kind: 'inproc',
    async fetch(path, init) {
      const headers = new Headers(init?.headers);
      const token = localStorage.getItem(TOKEN_KEY);
      if (token) headers.set('x-session-token', token);
      const req = new Request(new URL(path, location.origin), { ...init, headers });
      const res = await app.fetch(req);
      const t = res.headers.get('x-session-token');
      if (t) localStorage.setItem(TOKEN_KEY, t);
      if (path === '/api/auth/logout') localStorage.removeItem(TOKEN_KEY);
      return res;
    },
    subscribeRun(runId, h) {
      return hub.subscribe(runId, (m) => {
        // deliver asynchronously, like a network push
        queueMicrotask(() => {
          if (m.kind === 'event') h.onEvent?.(m.data);
          else if (m.kind === 'presence') h.onPresence?.(m.data as any[]);
        });
      });
    },
    subscribeTelemetry(h) {
      import('../../server/telemetry.ts').then(({ snapshot }) => h.onSnapshot?.(snapshot(true)));
      return hub.subscribe(TELEMETRY_TOPIC, (m) => {
        if (m.kind === 'telemetry') h.onTelemetry?.(m.data as any[]);
      });
    },
  };
  setTransport(transport);
  (window as any).__ingenium = { db, app, hub };
  return true;
}

export async function resetDemo() {
  localStorage.removeItem(TOKEN_KEY);
  const w = window as any;
  try {
    await w.__ingenium?.db?.close();
  } catch {}
  const { clearBlobs } = await import('./platform-browser.ts');
  await clearBlobs();
  const names = (await indexedDB.databases?.())?.map((d) => d.name ?? '').filter((n) => n.includes('armaans-ingenium-demo')) ?? ['/pglite/armaans-ingenium-demo'];
  for (const name of names) {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  }
  lockRelease?.();
  location.reload();
}
