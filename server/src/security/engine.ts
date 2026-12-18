// Security Center: derives security events from logs, proxy accesses and ports. Blocks nothing.
import { stmt, getDb, getMeta, setMeta } from '../db/db.js';
import { isPrivateIp } from '../util/ip.js';
import { hub } from '../core/hub.js';
import { onLog } from '../logs/pipeline.js';
import { onAccess, type AccessEntry } from '../access/access.js';
import { getListening, onConnections } from '../collectors/network.js';
import { lookup } from '../access/geo.js';
import { sources } from '../core/source.js';
import { L } from '../i18n.js';

const SCANNER = /(wp-login\.php|wp-admin|wp-content|xmlrpc\.php|\/\.env|\/\.git\/|phpmyadmin|pma\/|boaform|cgi-bin|\/shell|actuator\/|HNAP1|phpunit|eval-stdin|setup\.cgi|\.aws\/|\/console\/|login\.asp|owa\/auth|autodiscover\.xml|\/sdk$|\/vendor\/|\/solr\/|\/manager\/html|\/\.well-known\/security\.txt|\.(bak|sql|tar|zip|7z)$|\/etc\/passwd|\.\.\/|%2e%2e|\/(admin|config|backup)\.php)/i;

export interface SecEvent { ts: number; kind: string; ip: string | null; detail: string; level: 'info' | 'warn' | 'crit' }

const listeners: ((e: SecEvent) => void)[] = [];
export function onSecurityEvent(fn: (e: SecEvent) => void) {
  listeners.push(fn);
}

function emit(e: SecEvent) {
  stmt('INSERT INTO security_events(ts,kind,ip,detail,level) VALUES(?,?,?,?,?)').run(e.ts, e.kind, e.ip, e.detail.slice(0, 500), e.level);
  hub.publish('security.event', e);
  if (e.level !== 'info') hub.publish('events', { ts: e.ts, kind: 'security', level: e.level, title: e.detail.slice(0, 160), detail: 'Security', ip: e.ip });
  for (const l of listeners) l(e);
}

/** Client IP from "from <ip>" in OS log lines (own entries carry it in meta.ip). */
const ipFrom = (msg: string) => /from (\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]{3,})/i.exec(msg)?.[1] ?? null;

// Throttle scanner events per IP (at most one per IP and 10 min)
const scanThrottle = new Map<string, number>();

export function startSecurity() {
  sources.define('security', () => L('Security analysis', 'Security-Auswertung'), 'Security');
  if (!getMeta('migr.ports2')) {
    getDb().exec("DELETE FROM security_events WHERE kind='new_port'; DELETE FROM ports_seen;");
    setMeta('migr.ports2', '1');
  }
  sources.ok('security');
  onLog((row, input) => {
    const tags = input.tags ?? [];
    if (row.count > 1) return;
    const metaIp = typeof input.meta?.ip === 'string' ? input.meta.ip : null;
    if (tags.includes('login-failed')) {
      const ip = metaIp ?? ipFrom(row.message);
      const svc = tags.includes('ssh') ? 'SSH' : tags.includes('webgui') ? 'WebGUI' : row.app ?? 'Login';
      emit({ ts: row.ts, kind: 'login_failed', ip, detail: ip ? L('Failed {svc} login from {ip}', 'Fehlgeschlagener {svc}-Login von {ip}', { svc, ip }) : L('Failed {svc} login', 'Fehlgeschlagener {svc}-Login', { svc }), level: ip && !isPrivateIp(ip) ? 'crit' : 'warn' });
    } else if (tags.includes('login-ok')) {
      const ip = metaIp ?? ipFrom(row.message);
      const svc = tags.includes('ssh') ? 'SSH' : 'WebGUI';
      const pub = ip && !isPrivateIp(ip);
      emit({ ts: row.ts, kind: 'login_ok', ip, detail: (ip ? L('{svc} login from {ip}', '{svc}-Login von {ip}', { svc, ip }) : L('{svc} login', '{svc}-Login', { svc })) + (pub ? L(' (public address)', ' (öffentliche Adresse)') : ''), level: pub ? 'crit' : 'info' });
    }
  });
  onAccess((e: AccessEntry) => {
    if (e.kind === 'lan') return;
    const key = `${e.ip}|${e.kind}`;
    if (SCANNER.test(e.path)) {
      const last = scanThrottle.get(key) ?? 0;
      if (e.ts - last > 600000) {
        scanThrottle.set(key, e.ts);
        emit({ ts: e.ts, kind: 'scanner', ip: e.ip, detail: L('Scanner pattern: {req} → {host}', 'Scanner-Muster: {req} → {host}', { req: `${e.method} ${e.path.slice(0, 80)}`, host: e.host }) + (e.kind === 'tunnel' ? L(' (via tunnel, origin hidden)', ' (über Tunnel, Herkunft verborgen)') : ''), level: 'warn' });
      }
    } else if (e.status === 401 || e.status === 403) {
      const last = scanThrottle.get(key + '|4xx') ?? 0;
      if (e.ts - last > 600000) {
        scanThrottle.set(key + '|4xx', e.ts);
        emit({ ts: e.ts, kind: 'auth_4xx', ip: e.ip, detail: L('{status} on {url}', '{status} auf {url}', { status: e.status, url: `${e.host}${e.path.slice(0, 60)}` }), level: 'info' });
      }
    }
  });
  // Detect new listening ports
  let first = true;
  onConnections(() => {
    const t = Date.now();
    const known = new Map((stmt('SELECT proto, port, first FROM ports_seen').all() as any[]).map((r) => [`${r.proto}/${r.port}`, r.first]));
    const upd = stmt('INSERT INTO ports_seen(proto,port,owner,first,last) VALUES(?,?,?,?,?) ON CONFLICT(proto,port) DO UPDATE SET last=excluded.last, owner=excluded.owner');
    for (const l of getListening()) {
      // Real host ports only: listeners in the host namespace (incl. docker-proxy and host-network containers),
      // no container-internal ports and no short-lived UDP client sockets on ephemeral ports.
      if (!l.hostNs) continue;
      if (l.proto === 'udp' && l.port >= 32768) continue;
      const k = `${l.proto}/${l.port}`;
      if (!known.has(k) && !first) emit({ ts: t, kind: 'new_port', ip: null, detail: L('New listening port {port} ({owner})', 'Neuer lauschender Port {port} ({owner})', { port: `${l.proto.toUpperCase()} ${l.port}`, owner: `${l.owner}${l.service ? ` · ${l.service}` : ''}` }), level: 'warn' });
      upd.run(l.proto, l.port, l.owner, known.get(k) ?? t, t);
    }
    first = false;
  });
}

export function securityOverview() {
  const now = Date.now();
  const d1 = now - 86400e3;
  const db = getDb();
  const count = (kind: string, from = d1) => (db.prepare('SELECT COUNT(*) n FROM security_events WHERE kind=? AND ts>=?').get(kind, from) as any).n as number;
  const failed24 = count('login_failed');
  const failedByIp = db.prepare("SELECT ip, COUNT(*) n, MAX(ts) last FROM security_events WHERE kind='login_failed' AND ts>=? GROUP BY ip ORDER BY n DESC LIMIT 10").all(d1) as any[];
  const publicOk = (db.prepare("SELECT COUNT(*) n FROM security_events WHERE kind='login_ok' AND level='crit' AND ts>=?").get(d1) as any).n;
  const scanners24 = count('scanner');
  const newPorts24 = count('new_port');
  const http4xx = (db.prepare("SELECT COUNT(*) n FROM access WHERE ts>=? AND status IN (401,403) AND kind!='lan'").get(d1) as any).n;
  const scannerReq = (db.prepare("SELECT COUNT(*) n FROM access WHERE ts>=? AND kind!='lan' AND (status=404 OR status=400 OR status=444)").get(d1) as any).n;
  const unexpectedIn = (db.prepare("SELECT COUNT(DISTINCT remote) n FROM conn_seen WHERE dir='in' AND last>=? AND lport NOT IN (80,443,32400)").get(d1) as any).n;
  const checks = [
    { id: 'failed_logins', label: L('Failed logins (24 h)', 'Fehlgeschlagene Logins (24 h)'), value: failed24, level: failedByIp.some((r) => r.n >= 10) ? 'act' : failed24 > 0 ? 'watch' : 'ok', hint: L('SSH and WebGUI, from the syslog', 'SSH und WebGUI aus dem Syslog') },
    { id: 'public_login', label: L('Successful logins from public addresses (24 h)', 'Erfolgreiche Logins von öffentlichen Adressen (24 h)'), value: publicOk, level: publicOk > 0 ? 'act' : 'ok', hint: L('SSH/WebGUI sign-in from outside the LAN', 'SSH/WebGUI-Anmeldung von außerhalb des LAN') },
    { id: 'scanners', label: L('Scanner patterns at the proxy (24 h)', 'Scanner-Muster im Proxy (24 h)'), value: scanners24, level: scanners24 > 20 ? 'watch' : 'ok', hint: L('Requests for typical attack paths (/.env, wp-login …). Common on the internet as long as nothing answers them.', 'Anfragen auf typische Angriffspfade (/.env, wp-login …). Im Internet üblich, solange nichts davon antwortet.') },
    { id: 'http_4xx', label: L('Proxy responses 401/403 (24 h)', 'Proxy-Antworten 401/403 (24 h)'), value: http4xx, level: http4xx > 100 ? 'watch' : 'ok', hint: L('Rejected requests to proxy hosts', 'Abgewiesene Anfragen an Proxy-Hosts') },
    { id: 'new_ports', label: L('New listening ports (24 h)', 'Neue lauschende Ports (24 h)'), value: newPorts24, level: newPorts24 > 0 ? 'watch' : 'ok', hint: L('A port that was not open before', 'Port, der bisher nicht offen war') },
    { id: 'unexpected_in', label: L('Public inbound connections other than 80/443/32400 (24 h)', 'Öffentliche Eingangsverbindungen außer 80/443/32400 (24 h)'), value: unexpectedIn, level: unexpectedIn > 0 ? 'watch' : 'ok', hint: L('Direct connections from the internet to other ports', 'Direkte Verbindungen aus dem Internet auf andere Ports') },
    { id: 'firewall', label: L('Firewall events', 'Firewall-Ereignisse'), value: null, level: 'unavailable', hint: L('Unraid does not log packet filter events.', 'Unraid protokolliert keine Paketfilter-Ereignisse.') },
  ];
  const state = checks.some((c) => c.level === 'act') ? 'act' : checks.some((c) => c.level === 'watch') ? 'watch' : 'calm';
  const suspicious = db.prepare(`SELECT ip, COUNT(*) n, SUM(kind='scanner') scanner, SUM(kind='login_failed') failed, SUM(kind='auth_4xx') denied, MAX(ts) last FROM security_events WHERE ts>=? AND ip IS NOT NULL GROUP BY ip ORDER BY n DESC LIMIT 15`).all(now - 7 * 86400e3) as any[];
  for (const s of suspicious) {
    const g = lookup(s.ip);
    s.country = g?.country ?? null;
    s.cc = g?.cc ?? null;
    s.city = g?.city ?? null;
    s.lan = isPrivateIp(s.ip);
  }
  const frequent = db.prepare(`SELECT ip, kind, COUNT(*) n, COUNT(DISTINCT path) paths, MAX(ts) last FROM access WHERE ts>=? AND kind!='lan' GROUP BY ip ORDER BY n DESC LIMIT 15`).all(d1) as any[];
  const timeline = db.prepare(`SELECT (ts/3600000)*3600000 b, kind, COUNT(*) n FROM security_events WHERE ts>=? GROUP BY b, kind ORDER BY b`).all(now - 7 * 86400e3);
  const recent = db.prepare('SELECT ts, kind, ip, detail, level FROM security_events ORDER BY ts DESC LIMIT 200').all();
  const sshLogins = db.prepare("SELECT ts, ip, detail, level FROM security_events WHERE kind IN ('login_ok','login_failed') ORDER BY ts DESC LIMIT 50").all();
  const ports = (stmt('SELECT proto, port, owner, first, last FROM ports_seen ORDER BY port').all() as any[]).map((p) => ({ ...p, isNew: now - p.first < 86400e3, open: now - p.last < 60000 }));
  return { state, checks, suspicious, frequent, timeline, recent, sshLogins, ports, note: L('Observation only. The Command Center does not block anything.', 'Nur Beobachtung. Das Command Center sperrt nichts.') };
}

export function pruneSecurity(days: number) {
  getDb().prepare('DELETE FROM security_events WHERE ts<?').run(Date.now() - days * 86400e3);
}
