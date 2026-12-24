// HTTP API. All routes are under /api. Portable: the same app runs under Node and
// inside the browser for the GitHub Pages demo (static files are added by index.ts).
import { notify } from './notify.ts';
import { waitingFor, waitingText } from '../shared/waiting.ts';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { csrf } from 'hono/csrf';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { Role, ROLES } from '../shared/schema.ts';
import { projectRun } from '../shared/run.ts';
import {
  type AppEnv,
  checkPassword,
  clearFailures,
  createSession,
  destroySession,
  findUserByEmail,
  hashPassword,
  loadUser,
  noteFailure,
  passwordProblem,
  requireRole,
  requireUser,
  resolveSigner,
  rowToUser,
  tooManyAttempts,
} from './auth.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { audit, verifyAudit, verifyRun } from './integrity.ts';
import * as P from './procedures.ts';
import * as R from './runs.ts';
import { hub } from './realtime.ts';
import { buildRunPdf } from './pdf.ts';
import { runCsv } from './csv.ts';
import { randomBytes, sha256, toBase64Url, uuid } from './crypto.ts';
import { platform } from './platform.ts';
import * as T from './telemetry.ts';
import * as U from './units.ts';
import * as E from './equipment.ts';
import * as Q from './requirements.ts';
import { fullBackup } from './backup.ts';
import { addLog, getLogPage } from './hardware-log.ts';
import { buildUnitPackage, matrixCsv } from './package.ts';
import { siblings, unitTrends } from './baseline.ts';
import { type User } from './auth.ts';

export function createApp(db: Db) {
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    c.set('db', db);
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'same-origin');
    c.header('X-Frame-Options', 'DENY');
    const t = c.get('newSessionToken');
    if (t && config.browserDemo) c.res.headers.set('x-session-token', t);
  });
  const csrfCheck = csrf();
  // Bearer-token clients (scripts, instruments) don't use cookies, so CSRF doesn't apply.
  app.use('/api/*', (c, next) => (config.browserDemo || /^Bearer\s/i.test(c.req.header('authorization') ?? '') ? next() : csrfCheck(c, next)));
  app.use('/api/*', loadUser);
  // A temporary password is known to the admin who set it, so it cannot be used to
  // change records: the person chooses their own first.
  app.use('/api/*', async (c, next) => {
    if (c.get('user')?.mustChangePassword && c.req.method !== 'GET' && !c.req.path.startsWith('/api/auth/')) throw new HTTPException(403, { message: 'Choose your own password first (your name, bottom left → Account).' });
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }, 400);
    console.error(err);
    return c.json({ error: 'Something went wrong on the server. It has been logged.' }, 500);
  });

  const api = new Hono<AppEnv>();

  // ---------------- setup & auth ----------------
  api.get('/health', (c) => c.json({ ok: true }));

  api.get('/config', async (c) => {
    const [{ n }] = await db.query('SELECT count(*)::int AS n FROM users');
    return c.json({ appName: config.appName, bannerText: config.bannerText, needsSetup: n === 0, roles: ROLES, browserDemo: config.browserDemo, demoAccounts: config.browserDemo || config.seedDemo, platform: platform().kind, dbKind: db.kind });
  });

  api.post('/setup', async (c) => {
    const body = z.object({ name: z.string().trim().min(1).max(100), email: z.string().trim().email().max(200), password: z.string().max(200) }).parse(await c.req.json());
    const problem = passwordProblem(body.password);
    if (problem) throw new HTTPException(400, { message: problem });
    const id = uuid();
    await db.tx(async (q) => {
      const [{ n }] = await q.query('SELECT count(*)::int AS n FROM users');
      if (n > 0) throw new HTTPException(409, { message: 'Setup has already been done.' });
      await q.query('INSERT INTO users (id, name, email, password_hash, roles) VALUES ($1,$2,$3,$4,$5)', [
        id,
        body.name,
        body.email.toLowerCase(),
        hashPassword(body.password),
        JSON.stringify(['admin', 'author', 'approver', 'conductor', 'operator', 'qa']),
      ]);
      await audit(q, { id, name: body.name }, 'setup.admin_created', 'user', id, { email: body.email.toLowerCase() });
    });
    await createSession(c, db, id);
    return c.json({ ok: true });
  });

  api.post('/auth/login', async (c) => {
    const body = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(await c.req.json());
    const email = body.email.trim().toLowerCase();
    if (tooManyAttempts(email)) throw new HTTPException(429, { message: 'Too many failed attempts. Wait 15 minutes and try again.' });
    const u = await findUserByEmail(db, email);
    if (!u || !u.active || !checkPassword(body.password, u.passwordHash)) {
      noteFailure(email);
      throw new HTTPException(401, { message: 'Email or password is incorrect.' });
    }
    clearFailures(email);
    await createSession(c, db, u.id);
    await db.tx((q) => audit(q, u, 'auth.login', 'user', u.id, {}));
    return c.json({ ok: true });
  });

  api.post('/auth/logout', async (c) => {
    await destroySession(c, db);
    return c.json({ ok: true });
  });

  api.get('/auth/me', (c) => {
    const u = c.get('user');
    if (!u) return c.json({ user: null });
    return c.json({ user: u });
  });

  api.post('/auth/password', requireUser, async (c) => {
    const body = z.object({ current: z.string().max(200), next: z.string().max(200) }).parse(await c.req.json());
    const u = c.get('user');
    const full = await findUserByEmail(db, u.email);
    if (!full || !checkPassword(body.current, full.passwordHash)) throw new HTTPException(403, { message: 'Current password is incorrect.' });
    const problem = passwordProblem(body.next);
    if (problem) throw new HTTPException(400, { message: problem });
    await db.tx(async (q) => {
      await q.query('UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2', [hashPassword(body.next), u.id]);
      await audit(q, u, 'user.password_changed', 'user', u.id, {});
    });
    return c.json({ ok: true });
  });

  // ---------------- users ----------------
  api.get('/users', requireUser, async (c) => {
    const rows = await db.query('SELECT * FROM users ORDER BY name');
    const me = c.get('user');
    return c.json(rows.map((r) => {
      const u = rowToUser(r);
      return me.roles.includes('admin') ? u : { id: u.id, name: u.name, roles: u.roles, active: u.active };
    }));
  });

  const UserInput = z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(200),
    roles: z.array(Role).min(1),
    password: z.string().max(200),
  });

  api.post('/users', requireRole('admin'), async (c) => {
    const body = UserInput.parse(await c.req.json());
    const problem = passwordProblem(body.password);
    if (problem) throw new HTTPException(400, { message: problem });
    const id = uuid();
    const admin = c.get('user');
    await db.tx(async (q) => {
      const exists = await q.query('SELECT 1 FROM users WHERE email = $1', [body.email.toLowerCase()]);
      if (exists.length) throw new HTTPException(409, { message: 'An account with that email already exists.' });
      await q.query('INSERT INTO users (id, name, email, password_hash, roles, must_change_password) VALUES ($1,$2,$3,$4,$5,true)', [
        id,
        body.name,
        body.email.toLowerCase(),
        hashPassword(body.password),
        JSON.stringify(body.roles),
      ]);
      await audit(q, admin, 'user.created', 'user', id, { name: body.name, email: body.email.toLowerCase(), roles: body.roles });
    });
    return c.json({ id });
  });

  api.patch('/users/:id', requireRole('admin'), async (c) => {
    const body = z
      .object({ name: z.string().trim().min(1).max(100).optional(), roles: z.array(Role).min(1).optional(), active: z.boolean().optional(), password: z.string().max(200).optional() })
      .parse(await c.req.json());
    const admin = c.get('user');
    const id = c.req.param('id');
    if (body.password) {
      const problem = passwordProblem(body.password);
      if (problem) throw new HTTPException(400, { message: problem });
    }
    await db.tx(async (q) => {
      const [u] = await q.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [id]);
      if (!u) throw new HTTPException(404, { message: 'User not found.' });
      if (id === admin.id && (body.active === false || (body.roles && !body.roles.includes('admin'))))
        throw new HTTPException(400, { message: 'You cannot remove your own admin access.' });
      await q.query(
        `UPDATE users SET name = coalesce($1, name), roles = coalesce($2, roles), active = coalesce($3, active),
           password_hash = coalesce($4, password_hash), must_change_password = CASE WHEN $4::text IS NULL THEN must_change_password ELSE true END
         WHERE id = $5`,
        [body.name ?? null, body.roles ? JSON.stringify(body.roles) : null, body.active ?? null, body.password ? hashPassword(body.password) : null, id],
      );
      // Disabling an account or resetting its password signs it out everywhere.
      if (body.active === false || body.password) await q.query('DELETE FROM sessions WHERE user_id = $1', [id]);
      await audit(q, admin, 'user.updated', 'user', id, { name: body.name, roles: body.roles, active: body.active, passwordReset: !!body.password });
    });
    return c.json({ ok: true });
  });

  // ---------------- procedures & versions ----------------
  api.get('/procedures', requireUser, async (c) => c.json(await P.listProcedures(db)));

  api.post('/procedures', requireRole('author'), async (c) => {
    const body = z.object({ number: z.string().max(50), title: z.string().max(300), description: z.string().max(5000).optional() }).parse(await c.req.json());
    return c.json(await P.createProcedure(db, c.get('user'), body));
  });

  api.get('/procedures/:id', requireUser, async (c) => c.json(await P.getProcedure(db, c.req.param('id'))));

  api.patch('/procedures/:id', requireRole('author'), async (c) => {
    const body = z.object({ title: z.string().max(300).optional(), description: z.string().max(5000).optional() }).parse(await c.req.json());
    await P.updateProcedure(db, c.get('user'), c.req.param('id'), body);
    return c.json({ ok: true });
  });

  api.post('/procedures/:id/drafts', requireRole('author'), async (c) => {
    const body = z.object({ fromVersionId: z.string().optional() }).parse(await c.req.json().catch(() => ({})));
    return c.json(await P.createDraft(db, c.get('user'), c.req.param('id'), body.fromVersionId));
  });

  api.get('/versions/:id', requireUser, async (c) => c.json(await P.getVersion(db, c.req.param('id'))));

  api.get('/versions/:a/compare/:b', requireUser, async (c) => c.json(await P.compareVersions(db, c.req.param('a'), c.req.param('b'))));

  api.post('/versions/:id/lock', requireRole('author'), async (c) => c.json(await P.acquireLock(db, c.get('user'), c.req.param('id'))));
  api.delete('/versions/:id/lock', requireRole('author'), async (c) => {
    await P.releaseLock(db, c.get('user'), c.req.param('id'));
    return c.json({ ok: true });
  });

  api.put('/versions/:id/content', requireRole('author'), async (c) => {
    const body = z.object({ content: z.unknown(), changeSummary: z.string().max(2000).optional(), baseHash: z.string().max(100).optional() }).parse(await c.req.json());
    return c.json(await P.saveContent(db, c.get('user'), c.req.param('id'), body.content, body.changeSummary, body.baseHash));
  });

  api.delete('/versions/:id', requireRole('author'), async (c) => {
    await P.deleteDraft(db, c.get('user'), c.req.param('id'));
    return c.json({ ok: true });
  });

  api.post('/versions/:id/submit', requireRole('author'), async (c) => {
    const body = z.object({ changeSummary: z.string().max(2000) }).parse(await c.req.json());
    await P.submitForReview(db, c.get('user'), c.req.param('id'), body.changeSummary);
    const [v] = await db.query('SELECT v.version_no, p.number, p.title FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id WHERE v.id = $1', [c.req.param('id')]);
    notify('review_requested', `${v.number} v${v.version_no} is ready for review: ${v.title}`, `/versions/${c.req.param('id')}`);
    return c.json({ ok: true });
  });

  api.post('/versions/:id/withdraw', requireRole('author'), async (c) => {
    await P.withdrawFromReview(db, c.get('user'), c.req.param('id'));
    return c.json({ ok: true });
  });

  api.post('/versions/:id/decision', requireUser, async (c) => {
    const body = z
      .object({ decision: z.enum(['approve', 'reject']), role: z.enum(['approver', 'qa']), comment: z.string().max(2000).optional(), password: z.string().max(200) })
      .parse(await c.req.json());
    const { signer, method } = await resolveSigner(db, c.get('user'), { password: body.password, requirePassword: true });
    return c.json(await P.decide(db, signer, c.req.param('id'), body, method));
  });

  api.post('/versions/:id/redlines/:redlineId', requireRole('author'), async (c) => {
    const body = z.object({ decision: z.enum(['incorporated', 'declined']), note: z.string().max(2000).optional(), apply: z.boolean().optional() }).parse(await c.req.json());
    return c.json(await P.dispositionRedline(db, c.get('user'), c.req.param('id'), c.req.param('redlineId'), body));
  });

  // ---------------- runs ----------------
  api.get('/runs', requireUser, async (c) => {
    const rows = await R.listRuns(db, { active: c.req.query('active') === '1', unitId: c.req.query('unitId') || undefined });
    return c.json(rows.map(P.runSummaryOut));
  });

  api.post('/runs', requireRole('conductor'), async (c) => c.json(await R.startRun(db, c.get('user'), await c.req.json())));

  api.get('/runs/:id', requireUser, async (c) => {
    const data = await R.getRun(db, c.req.param('id'));
    return c.json({ ...data, presence: hub.getPresence(data.run.id) });
  });

  api.post('/runs/:id/actions', requireUser, async (c) => c.json(await R.submitAction(db, c.get('user'), c.req.param('id'), await c.req.json())));

  api.post('/runs/:id/presence', requireUser, async (c) => {
    const body = z.object({ stepKey: z.string().max(64).nullable(), leaving: z.boolean().optional() }).parse(await c.req.json());
    const u = c.get('user');
    if (body.leaving) hub.removePresence(c.req.param('id'), u.id);
    else hub.setPresence(c.req.param('id'), { userId: u.id, name: u.name, stepKey: body.stepKey, at: Date.now() });
    return c.json({ ok: true });
  });

  api.get('/runs/:id/stream', requireUser, async (c) => {
    const runId = c.req.param('id');
    const after = Number(c.req.header('Last-Event-ID') ?? c.req.query('after') ?? 0) || 0;
    return streamSSE(c, async (stream) => {
      const queue: { event: string; data: string; id?: string }[] = [];
      let wake: (() => void) | null = null;
      const push = (m: { event: string; data: string; id?: string }) => {
        queue.push(m);
        wake?.();
      };
      const unsubscribe = hub.subscribe(runId, (m) => {
        if (m.kind === 'event') push({ event: 'event', data: JSON.stringify(m.data), id: String((m.data as any).seq) });
        else push({ event: m.kind, data: JSON.stringify(m.data) });
      });
      stream.onAbort(() => {
        unsubscribe();
        wake?.();
      });
      // catch up on anything missed while disconnected
      for (const e of await R.loadRunEvents(db, runId, after)) await stream.writeSSE({ event: 'event', data: JSON.stringify(e), id: String(e.seq) });
      await stream.writeSSE({ event: 'presence', data: JSON.stringify(hub.getPresence(runId)) });
      while (!stream.aborted) {
        if (queue.length === 0) {
          await new Promise<void>((resolve) => {
            wake = resolve;
            setTimeout(resolve, 20_000);
          });
          wake = null;
        }
        if (stream.aborted) break;
        if (queue.length === 0) {
          await stream.writeSSE({ event: 'ping', data: String(Date.now()) });
          continue;
        }
        while (queue.length) await stream.writeSSE(queue.shift()!);
      }
      unsubscribe();
    });
  });

  api.get('/runs/:id/verify', requireUser, async (c) => c.json(await verifyRun(db, c.req.param('id'))));

  api.get('/runs/:id/report.pdf', requireUser, async (c) => {
    const data = await R.getRun(db, c.req.param('id'));
    const integrity = await verifyRun(db, data.run.id);
    const pdf = await buildRunPdf(db, data, integrity, c.get('user'));
    const name = `RUN-${String(data.run.runNo).padStart(4, '0')}_${data.run.procedureNumber}_v${data.run.versionNo}.pdf`.replace(/[^\w.-]/g, '_');
    return new Response(pdf as BodyInit, {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `${c.req.query('download') ? 'attachment' : 'inline'}; filename="${name}"` },
    });
  });

  api.get('/runs/:id/values.csv', requireUser, async (c) => {
    const data = await R.getRun(db, c.req.param('id'));
    const csv = runCsv(data);
    return new Response(csv, {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="RUN-${String(data.run.runNo).padStart(4, '0')}-values.csv"` },
    });
  });

  // ---------------- attachments ----------------
  api.post('/attachments', requireUser, async (c) => {
    const u = c.get('user');
    if (u.roles.length === 1 && u.roles[0] === 'viewer') throw new HTTPException(403, { message: 'Viewers cannot upload.' });
    const len = Number(c.req.header('content-length') ?? 0);
    if (len > config.maxUploadBytes + 100_000) throw new HTTPException(413, { message: `Files must be under ${Math.round(config.maxUploadBytes / 1048576)} MB.` });
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) throw new HTTPException(400, { message: 'No file received.' });
    if (file.size > config.maxUploadBytes) throw new HTTPException(413, { message: `Files must be under ${Math.round(config.maxUploadBytes / 1048576)} MB.` });
    return c.json(await R.saveAttachment(db, u, file));
  });

  api.get('/attachments/:id', requireUser, async (c) => {
    const a = await R.readAttachment(db, c.req.param('id'));
    return new Response(a.bytes as BodyInit, {
      headers: {
        'Content-Type': a.inline ? a.meta.mime : 'application/octet-stream',
        'Content-Disposition': `${a.inline ? 'inline' : 'attachment'}; filename="${a.meta.filename.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(a.meta.filename.toWellFormed()).replace(/['()*]/g, (x: string) => '%' + x.charCodeAt(0).toString(16))}`,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      },
    });
  });

  // ---------------- dashboard & admin ----------------
  api.get('/dashboard', requireUser, async (c) => {
    const u = c.get('user');
    const active = await R.listRuns(db, { active: true });
    const activeRuns = [];
    const waiting: unknown[] = [];
    for (const r of active) {
      const [row] = await db.query('SELECT content FROM runs WHERE id = $1', [r.id]);
      const st = projectRun(row.content, await R.loadRunEvents(db, r.id));
      for (const w of waitingFor(st))
        if (w.roles.some((x) => u.roles.includes(x)) && !w.not.includes(u.id)) waiting.push({ runId: r.id, runNo: r.run_no, runTitle: r.title, stepKey: w.stepKey, kind: w.kind, holdPoint: w.holdPoint, text: waitingText(w), only: w.roles });
      activeRuns.push({ ...P.runSummaryOut(r), counts: st.counts, presence: hub.getPresence(r.id) });
    }
    const reviews = await db.query(
      `SELECT v.id, v.version_no, v.submitted_at, v.review_round, v.submitted_by, p.number, p.title, su.name AS submitted_by_name
       FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id LEFT JOIN users su ON su.id = v.submitted_by
       WHERE v.status = 'in_review' ORDER BY v.submitted_at`,
    );
    const myApprovals = await db.query('SELECT version_id, review_round FROM approvals WHERE user_id = $1', [u.id]);
    const recent = (await R.listRuns(db)).filter((r: any) => r.status === 'completed' || r.status === 'aborted').slice(0, 8);
    const anomalies = (await U.listAnomalies(db, { status: 'active' })).slice(0, 8);
    return c.json({
      hardware: await U.hardwareSummary(db),
      anomalies,
      waiting,
      activeRuns,
      reviews: reviews.map((v: any) => ({
        versionId: v.id,
        versionNo: v.version_no,
        procedureNumber: v.number,
        procedureTitle: v.title,
        submittedAt: v.submitted_at,
        submittedByName: v.submitted_by_name,
        canSign: v.submitted_by !== u.id && (u.roles.includes('approver') || u.roles.includes('qa')) && !myApprovals.some((a: any) => a.version_id === v.id && a.review_round === v.review_round),
      })),
      recentRuns: recent.map(P.runSummaryOut),
    });
  });

  api.get('/admin/audit', requireRole('admin', 'qa'), async (c) => {
    const limit = Math.min(Number(c.req.query('limit') ?? 200), 2000);
    const rows = await db.query('SELECT * FROM audit_events ORDER BY seq DESC LIMIT $1', [limit]);
    return c.json(rows);
  });
  api.get('/admin/verify', requireRole('admin', 'qa'), async (c) => {
    const auditResult = await verifyAudit(db);
    const runs = await db.query('SELECT id, run_no FROM runs ORDER BY run_no');
    const runResults = [];
    for (const r of runs) {
      const v = await verifyRun(db, r.id);
      runResults.push({ runId: r.id, runNo: r.run_no, ok: v.ok, checked: v.checked, problems: v.problems });
    }
    return c.json({ audit: auditResult, runs: runResults });
  });
  api.get('/admin/backups', requireRole('admin'), async (c) => c.json({ dbKind: db.kind, backups: await platform().listBackups(), everyHours: config.backupEveryHours }));
  api.get('/admin/backups/full.zip', requireRole('admin'), async (c) => {
    const b = await fullBackup(db, c.get('user'));
    return new Response(b.stream, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${b.filename}"` } });
  });
  api.post('/admin/backups', requireRole('admin'), async (c) => {
    const r = await platform().createBackup(db);
    await db.tx((q) => audit(q, c.get('user'), 'backup.created', 'system', 'backup', { file: r.file }));
    return c.json(r);
  });

  addHardwareRoutes(api, db);
  addInstrumentRoutes(api, db);

  app.route('/api', api);
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));
  return app;
}

// ---------------------------------------------------------------- hardware & anomalies
function addHardwareRoutes(api: Hono<AppEnv>, db: Db) {
  api.get('/units', requireUser, async (c) => c.json(await U.listUnits(db)));
  api.post('/units', requireUser, async (c) => c.json(await U.createUnit(db, c.get('user'), await c.req.json())));
  api.get('/units/:id', requireUser, async (c) => c.json(await U.getUnit(db, c.req.param('id'))));
  api.patch('/units/:id', requireUser, async (c) => c.json(await U.updateUnit(db, c.get('user'), c.req.param('id'), await c.req.json())));
  api.post('/units/:id/notes', requireUser, async (c) => {
    const body = z.object({ text: z.string() }).parse(await c.req.json());
    await U.addUnitNote(db, c.get('user'), c.req.param('id'), body.text);
    return c.json({ ok: true });
  });

  api.post('/units/:id/files', requireUser, async (c) => c.json(await U.addUnitFile(db, c.get('user'), c.req.param('id'), await c.req.json())));
  api.post('/units/:id/files/withdraw', requireUser, async (c) => c.json(await U.withdrawUnitFile(db, c.get('user'), c.req.param('id'), await c.req.json())));
  api.get('/units/:id/siblings', requireUser, async (c) => c.json(await siblings(db, c.req.param('id'))));
  api.get('/units/:id/trends', requireUser, async (c) => c.json(await unitTrends(db, c.req.param('id'))));

  api.get('/units/:id/log', requireUser, async (c) => c.json(await getLogPage(db, c.req.param('id'))));
  api.post('/units/:id/log', requireUser, async (c) => c.json(await addLog(db, c.get('user'), c.req.param('id'), await c.req.json())));

  api.get('/units/:id/package.zip', requireUser, async (c) => {
    const p = await buildUnitPackage(db, c.req.param('id'), c.get('user'));
    return new Response(p.stream, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${p.filename}"` } });
  });

  api.get('/requirements', requireUser, async (c) => c.json(await Q.verificationMatrix(db, c.req.query('unitId') || null)));
  api.get('/requirements/matrix.csv', requireUser, async (c) => {
    const csv = matrixCsv(await Q.verificationMatrix(db, c.req.query('unitId') || null));
    return new Response('\uFEFF' + csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="verification-matrix.csv"' } });
  });
  api.post('/requirements', requireUser, async (c) => c.json(await Q.saveRequirements(db, c.get('user'), await c.req.json())));
  api.post('/requirements/:id/closure', requireUser, async (c) => c.json(await Q.closeRequirement(db, c.get('user'), c.req.param('id'), await c.req.json())));
  api.delete('/requirements/:id', requireUser, async (c) => c.json(await Q.deleteRequirement(db, c.get('user'), c.req.param('id'))));

  api.get('/equipment', requireUser, async (c) => c.json(await E.listEquipment(db)));
  api.post('/equipment', requireUser, async (c) => c.json(await E.createEquipment(db, c.get('user'), await c.req.json())));
  api.get('/equipment/:id', requireUser, async (c) => c.json(await E.equipmentUse(db, c.req.param('id'))));
  api.patch('/equipment/:id', requireUser, async (c) => c.json(await E.updateEquipment(db, c.get('user'), c.req.param('id'), await c.req.json())));

  api.get('/anomalies', requireUser, async (c) =>
    c.json(await U.listAnomalies(db, { status: c.req.query('status') || undefined, unitId: c.req.query('unitId') || undefined, runId: c.req.query('runId') || undefined })),
  );
  api.post('/anomalies', requireUser, async (c) => {
    const body = await c.req.json();
    const a = await U.createAnomaly(db, c.get('user'), body);
    notify('anomaly_opened', `${a.code} opened: ${body.title}`, `/anomalies/${a.id}`);
    return c.json(a);
  });
  api.get('/anomalies/:id', requireUser, async (c) => c.json(await U.getAnomaly(db, c.req.param('id'))));
  api.patch('/anomalies/:id', requireUser, async (c) => c.json(await U.updateAnomaly(db, c.get('user'), c.req.param('id'), await c.req.json())));
  // Start a retest run from an anomaly (same procedure's current released version, same unit).
  api.post('/anomalies/:id/files', requireUser, async (c) => c.json(await U.addAnomalyFile(db, c.get('user'), c.req.param('id'), await c.req.json())));
  api.post('/anomalies/:id/retest', requireRole('conductor'), async (c) => {
    const body = z.object({ versionId: z.string().optional(), dryRun: z.boolean().optional(), equipment: z.array(z.unknown()).optional(), phase: z.string().optional() }).parse(await c.req.json().catch(() => ({})));
    const { anomaly } = await U.getAnomaly(db, c.req.param('id'));
    if (anomaly.status === 'closed') throw new HTTPException(409, { message: 'This anomaly is closed.' });
    let versionId = body.versionId;
    if (!versionId) {
      if (!anomaly.runId) throw new HTTPException(400, { message: 'Choose which procedure version to run for the retest.' });
      const [r] = await db.query('SELECT procedure_id FROM runs WHERE id = $1', [anomaly.runId]);
      const [v] = await db.query(`SELECT id FROM procedure_versions WHERE procedure_id = $1 AND status = 'released'`, [r.procedure_id]);
      if (!v) throw new HTTPException(409, { message: 'That procedure has no released version to run.' });
      versionId = v.id;
    }
    const created = await R.startRun(db, c.get('user'), {
      versionId,
      unitId: anomaly.unitId ?? undefined,
      retestOf: anomaly.id,
      dryRun: body.dryRun ?? false,
      equipment: body.equipment ?? [],
      phase: body.phase,
      title: `Retest for ${anomaly.code}: ${anomaly.title}`.slice(0, 200),
    });
    return c.json(created);
  });
}

// ---------------------------------------------------------------- instruments, scripts, telemetry
function canFeed(u: User) {
  return ['instrument', 'admin', 'conductor', 'operator', 'qa'].some((r) => u.roles.includes(r as any));
}

function addInstrumentRoutes(api: Hono<AppEnv>, db: Db) {
  // API tokens: each token belongs to its own "instrument" account, so everything it
  // records is attributed to that instrument/script by name in the as-run record.
  api.get('/admin/tokens', requireRole('admin'), async (c) => {
    const rows = await db.query(
      `SELECT t.id, t.name, t.created_at, t.last_used_at, t.revoked_at, u.name AS user_name, u.id AS user_id, cb.name AS created_by_name
       FROM api_tokens t JOIN users u ON u.id = t.user_id JOIN users cb ON cb.id = t.created_by ORDER BY t.created_at DESC`,
    );
    return c.json(rows);
  });
  api.post('/admin/tokens', requireRole('admin'), async (c) => {
    const body = z.object({ name: z.string().trim().min(2).max(100) }).parse(await c.req.json());
    const admin = c.get('user');
    const token = 'aig_' + toBase64Url(randomBytes(24));
    const tokenId = uuid();
    const userId = uuid();
    await db.tx(async (q) => {
      await q.query('INSERT INTO users (id, name, email, password_hash, roles) VALUES ($1,$2,$3,$4,$5)', [
        userId,
        `${body.name} (instrument)`,
        `instrument-${tokenId.slice(0, 8)}@instruments.local`,
        'disabled',
        JSON.stringify(['instrument']),
      ]);
      await q.query('INSERT INTO api_tokens (id, name, token_hash, user_id, created_by) VALUES ($1,$2,$3,$4,$5)', [tokenId, body.name, sha256(token), userId, admin.id]);
      await audit(q, admin, 'token.created', 'api_token', tokenId, { name: body.name });
    });
    return c.json({ id: tokenId, token, note: 'Copy this token now; it is not shown again.' });
  });
  api.delete('/admin/tokens/:id', requireRole('admin'), async (c) => {
    const id = c.req.param('id');
    await db.tx(async (q) => {
      const [t] = await q.query('SELECT user_id FROM api_tokens WHERE id = $1', [id]);
      if (!t) throw new HTTPException(404, { message: 'Token not found.' });
      await q.query('UPDATE api_tokens SET revoked_at = now() WHERE id = $1', [id]);
      await q.query('UPDATE users SET active = false WHERE id = $1', [t.user_id]);
      await audit(q, c.get('user'), 'token.revoked', 'api_token', id, {});
    });
    return c.json({ ok: true });
  });

  api.get('/telemetry', requireUser, (c) => c.json(T.snapshot(c.req.query('history') === '1')));
  api.post('/telemetry', requireUser, async (c) => {
    const u = c.get('user');
    if (!canFeed(u)) throw new HTTPException(403, { message: 'This account cannot publish telemetry.' });
    return c.json(T.ingest(await c.req.json(), u.name));
  });
  api.get('/telemetry/stream', requireUser, (c) =>
    streamSSE(c, async (stream) => {
      const queue: string[] = [];
      let wake: (() => void) | null = null;
      const unsubscribe = hub.subscribe(T.TELEMETRY_TOPIC, (m) => {
        if (m.kind === 'telemetry') {
          queue.push(JSON.stringify(m.data));
          wake?.();
        }
      });
      stream.onAbort(() => {
        unsubscribe();
        wake?.();
      });
      await stream.writeSSE({ event: 'snapshot', data: JSON.stringify(T.snapshot(true)) });
      while (!stream.aborted) {
        if (!queue.length) {
          await new Promise<void>((r) => {
            wake = r;
            setTimeout(r, 20_000);
          });
          wake = null;
        }
        if (stream.aborted) break;
        if (!queue.length) {
          await stream.writeSSE({ event: 'ping', data: String(Date.now()) });
          continue;
        }
        while (queue.length) await stream.writeSSE({ event: 'telemetry', data: queue.shift()! });
      }
      unsubscribe();
    }),
  );

  // Record a measurement into a run from a script or instrument. Either name the
  // step + input, or just give the channel: it is matched to the first open step
  // whose input is bound to that channel.
  api.post('/runs/:id/measurements', requireUser, async (c) => {
    const u = c.get('user');
    if (!canFeed(u)) throw new HTTPException(403, { message: 'This account cannot record measurements.' });
    const body = z
      .object({
        stepKey: z.string().max(64).optional(),
        inputKey: z.string().max(64).optional(),
        channel: z.string().max(100).optional(),
        value: z.union([z.number().finite(), z.string().max(500)]),
        sourceKind: z.enum(['telemetry', 'instrument', 'serial', 'script']).default('instrument'),
        sourceName: z.string().max(100).optional(),
        clientEventId: z.string().min(8).max(64).optional(),
      })
      .parse(await c.req.json());
    const data = await R.getRun(db, c.req.param('id'));
    let stepKey = body.stepKey;
    let inputKey = body.inputKey;
    if (!stepKey || !inputKey) {
      if (!body.channel) throw new HTTPException(400, { message: 'Give stepKey and inputKey, or a channel.' });
      const state = projectRun(data.content, data.events);
      const match = state.steps.find(
        (s) => !s.deleted && !Object.keys(s.attempt.signatures).length && !s.attempt.outcome && s.step.inputs.some((i) => i.channel === body.channel),
      );
      if (!match) throw new HTTPException(409, { message: `No open step in this run has an input bound to channel "${body.channel}".` });
      stepKey = match.key;
      inputKey = match.step.inputs.find((i) => i.channel === body.channel)!.key;
    }
    const value = typeof body.value === 'number' ? String(body.value) : body.value;
    const result = await R.submitAction(db, u, data.run.id, {
      clientEventId: body.clientEventId ?? uuid(),
      deviceTime: new Date().toISOString(),
      action: {
        type: 'value_recorded',
        stepKey,
        inputKey,
        value,
        source: { kind: body.sourceKind, name: body.sourceName || u.name, channel: body.channel },
      },
    });
    return c.json({ ...result, stepKey, inputKey });
  });
}
