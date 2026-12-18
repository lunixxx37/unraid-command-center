// Authentication: initial setup with a setup token, scrypt passwords, sessions, login throttling, CSRF.
import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { stmt } from '../db/db.js';
import { ingest } from '../logs/pipeline.js';
import { SEV } from '../logs/classify.js';
import { L } from '../i18n.js';

const COOKIE = 'cc_session';
let setupToken: string | null = null;

export function hasUser(): boolean {
  return !!stmt('SELECT 1 FROM users LIMIT 1').get();
}

export function initAuth() {
  if (!hasUser()) {
    setupToken = crypto.randomBytes(18).toString('base64url');
    const line = '='.repeat(64);
    console.log(`\n${line}\n  UNRAID COMMAND CENTER – INITIAL SETUP\n  Setup token: ${setupToken}\n  Open the web UI and enter this token to create the admin account.\n${line}\n`);
  }
}

function scryptHash(pw: string): string {
  const salt = crypto.randomBytes(16);
  const N = 32768, r = 8, p = 1;
  const h = crypto.scryptSync(pw, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${h.toString('base64')}`;
}
function scryptVerify(pw: string, stored: string): boolean {
  const [alg, N, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const h = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), 64, { N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  const ref = Buffer.from(hash, 'base64');
  return ref.length === h.length && crypto.timingSafeEqual(ref, h);
}
// Dummy hash for constant timing with unknown users
const DUMMY = scryptHash(crypto.randomBytes(16).toString('hex'));

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function validatePassword(pw: unknown): string | null {
  if (typeof pw !== 'string') return L('Password missing.', 'Passwort fehlt.');
  if (pw.length < 12) return L('At least 12 characters.', 'Mindestens 12 Zeichen.');
  if (pw.length > 256) return L('At most 256 characters.', 'Höchstens 256 Zeichen.');
  return null;
}

// ---- Login throttling ----
const attempts = new Map<string, { n: number; first: number; until: number }>();
export function loginBlocked(ip: string): number {
  const a = attempts.get(ip);
  if (!a) return 0;
  if (a.until > Date.now()) return Math.ceil((a.until - Date.now()) / 1000);
  return 0;
}
function loginFailed(ip: string, user: string) {
  const t = Date.now();
  let a = attempts.get(ip);
  if (!a || t - a.first > 15 * 60000) a = { n: 0, first: t, until: 0 };
  a.n++;
  if (a.n >= 5) a.until = t + Math.min(60 * 60000, 30000 * 2 ** (a.n - 5));
  attempts.set(ip, a);
  ingest({ ts: t, source: 'commandcenter', category: 'auth', severity: SEV.WARNING, app: 'commandcenter', message: L('Command Center: failed login for "{user}" from {ip}', 'Command Center: fehlgeschlagener Login für "{user}" von {ip}', { user: user.slice(0, 40), ip }), meta: { ip }, tags: ['login-failed', 'commandcenter'] });
}

// ---- Sessions ----
export interface Session { id: string; userId: number; user: string; csrf: string; created: number }

export function createSession(userId: number, req: FastifyRequest, reply: FastifyReply, remember = false) {
  const days = remember ? 30 : config.sessionDays;
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(24).toString('base64url');
  const t = Date.now();
  stmt('INSERT INTO sessions(id,user_id,csrf,created,last_seen,expires,ip,ua) VALUES(?,?,?,?,?,?,?,?)').run(
    sha(token), userId, csrf, t, t, t + days * 86400e3, req.ip, String(req.headers['user-agent'] ?? '').slice(0, 200),
  );
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'strict', secure: req.protocol === 'https', ...(remember ? { maxAge: 30 * 86400 } : {}) });
  return csrf;
}

export function getSession(req: FastifyRequest): Session | null {
  const token = req.cookies?.[COOKIE];
  if (!token || token.length > 100) return null;
  const id = sha(token);
  const r = stmt('SELECT s.id, s.user_id, s.csrf, s.created, s.last_seen, s.expires, u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?').get(id) as any;
  if (!r) return null;
  const t = Date.now();
  if (r.expires < t) {
    stmt('DELETE FROM sessions WHERE id=?').run(id);
    return null;
  }
  if (t - r.last_seen > 60000) stmt('UPDATE sessions SET last_seen=?, expires=MAX(expires, ?) WHERE id=?').run(t, t + config.sessionDays * 86400e3, id);
  return { id, userId: r.user_id, user: r.name, csrf: r.csrf, created: r.created };
}

export function destroySession(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies?.[COOKIE];
  if (token) stmt('DELETE FROM sessions WHERE id=?').run(sha(token));
  reply.clearCookie(COOKIE, { path: '/' });
}

export function listSessions(userId: number, currentId: string) {
  return (stmt('SELECT id, created, last_seen, expires, ip, ua FROM sessions WHERE user_id=? ORDER BY last_seen DESC').all(userId) as any[]).map((s) => ({
    id: s.id.slice(0, 16), created: s.created, lastSeen: s.last_seen, expires: s.expires, ip: s.ip, ua: s.ua, current: s.id === currentId,
  }));
}
export function revokeSession(userId: number, shortId: string) {
  stmt("DELETE FROM sessions WHERE user_id=? AND substr(id,1,16)=?").run(userId, shortId);
}

// ---- Actions ----
export function setup(token: unknown, name: unknown, pw: unknown): { ok: true; userId: number } | { ok: false; error: string; status: number } {
  if (hasUser() || !setupToken) return { ok: false, error: L('Setup has already been completed.', 'Einrichtung bereits abgeschlossen.'), status: 409 };
  if (typeof token !== 'string' || token.length !== setupToken.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(setupToken)))
    return { ok: false, error: L('Invalid setup token.', 'Setup-Token ist ungültig.'), status: 403 };
  if (typeof name !== 'string' || !/^[\w.@-]{3,40}$/.test(name)) return { ok: false, error: L('Username: 3–40 characters (letters, digits, . _ - @).', 'Benutzername: 3–40 Zeichen (Buchstaben, Ziffern, . _ - @).'), status: 400 };
  const pe = validatePassword(pw);
  if (pe) return { ok: false, error: pe, status: 400 };
  const r = stmt('INSERT INTO users(name,hash,created) VALUES(?,?,?)').run(name, scryptHash(pw as string), Date.now());
  setupToken = null;
  return { ok: true, userId: Number(r.lastInsertRowid) };
}

export function checkSetupToken(token: unknown): boolean {
  if (hasUser() || !setupToken || typeof token !== 'string' || token.length !== setupToken.length) return false;
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(setupToken));
}

export function login(ip: string, name: unknown, pw: unknown): { ok: true; userId: number } | { ok: false; error: string; status: number; retryAfter?: number } {
  const blocked = loginBlocked(ip);
  if (blocked) return { ok: false, error: L('Too many attempts. Try again in {sec} s.', 'Zu viele Versuche. Erneut in {sec} s.', { sec: blocked }), status: 429, retryAfter: blocked };
  if (typeof name !== 'string' || typeof pw !== 'string' || name.length > 64 || pw.length > 256) {
    loginFailed(ip, String(name ?? ''));
    return { ok: false, error: L('Sign-in failed.', 'Anmeldung fehlgeschlagen.'), status: 401 };
  }
  const u = stmt('SELECT id, hash FROM users WHERE name=?').get(name) as { id: number; hash: string } | undefined;
  const ok = scryptVerify(pw, u?.hash ?? DUMMY) && !!u;
  if (!ok) {
    loginFailed(ip, name);
    return { ok: false, error: L('Sign-in failed.', 'Anmeldung fehlgeschlagen.'), status: 401 };
  }
  attempts.delete(ip);
  ingest({ ts: Date.now(), source: 'commandcenter', category: 'auth', severity: SEV.INFO, app: 'commandcenter', message: L('Command Center: login "{user}" from {ip}', 'Command Center: Login "{user}" von {ip}', { user: name, ip }), meta: { ip }, tags: ['commandcenter'] });
  return { ok: true, userId: u!.id };
}

export function changePassword(userId: number, oldPw: unknown, newPw: unknown): string | null {
  const u = stmt('SELECT hash FROM users WHERE id=?').get(userId) as { hash: string } | undefined;
  if (!u || typeof oldPw !== 'string' || !scryptVerify(oldPw, u.hash)) return L('Current password is incorrect.', 'Aktuelles Passwort stimmt nicht.');
  const pe = validatePassword(newPw);
  if (pe) return pe;
  stmt('UPDATE users SET hash=? WHERE id=?').run(scryptHash(newPw as string), userId);
  return null;
}

export function setupPending() {
  return !hasUser();
}

export function pruneSessions() {
  stmt('DELETE FROM sessions WHERE expires<?').run(Date.now());
}
