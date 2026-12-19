// Unraid Command Center – server entry point.
import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import fstatic from '@fastify/static';
import { config } from './config.js';
import { openDb, getDb } from './db/db.js';
import { settings } from './core/settings.js';
import { ensureAgentKey } from './core/agent.js';
import { stopAll } from './core/scheduler.js';
import { flushNow, pruneHistory } from './core/history.js';
import { startStatus } from './core/status.js';
import { startSystem } from './collectors/system.js';
import { startStorage } from './collectors/storage.js';
import { startDocker } from './collectors/docker.js';
import { startNetwork } from './collectors/network.js';
import { startVms } from './collectors/vms.js';
import { initPipeline, pruneLogs } from './logs/pipeline.js';
import { startLogSources } from './logs/sources.js';
import { startGeo } from './access/geo.js';
import { startAccess, pruneAccess } from './access/access.js';
import { startSecurity, pruneSecurity } from './security/engine.js';
import { startAlerts, pruneAlerts } from './alerts/engine.js';
import { startServices, pruneServices } from './services/services.js';
import { initAuth, pruneSessions } from './api/auth.js';
import { registerRoutes } from './api/routes.js';
import { pruneDashboards } from './dashboards/index.js';
import { errMsg } from './util/misc.js';
import { L } from './i18n.js';

async function main() {
  console.log(`[cc] Unraid Command Center ${config.version} starting (Node ${process.version}, TZ=${process.env.TZ ?? '-'})`);
  openDb();
  settings();
  ensureAgentKey();
  initPipeline();
  initAuth();

  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: config.trustProxy });
  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: 16384 } });
  registerRoutes(app);

  // Frontend (SPA)
  if (fs.existsSync(path.join(config.webDir, 'index.html'))) {
    await app.register(fstatic, {
      root: config.webDir,
      wildcard: false,
      maxAge: '1y',
      immutable: true,
      setHeaders: (res, p) => {
        if (p.endsWith('index.html')) {
          const r = res as any;
          if (typeof r.setHeader === 'function') r.setHeader('Cache-Control', 'no-cache');
          else if (typeof r.header === 'function') r.header('Cache-Control', 'no-cache');
        }
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: L('Not found', 'Nicht gefunden') });
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
    });
  } else {
    console.warn(`[cc] No frontend found at ${config.webDir} – serving the API only.`);
  }
  app.setErrorHandler((err, req, reply) => {
    const code = (err as any).statusCode ?? 500;
    if (code >= 500) console.error('[cc] Error', req.method, req.url, errMsg(err));
    reply.header('Cache-Control', 'no-store').code(code).send({ error: code >= 500 ? L('Internal error', 'Interner Fehler') : (err as Error).message });
  });

  await app.listen({ port: config.port, host: config.host });
  console.log(`[cc] HTTP listening on :${config.port}`);

  // Collectors (order: base data first)
  const start = async (name: string, fn: () => unknown) => {
    try {
      await fn();
    } catch (e) {
      console.error(`[cc] Starting ${name} failed: ${errMsg(e)}`);
    }
  };
  await start('system', startSystem);
  await start('storage', startStorage);
  await start('docker', startDocker);
  await start('vms', startVms);
  await start('network', startNetwork);
  await start('geo', startGeo);
  await start('security', startSecurity);
  await start('logs', startLogSources);
  await start('access', startAccess);
  await start('services', startServices);
  await start('alerts', startAlerts);
  await start('status', startStatus);

  // Hourly maintenance
  const maintain = () => {
    try {
      const r = settings().retention;
      pruneHistory(r.metrics1mDays, r.metrics15mDays);
      pruneLogs(r.logsDays, r.logsMaxRows);
      pruneAccess(r.accessDays);
      pruneSecurity(r.accessDays);
      pruneAlerts(r.alertsDays);
      pruneServices(30);
      pruneSessions();
      pruneDashboards();
      getDb().exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA optimize;');
    } catch (e) {
      console.error('[cc] Maintenance failed', errMsg(e));
    }
  };
  setTimeout(maintain, 60000);
  setInterval(maintain, 3600e3);

  const shutdown = async () => {
    console.log('[cc] shutting down …');
    stopAll();
    try {
      flushNow();
    } catch { /* ignore */ }
    await app.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

process.on('unhandledRejection', (e) => console.error('[cc] unhandledRejection', errMsg(e)));
main().catch((e) => {
  console.error('[cc] Startup failed', e);
  process.exit(1);
});
