// Notification channels: ntfy (Unraid's configuration via cc-agent), Discord, Telegram, e-mail.
// Secrets are stored AES-256-GCM encrypted in the DB, key in /data/secret.key. Never sent to the frontend.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { stmt, getSetting, setSetting } from '../db/db.js';
import { agentGet, agentPost } from '../core/agent.js';
import { errMsg } from '../util/misc.js';
import { varIni } from '../collectors/storage.js';
import { L } from '../i18n.js';

/** Prefix for notification titles: the server name. */
const prefix = () => `[${config.serverName ?? varIni.NAME ?? 'Unraid'}]`;

let key: Buffer | null = null;
function secretKey(): Buffer {
  if (key) return key;
  const f = path.join(config.dataDir, 'secret.key');
  try {
    key = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
  } catch {
    key = crypto.randomBytes(32);
    fs.writeFileSync(f, key.toString('hex'), { mode: 0o600 });
  }
  return key;
}
export function setSecret(k: string, v: string | null) {
  if (v === null || v === '') {
    stmt('DELETE FROM secrets WHERE k=?').run(k);
    return;
  }
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([c.update(v, 'utf8'), c.final()]);
  const val = [iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
  stmt('INSERT INTO secrets(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, val);
}
export function getSecret(k: string): string | null {
  const r = stmt('SELECT v FROM secrets WHERE k=?').get(k) as { v: string } | undefined;
  if (!r) return null;
  try {
    const [iv, tag, enc] = r.v.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', secretKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
const mask = (s: string | null) => (s ? `••••${s.slice(-4)}` : null);

export type ChannelId = 'ntfy' | 'discord' | 'telegram' | 'email';
export interface ChannelCfg { enabled: boolean; minLevel: 'info' | 'warn' | 'crit'; onResolve: boolean }
export interface ChannelsCfg {
  ntfy: ChannelCfg;
  discord: ChannelCfg;
  telegram: ChannelCfg & { chatId: string };
  email: ChannelCfg & { host: string; port: number; secure: boolean; user: string; from: string; to: string };
}
const DEFAULT: ChannelsCfg = {
  ntfy: { enabled: true, minLevel: 'warn', onResolve: false },
  discord: { enabled: false, minLevel: 'warn', onResolve: false },
  telegram: { enabled: false, minLevel: 'warn', onResolve: false, chatId: '' },
  email: { enabled: false, minLevel: 'crit', onResolve: false, host: '', port: 587, secure: false, user: '', from: '', to: '' },
};

export function channels(): ChannelsCfg {
  const c = getSetting<Partial<ChannelsCfg>>('channels', {});
  return {
    ntfy: { ...DEFAULT.ntfy, ...c.ntfy }, discord: { ...DEFAULT.discord, ...c.discord },
    telegram: { ...DEFAULT.telegram, ...c.telegram }, email: { ...DEFAULT.email, ...c.email },
  };
}

export async function channelsPublic() {
  const c = channels();
  let ntfyConfigured: boolean | null = null;
  try {
    ntfyConfigured = (await agentGet<{ configured: boolean }>('/ntfy', 3000)).configured;
  } catch {
    ntfyConfigured = null;
  }
  return {
    ntfy: { ...c.ntfy, source: L('Topic: taken from Unraid (not visible).', 'Topic: aus Unraid übernommen (nicht einsehbar).'), configured: ntfyConfigured },
    discord: { ...c.discord, webhook: mask(getSecret('discord.webhook')), configured: !!getSecret('discord.webhook') },
    telegram: { ...c.telegram, token: mask(getSecret('telegram.token')), configured: !!getSecret('telegram.token') && !!c.telegram.chatId },
    email: { ...c.email, password: mask(getSecret('email.password')), configured: !!c.email.host && !!c.email.to },
  };
}

const lvl = (s: any) => (['info', 'warn', 'crit'].includes(s) ? s : 'warn');
export function updateChannels(body: any) {
  const c = channels();
  const base = (o: any, cur: ChannelCfg): ChannelCfg => ({ enabled: o?.enabled ?? cur.enabled, minLevel: lvl(o?.minLevel ?? cur.minLevel), onResolve: o?.onResolve ?? cur.onResolve });
  const next: ChannelsCfg = {
    ntfy: base(body.ntfy, c.ntfy),
    discord: base(body.discord, c.discord),
    telegram: { ...base(body.telegram, c.telegram), chatId: String(body.telegram?.chatId ?? c.telegram.chatId).slice(0, 64) },
    email: {
      ...base(body.email, c.email),
      host: String(body.email?.host ?? c.email.host).slice(0, 253), port: Number(body.email?.port ?? c.email.port) || 587,
      secure: !!(body.email?.secure ?? c.email.secure), user: String(body.email?.user ?? c.email.user).slice(0, 200),
      from: String(body.email?.from ?? c.email.from).slice(0, 200), to: String(body.email?.to ?? c.email.to).slice(0, 500),
    },
  };
  if (typeof body.discord?.webhook === 'string') {
    const w = body.discord.webhook.trim();
    if (w && !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(w)) throw new Error(L('Invalid Discord webhook URL', 'Ungültige Discord-Webhook-URL'));
    setSecret('discord.webhook', w || null);
  }
  if (typeof body.telegram?.token === 'string') {
    const t = body.telegram.token.trim();
    if (t && !/^\d+:[\w-]{20,}$/.test(t)) throw new Error(L('Invalid Telegram bot token', 'Ungültiges Telegram-Bot-Token'));
    setSecret('telegram.token', t || null);
  }
  if (typeof body.email?.password === 'string') setSecret('email.password', body.email.password || null);
  setSetting('channels', next);
}

export interface Notification { title: string; message: string; level: 'info' | 'warn' | 'crit'; resolved?: boolean }
const RANK = { info: 0, warn: 1, crit: 2 };

export async function sendVia(ch: ChannelId, n: Notification): Promise<{ ok: boolean; error?: string }> {
  const c = channels();
  try {
    if (ch === 'ntfy') {
      const r = await agentPost<{ ok: boolean; error?: string; status?: number }>('/notify', {
        title: `${prefix()} ${n.title}`, message: n.message,
        priority: n.resolved ? 'low' : n.level === 'crit' ? 'urgent' : n.level === 'warn' ? 'high' : 'default',
        tags: [n.resolved ? 'white_check_mark' : n.level === 'crit' ? 'rotating_light' : n.level === 'warn' ? 'warning' : 'information_source'],
      });
      return r.body.ok ? { ok: true } : { ok: false, error: r.body.error ?? `HTTP ${r.body.status ?? r.status}` };
    }
    if (ch === 'discord') {
      const url = getSecret('discord.webhook');
      if (!url) return { ok: false, error: L('No webhook configured', 'Kein Webhook hinterlegt') };
      const color = n.resolved ? 0x3dd68c : n.level === 'crit' ? 0xff5d6e : n.level === 'warn' ? 0xf2b544 : 0x7aa2ff;
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'Unraid Command Center', embeds: [{ title: n.title.slice(0, 250), description: n.message.slice(0, 3900), color }] }), signal: AbortSignal.timeout(10000) });
      return r.ok ? { ok: true } : { ok: false, error: `HTTP ${r.status}` };
    }
    if (ch === 'telegram') {
      const token = getSecret('telegram.token');
      if (!token || !c.telegram.chatId) return { ok: false, error: L('Token or chat ID missing', 'Token oder Chat-ID fehlt') };
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: c.telegram.chatId, text: `${n.title}\n\n${n.message}`.slice(0, 4000) }), signal: AbortSignal.timeout(10000) });
      return r.ok ? { ok: true } : { ok: false, error: `HTTP ${r.status}` };
    }
    if (ch === 'email') {
      const e = c.email;
      if (!e.host || !e.to) return { ok: false, error: L('SMTP not configured', 'SMTP nicht konfiguriert') };
      const t = nodemailer.createTransport({ host: e.host, port: e.port, secure: e.secure, auth: e.user ? { user: e.user, pass: getSecret('email.password') ?? '' } : undefined, connectionTimeout: 10000 });
      await t.sendMail({ from: e.from || e.user, to: e.to, subject: `${prefix()} ${n.title}`, text: n.message });
      return { ok: true };
    }
    return { ok: false, error: L('Unknown channel', 'Unbekannter Kanal') };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/** Sends to all matching channels; returns the result per channel. */
export async function notifyAll(n: Notification, only?: ChannelId[]): Promise<Record<string, string>> {
  const c = channels();
  const res: Record<string, string> = {};
  for (const id of ['ntfy', 'discord', 'telegram', 'email'] as ChannelId[]) {
    const cfg = c[id];
    if (only && !only.includes(id)) continue;
    if (!cfg.enabled || RANK[n.level] < RANK[cfg.minLevel]) continue;
    if (n.resolved && !cfg.onResolve) continue;
    const r = await sendVia(id, n);
    res[id] = r.ok ? 'ok' : L('Error: {error}', 'Fehler: {error}', { error: r.error });
  }
  return res;
}
