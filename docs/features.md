# Features

Status legend: **Available** – implemented and in daily use · **Experimental** – works, limited testing · **Planned** – not implemented yet.

Everything the dashboard shows comes from a real data source. When a value cannot be measured, the UI shows a hatched "unavailable" state with the reason; it never estimates or invents values. *Settings › Data sources* lists every source with its state.

## Status bar

Always visible: server name and IP, overall state (highest active alert level), uptime, CPU temperature, GPU temperature (with its source), running/total containers, active connections, critical alerts, live/paused state and the server clock. Clicking a cell opens the matching area. **Available**

## Overview

- Widget grid (react-grid-layout) with 24 widgets: KPI tiles (CPU, RAM, network, storage, workloads, temperatures, power, clock), charts (system load, network), RAM budget, thread heatmap, Geo summary, disks, top containers, VMs, iGPU, active alerts, event stream, service uptime, DNS, security state, next scheduled tasks. **Available**
- Edit mode (`E`): drag, resize, hide, add from a catalogue with live previews, per-widget settings, layouts per screen size, reset to default. **Available**
- Wall/kiosk profile (`F` or `?kiosk=1`): no sidebar, larger scale for 2560 and 3840 px screens, burn-in protection, wake lock. **Available**

## Custom Dashboard

Build your own dashboards from 51 widgets. **Available** (beta, since 0.2.0). Full guide: [custom-dashboard.md](custom-dashboard.md).

- Eight starting points: Blank, Main Overview, Network Monitoring, Hardware Monitoring, Security Dashboard, Docker Overview, Minimal Dashboard and Full Screen NOC Dashboard. **Available**
- Editor with widget library (search, categories, live preview, "available on this server only"), a canvas that shows the real widgets with live data, sections, groups, an Outline tree and a properties panel per widget (general, appearance, data, visualization). Complete keyboard operation. **Available**
- Separate layouts for Desktop, Tablet and Mobile; Tablet and Mobile are derived automatically until you customise them. **Available**
- Design mode with seven theme presets (Midnight Dark, Cyber Blue, Aurora, Minimal Dark, High Contrast, Clean Light, NOC Command Center), seven colour roles, style, layout and background (solid, gradient, or an uploaded image up to 3840 px and 1 MiB after processing, placed by fit, focal point and zoom, also by dragging it on the canvas); a dashboard-wide widget opacity (20–100 %) with optional frosted glass, so the background shows through every widget at once; own presets. Status colours and the "unavailable" hatching cannot be themed. **Available**
- Drafts are stored automatically and mirrored in the browser; viewers see the saved version until Save. Undo/redo (100 steps), the last 10 saved versions, conflict handling between tabs and devices, a leave guard. **Available**
- Presentation mode for wall displays: no app chrome, fullscreen, rotation through several dashboards with progress line, clock overlay, burn-in protection, critical alert banner. **Available**
- Export and import as JSON with an inline review; imported files are treated as data only. **Available**
- VRAM, GPU power and GPU fan widgets are part of the catalogue but are **not collected** yet; they show the unavailable state. Dragging widgets between sections and sharing dashboards between users are **Planned**.

## Hardware

- CPU: total and per-thread utilisation, clock, load average, governor, iowait, package power (RAPL), history up to 30 days, per-thread history heatmap. **Available**
- Thread ownership: derived from VM vCPU pinning (exclusive threads marked), overridable with `CC_THREAD_OWNERS`. **Available**
- Memory: used/available/cache/buffers, ZFS ARC with hit ratio, RAM budget comparing VM reservations, ARC maximum and container limits against physical memory, warning when there is no swap. **Available**
- Sensors: all hwmon sensors (CPU package and cores, board, NVMe, ACPI) with min/max and history; custom names for unnamed board sensors. **Available**
- Fans: shown only if the host exposes fan sensors. Many boards do not (missing driver). **Available** (data-dependent)
- Intel integrated GPU: frequency (actual/requested/max), RC6 residency, engine utilisation via `intel_gpu_top`, throttle reasons, SR-IOV virtual functions. **Available**
- GPUs passed through to a VM: detected from libvirt and named via `pci.ids`; shown as "no host telemetry". **Available**
- NVIDIA/AMD GPU telemetry on the host (nvidia-smi, amdgpu sysfs). **Planned**

## Storage

- Array, pools (ZFS mirror detection) and devices grouped as in Unraid, device type glyphs (HDD, SSD, NVMe, flash), temperature, fill level with 80/90 % marks, live read/write rates, power-on hours, error counters. **Available**
- SMART: parsed from Unraid's own SMART cache (no extra disk access, disks are not woken); critical attributes highlighted. **Available**
- Parity check: progress, speed, estimated time left, errors, last result. **Available**
- Shares: storage policy, pool, free space on the target. Per-share used size is **Planned** (Unraid only reports the target device).

## Network

- Live download/upload for any interface, link speed and utilisation, errors and drops. **Available**
- Latency and packet loss (ICMP) to the gateway, DNS server and the internet, with history. **Available**
- Active connections across the host and every container namespace with direction, scope (LAN/public), service mapping, filters and search. **Available**
- Bytes per connection: not available (would require enabling conntrack accounting, which the Command Center does not change). Shown as unavailable.
- Listening ports with "new" markers. **Available**

## Traffic

- History for 1 h / 6 h / 24 h / 7 d / 30 d, totals per range, top consumers by container, VM and interface, share over time. **Available**
- Containers using the host network cannot be separated from host traffic; this is shown explicitly. **Available**

## Geo Map

- Offline world map (ECharts + Natural Earth borders), no map tiles or external requests. **Available**
- Kinds of origins, each with its own marker and line style: HTTP accesses through Nginx Proxy Manager, direct inbound connections, outbound connections (off by default), approximate locations (country only), and "origin hidden" for traffic behind a configured tunnel. **Available**
- Live light trails, time ranges, top countries, top IPs, per-IP details, outbound targets per container. **Available**
- Private addresses are never geolocated. Geolocation uses the local DB-IP City Lite database; no IP address is sent to any service. **Available**

## Docker

- Cards and table: state, health, image, CPU, memory against the limit, network rates, uptime, restarts, ports, IP addresses. **Available**
- Details: mounts, networks, environment variable names (never values), capabilities, logs with search, resource history. **Available**
- Actions: start, stop, restart with confirmation; protected containers require typing the name; the Command Center cannot stop itself. All actions are recorded in the audit log. **Available**

## VMs

- All libvirt domains with state, vCPU count and pinning, memory reservation, CPU, network and disk I/O, disks, network interfaces and passed-through devices. Read-only. **Available**
- "What if" memory check before starting a stopped VM. **Available**

## Log Center

- Sources: syslog, container logs (rate-limited), Docker events, Nginx Proxy Manager error logs, Unraid notifications, the Command Center's own audit events. **Available**
- Automatic categories (system, kernel, Docker, network, authentication, SSH, firewall, application, Unraid, hardware) and severities (DEBUG … CRITICAL). **Available**
- Live stream with pause-on-scroll, grouping of repeated messages (×n), full-text search (SQLite FTS5) with `source:`, `cat:`, `level:` filters, time histogram, detail drawer with context, CSV/JSON export. **Available**
- Anomaly hints: new message types after a learning period and unusual rates per category. **Experimental**
- Firewall category: Unraid does not log packet-filter events; the category is shown as unavailable. **Available**

## Security

- State in three levels (calm / watch / act) with a checklist instead of a misleading score. **Available**
- Failed and successful logins (SSH, WebGUI, Command Center), logins from public addresses, scanner patterns in proxy requests, 401/403 bursts, suspicious IPs, frequent sources, new listening ports. **Available**
- Observation only: the Command Center never blocks anything. **By design**

## Alerts and notifications

- Metric rules with warning/critical thresholds, duration and hysteresis (CPU, RAM, temperatures, disk usage, container memory, network, packet loss, latency). **Available**
- Event rules: container crash/OOM/unhealthy, service down (only for services that were reachable before), repeated failed logins, login from a public address, SMART issues, disk state, parity errors, outage detection after downtime. **Available**
- History, acknowledge, archive, flapping protection (one push per rule and subject per 30 minutes). **Available**
- Channels: ntfy (reuses Unraid's configured agent; the topic is never exposed), Discord webhook, Telegram bot, e-mail (SMTP); test button per channel. **Available**
- Muting and deleting custom rules. **Planned**

## Services

- Automatic TCP checks for every container with published ports, macvlan containers, the Unraid WebGUI, SSH and SMB, every reverse-proxy target, plus custom HTTP(S) URLs; 90-segment uptime bars for 24 h / 7 d / 30 d. **Available**
- Reverse-proxy hosts with reachability and dead-target hints. **Available**
- AdGuard Home statistics: queries, blocked share, top domains/blocked/clients, recent queries. **Available**
- Backup status (from Unraid notifications) and cron schedules in plain language with the next run. **Available**

## Settings, accessibility, languages

- All runtime settings in the UI; data source overview. **Available**
- Keyboard shortcuts (`?`), command palette (`Ctrl+K`), visible focus, reduced motion, high contrast support. **Available**
- English (default) and German. More languages: **Planned** (contributions welcome, see [development.md](development.md#translations)).
