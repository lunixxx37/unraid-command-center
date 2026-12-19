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
  dashboards/         Custom Dashboard storage, validation, image assets and REST routes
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
| `dashboards`, `dashboard_versions`, `dashboard_assets` | Custom Dashboards (saved document, draft, soft delete), the last saved versions, background images by hash | soft-deleted: 7 days · versions: last 10 · unreferenced images: 24 h |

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
| Custom Dashboard | `/api/dashboards…`, see [Custom Dashboard › REST API](#rest-api) |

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
  features/        larger features with their own module tree (features/dashboards: Custom Dashboard)
  styles/          design tokens (CSS variables) and component styles
```

The visual language is specified in [design/design-system.md](design/design-system.md); tokens live in `web/src/styles/tokens.css`.

## Custom Dashboard

The user guide is [custom-dashboard.md](custom-dashboard.md); the binding design specification is [design/custom-dashboard.md](design/custom-dashboard.md). This section describes how the feature is built.

### Modules

```
server/src/dashboards/
  types.ts            server copy of the document contract (kept in sync with web model/types.ts by hand)
  limits.ts           limits, per-route body limits, id formats, retention and upload quotas
  validate.ts         validateDoc / validatePrefs: structure, types, ranges, lengths, colours, ids, limits
  assets.ts           data-URL decoding, file-signature sniffing, image dimensions, sha256 storage
  store.ts            per-user rows: create, draft, save, versions, soft delete, restore, prefs, purge
  routes.ts           REST routes, each with its own body limit; audit entries for discrete actions

web/src/features/dashboards/
  model/              document types, ids, colours, presets, deriveTheme, defaults, normalisation
                      (validate.ts), migrations, id remapping, Markdown tokenizer, curated icons
  layout/             width scaling, compaction, Tablet/Mobile derivation, layout checks
  templates/          the eight templates as JSON in the export format
  presets.json        theme preset values (colour data lives in JSON/CSS, never in .ts files)
  data/               shared data hooks: history, REST, sources, range resolution, throttling
  widgets/            registry.ts, availability resolver, common building blocks, one folder per category
  render/             DashboardRenderer, ThemeRoot, SectionView, GroupView, ItemsGrid, WidgetFrame
  editor/             EditorPage, store (zustand) with ops/history/persistence/mirror/conflict,
                      canvas/ (chrome layer), library/, properties/, toolbar/, layout/ (panels, Arrange view)
  manage/             DashboardsPage (route), management screen, cards, blueprints, view mode,
                      switcher, import review, import/export
  present/            PresentationShell, control pill, rotation, root size, overlays
  client.ts           typed REST client; summary.ts: shell summary store, 30 s poll, BroadcastChannel
```

`DashboardsPage` handles every `/dashboards` URL through query parameters (`d`, `mode=edit`, `present=1`, `rotate=1`, `view=all`, `range`), so switching dashboards or modes does not remount the page. The editor is a separate lazy chunk; view mode and presentation do not import the editor store (they read an open draft through `editorBridge.ts`).

Changes outside the feature folder: the dark token block in `styles/tokens.css` also matches `[data-theme="dark"]`; `lib/chartTheme.ts` provides a scoped `ChartThemeProvider`; `lib/series.ts` gained the 6 h range and returns the per-bucket maximum; `shell/` has a non-persistent sidebar override, a `presenting` state, a nav badge slot and the shared wall-display hook `useWallDisplay`; `components/ui/` gained the editor primitives (Popover, Menu, Select, Slider, Stepper, ColorField, IconPicker, …), a modal registry and toast actions.

### Data model (format `ucc-dashboard`, version 1)

```
DashboardDoc
├── format: 'ucc-dashboard', v: 1
├── range               default time range (1h | 6h | 24h | 7d | 30d)
├── autoArrange         vertical compaction on/off
├── cols                { desktop: 8|12|16|24, tablet: 6|8, mobile: 2|4 }
├── design              preset, base (dark|light), 7 role colours, pins, raster dots, background
│                       (solid | gradient | image asset reference), radius, shadow, border, gap, outer,
│                       padding, font, numbers, sizeScale, titleStyle, valueSize, headerDensity,
│                       width, maxWidth, align, sectionSpacing, sidebar, foldGuide
├── presentation        scale, clock, clockPos
├── sections[]          id, title, headerStyle, collapsible, collapsedByDefault, background, hiddenOn,
│   └── items[]         widget: id, type, title, description, header, link, locked, variant, settings, appearance
│                       group:  id, label, bracket, bracketColor, appearance, members[] (widgets only)
└── layouts             desktop (always) · tablet | null · mobile | null (null = Auto)
                        entries keyed by item id: x, y, w, h, hidden, isNew; members relative to their group
```

- Name and default flag are metadata, not part of the document. Metadata also carries `savedRev` (increases with each Save) and `draftRev` (increases with each stored draft; 0 = no draft).
- Ids are a prefix (`d_`, `s_`, `w_`, `g_`) plus 24 hex characters from `crypto.getRandomValues`; `crypto.randomUUID` and `crypto.subtle` are not used because they do not exist over plain HTTP. Every copy (duplicate, paste, import, "save mine as a copy") creates new ids and remaps references.
- Colours are stored as hex or `rgb()` (fixed) or as `role:<role>` / `series:<n>` references that follow the theme.
- Widget settings are a free object whose keys and values are defined by the widget type's setting list; normalisation drops unknown or mistyped values.
- Older documents are upgraded by `model/migrate.ts`; a file with a newer format version is rejected.

### Storage

| Table | Columns (abridged) | Notes |
|---|---|---|
| `dashboards` | `id`, `user_id`, `name`, `is_default`, `saved`, `saved_rev`, `saved_at`, `draft`, `draft_rev`, `draft_at`, `created`, `template`, `deleted_at`, `sort` | One row per dashboard and user. A partial unique index allows one default per user. Delete sets `deleted_at` (soft delete); rows are purged after 7 days |
| `dashboard_versions` | `dashboard_id`, `rev`, `saved_at`, `doc`, `cause` | Written on every Save; the last 10 per dashboard are kept. `cause` is a code such as `before-reset-template` |
| `dashboard_assets` | `hash`, `type`, `bytes`, `created` | Background images by sha256 of their bytes (JPEG, PNG, WebP). Unreferenced images older than 24 h are purged |
| `settings` key `dashprefs.<userId>` | JSON | Rotation list and interval, own presets |

The hourly maintenance job purges soft-deleted dashboards and unreferenced assets. Saving a draft that equals the saved version clears the draft.

### REST API

All routes require a session; write routes require the CSRF header. Every route scopes by the signed-in user.

| Route | Body limit | Purpose |
|---|---|---|
| `GET /api/dashboards/summary` | – | id, name, default flag, draft flag and revisions of every dashboard (no documents); used by the shell and the 30 s revision poll |
| `GET /api/dashboards` | – | All dashboards with metadata and saved documents |
| `GET /api/dashboards/deleted` | – | Soft-deleted dashboards still restorable (metadata only) |
| `POST /api/dashboards` | 256 KiB | Create (new, template, duplicate or import) with a client-generated id |
| `GET /api/dashboards/:id` | – | Metadata, saved document and draft |
| `PATCH /api/dashboards/:id` | 64 KiB | Rename, set as default |
| `DELETE /api/dashboards/:id` · `POST /api/dashboards/:id/restore` | – | Soft delete · restore |
| `PUT /api/dashboards/:id/draft` | 256 KiB | Store the draft; `409` when `baseDraftRev` no longer matches |
| `DELETE /api/dashboards/:id/draft[?baseDraftRev=n]` | – | Discard the draft, optionally only if it is still revision `n` |
| `POST /api/dashboards/:id/save` | 256 KiB | Save the document as the new saved version; `409` when `baseSavedRev` no longer matches |
| `GET /api/dashboards/:id/versions` · `GET /api/dashboards/:id/versions/:vid` | – | Saved versions |
| `GET/PUT /api/dashboards/prefs` | 64 KiB | Rotation and own presets |
| `POST /api/dashboards/assets` | 1 MiB + 64 KiB | Upload a processed background image (data URL, at most 1 MiB, 8192 px per side); quota 60 new images or 16 MiB per user and 24 h (`429`), 256 MiB in total (`507`) |
| `GET /api/dashboards/assets/:hash` | – | Serve an image with the sniffed content type, `nosniff` and `Cache-Control: private, immutable` |

Documents are validated on every write (`validateDoc`) and limited to 192 KiB after validation; a document that references a missing asset is rejected. Audit entries are written for save, delete, restore, import and set default; drafts are not audited.

### Rendering and theme scoping

One component, `DashboardRenderer`, renders a dashboard everywhere: editor canvas, Preview, view mode, presentation, version preview and the library preview (through `WidgetFrame`). Two flags control behaviour:

| Where | `interactive` (tooltips, legends, zoom) | `navigable` (links, header arrow) |
|---|---|---|
| Editor canvas, library preview, version preview | off | off |
| Preview | on | off |
| View mode | on | on |
| Presentation | on | off |

- **Grid.** Each section is a react-grid-layout v3 `GridLayout` with a fixed column count per device; a group is one grid item that contains a nested grid. Free placement uses no compactor with collision prevention. Pointer maths go through `createScaledStrategy(z)` with the editor zoom.
- **Widgets.** `widgets/registry.ts` collects the type definitions of all categories. A type defines its sizes, variants, settings, data sources and content component. `WidgetFrame` draws everything around the content: header, title rules, appearance, range pill, live dot, header arrow, availability states (checking skeleton, hatched unavailable block, error with retry), an error boundary per widget, and the critical glow in presentation.
- **Availability.** `resolveAvailability` decides per widget instance: checking (until `/api/sources` has answered), available, limited, not available on this server, or not collected. It uses the source list and payload quality fields only; nothing is specific to one server.
- **Theme.** `ThemeRoot` sets `data-theme` (the preset's dark or light base), `data-cd-preset` and the output of `deriveTheme(design)` as inline `--cc-*` values on the dashboard root. `deriveTheme` computes concrete `#rrggbb` / `rgb()` strings (never `var()` or `color-mix()`), because chart code parses them. Status, hatching and temperature tokens are never written. Alias tokens (map colours, popover and dialog shadows, focus ring) are re-declared on `.cd-root` so they resolve against the dashboard's values.
- **Charts.** `ChartThemeProvider` reads the chart theme from its own host element with `getComputedStyle` and provides it through context; every dashboard root (and every widget with its own colours) has one, keyed by a debounced design revision. Two differently themed dashboards can therefore be mounted at once (rotation cross-fade). The app root has a default provider, so other pages are unchanged. Tooltips of dashboard content render into a portal inside the dashboard root and follow its theme; editor chrome, dialogs and toasts keep the app theme.
- **Scale.** The editor zoom is a `transform: scale()` on the sheet (CSS `zoom` broke ECharts hit-testing). The size scale applies only in presentation, through a pixel root font size: `PresentationShell` sets `data-cd-present` and `--cd-root-px` on `<html>`, computed for Fit screen from the measured content height.
- **Editor chrome** (outlines, handles, tags, action bar, marquee, guides, grid overlay) is a sibling layer outside the themed and scaled element, positioned from measured rectangles, so it keeps the app's colours and size.

### Editor store, undo and autosave

- A module-level zustand store (`editor/store.ts`) holds the document, selection, undo history and save state. It survives remounts of the route (language switch, sign-in page) and is cleared only on an explicit exit; it resets when a different user signs in.
- All edits go through pure functions in `editor/ops.ts` that return the same object when nothing changes. Undo keeps immutable documents with structural sharing, at most 100 steps, and coalesces continuous input within 500 ms.
- `editor/persistence.ts` stores the draft (`PUT …/draft`) 1.5 s after the last change, at the latest after 10 s, and on tab hide or close (`fetch` with `keepalive`, best effort). It never stores a draft while a Save runs, and serialises saves.
- `editor/mirror.ts` writes the draft to `localStorage` (`ucc.cd.draft.<user>.<dashboard>`) when input rests, together with the revisions it is based on.
- `editor/conflict.ts` decides on open and on every poll whether to load the server draft, store the local mirror, or show a conflict ("Changed elsewhere", "A draft from this browser differs"). Remote saves are detected by the 30 s summary poll and, in the same browser, at once through a `BroadcastChannel`.
- The leave guard uses react-router's `useBlocker`; it ignores changes inside the editor URL (`present`, `range`).

### Import security

- The file (at most 1.5 MiB) is parsed in the browser and passed through `parseExportFile` → `migrate` → `normalizeDoc`. Every field is checked and normalised; unknown keys are dropped; prototype keys are ignored; unknown widget types are kept as placeholders.
- All ids are regenerated and references remapped before anything is sent to the server.
- User text is always rendered as text. Markdown is tokenised into React elements by a small hand-written parser; there is no `innerHTML` and no `dangerouslySetInnerHTML`. Links are allowed only for absolute `http:`, `https:` and `mailto:` addresses and open with `rel="noopener noreferrer"`. Chart tooltips are built as DOM nodes with `textContent`.
- External image addresses are removed. An embedded image must be JPEG, PNG or WebP by file signature, at most 1 MiB, 8192 px per side and 16 megapixels by its header; it is decoded and re-encoded through the editor's image pipeline (at most 3840 px) before it is uploaded as an asset. Its focal point (`focusX` / `focusY`, both or neither) and zoom are clamped like every other number.
- Bidi-override and zero-width characters are stripped from names and single-line texts on both client and server.
- The server validates the document again with its own validator and limits, independent of the client.
