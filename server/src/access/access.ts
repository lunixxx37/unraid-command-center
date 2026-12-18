// Proxy accesses (NPM logs) and public connections (inbound/outbound) for the Geo Map and Security Center.
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { listDir } from '../util/fsx.js';
import { isPrivateIp, normalizeIp } from '../util/ip.js';
import { errMsg } from '../util/misc.js';
import { Tail, readLines } from '../core/tail.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { settings } from '../core/settings.js';
import { stmt, tx, getDb, getMeta, setMeta } from '../db/db.js';
import { lookup, geoInfo } from './geo.js';
import { onConnections, type Conn } from '../collectors/network.js';
import { varIni } from '../collectors/storage.js';
import { L } from '../i18n.js';

export interface AccessEntry {
  ts: number; ip: string; kind: 'http' | 'tunnel' | 'lan'; host: string; method: string; path: string; status: number | null; bytes: number; ua: string; referer: string; upstream: string | null; src: string;
}

const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const RE = /^\[(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})\]\s+(?:-\s+)?(\d{3}|-)\s+(?:(\d{3}|-)\s+)?-\s+(\S+)\s+(\S+)\s+(\S+)\s+"((?:[^"\\]|\\.)*)"\s+\[Client ([^\]]+)\]\s+\[Length (\d+)\]\s+\[Gzip [^\]]*\](?:\s+\[Sent-to ([^\]]+)\])?\s+"((?:[^"\\]|\\.)*)"\s+"((?:[^"\\]|\\.)*)"/;

export function parseNpmAccess(line: string, src: string): AccessEntry | null {
  const m = RE.exec(line);
  if (!m) return null;
  const tz = m[7];
  const off = (tz[0] === '-' ? -1 : 1) * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5)));
  const ts = Date.UTC(+m[3], MONTHS[m[2]] ?? 0, +m[1], +m[4], +m[5], +m[6]) - off * 60000;
  const ip = normalizeIp(m[14].trim());
  const kind: AccessEntry['kind'] = config.tunnelIps.includes(ip) ? 'tunnel' : isPrivateIp(ip) ? 'lan' : 'http';
  const status = m[8] !== '-' ? Number(m[8]) : m[9] && m[9] !== '-' ? Number(m[9]) : null;
  return { ts, ip, kind, method: m[10], host: m[12], path: m[13].slice(0, 500), status, bytes: Number(m[15]), upstream: m[16] ?? null, ua: m[17].slice(0, 300), referer: m[18].slice(0, 300), src };
}

const accessListeners: ((e: AccessEntry) => void)[] = [];
export function onAccess(fn: (e: AccessEntry) => void) {
  accessListeners.push(fn);
}

const pendingRows: { e: AccessEntry; fpos: string }[] = [];
let flushT: NodeJS.Timeout | null = null;

function enqueue(e: AccessEntry, line: string, live: boolean) {
  const fpos = `${e.ts}|${crypto.createHash('sha1').update(line).digest('base64').slice(0, 12)}`;
  pendingRows.push({ e, fpos });
  if (!flushT) flushT = setTimeout(flushAccess, live ? 500 : 2000);
  if (live) for (const l of accessListeners) l(e);
}

function flushAccess() {
  flushT = null;
  const rows = pendingRows.splice(0, pendingRows.length);
  if (!rows.length) return;
  const live: any[] = [];
  try {
    tx(() => {
      const ins = stmt('INSERT OR IGNORE INTO access(ts,ip,kind,host,method,path,status,bytes,ua,country,cc,city,lat,lon,acc,src,fpos) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      for (const { e, fpos } of rows) {
        const g = e.kind === 'http' ? lookup(e.ip) : null;
        const r = ins.run(e.ts, e.ip, e.kind, e.host, e.method, e.path, e.status, e.bytes, e.ua, g?.country ?? null, g?.cc ?? null, g?.city ?? null, g?.lat ?? null, g?.lon ?? null, g?.acc === 'city' ? 1 : g?.acc === 'country' ? 2 : null, e.src, fpos);
        if (r.changes && Date.now() - e.ts < 120000 && e.kind !== 'lan') {
          live.push({ ts: e.ts, kind: e.kind, ip: e.kind === 'http' ? e.ip : e.ip, host: e.host, path: e.path, status: e.status, country: g?.country ?? null, cc: g?.cc ?? null, city: g?.city ?? null, lat: g?.lat ?? null, lon: g?.lon ?? null, acc: g?.acc ?? null });
        }
      }
    });
  } catch (err) {
    console.error('[access] flush', err);
  }
  for (const l of live) hub.publish('geo.live', { dir: 'in', type: l.kind === 'tunnel' ? 'tunnel' : 'http', ...l });
}

async function startNpmAccess() {
  sources.define('access.npm', () => L('Reverse proxy accesses (NPM logs)', 'Reverse-Proxy-Zugriffe (NPM-Logs)'), 'Geo');
  const all = await listDir(config.npmLogDir);
  const live = all.filter((f) => /^(proxy-host-\d+|fallback_http|fallback|default-host|dead-host-\d+|redirection-host-\d+)_access\.log$/.test(f));
  if (!live.length) {
    sources.unavailable('access.npm', L('NPM log directory not mounted.', 'NPM-Logverzeichnis nicht eingebunden.'), undefined, config.npmLogDir);
    return;
  }
  sources.ok('access.npm');
  // Backfill: rotated .gz files once (remembered by mtime), current files completely (INSERT OR IGNORE)
  const cutoff = Date.now() - settings().retention.accessDays * 86400e3;
  const gz = all.filter((f) => /_access\.log\.\d+\.gz$/.test(f));
  (async () => {
    for (const f of gz) {
      const full = path.join(config.npmLogDir, f);
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs < cutoff || st.size === 0) continue;
        const k = `access.bf.${f}`;
        if (getMeta(k) === String(st.mtimeMs)) continue;
        const src = f.replace(/\.\d+\.gz$/, '');
        await readLines(full, (l) => {
          const e = parseNpmAccess(l, src);
          if (e && e.kind !== 'lan' && e.ts >= cutoff) enqueue(e, l, false);
          else if (e && e.kind === 'lan') countLan(e.ts);
        });
        setMeta(k, String(st.mtimeMs));
        await new Promise((r) => setTimeout(r, 200));
      } catch (e) {
        console.error('[access] backfill', f, errMsg(e));
      }
    }
  })();
  for (const f of live) {
    const full = path.join(config.npmLogDir, f);
    const lastKey = `access.last.${f}`;
    const last = Number(getMeta(lastKey) ?? 0);
    await readLines(full, (l) => {
      const e = parseNpmAccess(l, f);
      if (!e || e.ts < last - 1000) return;
      if (e.kind === 'lan') countLan(e.ts);
      else enqueue(e, l, false);
    }).catch(() => {});
    let lastSaved = Date.now();
    const t = new Tail(full, {
      backfillBytes: 0,
      pollMs: 2000,
      onLine: (l) => {
        const e = parseNpmAccess(l, f);
        if (!e) return;
        if (e.kind === 'lan') {
          countLan(e.ts);
          for (const fn of accessListeners) fn(e);
        } else enqueue(e, l, true);
        if (Date.now() - lastSaved > 60000) {
          setMeta(lastKey, String(e.ts));
          lastSaved = Date.now();
        }
      },
      onError: (code) => sources.error('access.npm', L('NPM access log not readable', 'NPM-Zugriffslog nicht lesbar'), `${code} · ${f}`),
    });
    await t.start();
    setMeta(lastKey, String(Date.now()));
  }
}

// LAN accesses only as a daily counter (never geolocated, no individual rows)
const lanDaily = new Map<number, number>();
function countLan(ts: number) {
  const day = Math.floor(ts / 86400e3);
  lanDaily.set(day, (lanDaily.get(day) ?? 0) + 1);
}
function persistLan() {
  for (const [day, n] of lanDaily) {
    const k = `access.lan.${day}`;
    setMeta(k, String(Math.max(Number(getMeta(k) ?? 0), n)));
  }
}

// ---------- Public connections (inbound/outbound) ----------
function trackConnections(all: Conn[]) {
  const t = Date.now();
  const vpnList = settings().vpnContainers;
  const isVpn = (owner: string) => (vpnList.length ? vpnList.includes(owner) : /vpn/i.test(owner));
  const fresh: any[] = [];
  try {
    tx(() => {
      const get = stmt('SELECT last FROM conn_seen WHERE key=?');
      const ins = stmt(`INSERT INTO conn_seen(key,dir,owner,remote,rport,lport,first,last,country,cc,city,lat,lon,acc,vpn,sightings) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
        ON CONFLICT(key) DO UPDATE SET last=excluded.last, sightings=sightings+1`);
      const seen = new Set<string>();
      for (const c of all) {
        if (c.scope !== 'public' || (c.dir !== 'in' && c.dir !== 'out') || c.state !== 'ESTABLISHED') continue;
        const port = c.dir === 'out' ? c.rport : c.lport;
        const key = `${c.dir}|${c.owner}|${c.rip}|${port}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const prev = get.get(key) as { last: number } | undefined;
        const g = lookup(c.rip);
        ins.run(key, c.dir, c.owner, c.rip, c.rport, c.lport, t, t, g?.country ?? null, g?.cc ?? null, g?.city ?? null, g?.lat ?? null, g?.lon ?? null, g?.acc === 'city' ? 1 : g?.acc === 'country' ? 2 : null, isVpn(c.owner) ? 1 : 0);
        if (!prev || t - prev.last > 60000) {
          fresh.push({ ts: t, dir: c.dir, type: c.dir === 'in' ? 'direct' : 'outbound', ip: c.rip, port, owner: c.owner, service: c.service, vpn: isVpn(c.owner), country: g?.country ?? null, cc: g?.cc ?? null, city: g?.city ?? null, lat: g?.lat ?? null, lon: g?.lon ?? null, acc: g?.acc ?? null });
        }
      }
    });
  } catch (e) {
    console.error('[access] conns', errMsg(e));
  }
  // at most 6 new map dots per sample and direction (DESIGN §7.6.1)
  for (const dir of ['in', 'out']) for (const f of fresh.filter((x) => x.dir === dir).slice(0, 6)) hub.publish('geo.live', f);
}

// ---------- Server location (configured or derived from the time zone) ----------
let tzCoords: { lat: number; lon: number } | null | undefined;
function coordsFromTimezone(): { lat: number; lon: number } | null {
  if (tzCoords !== undefined) return tzCoords;
  tzCoords = null;
  const tz = process.env.TZ;
  if (!tz) return null;
  for (const file of ['/usr/share/zoneinfo/zone1970.tab', '/usr/share/zoneinfo/zone.tab']) {
    try {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const p = line.split('\t');
        if (p[2] !== tz) continue;
        // ISO 6709: ±DDMM±DDDMM or ±DDMMSS±DDDMMSS
        const m = /^([+-])(\d{2})(\d{2})(\d{2})?([+-])(\d{3})(\d{2})(\d{2})?$/.exec(p[1]);
        if (!m) continue;
        const lat = (m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3]) / 60 + Number(m[4] ?? 0) / 3600);
        const lon = (m[5] === '-' ? -1 : 1) * (Number(m[6]) + Number(m[7]) / 60 + Number(m[8] ?? 0) / 3600);
        return (tzCoords = { lat, lon });
      }
    } catch {
      /* try next */
    }
  }
  return null;
}
export function serverLocation() {
  const name = config.serverName ?? varIni.NAME ?? 'Unraid';
  if (config.serverLat !== null && config.serverLon !== null) return { lat: config.serverLat, lon: config.serverLon, label: config.serverLocation ? `${name} · ${config.serverLocation}` : name, source: 'config' };
  const c = coordsFromTimezone();
  if (c) return { lat: c.lat, lon: c.lon, label: `${name} · ${process.env.TZ}`, source: 'timezone' };
  return { lat: 0, lon: 0, label: name, source: 'none' };
}

// ---------- Queries for the Geo Map ----------
const RANGES: Record<string, number> = { live: 3600e3, '1h': 3600e3, '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };

export function geoQuery(range: string, dir: 'in' | 'out' | 'both') {
  const from = Date.now() - (RANGES[range] ?? 86400e3);
  const db = getDb();
  const res: any = { range, dir, from, geo: geoInfo(), server: serverLocation() };
  if (dir !== 'out') {
    res.http = db.prepare(`SELECT lat, lon, city, country, cc, MAX(acc) acc, COUNT(*) n, MAX(ts) last, COUNT(DISTINCT ip) ips FROM access WHERE kind='http' AND ts>=? GROUP BY lat, lon, cc, city ORDER BY n DESC LIMIT 400`).all(from);
    res.direct = db.prepare(`SELECT lat, lon, city, country, cc, MAX(acc) acc, COUNT(*) n, SUM(sightings) sightings, MAX(last) last, COUNT(DISTINCT remote) ips, GROUP_CONCAT(DISTINCT owner) owners FROM conn_seen WHERE dir='in' AND last>=? GROUP BY lat, lon, cc, city ORDER BY n DESC LIMIT 400`).all(from);
    res.tunnel = (db.prepare(`SELECT COUNT(*) n FROM access WHERE kind='tunnel' AND ts>=?`).get(from) as any).n;
    res.httpTotal = (db.prepare(`SELECT COUNT(*) n FROM access WHERE kind='http' AND ts>=?`).get(from) as any).n;
    res.unlocated = (db.prepare(`SELECT COUNT(*) n FROM access WHERE kind='http' AND ts>=? AND lat IS NULL`).get(from) as any).n;
    let lan = 0;
    for (let d = Math.floor(from / 86400e3); d <= Math.floor(Date.now() / 86400e3); d++) lan += Math.max(Number(getMeta(`access.lan.${d}`) ?? 0), lanDaily.get(d) ?? 0);
    res.lan = lan;
    res.topCountries = db.prepare(`SELECT cc, country, SUM(http) http, SUM(direct) direct FROM (
        SELECT cc, country, COUNT(*) http, 0 direct FROM access WHERE kind='http' AND ts>=? AND cc IS NOT NULL GROUP BY cc
        UNION ALL SELECT cc, country, 0, COUNT(*) FROM conn_seen WHERE dir='in' AND last>=? AND cc IS NOT NULL GROUP BY cc)
      GROUP BY cc ORDER BY (http+direct) DESC LIMIT 12`).all(from, from);
    res.topIps = db.prepare(`SELECT ip, kind, COUNT(*) n, MAX(ts) last, city, country, cc, acc,
        (SELECT host FROM access a2 WHERE a2.ip=access.ip AND a2.ts>=? GROUP BY host ORDER BY COUNT(*) DESC LIMIT 1) top_host
      FROM access WHERE kind IN ('http','tunnel') AND ts>=? GROUP BY ip ORDER BY n DESC LIMIT 15`).all(from, from);
    res.recent = db.prepare(`SELECT ts, ip, kind, host, method, path, status, city, country, cc, acc FROM access WHERE kind IN ('http','tunnel') AND ts>=? ORDER BY ts DESC LIMIT 300`).all(from);
    const bucket = range === '30d' ? 86400e3 : range === '7d' ? 6 * 3600e3 : range === '24h' ? 3600e3 : 300000;
    res.timeline = { bucket, rows: db.prepare(`SELECT CAST(ts/? AS INTEGER)*? b, kind, COUNT(*) n FROM access WHERE kind IN ('http','tunnel') AND ts>=? GROUP BY b, kind ORDER BY b`).all(bucket, bucket, from) };
  }
  if (dir !== 'in') {
    res.outbound = db.prepare(`SELECT lat, lon, city, country, cc, MAX(acc) acc, COUNT(*) n, SUM(sightings) sightings, MAX(last) last, MIN(first) first, COUNT(DISTINCT remote) ips, GROUP_CONCAT(DISTINCT owner) owners, MAX(vpn) vpn FROM conn_seen WHERE dir='out' AND last>=? GROUP BY lat, lon, cc, city ORDER BY n DESC LIMIT 400`).all(from);
    res.byContainer = db.prepare(`SELECT owner, COUNT(DISTINCT remote) targets, COUNT(DISTINCT cc) countries, MAX(last) last, MAX(vpn) vpn FROM conn_seen WHERE dir='out' AND last>=? GROUP BY owner ORDER BY targets DESC`).all(from);
    res.outTargets = db.prepare(`SELECT owner, remote ip, rport port, city, country, cc, acc, first, last, sightings, vpn FROM conn_seen WHERE dir='out' AND last>=? ORDER BY last DESC LIMIT 500`).all(from);
    res.outTopCountries = db.prepare(`SELECT cc, country, COUNT(DISTINCT remote) n FROM conn_seen WHERE dir='out' AND last>=? AND cc IS NOT NULL GROUP BY cc ORDER BY n DESC LIMIT 12`).all(from);
  }
  return res;
}

export function accessesByIp(ip: string, limit = 500) {
  return stmt('SELECT ts, kind, host, method, path, status, bytes, ua, city, country, cc FROM access WHERE ip=? ORDER BY ts DESC LIMIT ?').all(ip, limit);
}

export function pruneAccess(days: number) {
  const cutoff = Date.now() - days * 86400e3;
  getDb().prepare('DELETE FROM access WHERE ts<?').run(cutoff);
  getDb().prepare('DELETE FROM conn_seen WHERE last<?').run(cutoff);
}

export async function startAccess() {
  await startNpmAccess().catch((e) => sources.error('access.npm', L('NPM accesses failed', 'NPM-Zugriffe fehlgeschlagen'), errMsg(e)));
  onConnections((all) => trackConnections(all));
  setInterval(persistLan, 60000);
}
