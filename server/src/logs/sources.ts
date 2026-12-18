// Log sources: syslog file, container logs (Docker API), Docker events, NPM error logs, Unraid notifications.
import path from 'node:path';
import fsp from 'node:fs/promises';
import { config } from '../config.js';
import { listDir, readText } from '../util/fsx.js';
import { errMsg, sleep } from '../util/misc.js';
import { Tail, readLines } from '../core/tail.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { settings } from '../core/settings.js';
import { stmt } from '../db/db.js';
import { ingest } from './pipeline.js';
import { classifySyslog, severityFromAppLine, SEV } from './classify.js';
import { onDockerEvent, getContainers, dockerApi, demux, getInspect } from '../collectors/docker.js';
import { L, onLanguageChange } from '../i18n.js';

const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

export function parseSyslogLine(line: string, nowTs = Date.now()) {
  // "Dec 17 06:44:28 tower sshd-session[51765]: Message"
  const m = /^([A-Z][a-z]{2})\s+(\d{1,2}) (\d\d):(\d\d):(\d\d) (\S+) ([^:\[\s]+)(?:\[(\d+)\])?:?\s?(.*)$/.exec(line);
  if (!m) {
    // ISO format (RFC 5424-like)
    const iso = /^(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)) (\S+) ([^:\[\s]+)(?:\[(\d+)\])?:?\s?(.*)$/.exec(line);
    if (!iso) return null;
    return { ts: Date.parse(iso[1]), host: iso[2], app: iso[3], pid: iso[4] ? Number(iso[4]) : null, msg: iso[5] };
  }
  const now = new Date(nowTs);
  let year = now.getFullYear();
  const mon = MONTHS[m[1]];
  if (mon === undefined) return null;
  if (mon > now.getMonth() + 1) year--;
  const d = new Date(year, mon, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
  return { ts: d.getTime(), host: m[6], app: m[7], pid: m[8] ? Number(m[8]) : null, msg: m[9] };
}

function ingestSyslog(line: string) {
  const p = parseSyslogLine(line);
  if (!p) return;
  const c = classifySyslog(p.app, p.msg);
  ingest({ ts: p.ts, source: 'syslog', category: c.category, severity: c.severity, host: p.host, app: p.app, message: p.msg, tags: c.tags, meta: p.pid ? { pid: p.pid } : undefined });
}

// ---------- Syslog ----------
async function startSyslog() {
  sources.define('logs.syslog', () => L('Syslog (persistent file)', 'Syslog (dauerhafte Datei)'), 'Logs');
  const files = (await listDir(config.syslogDir)).filter((f) => new RegExp(config.syslogPattern).test(f));
  if (!files.length) {
    sources.unavailable('logs.syslog', L('No syslog file found in the mounted directory.', 'Keine Syslog-Datei im eingebundenen Verzeichnis gefunden.'), undefined, `${config.syslogDir} / ${config.syslogPattern}`);
    return;
  }
  const file = path.join(config.syslogDir, files.sort()[0]);
  // Backfill: all lines newer than the last stored syslog entry (including the rotated .1 file)
  const last = (stmt("SELECT MAX(ts) t FROM logs WHERE source='syslog'").get() as { t: number | null }).t ?? 0;
  for (const f of [`${file}.1`, file]) {
    try {
      await fsp.access(f);
    } catch {
      continue;
    }
    await readLines(f, (l) => {
      const p = parseSyslogLine(l);
      if (p && p.ts > last) ingestSyslog(l);
    }).catch(() => {});
  }
  const tail = new Tail(file, {
    backfillBytes: 0,
    pollMs: 1000,
    onLine: ingestSyslog,
    onError: (code, msg) => sources.error('logs.syslog', L('Syslog file not readable', 'Syslog-Datei nicht lesbar'), `${code} · ${file} · ${msg}`),
    onOk: () => sources.ok('logs.syslog'),
  });
  await tail.start();
}

// ---------- Container logs ----------
const streams = new Map<string, AbortController>();
const buckets = new Map<string, { tokens: number; t: number; dropped: number }>();

function allow(name: string): boolean {
  const max = settings().logs.containerMaxLinesPerSec;
  const t = Date.now();
  let b = buckets.get(name);
  if (!b) {
    b = { tokens: max * 5, t, dropped: 0 };
    buckets.set(name, b);
  }
  b.tokens = Math.min(max * 5, b.tokens + ((t - b.t) / 1000) * max);
  b.t = t;
  if (b.tokens >= 1) {
    b.tokens--;
    if (b.dropped) {
      ingest({ ts: t, source: 'docker', category: 'application', severity: SEV.WARNING, app: name, message: L('{n} lines dropped due to the rate limit ({max}/s)', '{n} Zeilen wegen Ratenlimit ({max}/s) nicht übernommen', { n: b.dropped, max }) });
      b.dropped = 0;
    }
    return true;
  }
  b.dropped++;
  return false;
}

async function followContainer(id: string, name: string) {
  if (streams.has(id)) return;
  const ctrl = new AbortController();
  streams.set(id, ctrl);
  let since = Math.floor(Date.now() / 1000);
  const tty = !!getInspect(id)?.Config?.Tty;
  while (!ctrl.signal.aborted) {
    try {
      const r = await dockerApi(`/containers/${id}/logs?follow=1&stdout=1&stderr=1&timestamps=1&since=${since}`, { signal: ctrl.signal }, 0);
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const reader = r.body.getReader();
      let pend = Buffer.alloc(0);
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        pend = Buffer.concat([pend, Buffer.from(value)]);
        let chunk: Buffer;
        if (tty) {
          const nl = pend.lastIndexOf(10);
          if (nl < 0) continue;
          chunk = pend.subarray(0, nl + 1);
          pend = pend.subarray(nl + 1);
        } else {
          // cut off complete frames
          let off = 0;
          while (off + 8 <= pend.length) {
            const len = pend.readUInt32BE(off + 4);
            if (off + 8 + len > pend.length) break;
            off += 8 + len;
          }
          chunk = pend.subarray(0, off);
          pend = pend.subarray(off);
        }
        for (const { stream, line } of demux(chunk, tty)) {
          const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s(.*)$/.exec(line);
          const ts = m ? Date.parse(m[1]) : Date.now();
          since = Math.floor(ts / 1000) + 1;
          const text = (m ? m[2] : line).replace(/\x1b\[[0-9;]*m/g, '');
          if (!text.trim() || !allow(name)) continue;
          let sev = severityFromAppLine(text);
          if (stream === 'stderr' && sev === SEV.INFO && /error|fail/i.test(text)) sev = SEV.ERROR;
          ingest({ ts, source: 'docker', category: 'application', severity: sev, app: name, message: text, meta: { stream } });
        }
      }
    } catch (e) {
      if (ctrl.signal.aborted) break;
    }
    await sleep(5000);
    // Is the container still running?
    const c = getContainers().find((x) => x.id === id);
    if (!c || c.state !== 'running') break;
  }
  streams.delete(id);
}

function syncContainerStreams() {
  const s = settings().logs;
  const want = new Set<string>();
  if (s.containerLogs) {
    for (const c of getContainers()) {
      if (c.state !== 'running' || s.excludeContainers.includes(c.name) || c.self) continue;
      want.add(c.id);
      if (!streams.has(c.id)) void followContainer(c.id, c.name);
    }
  }
  for (const [id, ctrl] of streams) if (!want.has(id)) {
    ctrl.abort();
    streams.delete(id);
  }
  if (s.containerLogs) {
    if (getContainers().length) sources.ok('logs.docker');
  } else sources.unavailable('logs.docker', L('Disabled in the settings.', 'In den Einstellungen ausgeschaltet.'));
}

// ---------- Docker events as log entries ----------
function eventLevel(action: string, attrs: Record<string, string>): { sev: number; text: string } | null {
  const name = attrs.name ?? '';
  if (action === 'die') {
    const code = Number(attrs.exitCode ?? 0);
    return { sev: code === 0 || code === 143 || code === 137 ? SEV.INFO : SEV.ERROR, text: L('Container {name} exited (exit code {code})', 'Container {name} beendet (Exit-Code {code})', { name, code }) };
  }
  if (action === 'oom') return { sev: SEV.CRITICAL, text: L('Container {name}: memory limit reached (OOM)', 'Container {name}: Speicherlimit erreicht (OOM)', { name }) };
  if (action === 'start') return { sev: SEV.INFO, text: L('Container {name} started', 'Container {name} gestartet', { name }) };
  if (action === 'stop') return { sev: SEV.INFO, text: L('Container {name} stopped', 'Container {name} gestoppt', { name }) };
  if (action === 'restart') return { sev: SEV.WARNING, text: L('Container {name} restarted', 'Container {name} neu gestartet', { name }) };
  if (action === 'kill') return null;
  if (action.startsWith('health_status')) {
    const st = action.split(': ')[1] ?? '';
    return { sev: st === 'unhealthy' ? SEV.ERROR : SEV.DEBUG, text: `Container ${name}: Health ${st}` };
  }
  if (action === 'create' || action === 'destroy' || action === 'rename' || action === 'update') return { sev: SEV.INFO, text: `Container ${name}: ${action}` };
  if (action === 'pause' || action === 'unpause') return { sev: SEV.INFO, text: `Container ${name}: ${action}` };
  return null;
}

// ---------- NPM error logs ----------
async function startNpmErrors() {
  sources.define('logs.npm', () => L('Nginx Proxy Manager error logs', 'NginxProxyManager-Fehlerlogs'), 'Logs');
  const files = (await listDir(config.npmLogDir)).filter((f) => /^(proxy-host-\d+_error|error|fallback_error|fallback_http_error)\.log$/.test(f));
  if (!files.length) {
    sources.unavailable('logs.npm', L('NPM log directory not mounted.', 'NPM-Logverzeichnis nicht eingebunden.'), undefined, config.npmLogDir);
    return;
  }
  for (const f of files) {
    const t = new Tail(path.join(config.npmLogDir, f), {
      backfillBytes: 0,
      pollMs: 3000,
      onLine: (line) => {
        // 2026/12/17 18:39:01 [error] 123#123: *45 message, client: 1.2.3.4, server: x
        const m = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) \[(\w+)\] \d+#\d+: (?:\*\d+ )?(.*)$/.exec(line);
        if (!m) return;
        const ts = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
        const lvl = m[7];
        const sev = lvl === 'emerg' || lvl === 'alert' || lvl === 'crit' ? SEV.CRITICAL : lvl === 'error' ? SEV.ERROR : lvl === 'warn' ? SEV.WARNING : lvl === 'notice' || lvl === 'info' ? SEV.INFO : SEV.DEBUG;
        // Upstream errors for dead targets matter; client aborts are noise
        const msg = m[8];
        const sev2 = /client closed|client prematurely closed|SSL_do_handshake\(\) failed/.test(msg) ? SEV.DEBUG : sev;
        ingest({ ts, source: 'npm', category: 'application', severity: sev2, app: 'NginxProxyManager', message: msg, meta: { file: f } });
      },
      onOk: () => sources.ok('logs.npm'),
      onError: (code) => sources.error('logs.npm', L('NPM error log not readable', 'NPM-Fehlerlog nicht lesbar'), `${code} · ${f}`),
    });
    await t.start();
  }
}

// ---------- Unraid notifications ----------
const seenNotify = new Set<string>();
export let unraidNotifications: { file: string; ts: number; event: string; subject: string; description: string; importance: string; unread: boolean }[] = [];

async function scanNotifications(initial: boolean) {
  const out: typeof unraidNotifications = [];
  let anyDir = false;
  for (const sub of ['unread', 'archive']) {
    const dir = path.join(config.notifyDir, sub);
    const files = await listDir(dir);
    if (files.length || (await fsp.stat(dir).then(() => true).catch(() => false))) anyDir = true;
    for (const f of files.filter((x) => x.endsWith('.notify'))) {
      const text = await readText(path.join(dir, f));
      if (!text) continue;
      const kv: Record<string, string> = {};
      for (const line of text.split('\n')) {
        const m = /^(\w+)="?(.*?)"?$/.exec(line.trim());
        if (m) kv[m[1]] = m[2];
      }
      const n = { file: f, ts: Number(kv.timestamp) * 1000 || 0, event: kv.event ?? '', subject: kv.subject ?? '', description: kv.description ?? '', importance: kv.importance ?? 'normal', unread: sub === 'unread' };
      out.push(n);
      if (!seenNotify.has(f)) {
        seenNotify.add(f);
        const exists = initial ? !!stmt("SELECT 1 FROM logs WHERE source='unraid-notify' AND ts=? AND message=? LIMIT 1").get(n.ts, n.subject) : false;
        if (!exists) {
          ingest({
            ts: n.ts || Date.now(), source: 'unraid-notify', category: 'unraid',
            severity: n.importance === 'alert' ? SEV.CRITICAL : n.importance === 'warning' ? SEV.WARNING : SEV.INFO,
            app: n.event || 'Unraid', message: n.subject + (n.description ? ` – ${n.description}` : ''),
          });
        }
      }
    }
  }
  unraidNotifications = out.sort((a, b) => b.ts - a.ts);
  if (anyDir) sources.ok('logs.notify');
  else sources.unavailable('logs.notify', L('Unraid notification folder not mounted.', 'Unraid-Benachrichtigungsordner nicht eingebunden.'), undefined, config.notifyDir);
  hub.publish('notifications', unraidNotifications.slice(0, 50));
}

export async function startLogSources() {
  sources.define('logs.docker', () => L('Container logs (Docker API)', 'Container-Logs (Docker-API)'), 'Logs');
  sources.define('logs.notify', () => L('Unraid notifications', 'Unraid-Benachrichtigungen'), 'Logs');
  sources.define('logs.firewall', () => L('Firewall logs', 'Firewall-Protokolle'), 'Logs');
  const firewallReason = () =>
    sources.unavailable('logs.firewall', L('Unraid does not log packet filter events. The category stays visible to make clear that nothing is monitored here.', 'Unraid protokolliert keine Paketfilter-Ereignisse. Die Kategorie bleibt sichtbar, damit klar ist, dass hier nichts überwacht wird.'), 'firewall.none');
  firewallReason();
  onLanguageChange(firewallReason);
  onDockerEvent((ev) => {
    const r = eventLevel(ev.action, ev.attrs);
    if (r) {
      ingest({ ts: ev.ts, source: 'docker', category: 'docker', severity: r.sev, app: ev.name || 'docker', message: r.text, meta: { action: ev.action, exitCode: ev.attrs.exitCode } });
      hub.publish('events', { ts: ev.ts, kind: 'docker', level: r.sev >= SEV.ERROR ? 'crit' : r.sev >= SEV.WARNING ? 'warn' : 'info', title: r.text, detail: 'Docker', container: ev.name });
    }
    if (ev.action === 'start' || ev.action === 'die') setTimeout(syncContainerStreams, 1500);
  });
  await startSyslog().catch((e) => sources.error('logs.syslog', L('Syslog start failed', 'Syslog-Start fehlgeschlagen'), errMsg(e)));
  await startNpmErrors().catch((e) => sources.error('logs.npm', L('NPM logs failed', 'NPM-Logs fehlgeschlagen'), errMsg(e)));
  await scanNotifications(true);
  setInterval(() => void scanNotifications(false), 20000);
  setInterval(syncContainerStreams, 15000);
  setTimeout(syncContainerStreams, 3000);
}
