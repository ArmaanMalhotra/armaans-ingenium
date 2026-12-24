// GitHub Pages demo: run the whole API (Hono app + PostgreSQL via PGlite) inside
// this browser tab. Requests go straight to app.fetch(); live updates come from the
// in-process hub; data persists in IndexedDB on this device.
import { setTransport, type Transport } from '../api.ts';
import { demoState, markSetupFinished, markSetupStarted } from './demo-state.ts';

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
    if ((await demoState(db)) === 'partial') {
      // An earlier first visit was cut short, so accounts or runs are missing. Start again.
      progress('The last setup did not finish. Starting it again…');
      await db.close();
      await wipeStorage();
      db = await openPglite(DB_NAME);
    }
  } catch (e) {
    console.error(e);
    progress('Could not start the in-browser database. Try a current Chrome, Edge, Firefox or Safari (private windows may block storage).');
    return false;
  }
  if ((await demoState(db)) !== 'ready') {
    progress('Creating example procedures, hardware and runs (first visit only, ~20 s)…');
    try {
      await markSetupStarted(db);
      await seedDemo(db, { quiet: true, progress: (m) => progress(m) });
      await markSetupFinished(db);
    } catch (e) {
      console.error(e);
      progress('Setting up the example data failed. Reload this page to try again.');
      return false;
    }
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

/** Deletes everything the demo stored on this device. Close the database first. */
async function wipeStorage() {
  localStorage.removeItem(TOKEN_KEY);
  const { clearBlobs } = await import('./platform-browser.ts');
  await clearBlobs();
  const names = (await indexedDB.databases?.())?.map((d) => d.name ?? '').filter((n) => n.includes('armaans-ingenium-demo')) ?? ['/pglite/armaans-ingenium-demo'];
  for (const name of names) {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  }
}

export async function resetDemo() {
  const w = window as any;
  try {
    await w.__ingenium?.db?.close();
  } catch {}
  await wipeStorage();
  lockRelease?.();
  location.reload();
}

// ---------------------------------------------------------------------------
// "Simulate a teammate": a second person (Sam Operator) joins the run and works
// the next open steps, so a single visitor can watch real-time collaboration.
// ---------------------------------------------------------------------------
let simulating = false;
export async function simulateTeammate(runId: string, onDone?: (msg: string) => void) {
  if (simulating) return;
  simulating = true;
  const w = window as any;
  const db = w.__ingenium.db;
  const hub = w.__ingenium.hub;
  const [{ rowToUser }, R, { projectRun, checkAction, currentValue }, { current }, { demoPng }, { evaluate }] = await Promise.all([
    import('../../server/auth.ts'),
    import('../../server/runs.ts'),
    import('../../shared/run.ts'),
    import('../../server/telemetry.ts'),
    import('../../server/png.ts'),
    import('../../shared/limits.ts'),
  ]);
  const [row] = await db.query(`SELECT * FROM users WHERE email = 'operator2@example.org'`);
  const sam = rowToUser(row);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let n = 0;
  const act = (action: any) => R.submitAction(db, sam, runId, { clientEventId: `sim-${Date.now()}-${n++}`, deviceTime: new Date().toISOString(), action });
  let msg = 'Sam finished.';
  try {
    for (let worked = 0; worked < 3; worked++) {
      const data = await R.getRun(db, runId);
      const state = projectRun(data.content, data.events);
      if (state.status !== 'in_progress') {
        msg = 'The run is not in progress.';
        break;
      }
      const st = state.steps.find((s: any) => !s.deleted && (s.status === 'pending' || s.status === 'in_progress'));
      if (!st) {
        msg = 'No open steps left.';
        break;
      }
      hub.setPresence(runId, { userId: sam.id, name: sam.name, stepKey: st.key, at: Date.now() });
      await wait(1500);
      if (!Object.keys(st.attempt.signatures).length) {
        for (const f of st.step.inputs) {
          if (f.type === 'photo') {
            if (st.attempt.attachments.some((a: any) => a.inputKey === f.key)) continue;
            const file = new File([demoPng(240, 160, 40 + n * 20) as BlobPart], `${f.key}.png`, { type: 'image/png' });
            const a = await R.saveAttachment(db, sam, file);
            await act({ type: 'attachment_added', stepKey: st.key, inputKey: f.key, attachmentId: a.id, filename: a.filename, mime: a.mime, size: a.size });
            await wait(1200);
            continue;
          }
          if (currentValue(st.attempt, f.key)) continue;
          let value = '';
          let source: any;
          const live = f.channel ? current(f.channel) : undefined;
          if (f.type === 'number') {
            // The simulated transmitter is off most of the time; Sam only captures a reading taken while it is on.
            if (live && typeof live.value === 'number' && evaluate(f, String(live.value)).state !== 'fail') {
              value = String(live.value);
              source = { kind: 'telemetry', name: live.source, channel: f.channel };
            } else if (f.nominal !== undefined) value = String(f.nominal);
            else if (f.min !== undefined && f.max !== undefined) value = String(Number(((f.min + f.max) / 2).toPrecision(4)));
            else if (f.min !== undefined) value = String(f.min);
            else if (f.max !== undefined) value = String(f.max);
            else value = '1';
          } else if (f.type === 'checkbox') value = 'true';
          else if (f.type === 'select') value = f.expected ?? f.options?.[0] ?? '';
          else value = 'OK';
          await act({ type: 'value_recorded', stepKey: st.key, inputKey: f.key, value, ...(source ? { source } : {}) });
          await wait(1100);
        }
      }
      // sign the first open slot if Sam may; otherwise leave it for the visitor
      const after = projectRun(data.content, (await R.getRun(db, runId)).events);
      const st2 = after.byKey.get(st.key)!;
      const slot = st2.step.signoffs.find((s: any) => !st2.attempt.signatures[s.key]);
      if (!slot) continue;
      const why = checkAction(after, { type: 'step_signed', stepKey: st.key, slotKey: slot.key }, sam);
      if (why) {
        msg = `Sam filled in step ${st2.number} but can't sign it: ${why}`;
        break;
      }
      await act({ type: 'step_signed', stepKey: st.key, slotKey: slot.key });
      await wait(1500);
      const done = projectRun(data.content, (await R.getRun(db, runId)).events).byKey.get(st.key)!;
      if (done.status !== 'complete') {
        msg = `Sam signed step ${done.number}; it now needs a ${done.step.signoffs.find((s: any) => !done.attempt.signatures[s.key])?.role === 'qa' ? 'QA' : 'second'} signature from someone else.`;
        break;
      }
    }
  } catch (e) {
    msg = `Sam stopped: ${(e as Error).message}`;
  } finally {
    simulating = false;
    setTimeout(() => hub.removePresence(runId, sam.id), 4000);
    onDone?.(msg);
  }
}
