// REST API and WebSocket. Everything except health/auth state/login/setup requires a session; writes also require CSRF.
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { config } from '../config.js';
import { isPrivateIp, normalizeIp } from '../util/ip.js';
import { stmt } from '../db/db.js';
import { hub } from '../core/hub.js';
import { sources } from '../core/source.js';
import { history, RANGE_MS, integrate, dataSince, type Range } from '../core/history.js';
import { settings, updateSettings } from '../core/settings.js';
import { statusBar, memBudget } from '../core/status.js';
import * as auth from './auth.js';
import { lastCpu, lastMem, getSensors, getGpu, getPower } from '../collectors/system.js';
import { getStorage, getSmartDetail, varIni } from '../collectors/storage.js';
import { getContainers, getInspect, containerAction, containerLogs } from '../collectors/docker.js';
import { getConns, getListening, getIfaces, getPing, mainInterface } from '../collectors/network.js';
import { getVms } from '../collectors/vms.js';
import { queryLogs, logStats } from '../logs/pipeline.js';
import { CATEGORIES, SEV_NAMES } from '../logs/classify.js';
import { geoQuery, accessesByIp } from '../access/access.js';
import { downloadGeo, geoInfo } from '../access/geo.js';
import { securityOverview } from '../security/engine.js';
import { activeAlerts, alertHistory, ackAlert, archiveAlert, getRules, saveRules, METRICS, events } from '../alerts/engine.js';
import { channelsPublic, updateChannels, sendVia, type ChannelId } from '../alerts/notify.js';
import { getServiceStates, uptimeBars, dnsSummary, backupStatus, schedules } from '../services/services.js';
import { unraidNotifications } from '../logs/sources.js';
import { ingest } from '../logs/pipeline.js';
import { SEV } from '../logs/classify.js';
import { L } from '../i18n.js';
import { registerDashboardRoutes } from '../dashboards/index.js';

declare module 'fastify' {
  interface FastifyRequest {
    session?: auth.Session | null;
  }
}

const PUBLIC = new Set(['/api/health', '/api/auth/state', '/api/auth/login', '/api/auth/setup', '/api/auth/setup/check']);
const asRange = (r: any, def: Range = '1h'): Range => (['1h', '6h', '24h', '7d', '30d'].includes(r) ? r : def);

function clientIp(req: FastifyRequest) {
  return normalizeIp(req.socket.remoteAddress ?? '');
}

function audit(req: FastifyRequest, action: string, target: string, result: string) {
  stmt('INSERT INTO audit(ts,user,ip,action,target,result) VALUES(?,?,?,?,?,?)').run(Date.now(), req.session?.user ?? null, clientIp(req), action, target, result);
  ingest({ ts: Date.now(), source: 'commandcenter', category: 'application', severity: result.startsWith('ok') ? SEV.INFO : SEV.WARNING, app: 'commandcenter', message: L('Action {action} {target} by {user}: {result}', 'Aktion {action} {target} durch {user}: {result}', { action, target, user: req.session?.user ?? '?', result }), meta: { audit: true } });
}

export function registerRoutes(app: FastifyInstance) {
  // ---------- Global protection layer ----------
  app.addHook('onRequest', async (req, reply) => {
    const ip = clientIp(req);
    if (!config.allowPublic) {
      const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => normalizeIp(s.trim())).filter(Boolean);
      if (!isPrivateIp(ip) || xff.some((x) => !isPrivateIp(x))) {
        reply.code(403).send({ error: L('Only reachable from the local network.', 'Nur aus dem lokalen Netz erreichbar.') });
        return reply;
      }
    }
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    if (!req.url.startsWith('/api/')) return;
    const p = req.url.split('?')[0];
    req.session = auth.getSession(req);
    if (PUBLIC.has(p)) return;
    if (!req.session) {
      reply.code(401).send({ error: L('Session expired. Please sign in again.', 'Sitzung abgelaufen. Bitte neu anmelden.') });
      return reply;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) {
        reply.code(403).send({ error: L('Invalid origin.', 'Ungültige Herkunft.') });
        return reply;
      }
      if (req.headers['x-csrf-token'] !== req.session.csrf) {
        reply.code(403).send({ error: L('CSRF token missing or invalid.', 'CSRF-Token fehlt oder ist ungültig.') });
        return reply;
      }
    }
  });

  // ---------- Auth ----------
  app.get('/api/health', async () => ({ ok: true, version: config.version }));
  app.get('/api/auth/state', async (req) => ({ setup: auth.setupPending(), user: req.session?.user ?? null, csrf: req.session?.csrf ?? null, version: config.version, server: config.serverName ?? varIni.NAME ?? null, language: settings().language }));
  app.post('/api/auth/setup', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    const r = auth.setup(b.token, b.username, b.password);
    if (!r.ok) return reply.code(r.status).send({ error: r.error });
    const csrf = auth.createSession(r.userId, req, reply);
    return { ok: true, user: b.username, csrf };
  });
  const tokenTries = new Map<string, number>();
  app.post('/api/auth/setup/check', async (req, reply) => {
    const ip = clientIp(req);
    const n = (tokenTries.get(ip) ?? 0) + 1;
    tokenTries.set(ip, n);
    if (n > 20) return reply.code(429).send({ error: L('Too many attempts.', 'Zu viele Versuche.') });
    const ok = auth.checkSetupToken((req.body as any)?.token);
    if (!ok) return reply.code(403).send({ error: L('Invalid or already used token. A new one is printed to the log after restarting the container.', 'Token ungültig oder schon verwendet. Ein neuer steht nach einem Neustart des Containers im Log.') });
    return { ok: true };
  });
  app.post('/api/auth/login', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (auth.setupPending()) return reply.code(409).send({ error: L('Initial setup required.', 'Ersteinrichtung erforderlich.') });
    const r = auth.login(clientIp(req), b.username, b.password);
    if (!r.ok) {
      if (r.retryAfter) reply.header('Retry-After', String(r.retryAfter));
      return reply.code(r.status).send({ error: r.error });
    }
    const csrf = auth.createSession(r.userId, req, reply, b.remember === true);
    return { ok: true, user: b.username, csrf };
  });
  app.post('/api/auth/logout', async (req, reply) => {
    auth.destroySession(req, reply);
    return { ok: true };
  });
  app.post('/api/auth/password', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    const e = auth.changePassword(req.session!.userId, b.oldPassword, b.newPassword);
    if (e) return reply.code(400).send({ error: e });
    audit(req, 'password', req.session!.user, 'ok');
    return { ok: true };
  });
  app.get('/api/auth/sessions', async (req) => auth.listSessions(req.session!.userId, req.session!.id));
  app.delete('/api/auth/sessions/:id', async (req) => {
    auth.revokeSession(req.session!.userId, String((req.params as any).id).slice(0, 16));
    return { ok: true };
  });

  // ---------- Overview / hardware ----------
  app.get('/api/status', async () => statusBar());
  app.get('/api/sources', async () => sources.list());
  app.get('/api/hardware', async () => ({ cpu: lastCpu, mem: lastMem, sensors: getSensors(), gpu: hub.getLatest('gpu') ?? { igpu: getGpu() }, power: getPower(), membudget: memBudget(), q: { cpu: sources.q('cpu'), mem: sources.q('mem'), sensors: sources.q('sensors') } }));
  app.get('/api/history', async (req, reply) => {
    const q = req.query as any;
    const keys = String(q.series ?? '').split(',').map((s) => s.trim()).filter((s) => /^[\w.:\- /]{1,120}$/.test(s));
    if (!keys.length) return reply.code(400).send({ error: L('series missing', 'series fehlt') });
    return { range: asRange(q.range), since: dataSince(), series: history(keys, asRange(q.range), settings().intervals.fast) };
  });

  // ---------- Storage ----------
  app.get('/api/storage', async () => ({ ...(getStorage() ?? {}), q: sources.q('storage.emhttp') }));
  app.get('/api/storage/smart/:name', async (req, reply) => {
    const name = String((req.params as any).name);
    if (!/^[\w-]{1,32}$/.test(name)) return reply.code(400).send({ error: L('invalid', 'ungültig') });
    const s = getSmartDetail(name);
    return s ?? reply.code(404).send({ error: L('No SMART data', 'Keine SMART-Daten') });
  });

  // ---------- Network / traffic ----------
  app.get('/api/network', async () => ({ ifaces: getIfaces(), ping: getPing(), listening: getListening(), summary: hub.getLatest('conns.summary'), q: { ifaces: sources.q('net.ifaces'), conns: sources.q('net.conns'), ping: sources.q('net.ping') } }));
  app.get('/api/network/connections', async () => ({ conns: getConns().slice(0, 5000), listening: getListening(), volume: sources.q('net.volume') }));
  app.get('/api/traffic', async (req) => {
    const range = asRange((req.query as any).range, '24h');
    const from = Date.now() - RANGE_MS[range];
    const ifaces = getIfaces().filter((i) => i.kind !== 'container' && i.kind !== 'loopback').map((i) => i.name);
    const main = mainInterface();
    const keys = [`net.${main}.rx`, `net.${main}.tx`];
    const seriesKeys = [...new Set([...keys, ...ifaces.flatMap((n) => [`net.${n}.rx`, `net.${n}.tx`])])];
    const ctrs = getContainers().filter((c) => !c.netShared).map((c) => c.name);
    const vms = getVms().map((v) => v.name);
    const total = (k: string) => (range === '1h' ? null : integrate(k, from));
    const consumers = [
      ...ctrs.map((n) => ({ kind: 'container', name: n, rx: total(`ctr.${n}.rx`), tx: total(`ctr.${n}.tx`) })),
      ...vms.map((n) => ({ kind: 'vm', name: n, rx: total(`vm.${n}.rx`), tx: total(`vm.${n}.tx`) })),
    ].filter((c) => (c.rx ?? 0) + (c.tx ?? 0) > 0).sort((a, b) => (b.rx ?? 0) + (b.tx ?? 0) - ((a.rx ?? 0) + (a.tx ?? 0)));
    const perIface = ifaces.map((n) => ({ name: n, rx: total(`net.${n}.rx`), tx: total(`net.${n}.tx`) }));
    return {
      range, since: dataSince(),
      series: history(seriesKeys, range, settings().intervals.fast),
      totals: { rx: total(`net.${main}.rx`), tx: total(`net.${main}.tx`) },
      mainIface: main,
      consumers, perIface,
      hostNetContainers: getContainers().filter((c) => c.netShared).map((c) => c.name),
      note: range === '1h' ? L('Volume for 1 h is calculated from live data in the browser.', 'Volumen für 1 h wird aus Live-Daten im Browser berechnet.') : null,
    };
  });
  app.get('/api/traffic/containers', async (req) => {
    const range = asRange((req.query as any).range, '1h');
    const ctrs = getContainers().filter((c) => !c.netShared && c.state === 'running').map((c) => c.name);
    return { range, series: history(ctrs.flatMap((n) => [`ctr.${n}.rx`, `ctr.${n}.tx`]), range, settings().intervals.fast) };
  });

  // ---------- Docker ----------
  app.get('/api/docker/containers', async () => ({ containers: getContainers(), q: sources.q('docker.api') }));
  app.get('/api/docker/containers/:id', async (req, reply) => {
    const id = String((req.params as any).id);
    const c = getContainers().find((x) => x.id === id || x.name === id);
    if (!c) return reply.code(404).send({ error: L('Container not found', 'Container nicht gefunden') });
    const ins = getInspect(c.id);
    // Environment variables often contain secrets → names only, no values
    const env = (ins?.Config?.Env ?? []).map((e: string) => e.split('=')[0]);
    return {
      ...c, env, mounts: (ins?.Mounts ?? []).map((m: any) => ({ src: m.Source, dst: m.Destination, rw: m.RW, type: m.Type })),
      restartPolicy: ins?.HostConfig?.RestartPolicy?.Name ?? null, privileged: !!ins?.HostConfig?.Privileged,
      capAdd: ins?.HostConfig?.CapAdd ?? [], devices: (ins?.HostConfig?.Devices ?? []).map((d: any) => d.PathOnHost),
      labels: Object.fromEntries(Object.entries(ins?.Config?.Labels ?? {}).filter(([k]) => !/token|secret|pass|key/i.test(k))),
      cmd: ins?.Config?.Cmd ?? null, entrypoint: ins?.Config?.Entrypoint ?? null,
    };
  });
  app.get('/api/docker/containers/:id/logs', async (req, reply) => {
    const id = String((req.params as any).id);
    const c = getContainers().find((x) => x.id === id);
    if (!c) return reply.code(404).send({ error: L('Container not found', 'Container nicht gefunden') });
    return { lines: await containerLogs(c.id, Number((req.query as any).tail ?? 300)) };
  });
  app.post('/api/docker/containers/:id/:action', async (req, reply) => {
    const { id, action } = req.params as any;
    if (!['start', 'stop', 'restart'].includes(action)) return reply.code(400).send({ error: L('Action not allowed', 'Aktion nicht erlaubt') });
    const c = getContainers().find((x) => x.id === id);
    if (!c) return reply.code(404).send({ error: L('Container not found', 'Container nicht gefunden') });
    if (c.self && action !== 'restart') return reply.code(403).send({ error: L('The Command Center cannot stop itself.', 'Das Command Center kann sich nicht selbst stoppen.') });
    if (c.self) return reply.code(403).send({ error: L('Command Center containers are managed through Unraid.', 'Eigene Container werden über Unraid gesteuert.') });
    if (c.protected && action !== 'start' && (req.body as any)?.confirmName !== c.name) return reply.code(400).send({ error: L('Type the container name to confirm.', 'Zur Bestätigung den Containernamen eingeben.') });
    const t0 = Date.now();
    const r = await containerAction(c.id, action);
    audit(req, `docker.${action}`, c.name, r.ok ? `ok (${Date.now() - t0} ms)` : L('error {status} {message}', 'Fehler {status} {message}', { status: r.status, message: r.message ?? '' }));
    if (!r.ok) return reply.code(r.status === 403 ? 403 : 502).send({ error: r.status === 403 ? L('Socket proxy: 403 – action not allowed', 'Socket-Proxy: 403 – Aktion nicht erlaubt') : `Docker: ${r.status} ${r.message ?? ''}`.trim() });
    return { ok: true, ms: Date.now() - t0 };
  });

  // ---------- VMs ----------
  app.get('/api/vms', async () => ({ vms: getVms(), q: sources.q('vms'), note: L('Display only. Control VMs in the Unraid WebGUI.', 'Nur Anzeige. Steuerung in der Unraid-WebGUI.') }));

  // ---------- Logs ----------
  app.get('/api/logs', async (req) => {
    const q = req.query as any;
    const list = (v: any) => (typeof v === 'string' && v ? v.split(',').slice(0, 20) : undefined);
    const cats = list(q.cat)?.filter((c) => (CATEGORIES as readonly string[]).includes(c));
    const sevs = list(q.sev)?.map((s) => SEV_NAMES.indexOf(s.toUpperCase())).filter((n) => n >= 0);
    return {
      rows: queryLogs({ q: typeof q.q === 'string' ? q.q.slice(0, 200) : undefined, cats, sevs, minSev: q.minSev !== undefined ? Number(q.minSev) : undefined, from: Number(q.from) || undefined, to: Number(q.to) || undefined, source: q.source, app: typeof q.app === 'string' ? q.app.slice(0, 80) : undefined, before: Number(q.before) || undefined, after: Number(q.after) || undefined, limit: Math.min(Number(q.limit) || 200, 1000), anomaly: q.anomaly === '1' }),
      categories: CATEGORIES, firewall: sources.q('logs.firewall'),
    };
  });
  app.get('/api/logs/stats', async (req) => logStats(Date.now() - RANGE_MS[asRange((req.query as any).range, '24h')]));
  app.get('/api/logs/export', async (req, reply) => {
    const q = req.query as any;
    const list = (v: any) => (typeof v === 'string' && v ? v.split(',').slice(0, 20) : undefined);
    const rows = queryLogs({ q: typeof q.q === 'string' ? q.q.slice(0, 200) : undefined, cats: list(q.cat), sevs: list(q.sev)?.map((s) => SEV_NAMES.indexOf(s.toUpperCase())).filter((n) => n >= 0), minSev: q.minSev !== undefined ? Number(q.minSev) : undefined, from: Number(q.from) || undefined, to: Number(q.to) || undefined, source: q.source, app: typeof q.app === 'string' ? q.app.slice(0, 80) : undefined, anomaly: q.anomaly === '1', limit: 50000 });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    if (q.format === 'json') {
      reply.header('content-disposition', `attachment; filename="logs-${stamp}.json"`).type('application/json');
      return JSON.stringify(rows, null, 1);
    }
    const esc = (s: any) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const csv = [L('time;last;source;category;severity;app;count;message', 'zeit;letzte;quelle;kategorie;schweregrad;app;anzahl;meldung'), ...rows.map((r) => [new Date(r.ts).toISOString(), new Date(r.lastTs).toISOString(), r.source, r.category, r.sev, esc(r.app), r.count, esc(r.message)].join(';'))].join('\n');
    reply.header('content-disposition', `attachment; filename="logs-${stamp}.csv"`).type('text/csv; charset=utf-8');
    return '﻿' + csv;
  });

  // ---------- Geo ----------
  app.get('/api/geo', async (req) => {
    const q = req.query as any;
    const dir = q.dir === 'out' ? 'out' : q.dir === 'both' ? 'both' : 'in';
    return geoQuery(['live', '1h', '24h', '7d', '30d'].includes(q.range) ? q.range : '24h', dir);
  });
  app.get('/api/geo/ip/:ip', async (req, reply) => {
    const ip = String((req.params as any).ip);
    if (!/^[0-9a-fA-F.:]{3,45}$/.test(ip)) return reply.code(400).send({ error: L('invalid', 'ungültig') });
    return { ip, accesses: accessesByIp(ip) };
  });
  app.get('/api/geo/db', async () => geoInfo());
  app.post('/api/geo/db/update', async (req) => {
    const r = await downloadGeo();
    audit(req, 'geo.update', 'dbip-city-lite', r.ok ? `ok ${r.version}` : L('error {error}', 'Fehler {error}', { error: r.error }));
    return r;
  });

  // ---------- Security ----------
  app.get('/api/security', async () => securityOverview());

  // ---------- Alerts ----------
  app.get('/api/alerts', async () => ({ active: activeAlerts(), history: alertHistory(300) }));
  app.post('/api/alerts/:id/ack', async (req) => {
    ackAlert(Number((req.params as any).id));
    return { ok: true };
  });
  app.post('/api/alerts/:id/archive', async (req) => ({ ok: archiveAlert(Number((req.params as any).id)) }));
  app.get('/api/alerts/rules', async () => ({ rules: getRules(), metrics: Object.fromEntries(Object.entries(METRICS).map(([k, v]) => [k, { label: v.label, unit: v.unit, current: v.subjects().slice(0, 12) }])), events: events() }));
  app.put('/api/alerts/rules', async (req) => {
    saveRules(Array.isArray((req.body as any)?.rules) ? (req.body as any).rules : []);
    audit(req, 'alerts.rules', 'save', 'ok');
    return { rules: getRules() };
  });
  app.get('/api/channels', async () => channelsPublic());
  app.put('/api/channels', async (req, reply) => {
    try {
      updateChannels(req.body ?? {});
    } catch (e: any) {
      return reply.code(400).send({ error: e.message });
    }
    audit(req, 'channels', 'save', 'ok');
    return channelsPublic();
  });
  app.post('/api/channels/:id/test', async (req, reply) => {
    const id = String((req.params as any).id) as ChannelId;
    if (!['ntfy', 'discord', 'telegram', 'email'].includes(id)) return reply.code(400).send({ error: L('unknown channel', 'unbekannter Kanal') });
    const r = await sendVia(id, { title: L('Test from Command Center', 'Test vom Command Center'), message: L('If you receive this message, the channel is set up correctly.', 'Wenn diese Nachricht ankommt, ist der Kanal richtig eingerichtet.'), level: 'info' });
    audit(req, 'channel.test', id, r.ok ? 'ok' : L('error {error}', 'Fehler {error}', { error: r.error }));
    return r;
  });

  // ---------- Services ----------
  app.get('/api/services', async (req) => {
    const range = ((req.query as any).range ?? '24h') as '24h' | '7d' | '30d';
    return { services: getServiceStates(), proxyHosts: hub.getLatest<any>('services')?.proxyHosts ?? [], uptime: uptimeBars(['24h', '7d', '30d'].includes(range) ? range : '24h'), q: { checks: sources.q('services.checks'), proxy: sources.q('services.proxy') } };
  });
  app.get('/api/dns', async (req) => dnsSummary((['24h', '7d', '30d'].includes((req.query as any).range) ? (req.query as any).range : '24h') as any));
  app.get('/api/backup', async () => backupStatus());
  app.get('/api/schedules', async () => schedules());
  app.get('/api/notifications', async () => unraidNotifications.slice(0, 200));

  // ---------- Settings / Layout ----------
  app.get('/api/settings', async () => ({ settings: settings(), server: { version: config.version, allowPublic: config.allowPublic, port: config.port, threadOwners: config.threadOwners, tunnelIps: config.tunnelIps } }));
  app.put('/api/settings', async (req, reply) => {
    try {
      const s = updateSettings(req.body ?? {});
      audit(req, 'settings', 'save', 'ok');
      return { settings: s };
    } catch (e: any) {
      return reply.code(400).send({ error: e.message });
    }
  });
  app.get('/api/layout', async (req) => {
    const r = stmt('SELECT v FROM settings WHERE k=?').get(`layout.${req.session!.userId}`) as { v: string } | undefined;
    return r ? JSON.parse(r.v) : null;
  });
  app.put('/api/layout', async (req, reply) => {
    const s = JSON.stringify(req.body ?? null);
    if (s.length > 200000) return reply.code(413).send({ error: L('Layout too large', 'Layout zu groß') });
    stmt('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(`layout.${req.session!.userId}`, s);
    return { ok: true };
  });
  app.get('/api/audit', async () => stmt('SELECT * FROM audit ORDER BY id DESC LIMIT 200').all());
  registerDashboardRoutes(app, audit);

  // ---------- WebSocket ----------
  app.register(async (f) => {
    f.get('/api/ws', { websocket: true }, (socket, req) => {
      const origin = req.headers.origin;
      if (!req.session || (origin && new URL(origin).host !== req.headers.host)) {
        socket.close(4401, 'unauthorized');
        return;
      }
      const client = hub.add((s) => socket.send(s), () => socket.readyState === 1);
      socket.send(JSON.stringify({ t: 'hello', ts: Date.now(), user: req.session.user }));
      socket.on('message', (raw: Buffer) => {
        if (raw.length > 8192) return;
        try {
          const m = JSON.parse(raw.toString());
          if (Array.isArray(m.sub)) hub.subscribe(client, m.sub);
          if (Array.isArray(m.unsub)) hub.unsubscribe(client, m.unsub);
          if (m.logFilter !== undefined) {
            const f = m.logFilter;
            if (!f) client.logFilter = undefined;
            else {
              const cats: string[] | null = Array.isArray(f.cats) && f.cats.length ? f.cats : null;
              const minSev = Number(f.minSev ?? 0);
              const text = typeof f.q === 'string' && f.q ? f.q.toLowerCase().slice(0, 100) : null;
              client.logFilter = (r: any) => (!cats || cats.includes(r.category)) && r.severity >= minSev && (!text || r.message.toLowerCase().includes(text) || (r.app ?? '').toLowerCase().includes(text));
            }
          }
          if (m.t === 'ping') socket.send(JSON.stringify({ t: 'pong', ts: Date.now() }));
        } catch { /* ignore */ }
      });
      // Check the session periodically (logout/expiry ends the stream)
      const check = setInterval(() => {
        if (!auth.getSession(req)) socket.close(4401, 'session expired');
      }, 60000);
      socket.on('close', () => {
        clearInterval(check);
        hub.remove(client);
      });
    });
  });
}
