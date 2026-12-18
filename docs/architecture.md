# Architecture

## Overview

```
                      Browser (LAN)
                           │  HTTP + WebSocket :8765 (session cookie, CSRF token)
┌──────────────────────────▼───────────────────────────┐
│ cc-app  — Node.js 24, uid/gid 99, no capabilities     │◄── /host/proc (ro)      CPU, memory, network, connections per namespace
│  • Fastify: REST /api/*, WebSocket /api/ws            │◄── /host/cgroup (ro)    CPU/memory/IO per container and VM
│  • collector scheduler                                │◄── /host/emhttp (ro)    Unraid disks, SMART, array, shares
│  • log pipeline, Geo-IP, security, alert engine       │◄── /host/syslog (ro)    system log
│  • SQLite (node:sqlite, WAL, FTS5) in /data           │◄── /host/npm (ro)       reverse-proxy logs and hosts (optional)
│  • serves the built React app                         │◄── /host/libvirt (ro)   VMs via the read-only socket
└────────┬───────────────────────────────┬─────────────┘◄── /host/notifications  Unraid notifications
         │ network cc-docker (internal)  │ network cc-net
┌────────▼──────────────┐  ┌─────────────▼──────────────────────────────────┐
│ cc-socket-proxy       │  │ cc-agent — root, cap_drop ALL                   │
│ linuxserver/          │  │            + DAC_READ_SEARCH + PERFMON          │
│ socket-proxy          │  │  • RAPL power        ◄── /sys/.../powercap       │
│ GET + start/stop/     │  │  • intel_gpu_top     ◄── /dev/dri (optional)     │
│ restart only          │  │  • AdGuard query log ◄── appdata (optional)      │
│ docker.sock (ro)      │  │  • ntfy delivery     ◄── Unraid notification     │
└───────────────────────┘  │                          agent (topic stays here)│
                           │  no host /proc, no published port               │
                           └─────────────────────────────────────────────────┘
```

## Technology

| Layer | Choice | Why |
|---|---|---|
| Backend | Node.js 24, TypeScript, Fastify 5, `@fastify/websocket` | One language for both ends; low memory; good at many concurrent file tails and sockets; JSON-schema validation |
| Database | SQLite via the built-in `node:sqlite` (WAL, FTS5) | No native modules, no extra service; full-text search for logs |
| Time series | In-memory ring buffer (1 h of raw values) + 1-minute (8 days) and 15-minute (400 days) rollups in SQLite | Instant 1 h–30 d views, small database |
| Real time | WebSocket with topic subscriptions | Clients subscribe only to what the current page shows |
| Bundling | esbuild (server), Vite (web) | Single JS file at runtime, no `node_modules` in the image |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, zustand, react-router | Design tokens as CSS variables, small state stores |
| Charts and map | Apache ECharts 6 (canvas), own canvas sparklines | Smooth live updates, heatmaps, and an offline world map in one library |
| Geo-IP | DB-IP City Lite (`.mmdb`), own reader with positional reads and an LRU cache | Offline, no account; the 125 MB file is not loaded into memory |
| Docker access | linuxserver/socket-proxy | Only read access and start/stop/restart |
| VM access | `virsh -r` over libvirt's read-only socket | libvirt enforces read-only |

## Backend modules

```
server/src/
  index.ts            start-up, static files, maintenance
  config.ts           environment variables
  i18n.ts             server-side texts (English/German)
  db/                 schema, helpers
  core/               hub (pub/sub to WebSocket clients), scheduler, history (rollups), settings,
                      source registry (state + reason per data source), status bar, file tail
  collectors/         system (CPU, memory, sensors, GPU, power), storage, docker, network, vms
  logs/               classifier, pipeline (grouping, anomalies, FTS), sources (syslog, containers, NPM, notifications)
  access/             NPM access log parser, Geo-IP (MMDB reader, DB download), connection tracking
  security/           security events and overview
  alerts/             rule engine, notification channels
  services/           availability checks, proxy hosts, DNS statistics, backup, schedules
  api/                authentication, REST routes, WebSocket
  agent/              entry point of cc-agent
```

**Collector contract:** each collector registers its sources with a label, polls at a configurable interval and reports `ok`, `degraded`, `unavailable` (with a reason) or `error`. Failures back off exponentially. Sources are marked `stale` when the last success is older than three intervals. The UI derives its loading/empty/unavailable/error/stale states only from this information.

**Default intervals:** CPU, memory, network and containers 2 s · sensors, GPU and power 3 s · connections 5 s · disks/SMART 30 s · VMs 10 s · service checks 30 s · ping 10 s · logs continuously.

## Data model (SQLite, `/data/commandcenter.db`)

| Table | Content | Retention (default) |
|---|---|---|
| `users`, `sessions` | admin account (scrypt hash), sessions (token hash, CSRF token, expiry) | – |
| `settings`, `secrets`, `meta` | runtime settings and layouts, encrypted secrets, internal markers | – |
| `series`, `metrics_1m`, `metrics_15m` | metric rollups (avg/min/max) | 8 days / 400 days |
| `logs`, `logs_fts` | log entries with category, severity, fingerprint, count | 14 days or 500,000 rows |
| `access`, `conn_seen` | proxy accesses with geolocation, seen public connections | 90 days |
| `dns_1m`, `dns_top` | AdGuard aggregates | 30 days |
| `alert_rules`, `alerts` | rule overrides, alert history | 180 days |
| `service_checks` | availability samples | 30 days |
| `security_events`, `ports_seen`, `audit` | security observations, listening ports, audit log | 90 days |

## API

All endpoints except `/api/health`, `/api/auth/state`, `/api/auth/login`, `/api/auth/setup` and `/api/auth/setup/check` require a session. Write requests additionally require the `X-CSRF-Token` header and a matching `Origin`.

| Area | Endpoints |
|---|---|
| Auth | `GET /api/auth/state` · `POST /api/auth/setup` · `POST /api/auth/setup/check` · `POST /api/auth/login` · `POST /api/auth/logout` · `POST /api/auth/password` · `GET/DELETE /api/auth/sessions` |
| Overview | `GET /api/status` · `GET /api/sources` · `GET /api/history?series=a,b&range=1h\|6h\|24h\|7d\|30d` |
| Hardware/Storage | `GET /api/hardware` · `GET /api/storage` · `GET /api/storage/smart/:name` |
| Network | `GET /api/network` · `GET /api/network/connections` · `GET /api/traffic?range=` · `GET /api/traffic/containers?range=` |
| Docker/VMs | `GET /api/docker/containers` · `GET /api/docker/containers/:id` · `GET /api/docker/containers/:id/logs?tail=` · `POST /api/docker/containers/:id/start\|stop\|restart` · `GET /api/vms` |
| Logs | `GET /api/logs?q=&cat=&sev=&from=&to=&source=&app=&before=&after=&limit=&anomaly=1` · `GET /api/logs/stats?range=` · `GET /api/logs/export?format=csv\|json&…` |
| Geo | `GET /api/geo?range=live\|1h\|24h\|7d\|30d&dir=in\|out\|both` · `GET /api/geo/ip/:ip` · `GET /api/geo/db` · `POST /api/geo/db/update` |
| Security/Alerts | `GET /api/security` · `GET /api/alerts` · `POST /api/alerts/:id/ack\|archive` · `GET/PUT /api/alerts/rules` · `GET/PUT /api/channels` · `POST /api/channels/:id/test` |
| Services | `GET /api/services?range=` · `GET /api/dns?range=` · `GET /api/backup` · `GET /api/schedules` · `GET /api/notifications` |
| Settings | `GET/PUT /api/settings` · `GET/PUT /api/layout` · `GET /api/audit` |

**WebSocket** `/api/ws`: the client sends `{"sub": ["cpu", "mem", …]}` and receives `{"t": "batch", "items": [{"t": topic, "ts": …, "d": payload}]}` frames (bundled every 120 ms). Topics: `status`, `cpu`, `mem`, `membudget`, `sensors`, `gpu`, `power`, `net`, `conns`, `conns.summary`, `ping`, `diskio`, `storage`, `docker`, `vms`, `services`, `dns`, `alerts`, `notifications`; append-only topics: `logs`, `events`, `geo.live`, `alerts.new`, `security.event`. A server-side log filter can be set with `{"logFilter": {"cats": [...], "minSev": 2, "q": "text"}}`.

## Security model

- **First-run setup token** printed to the container log; only it allows creating the account.
- **Passwords:** scrypt (N=2^15, r=8, p=1); login throttling per IP (5 attempts per 15 minutes, then exponential lockout); failed logins appear in the Security Center.
- **Sessions:** 256-bit random token, stored only as SHA-256; cookie `HttpOnly`, `SameSite=Strict`, `Secure` on HTTPS.
- **CSRF:** SameSite=Strict, double-submit token header and Origin check for every write request; the WebSocket upgrade checks the Origin.
- **XSS:** React escaping, no `dangerouslySetInnerHTML`, strict Content Security Policy (`script-src 'self'`), `X-Frame-Options: DENY`.
- **LAN only by default:** requests from public addresses (or with a public `X-Forwarded-For`) are rejected unless `CC_ALLOW_PUBLIC=true`.
- **Least privilege:** see [unraid-setup.md](unraid-setup.md#why-three-containers).
- **Secrets:** encrypted with AES-256-GCM (key in `/data/secret.key`, mode 0600), masked in API responses; the ntfy topic stays inside `cc-agent`.
- **No automatic blocking.** Write actions (container actions, settings, rules) are recorded in the audit log.

## Frontend structure

```
web/src/
  i18n/            t()/tn() and dictionaries (English source text, German translations per area)
  lib/             REST client, WebSocket store, history hook, formatting, chart theme, preferences
  components/ui/   design-system components (Panel, Pill, Value, TimeSeries, DataTable, Drawer, …)
  components/domain/ shared domain components (thread heatmap, RAM budget, disk row, alert card, log line)
  shell/           status bar, sidebar, command palette, layout, sign-in
  pages/           one directory per area
  styles/          design tokens (CSS variables) and component styles
```

The visual language is specified in [design/design-system.md](design/design-system.md); tokens live in `web/src/styles/tokens.css`.
