// Accounts, passwords, sessions and electronic-signature re-authentication.
// One account per person (no shared logins). Passwords are hashed with scrypt.
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type { Role } from '../shared/schema.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { sha256 } from './integrity.ts';
import { checkPassword, hashPassword, randomBytes, toBase64Url } from './crypto.ts';
export { checkPassword, hashPassword };

export interface User {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  active: boolean;
  mustChangePassword: boolean;
}

export type AppEnv = { Variables: { user: User; db: Db; sessionToken?: string; newSessionToken?: string } };

const COOKIE = 'aig_session';

export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return 'Passwords must be at least 10 characters.';
  return null;
}

export function rowToUser(r: any): User {
  return { id: r.id, name: r.name, email: r.email, roles: r.roles ?? [], active: r.active, mustChangePassword: r.must_change_password };
}

export async function createSession(c: Context<AppEnv>, db: Db, userId: string): Promise<void> {
  const token = toBase64Url(randomBytes(32));
  const expires = new Date(Date.now() + config.sessionDays * 86400_000);
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES ($1,$2,$3,$4)', [
    sha256(token),
    userId,
    expires.toISOString(),
    (c.req.header('user-agent') ?? '').slice(0, 300),
  ]);
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: config.cookieSecure, path: '/', expires });
  // In-browser demo: there is no cookie jar, so the token travels in a header instead.
  c.set('newSessionToken', token);
}

export async function destroySession(c: Context<AppEnv>, db: Db): Promise<void> {
  const token = getCookie(c, COOKIE) ?? (config.browserDemo ? c.req.header('x-session-token') : undefined);
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  deleteCookie(c, COOKIE, { path: '/' });
}

/** Loads the signed-in user (if any) onto the request context. */
export const loadUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const bearer = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearer) {
    const db = c.get('db');
    const rows = await db.query(
      `SELECT u.*, t.id AS token_id FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND u.active`,
      [sha256(bearer)],
    );
    if (!rows[0]) throw new HTTPException(401, { message: 'API token is invalid or revoked.' });
    c.set('user', rowToUser(rows[0]));
    await db.query('UPDATE api_tokens SET last_used_at = now() WHERE id = $1', [rows[0].token_id]);
    return next();
  }
  const token = getCookie(c, COOKIE) ?? (config.browserDemo ? c.req.header('x-session-token') : undefined);
  if (token) {
    const db = c.get('db');
    const rows = await db.query(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
      [sha256(token)],
    );
    if (rows[0]) {
      c.set('user', rowToUser(rows[0]));
      c.set('sessionToken', token);
    }
  }
  await next();
};

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user')) throw new HTTPException(401, { message: 'Please sign in.' });
  await next();
};

export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const u = c.get('user');
    if (!u) throw new HTTPException(401, { message: 'Please sign in.' });
    if (!roles.some((r) => u.roles.includes(r))) {
      throw new HTTPException(403, { message: `This needs one of these roles: ${roles.join(', ')}.` });
    }
    await next();
  };
}

// --- brute-force protection: 10 failed attempts per email per 15 minutes ---
const failures = new Map<string, { count: number; first: number }>();
export function tooManyAttempts(email: string): boolean {
  const f = failures.get(email.toLowerCase());
  if (!f) return false;
  if (Date.now() - f.first > 15 * 60_000) {
    failures.delete(email.toLowerCase());
    return false;
  }
  return f.count >= 10;
}
export function noteFailure(email: string) {
  const k = email.toLowerCase();
  const f = failures.get(k);
  if (!f || Date.now() - f.first > 15 * 60_000) failures.set(k, { count: 1, first: Date.now() });
  else f.count++;
}
export function clearFailures(email: string) {
  failures.delete(email.toLowerCase());
}

export async function findUserByEmail(db: Db, email: string): Promise<(User & { passwordHash: string }) | null> {
  const rows = await db.query('SELECT * FROM users WHERE email = $1', [email.trim().toLowerCase()]);
  if (!rows[0]) return null;
  return { ...rowToUser(rows[0]), passwordHash: rows[0].password_hash };
}

/**
 * Work out who is signing. Three cases:
 *  - signAs: another person signs on this device with their own email + password
 *    (e.g. QA walks over to the operator's tablet);
 *  - password: the signed-in person re-enters their password (electronic signature);
 *  - session: an ordinary action by the signed-in person.
 */
export async function resolveSigner(
  db: Db,
  sessionUser: User,
  opts: { password?: string; signAs?: { email: string; password: string }; requirePassword: boolean },
): Promise<{ signer: User; method: 'session' | 'password' | 'sign_as' }> {
  if (opts.signAs) {
    const email = opts.signAs.email.trim().toLowerCase();
    if (tooManyAttempts(email)) throw new HTTPException(429, { message: 'Too many failed attempts. Wait 15 minutes.' });
    const u = await findUserByEmail(db, email);
    if (!u || !u.active || !checkPassword(opts.signAs.password, u.passwordHash)) {
      noteFailure(email);
      throw new HTTPException(403, { message: 'That email and password did not match an active account.' });
    }
    clearFailures(email);
    if (u.mustChangePassword) throw new HTTPException(403, { message: `${u.name} is still using a temporary password. They need to sign in and choose their own before signing.` });
    const { passwordHash: _ignored, ...signer } = u;
    return { signer, method: u.id === sessionUser.id ? 'password' : 'sign_as' };
  }
  if (opts.requirePassword || opts.password) {
    if (!opts.password) throw new HTTPException(403, { message: 'Re-enter your password to sign.' });
    if (tooManyAttempts(sessionUser.email)) throw new HTTPException(429, { message: 'Too many failed attempts. Wait 15 minutes.' });
    const u = await findUserByEmail(db, sessionUser.email);
    if (!u || !checkPassword(opts.password, u.passwordHash)) {
      noteFailure(sessionUser.email);
      throw new HTTPException(403, { message: 'Password incorrect.' });
    }
    clearFailures(sessionUser.email);
    return { signer: sessionUser, method: 'password' };
  }
  return { signer: sessionUser, method: 'session' };
}
