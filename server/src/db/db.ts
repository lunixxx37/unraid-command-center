// SQLite via node:sqlite (built into Node). WAL, a single writer (this process).
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

let db: DatabaseSync;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, hash TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, csrf TEXT NOT NULL, created INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires INTEGER NOT NULL, ip TEXT, ua TEXT)`,
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS secrets (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS series (id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS metrics_1m (ts INTEGER NOT NULL, sid INTEGER NOT NULL, avg REAL, min REAL, max REAL, PRIMARY KEY (sid, ts)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS metrics_15m (ts INTEGER NOT NULL, sid INTEGER NOT NULL, avg REAL, min REAL, max REAL, PRIMARY KEY (sid, ts)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, source TEXT NOT NULL, category TEXT NOT NULL, severity INTEGER NOT NULL, host TEXT, app TEXT, message TEXT NOT NULL, fp TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1, last_ts INTEGER NOT NULL, anomaly INTEGER NOT NULL DEFAULT 0, meta TEXT)`,
  `CREATE INDEX IF NOT EXISTS logs_ts ON logs(ts)`,
  `CREATE INDEX IF NOT EXISTS logs_cat_ts ON logs(category, ts)`,
  `CREATE INDEX IF NOT EXISTS logs_sev_ts ON logs(severity, ts)`,
  `CREATE INDEX IF NOT EXISTS logs_fp ON logs(fp, last_ts)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS logs_fts USING fts5(message, app, content='logs', content_rowid='id', tokenize='unicode61')`,
  `CREATE TRIGGER IF NOT EXISTS logs_ai AFTER INSERT ON logs BEGIN INSERT INTO logs_fts(rowid, message, app) VALUES (new.id, new.message, new.app); END`,
  `CREATE TRIGGER IF NOT EXISTS logs_ad AFTER DELETE ON logs BEGIN INSERT INTO logs_fts(logs_fts, rowid, message, app) VALUES ('delete', old.id, old.message, old.app); END`,
  `CREATE TABLE IF NOT EXISTS access (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, ip TEXT NOT NULL, kind TEXT NOT NULL, host TEXT, method TEXT, path TEXT, status INTEGER, bytes INTEGER, ua TEXT, country TEXT, cc TEXT, city TEXT, lat REAL, lon REAL, acc INTEGER, src TEXT, fpos TEXT)`,
  `CREATE INDEX IF NOT EXISTS access_ts ON access(ts)`,
  `CREATE INDEX IF NOT EXISTS access_ip ON access(ip, ts)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS access_dedupe ON access(src, fpos)`,
  `CREATE TABLE IF NOT EXISTS conn_seen (key TEXT PRIMARY KEY, dir TEXT NOT NULL, owner TEXT NOT NULL, remote TEXT NOT NULL, rport INTEGER, lport INTEGER, first INTEGER NOT NULL, last INTEGER NOT NULL, country TEXT, cc TEXT, city TEXT, lat REAL, lon REAL, acc INTEGER, vpn INTEGER NOT NULL DEFAULT 0, sightings INTEGER NOT NULL DEFAULT 1)`,
  `CREATE INDEX IF NOT EXISTS conn_seen_last ON conn_seen(last)`,
  `CREATE TABLE IF NOT EXISTS dns_1m (ts INTEGER NOT NULL, inst TEXT NOT NULL, total INTEGER, blocked INTEGER, avg_ms REAL, PRIMARY KEY (inst, ts)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS dns_top (day INTEGER NOT NULL, inst TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (inst, day, kind, name)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS alert_rules (id TEXT PRIMARY KEY, def TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY, rule_id TEXT NOT NULL, subject TEXT, level TEXT NOT NULL, title TEXT NOT NULL, detail TEXT, value REAL, started INTEGER NOT NULL, ended INTEGER, acked INTEGER, archived INTEGER, notified TEXT)`,
  `CREATE INDEX IF NOT EXISTS alerts_open ON alerts(ended, archived)`,
  `CREATE TABLE IF NOT EXISTS service_checks (ts INTEGER NOT NULL, service TEXT NOT NULL, ok INTEGER NOT NULL, ms REAL, PRIMARY KEY (service, ts)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS security_events (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, kind TEXT NOT NULL, ip TEXT, detail TEXT, level TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS security_ts ON security_events(ts)`,
  `CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, user TEXT, ip TEXT, action TEXT NOT NULL, target TEXT, result TEXT)`,
  `CREATE TABLE IF NOT EXISTS ports_seen (proto TEXT NOT NULL, port INTEGER NOT NULL, owner TEXT, first INTEGER NOT NULL, last INTEGER NOT NULL, PRIMARY KEY (proto, port)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS uptime_marks (ts INTEGER PRIMARY KEY, boot INTEGER)`,
  // Custom Dashboards (server/src/dashboards): per user, saved + draft document, soft delete, last 10 versions, image assets by sha256
  `CREATE TABLE IF NOT EXISTS dashboards (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, saved TEXT NOT NULL, saved_rev INTEGER NOT NULL DEFAULT 1, saved_at INTEGER NOT NULL, draft TEXT, draft_rev INTEGER NOT NULL DEFAULT 0, draft_at INTEGER, created INTEGER NOT NULL, template TEXT, deleted_at INTEGER, sort INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS dashboards_user ON dashboards(user_id, deleted_at, sort)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS dashboards_one_default ON dashboards(user_id) WHERE is_default=1`,
  `CREATE INDEX IF NOT EXISTS dashboards_deleted ON dashboards(deleted_at) WHERE deleted_at IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS dashboard_versions (id INTEGER PRIMARY KEY, dashboard_id TEXT NOT NULL, rev INTEGER NOT NULL, saved_at INTEGER NOT NULL, doc TEXT NOT NULL, cause TEXT)`,
  `CREATE INDEX IF NOT EXISTS dashboard_versions_dash ON dashboard_versions(dashboard_id, id)`,
  `CREATE TABLE IF NOT EXISTS dashboard_assets (hash TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL, created INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS dashboard_assets_created ON dashboard_assets(created)`,
];

export function openDb(): DatabaseSync {
  fs.mkdirSync(config.dataDir, { recursive: true });
  db = new DatabaseSync(path.join(config.dataDir, 'commandcenter.db'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-16000; PRAGMA busy_timeout=3000;');
  for (const s of SCHEMA) db.exec(s);
  return db;
}

export function getDb(): DatabaseSync {
  return db;
}

const stmtCache = new Map<string, StatementSync>();
export function stmt(sql: string): StatementSync {
  let s = stmtCache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    stmtCache.set(sql, s);
  }
  return s;
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---- Settings ----
export function getSetting<T>(k: string, def: T): T {
  const r = stmt('SELECT v FROM settings WHERE k=?').get(k) as { v: string } | undefined;
  if (!r) return def;
  try {
    return JSON.parse(r.v) as T;
  } catch {
    return def;
  }
}
export function setSetting(k: string, v: unknown) {
  stmt('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));
}
export function getMeta(k: string): string | null {
  const r = stmt('SELECT v FROM meta WHERE k=?').get(k) as { v: string } | undefined;
  return r?.v ?? null;
}
export function setMeta(k: string, v: string) {
  stmt('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v);
}
