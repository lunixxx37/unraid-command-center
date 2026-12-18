// Time series: in-memory ring (1 h of raw values) + 1 min / 15 min rollups in SQLite.
import { getDb, stmt, tx } from '../db/db.js';

class RingTS {
  ts: Float64Array;
  v: Float32Array;
  head = 0;
  len = 0;
  constructor(public cap: number) {
    this.ts = new Float64Array(cap);
    this.v = new Float32Array(cap);
  }
  push(t: number, val: number) {
    this.ts[this.head] = t;
    this.v[this.head] = val;
    this.head = (this.head + 1) % this.cap;
    if (this.len < this.cap) this.len++;
  }
  since(from: number): [number, number][] {
    const out: [number, number][] = [];
    const start = (this.head - this.len + this.cap) % this.cap;
    for (let i = 0; i < this.len; i++) {
      const j = (start + i) % this.cap;
      if (this.ts[j] >= from) out.push([this.ts[j], Math.round(this.v[j] * 1000) / 1000]);
    }
    return out;
  }
}

interface Acc { sum: number; n: number; min: number; max: number }

const RAW_CAP = 1900; // ~1 h at 2 s
const rings = new Map<string, RingTS>();
const minuteAcc = new Map<string, Acc>();
let curMinute = Math.floor(Date.now() / 60000);
const seriesIds = new Map<string, number>();

function sid(key: string): number {
  let id = seriesIds.get(key);
  if (id !== undefined) return id;
  stmt('INSERT OR IGNORE INTO series(key) VALUES(?)').run(key);
  const r = stmt('SELECT id FROM series WHERE key=?').get(key) as { id: number };
  seriesIds.set(key, r.id);
  return r.id;
}

/** Records a value. null/NaN is ignored (a gap instead of an invented value). */
export function record(key: string, value: number | null | undefined, t = Date.now()) {
  if (value === null || value === undefined || !Number.isFinite(value)) return;
  let r = rings.get(key);
  if (!r) {
    r = new RingTS(RAW_CAP);
    rings.set(key, r);
  }
  r.push(t, value);
  const m = Math.floor(t / 60000);
  if (m !== curMinute) flushMinute(m);
  const a = minuteAcc.get(key);
  if (a) {
    a.sum += value; a.n++;
    if (value < a.min) a.min = value;
    if (value > a.max) a.max = value;
  } else minuteAcc.set(key, { sum: value, n: 1, min: value, max: value });
}

function flushMinute(newMinute: number) {
  const ts = curMinute * 60000;
  curMinute = newMinute;
  if (!minuteAcc.size) return;
  const entries = [...minuteAcc.entries()];
  minuteAcc.clear();
  try {
    tx(() => {
      const ins = stmt('INSERT OR REPLACE INTO metrics_1m(ts,sid,avg,min,max) VALUES(?,?,?,?,?)');
      for (const [k, a] of entries) ins.run(ts, sid(k), a.sum / a.n, a.min, a.max);
    });
  } catch (e) {
    console.error('[history] flush 1m', e);
  }
  // 15-min rollup once a quarter-hour block is complete
  if (newMinute % 15 === 0) {
    const end = newMinute * 60000;
    const start = end - 15 * 60000;
    try {
      stmt(`INSERT OR REPLACE INTO metrics_15m(ts,sid,avg,min,max)
            SELECT ?, sid, AVG(avg), MIN(min), MAX(max) FROM metrics_1m WHERE ts>=? AND ts<? GROUP BY sid`).run(start, start, end);
    } catch (e) {
      console.error('[history] rollup 15m', e);
    }
  }
}

export type Range = '1h' | '6h' | '24h' | '7d' | '30d';
export const RANGE_MS: Record<Range, number> = { '1h': 3600e3, '6h': 6 * 3600e3, '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };

export interface SeriesOut {
  step: number; // ms between points (for gap detection)
  points: [number, number | null, number | null, number | null][]; // ts, avg, min, max
}

/** History for several series. For 1 h: raw values from the ring (completed with 1-min values from before a restart). */
export function history(keys: string[], range: Range, rawStepMs = 2000): Record<string, SeriesOut> {
  const now = Date.now();
  const from = now - RANGE_MS[range];
  const out: Record<string, SeriesOut> = {};
  for (const key of keys.slice(0, 64)) {
    if (range === '1h') {
      const ring = rings.get(key);
      const raw = ring ? ring.since(from) : [];
      const firstRaw = raw.length ? raw[0][0] : now;
      const id = seriesIds.get(key) ?? (stmt('SELECT id FROM series WHERE key=?').get(key) as any)?.id;
      let older: SeriesOut['points'] = [];
      if (id !== undefined && firstRaw - from > 120000) {
        older = (stmt('SELECT ts,avg,min,max FROM metrics_1m WHERE sid=? AND ts>=? AND ts<? ORDER BY ts').all(id, from, firstRaw - 60000) as any[]).map(
          (r) => [r.ts, r.avg, r.min, r.max],
        );
      }
      out[key] = { step: rawStepMs, points: [...older, ...raw.map(([t, v]) => [t, v, v, v] as SeriesOut['points'][0])] };
      continue;
    }
    const id = seriesIds.get(key) ?? (stmt('SELECT id FROM series WHERE key=?').get(key) as any)?.id;
    if (id === undefined) {
      out[key] = { step: 60000, points: [] };
      continue;
    }
    if (range === '6h' || range === '24h') {
      const rows = stmt('SELECT ts,avg,min,max FROM metrics_1m WHERE sid=? AND ts>=? ORDER BY ts').all(id, from) as any[];
      out[key] = { step: 60000, points: rows.map((r) => [r.ts, r.avg, r.min, r.max]) };
    } else {
      const bucket = range === '7d' ? 15 * 60000 : 3600e3;
      const rows = stmt(
        `SELECT CAST(ts/? AS INTEGER)*? AS b, AVG(avg) a, MIN(min) mi, MAX(max) ma FROM metrics_15m WHERE sid=? AND ts>=? GROUP BY b ORDER BY b`,
      ).all(bucket, bucket, id, from) as any[];
      // complete the current quarter hour from 1m data
      const lastTs = rows.length ? rows[rows.length - 1].b + bucket : from;
      const tail = stmt(`SELECT CAST(ts/? AS INTEGER)*? AS b, AVG(avg) a, MIN(min) mi, MAX(max) ma FROM metrics_1m WHERE sid=? AND ts>=? GROUP BY b ORDER BY b`).all(
        bucket, bucket, id, lastTs,
      ) as any[];
      out[key] = { step: bucket, points: [...rows, ...tail].map((r) => [r.b, r.a, r.mi, r.ma]) };
    }
  }
  return out;
}

/** Computes totals (e.g. traffic volume) from 1m averages of a rate (bytes/s). */
export function integrate(key: string, fromTs: number): number | null {
  const id = seriesIds.get(key) ?? (stmt('SELECT id FROM series WHERE key=?').get(key) as any)?.id;
  if (id === undefined) return null;
  const span = Date.now() - fromTs;
  const tbl = span > 8 * 86400e3 ? 'metrics_15m' : 'metrics_1m';
  const mul = tbl === 'metrics_15m' ? 900 : 60;
  const r = stmt(`SELECT SUM(avg) s FROM ${tbl} WHERE sid=? AND ts>=?`).get(id, fromTs) as { s: number | null };
  return r?.s === null || r?.s === undefined ? null : r.s * mul;
}

/** Oldest timestamp with data (for "data only since …"). */
export function dataSince(): number | null {
  const r = stmt('SELECT MIN(ts) t FROM metrics_1m').get() as { t: number | null };
  const r2 = stmt('SELECT MIN(ts) t FROM metrics_15m').get() as { t: number | null };
  const vals = [r?.t, r2?.t].filter((x): x is number => typeof x === 'number');
  return vals.length ? Math.min(...vals) : null;
}

export function listSeries(prefix: string): string[] {
  const keys = new Set<string>();
  for (const k of rings.keys()) if (k.startsWith(prefix)) keys.add(k);
  return [...keys];
}

export function pruneHistory(days1m: number, days15m: number) {
  const db = getDb();
  db.prepare('DELETE FROM metrics_1m WHERE ts<?').run(Date.now() - days1m * 86400e3);
  db.prepare('DELETE FROM metrics_15m WHERE ts<?').run(Date.now() - days15m * 86400e3);
}

export function flushNow() {
  flushMinute(Math.floor(Date.now() / 60000) + 0);
}
