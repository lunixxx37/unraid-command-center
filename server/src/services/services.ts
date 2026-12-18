// Services: availability (TCP/HTTP), reverse proxy hosts, DNS (AdGuard Home via cc-agent), backup, schedules.
import net from 'node:net';
import path from 'node:path';
import { config } from '../config.js';
import { listDir, readText } from '../util/fsx.js';
import { errMsg, round } from '../util/misc.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { every } from '../core/scheduler.js';
import { settings } from '../core/settings.js';
import { stmt, tx, getDb } from '../db/db.js';
import { agentGet } from '../core/agent.js';
import { getContainers } from '../collectors/docker.js';
import { serverIp } from '../collectors/network.js';
import { unraidNotifications } from '../logs/sources.js';
import { varIni } from '../collectors/storage.js';
import { L } from '../i18n.js';

export interface ServiceState { id: string; name: string; group: string; target: string; kind: 'tcp' | 'http'; ok: boolean | null; ms: number | null; error: string | null; failStreak: number; lastChange: number; container?: string | null; domains?: string[]; everOk: boolean; lastOk: number | null }

const states = new Map<string, ServiceState>();
let proxyHosts: { file: string; domains: string[]; scheme: string; host: string; port: number; container: string | null; ok: boolean | null; error: string | null }[] = [];

function tcpCheck(host: string, port: number, timeout = 3000): Promise<{ ok: boolean; ms: number | null; error: string | null }> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const s = net.connect({ host, port, timeout });
    const done = (ok: boolean, error: string | null) => {
      s.destroy();
      resolve({ ok, ms: ok ? round(performance.now() - t0, 1) : null, error });
    };
    s.once('connect', () => done(true, null));
    s.once('timeout', () => done(false, L('Timeout', 'Zeitüberschreitung')));
    s.once('error', (e: any) => done(false, e?.code === 'ECONNREFUSED' ? L('Connection refused', 'Verbindung abgelehnt') : e?.code ?? e?.message));
  });
}

async function httpCheck(url: string): Promise<{ ok: boolean; ms: number | null; error: string | null }> {
  const t0 = performance.now();
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000) });
    await r.body?.cancel().catch(() => {});
    const ms = round(performance.now() - t0, 1);
    return r.status < 500 ? { ok: true, ms, error: null } : { ok: false, ms, error: `HTTP ${r.status}` };
  } catch (e: any) {
    return { ok: false, ms: null, error: e?.cause?.code ?? e?.name ?? errMsg(e) };
  }
}

async function readProxyHosts() {
  const files = (await listDir(config.npmProxyDir)).filter((f) => f.endsWith('.conf'));
  if (!files.length) {
    sources.unavailable('services.proxy', L('NPM proxy configuration not mounted.', 'NPM-Proxy-Konfiguration nicht eingebunden.'), undefined, config.npmProxyDir);
    return [];
  }
  sources.ok('services.proxy');
  const out: typeof proxyHosts = [];
  for (const f of files) {
    const t = await readText(path.join(config.npmProxyDir, f));
    if (!t) continue;
    const domains = (/server_name\s+([^;]+);/.exec(t)?.[1] ?? '').trim().split(/\s+/);
    const host = /set \$server\s+"?([^";]+)"?;/.exec(t)?.[1] ?? '';
    const port = Number(/set \$port\s+(\d+);/.exec(t)?.[1] ?? 0);
    const scheme = /set \$forward_scheme\s+(\w+);/.exec(t)?.[1] ?? 'http';
    if (!host || !port) continue;
    const ctr = getContainers().find((c) => c.ports.some((p) => p.pub === port) && (host === serverIp || host === config.serverIp));
    out.push({ file: f, domains, scheme, host, port, container: ctr?.name ?? null, ok: null, error: null });
  }
  return out;
}

/** Port of the Unraid WebGUI (from Unraid's var.ini; HTTPS port only if HTTP is disabled). */
export function webguiPort(): number {
  const port = varIni.USE_SSL === 'only' ? Number(varIni.PORTSSL || 443) : Number(varIni.PORT || 80);
  return Number.isFinite(port) && port > 0 ? port : 80;
}

function discover(): { id: string; name: string; group: string; kind: 'tcp' | 'http'; host: string; port: number; altPorts?: number[]; url?: string; container?: string | null; domains?: string[] }[] {
  const s = settings().serviceChecks;
  const ip = serverIp ?? config.serverIp ?? '127.0.0.1';
  const list: ReturnType<typeof discover> = [];
  const seen = new Set<string>();
  if (s.autoDiscover) {
    for (const c of getContainers()) {
      if (c.self) continue;
      const tcpPorts = c.ports.filter((p) => p.type === 'tcp' && p.pub).map((p) => p.pub!);
      let host = ip;
      let ports = tcpPorts;
      if (!ports.length && c.networks.some((n) => n.ip && n.name === 'br0')) {
        // macvlan/ipvlan container: own IP, web port from the WebUI label or 80/443
        host = c.networks.find((n) => n.name === 'br0')!.ip!;
        let wp = 80;
        try {
          if (c.webui) wp = Number(new URL(c.webui).port || (c.webui.startsWith('https') ? 443 : 80));
        } catch {
          /* default 80 */
        }
        ports = [...new Set([wp, 80, 443])]; // the WebUI label can be outdated (e.g. AdGuard Home uses 3000 only during setup)
      }
      // Host-network containers publish no ports; Plex Media Server listens on 32400
      if (c.networkMode === 'host' && !ports.length && /plex/i.test(c.image)) ports = [32400];
      // Prefer the WebUI port, otherwise the first one; reachable if any published TCP port answers
      const webPort = c.webui ? Number(/:(\d+)(?:\/|$)/.exec(c.webui)?.[1] ?? NaN) : NaN;
      const ordered = Number.isFinite(webPort) && ports.includes(webPort) ? [webPort, ...ports.filter((p) => p !== webPort)] : ports;
      const port = ordered[0];
      if (!port) continue;
      const id = `ctr:${c.name}`;
      seen.add(`${host}:${port}`);
      list.push({ id, name: c.name, group: L('Containers', 'Container'), kind: 'tcp', host, port, altPorts: ordered.slice(1, 4), container: c.name });
    }
    list.push({ id: 'unraid:webgui', name: 'Unraid WebGUI', group: 'Unraid', kind: 'tcp', host: ip, port: webguiPort() });
    list.push({ id: 'unraid:ssh', name: 'SSH', group: 'Unraid', kind: 'tcp', host: ip, port: 22 });
    list.push({ id: 'unraid:smb', name: 'SMB', group: 'Unraid', kind: 'tcp', host: ip, port: 445 });
    for (const p of proxyHosts) {
      const k = `${p.host}:${p.port}`;
      list.push({ id: `proxy:${p.file}`, name: p.domains[0], group: L('Proxy targets', 'Proxy-Ziele'), kind: 'tcp', host: p.host, port: p.port, container: p.container, domains: p.domains });
      seen.add(k);
    }
  }
  for (const e of s.extra) {
    try {
      const u = new URL(e.url);
      list.push({ id: `x:${e.id}`, name: e.name, group: L('Custom', 'Eigene'), kind: 'http', host: u.hostname, port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)), url: e.url });
    } catch { /* invalid URL */ }
  }
  return list;
}

async function runChecks() {
  proxyHosts = await readProxyHosts();
  const list = discover();
  const t = Date.now();
  const results = await Promise.all(
    list.map(async (s) => {
      if (s.kind === 'http' && s.url) return { s, r: await httpCheck(s.url) };
      let r = await tcpCheck(s.host, s.port);
      for (const p of s.altPorts ?? []) {
        if (r.ok) break;
        const r2 = await tcpCheck(s.host, p);
        if (r2.ok) r = r2;
      }
      return { s, r };
    }),
  );
  const ins = stmt('INSERT OR REPLACE INTO service_checks(ts,service,ok,ms) VALUES(?,?,?,?)');
  tx(() => {
    for (const { s, r } of results) {
      const prev = states.get(s.id);
      const failStreak = r.ok ? 0 : (prev?.failStreak ?? 0) + 1;
      // Has the service been up before (within the last 7 days)? Permanently dead targets do not raise alerts.
      let lastOk: number | null = r.ok ? t : prev?.lastOk ?? null;
      if (!prev && !r.ok) lastOk = (stmt('SELECT MAX(ts) t FROM service_checks WHERE service=? AND ok=1 AND ts>?').get(s.id, t - 7 * 86400e3) as { t: number | null }).t;
      states.set(s.id, {
        id: s.id, name: s.name, group: s.group, target: s.url ?? `${s.host}:${s.port}`, kind: s.kind, ok: r.ok, ms: r.ms, error: r.error, failStreak,
        lastChange: prev && prev.ok === r.ok ? prev.lastChange : t, container: s.container ?? null, domains: s.domains,
        everOk: lastOk !== null, lastOk,
      });
      ins.run(t, s.id, r.ok ? 1 : 0, r.ms);
    }
  });
  for (const id of states.keys()) if (!list.some((s) => s.id === id)) states.delete(id);
  for (const p of proxyHosts) {
    const st = states.get(`proxy:${p.file}`);
    p.ok = st?.ok ?? null;
    p.error = st?.error ?? null;
  }
  sources.ok('services.checks');
  hub.publish('services', { services: [...states.values()], proxyHosts });
}

export function getServiceStates() {
  return [...states.values()];
}

/** Availability bars: 90 segments across the range. */
export function uptimeBars(range: '24h' | '7d' | '30d', segments = 90) {
  const span = range === '24h' ? 86400e3 : range === '7d' ? 7 * 86400e3 : 30 * 86400e3;
  const from = Date.now() - span;
  const seg = span / segments;
  const rows = getDb().prepare('SELECT service, CAST((ts-?)/? AS INTEGER) s, COUNT(*) n, SUM(ok) ok, AVG(ms) ms FROM service_checks WHERE ts>=? GROUP BY service, s').all(from, seg, from) as any[];
  const out: Record<string, { s: number; n: number; ok: number; ms: number | null }[]> = {};
  for (const r of rows) (out[r.service] ??= []).push({ s: r.s, n: r.n, ok: r.ok, ms: r.ms !== null ? round(r.ms, 1) : null });
  const avail: Record<string, number | null> = {};
  for (const [k, v] of Object.entries(out)) {
    const n = v.reduce((a, b) => a + b.n, 0);
    avail[k] = n ? round((v.reduce((a, b) => a + b.ok, 0) / n) * 100, 2) : null;
  }
  return { from, segMs: seg, segments, bars: out, availability: avail };
}

// ---------- DNS (AdGuard Home) ----------
/** Instances: from settings, otherwise as configured on the agent (CC_DNS_INSTANCES). */
let dnsInstancesCached: { id: string; label: string }[] = [];
async function dnsInstances(): Promise<{ id: string; label: string }[]> {
  const configured = settings().dnsInstances;
  if (configured.length) return (dnsInstancesCached = configured);
  try {
    const r = await agentGet<{ instances: string[] }>('/dns/instances', 3000);
    dnsInstancesCached = r.instances.map((id) => ({ id, label: id }));
  } catch {
    /* keep previous */
  }
  return dnsInstancesCached;
}
interface DnsEntry { s: number; t: number; h: string; q: string; c: string; b: 0 | 1; r?: string; e: number | null; k: 0 | 1 }
const dnsCursor = new Map<string, number>();
const dnsRecent = new Map<string, DnsEntry[]>();
const dnsMinute = new Map<string, Map<number, { total: number; blocked: number; ms: number; msN: number }>>();
const dnsTopDay = new Map<string, Map<string, number>>(); // inst|day|kind|name → n
let dnsStartedAt: Record<string, number | null> = {};
const lastStoredMinute = new Map<string, number>();

async function pollDns() {
  let anyOk = false;
  for (const inst of await dnsInstances()) {
    try {
      const r = await agentGet<{ ok: boolean; error?: string; seq: number; oldest: number | null; entries: DnsEntry[] }>(`/dns?inst=${encodeURIComponent(inst.id)}&after=${dnsCursor.get(inst.id) ?? 0}`, 10000);
      if (!r.ok) {
        sources.error(`dns.${inst.id}`, L('{name} query log not readable', '{name}-Querylog nicht lesbar', { name: inst.label }), r.error);
        continue;
      }
      anyOk = true;
      sources.ok(`dns.${inst.id}`);
      if (r.seq < (dnsCursor.get(inst.id) ?? 0)) dnsCursor.set(inst.id, 0); // agent restarted
      if (!lastStoredMinute.has(inst.id)) {
        const m = stmt('SELECT MAX(ts) t FROM dns_1m WHERE inst=?').get(inst.id) as { t: number | null };
        lastStoredMinute.set(inst.id, m.t ?? 0);
      }
      dnsStartedAt[inst.id] = r.oldest;
      const rec = dnsRecent.get(inst.id) ?? [];
      const mins = dnsMinute.get(inst.id) ?? new Map();
      dnsMinute.set(inst.id, mins);
      for (const e of r.entries) {
        rec.push(e);
        const m = Math.floor(e.t / 60000) * 60000;
        if (m <= (lastStoredMinute.get(inst.id) ?? 0)) continue;
        const b = mins.get(m) ?? { total: 0, blocked: 0, ms: 0, msN: 0 };
        b.total++;
        if (e.b) b.blocked++;
        if (e.e !== null) { b.ms += e.e; b.msN++; }
        mins.set(m, b);
        const day = Math.floor(e.t / 86400e3);
        const bump = (kind: string, name: string) => {
          const k = `${inst.id}|${day}|${kind}|${name}`;
          const mp = dnsTopDay.get(inst.id) ?? new Map();
          dnsTopDay.set(inst.id, mp);
          mp.set(k, (mp.get(k) ?? 0) + 1);
        };
        bump('domain', e.h);
        bump('client', e.c);
        if (e.b) bump('blocked', e.h);
      }
      if (r.entries.length) dnsCursor.set(inst.id, r.entries[r.entries.length - 1].s);
      if (rec.length > 300) rec.splice(0, rec.length - 300);
      dnsRecent.set(inst.id, rec);
    } catch (e) {
      sources.error(`dns.${inst.id}`, L('cc-agent not reachable', 'cc-agent nicht erreichbar'), errMsg(e));
    }
  }
  flushDns();
  if (anyOk || hub.hasSubscribers('dns')) hub.publish('dns', dnsSummary());
}

function flushDns() {
  const curMin = Math.floor(Date.now() / 60000) * 60000;
  tx(() => {
    for (const [inst, mins] of dnsMinute) {
      for (const [m, b] of mins) {
        if (m >= curMin) continue;
        stmt('INSERT OR REPLACE INTO dns_1m(ts,inst,total,blocked,avg_ms) VALUES(?,?,?,?,?)').run(m, inst, b.total, b.blocked, b.msN ? b.ms / b.msN : null);
        mins.delete(m);
        lastStoredMinute.set(inst, Math.max(lastStoredMinute.get(inst) ?? 0, m));
      }
    }
    for (const [, mp] of dnsTopDay) {
      for (const [k, n] of mp) {
        const [inst, day, kind, ...rest] = k.split('|');
        stmt('INSERT INTO dns_top(day,inst,kind,name,n) VALUES(?,?,?,?,?) ON CONFLICT(inst,day,kind,name) DO UPDATE SET n=n+excluded.n').run(Number(day), inst, kind, rest.join('|').slice(0, 253), n);
      }
      mp.clear();
    }
  });
}

export function dnsSummary(range: '24h' | '7d' | '30d' = '24h') {
  const span = range === '24h' ? 86400e3 : range === '7d' ? 7 * 86400e3 : 30 * 86400e3;
  const from = Date.now() - span;
  const fromDay = Math.floor(from / 86400e3);
  const db = getDb();
  const out: any = { range, instances: [] };
  for (const inst of dnsInstancesCached) {
    const tot = db.prepare('SELECT SUM(total) total, SUM(blocked) blocked, AVG(avg_ms) ms FROM dns_1m WHERE inst=? AND ts>=?').get(inst.id, from) as any;
    const bucket = range === '24h' ? 900000 : range === '7d' ? 3 * 3600e3 : 12 * 3600e3;
    const series = db.prepare('SELECT CAST(ts/? AS INTEGER)*? b, SUM(total) total, SUM(blocked) blocked FROM dns_1m WHERE inst=? AND ts>=? GROUP BY b ORDER BY b').all(bucket, bucket, inst.id, from);
    const top = (kind: string) => db.prepare('SELECT name, SUM(n) n FROM dns_top WHERE inst=? AND kind=? AND day>=? GROUP BY name ORDER BY n DESC LIMIT 12').all(inst.id, kind, fromDay);
    const since = (db.prepare('SELECT MIN(ts) t FROM dns_1m WHERE inst=?').get(inst.id) as any).t;
    out.instances.push({
      id: inst.id, label: inst.label, q: sources.q(`dns.${inst.id}`),
      total: tot?.total ?? 0, blocked: tot?.blocked ?? 0, blockedPct: tot?.total ? round((tot.blocked / tot.total) * 100, 1) : null, avgMs: round(tot?.ms, 2),
      series: { bucket, rows: series }, topDomains: top('domain'), topBlocked: top('blocked'), topClients: top('client'),
      recent: (dnsRecent.get(inst.id) ?? []).slice(-60).reverse(),
      since, logSince: dnsStartedAt[inst.id] ?? null,
      note: L('AdGuard Home writes its query log in blocks; new queries appear with a delay.', 'AdGuard schreibt das Querylog blockweise; neue Anfragen erscheinen mit Verzögerung.'),
    });
  }
  return out;
}

// ---------- Backup & schedules ----------
export function backupStatus() {
  const n = unraidNotifications.filter((x) => /backup/i.test(`${x.event} ${x.subject}`));
  const logs = getDb().prepare("SELECT ts, severity, message, app FROM logs WHERE (app LIKE '%backup%' OR message LIKE '%appdata.backup%' OR message LIKE '%Appdata Backup%') ORDER BY ts DESC LIMIT 20").all();
  return {
    lastNotification: n[0] ?? null,
    notifications: n.slice(0, 10),
    logs,
    target: sources.q('backup.target'),
    /** The backup plugin's schedule is not readable here; see the Schedules view (cron) instead. */
    schedule: null,
  };
}

let cronCache: { t: number; data: any } | null = null;
export async function schedules() {
  if (cronCache && Date.now() - cronCache.t < 600000) return cronCache.data;
  try {
    const r = await agentGet<{ ok: boolean; entries: { file: string; schedule: string; command: string }[]; error?: string }>('/cron', 4000);
    cronCache = { t: Date.now(), data: { ok: r.ok, entries: r.entries ?? [], error: r.error } };
  } catch (e) {
    cronCache = { t: Date.now(), data: { ok: false, entries: [], error: L('cc-agent not reachable', 'cc-agent nicht erreichbar') } };
  }
  return cronCache.data;
}

export function pruneServices(days: number) {
  getDb().prepare('DELETE FROM service_checks WHERE ts<?').run(Date.now() - days * 86400e3);
  getDb().prepare('DELETE FROM dns_1m WHERE ts<?').run(Date.now() - settings().retention.dnsDays * 86400e3);
  getDb().prepare('DELETE FROM dns_top WHERE day<?').run(Math.floor((Date.now() - settings().retention.dnsDays * 86400e3) / 86400e3));
}

export async function startServices() {
  sources.define('services.checks', () => L('Service checks (TCP/HTTP)', 'Dienst-Prüfungen (TCP/HTTP)'), 'Services', settings().intervals.services);
  sources.define('services.proxy', () => L('Reverse proxy hosts (NPM configuration)', 'Reverse-Proxy-Hosts (NPM-Konfiguration)'), 'Services');
  for (const inst of await dnsInstances()) sources.define(`dns.${inst.id}`, () => L('DNS query log {name} (via cc-agent)', 'DNS-Querylog {name} (via cc-agent)', { name: inst.label }), 'Services', 5000);
  every('services', () => settings().intervals.services, runChecks);
  every('dns', () => 5000, pollDns);
}
