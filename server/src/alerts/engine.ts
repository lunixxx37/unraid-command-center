// Alert engine: rules with warning/critical thresholds, duration condition and hysteresis; event rules; history.
import { stmt, getDb, getMeta, setMeta } from '../db/db.js';
import { hub } from '../core/hub.js';
import { every } from '../core/scheduler.js';
import { notifyAll } from './notify.js';
import { lastCpu, lastMem } from '../collectors/system.js';
import { getStorage } from '../collectors/storage.js';
import { getContainers, onDockerEvent } from '../collectors/docker.js';
import { getIfaces, getPing, mainInterface } from '../collectors/network.js';
import { getServiceStates } from '../services/services.js';
import { onSecurityEvent } from '../security/engine.js';
import { L, locale } from '../i18n.js';

export type Level = 'info' | 'warn' | 'crit';

export interface MetricRule { id: string; name: string; kind: 'metric'; metric: string; op: '>' | '<'; warn: number | null; crit: number | null; forSec: number; hyst: number; enabled: boolean; notify: boolean }
export interface EventRule { id: string; name: string; kind: 'event'; event: string; level: Level; enabled: boolean; notify: boolean; threshold?: number; windowMin?: number }
export type Rule = MetricRule | EventRule;

type MetricDef = { label: string; unit: string; subjects: () => { subject: string; value: number | null }[] };
const metric = (en: string, de: string, unit: string, subjects: MetricDef['subjects']): MetricDef => ({
  get label() {
    return L(en, de, { iface: mainInterface() });
  },
  unit,
  subjects,
});

/** Metric definitions. Labels are getters, so they follow the language setting. */
export const METRICS: Record<string, MetricDef> = {
  'cpu.total': metric('CPU utilisation', 'CPU-Auslastung', '%', () => [{ subject: 'CPU', value: lastCpu?.total ?? null }]),
  'mem.usedPct': metric('Memory usage', 'RAM-Belegung', '%', () => [{ subject: 'RAM', value: lastMem?.usedPct ?? null }]),
  'cpu.temp': metric('CPU temperature', 'CPU-Temperatur', '°C', () => [{ subject: L('CPU package', 'CPU-Package'), value: lastCpu?.temp?.package ?? null }]),
  'disk.temp.hdd': metric('HDD temperature', 'HDD-Temperatur', '°C', () => (getStorage()?.disks ?? []).filter((d: any) => d.kind === 'hdd').map((d: any) => ({ subject: d.name, value: d.temp }))),
  'disk.temp.nvme': metric('NVMe temperature', 'NVMe-Temperatur', '°C', () => (getStorage()?.disks ?? []).filter((d: any) => d.kind === 'nvme').map((d: any) => ({ subject: d.name, value: d.temp }))),
  'disk.temp.ssd': metric('SSD temperature', 'SSD-Temperatur', '°C', () => (getStorage()?.disks ?? []).filter((d: any) => d.kind === 'ssd').map((d: any) => ({ subject: d.name, value: d.temp }))),
  'disk.used': metric('Disk space used', 'Speicherplatz belegt', '%', () =>
    (getStorage()?.disks ?? []).filter((d: any) => d.fsSize && d.fsUsed !== null && d.kind !== 'flash').map((d: any) => ({ subject: d.name, value: (d.fsUsed / d.fsSize) * 100 })),
  ),
  'ctr.memPct': metric('Container memory (of limit)', 'Container-RAM (vom Limit)', '%', () => getContainers().filter((c) => c.memPct !== null).map((c) => ({ subject: c.name, value: c.memPct }))),
  'net.rx': metric('Download {iface}', 'Download {iface}', 'Mbit/s', () => {
    const main = mainInterface();
    return getIfaces().filter((i) => i.name === main).map((i) => ({ subject: main, value: i.rx !== null ? (i.rx * 8) / 1e6 : null }));
  }),
  'net.tx': metric('Upload {iface}', 'Upload {iface}', 'Mbit/s', () => {
    const main = mainInterface();
    return getIfaces().filter((i) => i.name === main).map((i) => ({ subject: main, value: i.tx !== null ? (i.tx * 8) / 1e6 : null }));
  }),
  'ping.loss': metric('Packet loss', 'Paketverlust', '%', () => Object.values(getPing()).map((p) => ({ subject: p.label, value: p.loss }))),
  'ping.rtt': metric('Latency', 'Latenz', 'ms', () => Object.values(getPing()).map((p) => ({ subject: p.label, value: p.rtt }))),
};

const EVENT_TEXTS: Record<string, [en: string, de: string]> = {
  'container.crash': ['Container crashed (exit code ≠ 0)', 'Container abgestürzt (Exit-Code ≠ 0)'],
  'container.oom': ['Container hit its memory limit (OOM)', 'Container hat Speicherlimit erreicht (OOM)'],
  'container.unhealthy': ['Container unhealthy (health check)', 'Container ungesund (Healthcheck)'],
  'service.down': ['Service unreachable', 'Dienst nicht erreichbar'],
  'login.failed': ['Repeated failed logins', 'Wiederholte fehlgeschlagene Logins'],
  'login.public': ['Login from a public address', 'Login von öffentlicher Adresse'],
  'smart.issue': ['SMART warning', 'SMART-Auffälligkeit'],
  'array.disk': ['Disk not in OK state', 'Platte nicht im Status OK'],
  'parity.errors': ['Parity check with errors', 'Parity-Check mit Fehlern'],
  'outage': ['Server or Command Center was unreachable', 'Server bzw. Command Center war nicht erreichbar'],
};

/** Event types with their description in the current language. */
export function events(): Record<string, string> {
  return Object.fromEntries(Object.entries(EVENT_TEXTS).map(([k, [en, de]]) => [k, L(en, de)]));
}

/** Default rule names in both languages (a stored name equal to either variant follows the language). */
const RULE_NAMES: Record<string, [en: string, de: string]> = {
  cpu: ['CPU constantly high', 'CPU dauerhaft hoch'],
  ram: ['Memory running low (no swap!)', 'RAM knapp (kein Swap!)'],
  cputemp: ['CPU too hot', 'CPU zu heiß'],
  hddtemp: ['Hard drive too hot', 'Festplatte zu heiß'],
  nvmetemp: ['NVMe too hot', 'NVMe zu heiß'],
  ssdtemp: ['SSD too hot', 'SSD zu heiß'],
  diskfull: ['Disk space critical', 'Speicherplatz kritisch'],
  ctrmem: ['Container near memory limit', 'Container nahe RAM-Limit'],
  netrx: ['Unusual download', 'Ungewöhnlicher Download'],
  nettx: ['Unusual upload', 'Ungewöhnlicher Upload'],
  loss: ['Packet loss', 'Paketverlust'],
  crash: ['Container crashed', 'Container abgestürzt'],
  oom: ['Container OOM', 'Container-OOM'],
  unhealthy: ['Container unhealthy', 'Container ungesund'],
  svcdown: ['Service unreachable', 'Dienst nicht erreichbar'],
  loginfail: ['Repeated failed logins', 'Wiederholte Fehl-Logins'],
  loginpub: ['Login from outside', 'Login von außen'],
  smart: ['SMART warning', 'SMART-Auffälligkeit'],
  disk: ['Disk status', 'Plattenstatus'],
  parity: ['Parity errors', 'Parity-Fehler'],
  outage: ['Outage detected', 'Ausfall erkannt'],
};
const rn = (id: string) => L(...RULE_NAMES[id]);

/** Built-in rules; names are evaluated on each call so they follow the language setting. */
export function defaultRules(): Rule[] {
  return [
    { id: 'cpu', name: rn('cpu'), kind: 'metric', metric: 'cpu.total', op: '>', warn: 80, crit: 90, forSec: 120, hyst: 5, enabled: true, notify: true },
    { id: 'ram', name: rn('ram'), kind: 'metric', metric: 'mem.usedPct', op: '>', warn: 85, crit: 92, forSec: 30, hyst: 2, enabled: true, notify: true },
    { id: 'cputemp', name: rn('cputemp'), kind: 'metric', metric: 'cpu.temp', op: '>', warn: 85, crit: 95, forSec: 30, hyst: 3, enabled: true, notify: true },
    { id: 'hddtemp', name: rn('hddtemp'), kind: 'metric', metric: 'disk.temp.hdd', op: '>', warn: 45, crit: 55, forSec: 120, hyst: 2, enabled: true, notify: true },
    { id: 'nvmetemp', name: rn('nvmetemp'), kind: 'metric', metric: 'disk.temp.nvme', op: '>', warn: 60, crit: 70, forSec: 120, hyst: 3, enabled: true, notify: true },
    { id: 'ssdtemp', name: rn('ssdtemp'), kind: 'metric', metric: 'disk.temp.ssd', op: '>', warn: 50, crit: 60, forSec: 120, hyst: 3, enabled: true, notify: true },
    { id: 'diskfull', name: rn('diskfull'), kind: 'metric', metric: 'disk.used', op: '>', warn: 90, crit: 95, forSec: 300, hyst: 1, enabled: true, notify: true },
    { id: 'ctrmem', name: rn('ctrmem'), kind: 'metric', metric: 'ctr.memPct', op: '>', warn: 90, crit: 97, forSec: 120, hyst: 3, enabled: true, notify: true },
    { id: 'netrx', name: rn('netrx'), kind: 'metric', metric: 'net.rx', op: '>', warn: 1500, crit: null, forSec: 600, hyst: 100, enabled: true, notify: false },
    { id: 'nettx', name: rn('nettx'), kind: 'metric', metric: 'net.tx', op: '>', warn: 500, crit: null, forSec: 600, hyst: 50, enabled: true, notify: true },
    { id: 'loss', name: rn('loss'), kind: 'metric', metric: 'ping.loss', op: '>', warn: 20, crit: 60, forSec: 60, hyst: 10, enabled: true, notify: true },
    { id: 'crash', name: rn('crash'), kind: 'event', event: 'container.crash', level: 'crit', enabled: true, notify: true },
    { id: 'oom', name: rn('oom'), kind: 'event', event: 'container.oom', level: 'crit', enabled: true, notify: true },
    { id: 'unhealthy', name: rn('unhealthy'), kind: 'event', event: 'container.unhealthy', level: 'warn', enabled: true, notify: true },
    { id: 'svcdown', name: rn('svcdown'), kind: 'event', event: 'service.down', level: 'warn', enabled: true, notify: true, threshold: 3 },
    { id: 'loginfail', name: rn('loginfail'), kind: 'event', event: 'login.failed', level: 'warn', enabled: true, notify: true, threshold: 5, windowMin: 10 },
    { id: 'loginpub', name: rn('loginpub'), kind: 'event', event: 'login.public', level: 'crit', enabled: true, notify: true },
    { id: 'smart', name: rn('smart'), kind: 'event', event: 'smart.issue', level: 'warn', enabled: true, notify: true },
    { id: 'disk', name: rn('disk'), kind: 'event', event: 'array.disk', level: 'crit', enabled: true, notify: true },
    { id: 'parity', name: rn('parity'), kind: 'event', event: 'parity.errors', level: 'warn', enabled: true, notify: true },
    { id: 'outage', name: rn('outage'), kind: 'event', event: 'outage', level: 'warn', enabled: true, notify: true },
  ];
}

export function getRules(): Rule[] {
  const rows = stmt('SELECT id, def, enabled FROM alert_rules').all() as { id: string; def: string; enabled: number }[];
  const stored = new Map(rows.map((r) => [r.id, { ...JSON.parse(r.def), enabled: !!r.enabled }]));
  const defaults = defaultRules();
  const out: Rule[] = defaults.map((d) => {
    if (!stored.has(d.id)) return d;
    const s = stored.get(d.id);
    // A stored name that is just the built-in name (in either language) follows the current language.
    const name = RULE_NAMES[d.id]?.includes(s.name) ? d.name : s.name ?? d.name;
    return { ...d, ...s, name, id: d.id, kind: d.kind };
  });
  for (const [id, r] of stored) if (!defaults.some((d) => d.id === id)) out.push(r);
  return out;
}

export function saveRules(rules: any[]) {
  const num = (v: any) => (v === null || v === '' || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  for (const r of rules.slice(0, 100)) {
    if (typeof r?.id !== 'string' || !/^[\w-]{1,40}$/.test(r.id)) continue;
    let def: Rule;
    if (r.kind === 'metric') {
      if (!METRICS[r.metric]) continue;
      def = { id: r.id, name: String(r.name ?? r.id).slice(0, 80), kind: 'metric', metric: r.metric, op: r.op === '<' ? '<' : '>', warn: num(r.warn), crit: num(r.crit), forSec: Math.min(86400, Math.max(0, Number(r.forSec) || 0)), hyst: Math.max(0, Number(r.hyst) || 0), enabled: r.enabled !== false, notify: r.notify !== false };
    } else if (r.kind === 'event') {
      if (!EVENT_TEXTS[r.event]) continue;
      def = { id: r.id, name: String(r.name ?? r.id).slice(0, 80), kind: 'event', event: r.event, level: ['info', 'warn', 'crit'].includes(r.level) ? r.level : 'warn', enabled: r.enabled !== false, notify: r.notify !== false, threshold: num(r.threshold) ?? undefined, windowMin: num(r.windowMin) ?? undefined };
    } else continue;
    stmt('INSERT INTO alert_rules(id,def,enabled) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET def=excluded.def, enabled=excluded.enabled').run(def.id, JSON.stringify(def), def.enabled ? 1 : 0);
  }
}

// ---------- State ----------
interface OpenState { alertId: number; level: Level; value: number | null }
const open = new Map<string, OpenState>(); // key rule|subject
const pendingSince = new Map<string, { since: number; level: Level }>();
const clearSince = new Map<string, number>();

function loadOpen() {
  const rows = stmt('SELECT id, rule_id, subject, level, value FROM alerts WHERE ended IS NULL').all() as any[];
  for (const r of rows) open.set(`${r.rule_id}|${r.subject ?? ''}`, { alertId: r.id, level: r.level, value: r.value });
}

function publishAlerts() {
  hub.publish('alerts', activeAlerts());
}

export function activeAlerts() {
  return stmt('SELECT * FROM alerts WHERE archived IS NULL AND (ended IS NULL OR acked IS NULL) ORDER BY ended IS NOT NULL, CASE level WHEN \'crit\' THEN 0 WHEN \'warn\' THEN 1 ELSE 2 END, started DESC LIMIT 200').all();
}

async function raise(rule: Rule, subject: string, level: Level, title: string, detail: string, value: number | null) {
  const key = `${rule.id}|${subject}`;
  const cur = open.get(key);
  const t = Date.now();
  if (cur) {
    if (cur.level === level) return;
    stmt('UPDATE alerts SET level=?, title=?, detail=?, value=? WHERE id=?').run(level, title, detail, value, cur.alertId);
    open.set(key, { ...cur, level, value });
    if (level === 'crit' && rule.notify) void notify(cur.alertId, { title, message: detail, level });
    publishAlerts();
    return;
  }
  const r = stmt('INSERT INTO alerts(rule_id,subject,level,title,detail,value,started) VALUES(?,?,?,?,?,?,?)').run(rule.id, subject, level, title, detail, value, t);
  const id = Number(r.lastInsertRowid);
  open.set(key, { alertId: id, level, value });
  hub.publish('alerts.new', { id, ruleId: rule.id, subject, level, title, detail, started: t });
  hub.publish('events', { ts: t, kind: 'alert', level, title, detail, alertId: id });
  // Flap protection: push the same rule + subject at most every 30 min
  const recent = stmt("SELECT COUNT(*) n FROM alerts WHERE rule_id=? AND IFNULL(subject,'')=? AND id<>? AND started>? AND notified IS NOT NULL").get(rule.id, subject, id, t - 30 * 60000) as { n: number };
  if (rule.notify && !recent.n) void notify(id, { title, message: detail, level });
  publishAlerts();
}

async function resolve(rule: Rule, subject: string, note?: string) {
  const key = `${rule.id}|${subject}`;
  const cur = open.get(key);
  if (!cur) return;
  const t = Date.now();
  stmt('UPDATE alerts SET ended=? WHERE id=?').run(t, cur.alertId);
  open.delete(key);
  const a = stmt('SELECT title FROM alerts WHERE id=?').get(cur.alertId) as { title: string };
  const title = L('Resolved: {title}', 'Behoben: {title}', { title: a?.title ?? rule.name });
  hub.publish('events', { ts: t, kind: 'alert-resolved', level: 'info', title, detail: note ?? '', alertId: cur.alertId });
  if (rule.notify) void notify(cur.alertId, { title, message: note ?? L('The value is back in the normal range.', 'Der Wert ist wieder im Normalbereich.'), level: cur.level, resolved: true });
  publishAlerts();
}

async function notify(alertId: number, n: { title: string; message: string; level: Level; resolved?: boolean }) {
  const res = await notifyAll(n);
  const prev = (stmt('SELECT notified FROM alerts WHERE id=?').get(alertId) as { notified: string | null })?.notified;
  const merged = { ...(prev ? JSON.parse(prev) : {}), [n.resolved ? 'resolved' : 'opened']: { ts: Date.now(), result: res } };
  stmt('UPDATE alerts SET notified=? WHERE id=?').run(JSON.stringify(merged), alertId);
}

const fmt = (v: number, unit: string) => `${v.toLocaleString(locale(), { maximumFractionDigits: 1 })} ${unit}`;

function evalMetrics(rules: Rule[]) {
  const t = Date.now();
  for (const rule of rules) {
    if (rule.kind !== 'metric' || !rule.enabled) continue;
    const m = METRICS[rule.metric];
    if (!m) continue;
    for (const { subject, value } of m.subjects()) {
      const key = `${rule.id}|${subject}`;
      if (value === null || !Number.isFinite(value)) continue;
      const over = (thr: number | null) => thr !== null && (rule.op === '>' ? value > thr : value < thr);
      const level: Level | null = over(rule.crit) ? 'crit' : over(rule.warn) ? 'warn' : null;
      const cur = open.get(key);
      if (level) {
        clearSince.delete(key);
        const p = pendingSince.get(key);
        if (!p) pendingSince.set(key, { since: t, level });
        const since = pendingSince.get(key)!.since;
        if (t - since >= rule.forSec * 1000) {
          const thr = level === 'crit' ? rule.crit! : rule.warn!;
          void raise(rule, subject, level, `${rule.name}: ${subject}`, L('{label} {value} {op} {thr} for {sec} s', '{label} {value} {op} {thr} seit {sec} s', { label: m.label, value: fmt(value, m.unit), op: rule.op, thr: fmt(thr, m.unit), sec: Math.round((t - since) / 1000) }), value);
        }
      } else {
        pendingSince.delete(key);
        if (cur) {
          const thr = cur.level === 'crit' ? rule.crit ?? rule.warn : rule.warn ?? rule.crit;
          const clear = thr === null ? true : rule.op === '>' ? value < thr - rule.hyst : value > thr + rule.hyst;
          if (clear) {
            const cs = clearSince.get(key) ?? t;
            clearSince.set(key, cs);
            if (t - cs >= 30000) {
              clearSince.delete(key);
              void resolve(rule, subject, L('{label} now {value}', '{label} jetzt {value}', { label: m.label, value: fmt(value, m.unit) }));
            }
          } else clearSince.delete(key);
        }
      }
    }
  }
}

function evalStates(rules: Rule[]) {
  const st = getStorage();
  const byEvent = (e: string) => rules.find((r) => r.kind === 'event' && r.event === e && r.enabled) as EventRule | undefined;
  const smart = byEvent('smart.issue');
  const disk = byEvent('array.disk');
  const parity = byEvent('parity.errors');
  const svc = byEvent('service.down');
  const unhealthy = byEvent('container.unhealthy');
  if (st) {
    for (const d of st.disks) {
      if (smart) {
        if (d.smart && d.smart.health !== 'ok' && d.smart.health !== 'unknown') void raise(smart, d.name, d.smart.health === 'crit' ? 'crit' : 'warn', `SMART: ${d.name}`, d.smart.issues.join(', '), null);
        else if (d.smart?.health === 'ok') void resolve(smart, d.name);
      }
      if (disk) {
        if (d.status && d.status !== 'DISK_OK') void raise(disk, d.name, disk.level, L('Disk {name}: {status}', 'Platte {name}: {status}', { name: d.name, status: d.status }), `${d.model} (${d.device})`, null);
        else void resolve(disk, d.name);
      }
    }
    if (parity) {
      if (st.parity.errors > 0) void raise(parity, 'parity', parity.level, L('Parity check reports errors', 'Parity-Check meldet Fehler'), L('{n} errors in the last run', '{n} Fehler beim letzten Lauf', { n: st.parity.errors }), st.parity.errors);
      else void resolve(parity, 'parity');
    }
  }
  if (svc) {
    for (const s of getServiceStates()) {
      if (s.failStreak >= (svc.threshold ?? 3) && s.everOk) void raise(svc, s.id, svc.level, L('Service unreachable: {name}', 'Dienst nicht erreichbar: {name}', { name: s.name }), `${s.target} · ${s.error ?? L('no response', 'keine Antwort')}`, null);
      else if (s.failStreak === 0 || !s.everOk) void resolve(svc, s.id);
    }
  }
  if (unhealthy) {
    for (const c of getContainers()) {
      if (c.state === 'running' && c.health === 'unhealthy') void raise(unhealthy, c.name, unhealthy.level, L('Container unhealthy: {name}', 'Container ungesund: {name}', { name: c.name }), L('The health check is failing.', 'Der Healthcheck schlägt fehl.'), null);
      else void resolve(unhealthy, c.name);
    }
  }
  const crash = byEvent('container.crash');
  if (crash) for (const c of getContainers()) if (c.state === 'running' && open.has(`${crash.id}|${c.name}`)) void resolve(crash, c.name, L('Container is running again', 'Container läuft wieder'));
}

export function ackAlert(id: number) {
  stmt('UPDATE alerts SET acked=? WHERE id=? AND acked IS NULL').run(Date.now(), id);
  publishAlerts();
}
export function archiveAlert(id: number) {
  const a = stmt('SELECT rule_id, subject, ended FROM alerts WHERE id=?').get(id) as any;
  if (!a) return false;
  if (a.ended === null) {
    stmt('UPDATE alerts SET ended=?, acked=COALESCE(acked, ?) WHERE id=?').run(Date.now(), Date.now(), id);
    open.delete(`${a.rule_id}|${a.subject ?? ''}`);
  }
  stmt('UPDATE alerts SET archived=? WHERE id=?').run(Date.now(), id);
  publishAlerts();
  return true;
}

export function alertHistory(limit = 500, before?: number) {
  return before
    ? stmt('SELECT * FROM alerts WHERE id<? ORDER BY id DESC LIMIT ?').all(before, limit)
    : stmt('SELECT * FROM alerts ORDER BY id DESC LIMIT ?').all(limit);
}

export function pruneAlerts(days: number) {
  getDb().prepare('DELETE FROM alerts WHERE ended IS NOT NULL AND started<?').run(Date.now() - days * 86400e3);
}

export async function startAlerts() {
  loadOpen();
  // Outage detection via heartbeat
  const hb = Number(getMeta('heartbeat') ?? 0);
  const boot = Date.now() - (Number(lastCpu?.uptime ?? 0) * 1000 || 0);
  if (hb && Date.now() - hb > 5 * 60000) {
    const outage = getRules().find((r) => r.kind === 'event' && r.event === 'outage' && r.enabled);
    if (outage) {
      const from = new Date(hb).toLocaleString(locale());
      const to = new Date().toLocaleString(locale());
      const detail = L('No measurements from {from} to {to}.', 'Keine Messwerte von {from} bis {to}.', { from, to });
      const r = stmt('INSERT INTO alerts(rule_id,subject,level,title,detail,value,started,ended) VALUES(?,?,?,?,?,?,?,?)').run(outage.id, 'server', (outage as EventRule).level, L('Outage detected: no data', 'Ausfall erkannt: keine Daten'), detail, null, hb, Date.now());
      if (outage.notify) void notify(Number(r.lastInsertRowid), { title: L('Command Center reachable again', 'Command Center wieder erreichbar'), message: detail, level: 'warn' });
    }
  }
  void boot;
  setInterval(() => setMeta('heartbeat', String(Date.now())), 30000);
  setMeta('heartbeat', String(Date.now()));

  // Events
  const stopRequested = new Map<string, number>();
  onDockerEvent((ev) => {
    if (ev.action === 'kill' || ev.action === 'stop' || ev.action === 'destroy') stopRequested.set(ev.name, ev.ts);
    const rules = getRules();
    const crash = rules.find((r) => r.kind === 'event' && r.event === 'container.crash' && r.enabled);
    const oom = rules.find((r) => r.kind === 'event' && r.event === 'container.oom' && r.enabled);
    if (ev.action === 'die' && crash) {
      const code = Number(ev.attrs.exitCode ?? 0);
      const requested = (stopRequested.get(ev.name) ?? 0) > ev.ts - 60000;
      if (![0, 137, 143].includes(code) && !requested && !ev.name.startsWith('buildx_buildkit_')) void raise(crash, ev.name, (crash as EventRule).level, L('Container crashed: {name}', 'Container abgestürzt: {name}', { name: ev.name }), L('Exit code {code}', 'Exit-Code {code}', { code }), code);
    }
    if (ev.action === 'oom' && oom) void raise(oom, ev.name, (oom as EventRule).level, `OOM: ${ev.name}`, L('The container reached its memory limit.', 'Der Container hat sein Speicherlimit erreicht.'), null);
  });
  const failedTimes: number[] = [];
  onSecurityEvent((e) => {
    const rules = getRules();
    if (e.kind === 'login_failed') {
      const r = rules.find((x) => x.kind === 'event' && x.event === 'login.failed' && x.enabled) as EventRule | undefined;
      if (!r) return;
      failedTimes.push(e.ts);
      const win = (r.windowMin ?? 10) * 60000;
      while (failedTimes.length && failedTimes[0] < Date.now() - win) failedTimes.shift();
      if (failedTimes.length >= (r.threshold ?? 5)) void raise(r, 'logins', r.level, L('Repeated failed logins', 'Wiederholte fehlgeschlagene Logins'), e.ip ? L('{n} failed attempts in {min} min, most recently from {ip}', '{n} Fehlversuche in {min} min, zuletzt von {ip}', { n: failedTimes.length, min: r.windowMin ?? 10, ip: e.ip }) : L('{n} failed attempts in {min} min', '{n} Fehlversuche in {min} min', { n: failedTimes.length, min: r.windowMin ?? 10 }), failedTimes.length);
    }
    if (e.kind === 'login_ok' && e.level === 'crit') {
      const r = rules.find((x) => x.kind === 'event' && x.event === 'login.public' && x.enabled) as EventRule | undefined;
      if (r) void raise(r, e.ip ?? 'unknown', r.level, L('Login from a public address', 'Login von öffentlicher Adresse'), e.detail, null);
    }
  });
  every('alerts', () => 5000, () => {
    const rules = getRules();
    evalMetrics(rules);
    evalStates(rules);
    // Close the failed-login alert automatically once the window is empty
    const lf = rules.find((x) => x.kind === 'event' && x.event === 'login.failed') as EventRule | undefined;
    if (lf && open.has(`${lf.id}|logins`) && !failedTimes.some((t) => t > Date.now() - (lf.windowMin ?? 10) * 60000)) void resolve(lf, 'logins');
  }, { immediate: false });
  publishAlerts();
}
