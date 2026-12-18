// Log pipeline: sources → classification → grouping (×n) → anomaly detection → SQLite + live stream.
import { stmt, tx, getDb, getMeta, setMeta } from '../db/db.js';
import { fingerprint } from '../util/misc.js';
import { hub } from '../core/hub.js';
import { SEV, SEV_NAMES, type Category } from './classify.js';
import { L } from '../i18n.js';

export interface LogInput {
  ts: number;
  source: string; // syslog | docker | npm | unraid-notify | commandcenter
  category: Category;
  severity: number;
  host?: string;
  app?: string;
  message: string;
  meta?: Record<string, unknown>;
  tags?: string[];
}

export interface LogRow {
  id: number; ts: number; lastTs: number; source: string; category: string; severity: number; sev: string;
  host: string | null; app: string | null; message: string; count: number; anomaly: number; meta: any;
}

const GROUP_WINDOW = 120000; // same message within 2 min → increase the counter
const groups = new Map<string, { id: number; last: number; count: number }>();
const pending: LogInput[] = [];
let flushTimer: NodeJS.Timeout | null = null;
const listeners: ((row: LogRow, input: LogInput) => void)[] = [];

// Anomalies: new message types (after the learning phase) + rate spikes per category
const knownFp = new Set<string>();
let learnUntil = 0;
const catRate = new Map<string, { mean: number; var: number; cur: number; minute: number; n: number }>();

export function onLog(fn: (row: LogRow, input: LogInput) => void) {
  listeners.push(fn);
}

export function initPipeline() {
  const first = getMeta('logs.firstStart');
  const t = Date.now();
  if (!first) setMeta('logs.firstStart', String(t));
  learnUntil = Number(first ?? t) + 24 * 3600e3;
  const rows = stmt('SELECT DISTINCT fp FROM logs WHERE ts > ?').all(t - 30 * 86400e3) as { fp: string }[];
  for (const r of rows) knownFp.add(r.fp);
}

export function ingest(l: LogInput) {
  if (!l.message) return;
  l.message = l.message.slice(0, 8000);
  pending.push(l);
  if (pending.length > 5000) pending.splice(0, pending.length - 5000);
  if (!flushTimer) flushTimer = setTimeout(flush, 400);
}

function rateCheck(cat: string, ts: number): boolean {
  const minute = Math.floor(ts / 60000);
  let r = catRate.get(cat);
  if (!r) {
    r = { mean: 0, var: 0, cur: 0, minute, n: 0 };
    catRate.set(cat, r);
  }
  if (minute !== r.minute) {
    // fold the completed minute into the EWMA
    const a = 0.05;
    const diff = r.cur - r.mean;
    r.mean += a * diff;
    r.var = (1 - a) * (r.var + a * diff * diff);
    r.n++;
    r.cur = 0;
    r.minute = minute;
  }
  r.cur++;
  const std = Math.sqrt(r.var);
  return r.n > 60 && r.cur > 30 && r.cur > r.mean + 5 * Math.max(std, 2);
}

const rateAlerted = new Map<string, number>();

function flush() {
  flushTimer = null;
  if (!pending.length) return;
  const batch = pending.splice(0, pending.length);
  const out: { row: LogRow; input: LogInput }[] = [];
  try {
    tx(() => {
      const ins = stmt('INSERT INTO logs(ts,source,category,severity,host,app,message,fp,count,last_ts,anomaly,meta) VALUES(?,?,?,?,?,?,?,?,1,?,?,?)');
      const upd = stmt('UPDATE logs SET count=count+1, last_ts=? WHERE id=?');
      for (const l of batch) {
        const fp = fingerprint(`${l.source}|${l.app ?? ''}|${l.message}`);
        const gkey = fp;
        const g = groups.get(gkey);
        if (g && l.ts - g.last < GROUP_WINDOW && l.ts >= g.last - 5000) {
          g.last = Math.max(g.last, l.ts);
          g.count++;
          upd.run(g.last, g.id);
          out.push({
            row: { id: g.id, ts: l.ts, lastTs: g.last, source: l.source, category: l.category, severity: l.severity, sev: SEV_NAMES[l.severity], host: l.host ?? null, app: l.app ?? null, message: l.message, count: g.count, anomaly: 0, meta: { ...(l.meta ?? {}), grouped: true } },
            input: l,
          });
          continue;
        }
        let anomaly = 0;
        const reasons: string[] = [];
        if (!knownFp.has(fp)) {
          knownFp.add(fp);
          if (Date.now() > learnUntil && l.severity >= SEV.WARNING) {
            anomaly = 1;
            reasons.push(L('New message type', 'Neuer Meldungstyp'));
          }
        }
        if (rateCheck(l.category, l.ts)) {
          anomaly = 1;
          reasons.push(L('Unusually many {cat} messages', 'Ungewöhnlich viele {cat}-Meldungen', { cat: l.category }));
          const last = rateAlerted.get(l.category) ?? 0;
          if (Date.now() - last > 15 * 60000) {
            rateAlerted.set(l.category, Date.now());
            hub.publish('events', { ts: l.ts, kind: 'anomaly', level: 'warn', title: L('Unusually many messages: {cat}', 'Ungewöhnlich viele Meldungen: {cat}', { cat: l.category }), detail: L('The message rate is well above the learned baseline.', 'Die Meldungsrate liegt deutlich über dem gelernten Normalwert.') });
          }
        }
        const meta = reasons.length || l.meta || l.tags ? JSON.stringify({ ...(l.meta ?? {}), ...(l.tags ? { tags: l.tags } : {}), ...(reasons.length ? { anomaly: reasons } : {}) }) : null;
        const r = ins.run(l.ts, l.source, l.category, l.severity, l.host ?? null, l.app ?? null, l.message, fp, l.ts, anomaly, meta);
        const id = Number(r.lastInsertRowid);
        groups.set(gkey, { id, last: l.ts, count: 1 });
        out.push({
          row: { id, ts: l.ts, lastTs: l.ts, source: l.source, category: l.category, severity: l.severity, sev: SEV_NAMES[l.severity], host: l.host ?? null, app: l.app ?? null, message: l.message, count: 1, anomaly, meta: meta ? JSON.parse(meta) : null },
          input: l,
        });
      }
    });
  } catch (e) {
    console.error('[logs] flush', e);
    return;
  }
  if (groups.size > 20000) {
    const cutoff = Date.now() - GROUP_WINDOW;
    for (const [k, g] of groups) if (g.last < cutoff) groups.delete(k);
  }
  for (const o of out) {
    hub.publish('logs', o.row);
    for (const fn of listeners) fn(o.row, o.input);
    if (o.row.count === 1 && (o.row.severity >= SEV.ERROR || o.row.anomaly)) {
      hub.publish('events', { ts: o.row.ts, kind: 'log', level: o.row.severity >= SEV.CRITICAL ? 'crit' : o.row.severity >= SEV.ERROR ? 'crit' : 'warn', title: o.row.message.slice(0, 160), detail: `${o.row.app ?? o.row.source} · ${o.row.category}`, logId: o.row.id, category: o.row.category });
    }
  }
}

export function toRow(r: any): LogRow {
  return {
    id: r.id, ts: r.ts, lastTs: r.last_ts, source: r.source, category: r.category, severity: r.severity, sev: SEV_NAMES[r.severity],
    host: r.host, app: r.app, message: r.message, count: r.count, anomaly: r.anomaly, meta: r.meta ? JSON.parse(r.meta) : null,
  };
}

export interface LogQuery { q?: string; cats?: string[]; minSev?: number; sevs?: number[]; from?: number; to?: number; source?: string; app?: string; before?: number; after?: number; limit?: number; anomaly?: boolean }

export function queryLogs(f: LogQuery): LogRow[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  let from = 'logs';
  if (f.q && f.q.trim()) {
    // Sanitise the FTS query: every word as a quoted prefix term
    const terms = f.q.trim().split(/\s+/).slice(0, 8).map((w) => `"${w.replace(/"/g, '""')}"*`).join(' ');
    from = 'logs JOIN logs_fts ON logs_fts.rowid = logs.id';
    where.push('logs_fts MATCH ?');
    args.push(terms);
  }
  if (f.cats?.length) {
    where.push(`logs.category IN (${f.cats.map(() => '?').join(',')})`);
    args.push(...f.cats);
  }
  if (f.sevs?.length) {
    where.push(`logs.severity IN (${f.sevs.map(() => '?').join(',')})`);
    args.push(...f.sevs);
  } else if (f.minSev !== undefined) {
    where.push('logs.severity >= ?');
    args.push(f.minSev);
  }
  if (f.from) { where.push('logs.last_ts >= ?'); args.push(f.from); }
  if (f.to) { where.push('logs.ts <= ?'); args.push(f.to); }
  if (f.source) { where.push('logs.source = ?'); args.push(f.source); }
  if (f.app) { where.push('logs.app = ?'); args.push(f.app); }
  if (f.before) { where.push('logs.id < ?'); args.push(f.before); }
  if (f.after) { where.push('logs.id > ?'); args.push(f.after); }
  if (f.anomaly) where.push('logs.anomaly = 1');
  const limit = Math.min(Math.max(f.limit ?? 200, 1), 50000);
  const order = f.after && !f.before ? 'ASC' : 'DESC';
  const sql = `SELECT logs.* FROM ${from} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY logs.id ${order} LIMIT ${limit}`;
  const rows = (getDb().prepare(sql).all(...args) as any[]).map(toRow);
  return order === 'ASC' ? rows.reverse() : rows;
}

export function logStats(fromTs: number) {
  const byCat = stmt('SELECT category, severity, SUM(count) n FROM logs WHERE last_ts >= ? GROUP BY category, severity').all(fromTs) as any[];
  const byApp = stmt('SELECT app, SUM(count) n FROM logs WHERE last_ts >= ? AND app IS NOT NULL GROUP BY app ORDER BY n DESC LIMIT 15').all(fromTs) as any[];
  const timeline = stmt('SELECT (ts/300000)*300000 b, severity, SUM(count) n FROM logs WHERE ts >= ? GROUP BY b, severity ORDER BY b').all(fromTs) as any[];
  return { byCat, byApp, timeline };
}

export function pruneLogs(days: number, maxRows: number) {
  const db = getDb();
  db.prepare('DELETE FROM logs WHERE last_ts < ?').run(Date.now() - days * 86400e3);
  const c = (db.prepare('SELECT COUNT(*) n FROM logs').get() as { n: number }).n;
  if (c > maxRows) db.prepare('DELETE FROM logs WHERE id IN (SELECT id FROM logs ORDER BY id ASC LIMIT ?)').run(c - maxRows);
}
