<div align="center">

<img src="web/public/favicon.svg" alt="Unraid Command Center" width="72" height="72">

# Unraid Command Center

**A real-time command center for your Unraid server.**
Hardware, storage, network traffic, Docker containers, VMs, logs, Geo-IP access and security in one calm, dark, information-dense dashboard.

[![CI](https://github.com/lunixxx37/unraid-command-center/actions/workflows/ci.yml/badge.svg)](https://github.com/lunixxx37/unraid-command-center/actions/workflows/ci.yml)
[![Docker image](https://github.com/lunixxx37/unraid-command-center/actions/workflows/docker-build.yml/badge.svg)](https://github.com/lunixxx37/unraid-command-center/pkgs/container/unraid-command-center)
[![Latest release](https://img.shields.io/github/v/release/lunixxx37/unraid-command-center?include_prereleases&sort=semver)](https://github.com/lunixxx37/unraid-command-center/releases)
[![License: MIT](https://img.shields.io/github/license/lunixxx37/unraid-command-center)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Unraid%207.x%20%C2%B7%20linux%2Famd64-2b2b2b)

[Installation](docs/installation.md) ·
[Features](docs/features.md) ·
[Custom Dashboard](docs/custom-dashboard.md) ·
[Configuration](docs/configuration.md) ·
[Architecture](docs/architecture.md) ·
[FAQ](docs/faq.md) ·
[Discussions](https://github.com/lunixxx37/unraid-command-center/discussions)

</div>

https://github.com/user-attachments/assets/26ac2408-dc13-4a52-a991-3b803bca89e3

<p align="center"><sub>45-second tour, recorded live on a real Unraid server (personal names and addresses are masked).</sub></p>

> [!NOTE]
> **Status: beta (0.x).** The Command Center runs daily on the author's Unraid 7.3 server and is tested against real data, but it has not yet been tested on a wide range of hardware. Please report what does not work on yours.

---

## What it is

Unraid's WebGUI is excellent for *managing* a server. Unraid Command Center is built for *watching* it: a network-operations-style dashboard that shows at a glance what your server is doing, live, without extra agents on the host and without sending your data anywhere.

- **Live everything.** CPU per thread, memory, temperatures, disk I/O, network throughput, containers and VMs update every 2–3 seconds over WebSockets, with smooth, flicker-free charts.
- **History built in.** Metrics are rolled up into 1-minute and 15-minute buckets in SQLite, so 1 hour, 24 hours, 7 days and 30 days are always one click away.
- **Unraid-aware.** It reads Unraid's own state (array, parity check, SMART, shares, notifications, schedules) and understands VMs with pinned CPUs and passed-through GPUs.
- **Honest about gaps.** When something cannot be measured — a GPU passed through to a VM, fans without a driver, traffic of host-network containers — the UI says so and explains why. It never shows made-up values.
- **Read-only by design.** Host paths are mounted read-only, the dashboard runs as a non-root user without capabilities, and Docker is reached only through a filtered socket proxy.

It is designed for homelab users and Unraid owners who want a wall-screen-ready overview of their server, and for anyone who likes to know *why* their server is busy at 3 a.m.

### New in 0.2.0: Custom Dashboard (beta)

Build your own dashboards from 51 live widgets — system, GPU, storage, network, Geo-IP and security, Docker, logs and general building blocks. Start from one of seven templates or a blank sheet, arrange widgets in sections and groups with drag and drop, give Desktop, Tablet and Mobile their own layout, and restyle everything with seven theme presets or your own colours and background image. Edits are kept as an autosaved draft until you press Save, with undo, saved versions and conflict handling. Presentation mode turns any dashboard into a chrome-free wall display with optional rotation, and dashboards can be exported and imported as JSON. Widgets whose data does not exist on your server say so instead of showing made-up values. Read the [Custom Dashboard guide](docs/custom-dashboard.md).

| | |
|---|---|
| ![Custom Dashboard editor](docs/screenshots/custom-dashboard-editor.png) | ![Custom Dashboard in presentation mode](docs/screenshots/custom-dashboard-presentation.png) |
| **Editor** – widget library, canvas, properties (Clean Light preset) | **Presentation** – the NOC template on a wall display |

## Screenshots

Captured from a real installation (Intel i5-13500, 2 VMs, 33 containers). Host name, domains, addresses and disk serial numbers are masked.

| | |
|---|---|
| ![Overview](docs/screenshots/overview.png) | ![Hardware](docs/screenshots/hardware.png) |
| **Overview** – customizable widget grid, RAM budget | **Hardware** – per-thread heatmap with VM ownership |
| ![Geo Map](docs/screenshots/geo-map.png) | ![Docker](docs/screenshots/docker.png) |
| **Geo Map** – inbound access and outbound connections | **Docker** – live resources and safe actions |
| ![Storage](docs/screenshots/storage.png) | ![Network](docs/screenshots/network.png) |
| **Storage** – array, pools, SMART, live I/O | **Network** – throughput, latency, interfaces |

<details>
<summary>More screenshots: Traffic, Logs, Security, Alerts, Services, Settings</summary>

| | |
|---|---|
| ![Traffic](docs/screenshots/traffic.png) | ![Logs](docs/screenshots/logs.png) |
| **Traffic** – volume and top consumers | **Logs** – unified live log stream |
| ![Security](docs/screenshots/security.png) | ![Alerts](docs/screenshots/alerts.png) |
| **Security** – state, logins, scanners, ports | **Alerts** – rules with live values |
| ![Services](docs/screenshots/services.png) | ![Settings](docs/screenshots/settings.png) |
| **Services** – availability and reverse proxy hosts | **Settings** – every data source and its state |

</details>

## Features

| Area | What you get | Status |
|---|---|---|
| **Overview** | Drag-and-drop widget grid with 24 widgets, per-breakpoint layouts, wall-screen/kiosk profile | Available |
| **Custom Dashboard** | Your own dashboards from 51 widgets: templates, sections and groups, Desktop/Tablet/Mobile layouts, 7 theme presets and custom design, autosaved drafts with undo and versions, presentation mode with rotation, JSON import/export ([guide](docs/custom-dashboard.md)) | Available (beta) |
| **Hardware** | CPU total and per thread (with VM ownership from vCPU pinning), clock, load, package power (RAPL), all temperature sensors, RAM and ZFS ARC, RAM budget of VMs vs. host | Available |
| **GPU** | Intel iGPU frequency, RC6 and engine utilisation (`intel_gpu_top`), SR-IOV virtual functions; GPUs passed through to VMs are identified | Available (Intel); NVIDIA/AMD host telemetry planned |
| **Storage** | Array, pools and devices with temperature, SMART attributes, fill level, live I/O, parity check progress, shares | Available |
| **Network** | Live throughput per interface, link utilisation, errors, latency and packet loss, active connections per namespace with filter and search, listening ports | Available |
| **Traffic** | 1 h / 6 h / 24 h / 7 d / 30 d history, top consumers (containers, VMs, interfaces), volume totals | Available |
| **Geo Map** | Offline world map of real reverse-proxy accesses, direct inbound and outbound connections, live light trails, top countries and IPs | Available (requires Nginx Proxy Manager logs for HTTP accesses) |
| **Docker** | Status, CPU, RAM, network, uptime, restarts, ports, logs, start/stop/restart with confirmation | Available |
| **VMs** | State, vCPU pinning, memory, CPU, network and disk I/O, passed-through devices, "what if" memory check (read-only) | Available |
| **Log Center** | Syslog, container logs, Docker events, proxy errors and Unraid notifications; automatic categories and severities, grouping (×n), full-text search, anomaly hints, export | Available |
| **Security** | Failed and successful logins (SSH, WebGUI, dashboard), scanner patterns, suspicious IPs, new listening ports; observation only, never blocks | Available |
| **Alerts** | Threshold and event rules with duration and hysteresis, history, acknowledge/archive, notifications via ntfy (reuses Unraid's agent), Discord, Telegram and e-mail | Available |
| **Services** | TCP/HTTP availability with 90-segment uptime bars, reverse-proxy targets, AdGuard Home DNS statistics, backup status, cron schedules | Available |
| **Languages** | English (default) and German | Available |

See [docs/features.md](docs/features.md) for details, data sources and limitations.

## Quick start

Requirements: Unraid 7.x (Docker enabled, Compose — e.g. via the *Docker Compose Manager* plugin or `docker compose` in the shell), an x86-64 CPU.

```bash
mkdir -p /mnt/user/appdata/unraid-command-center
cd /mnt/user/appdata/unraid-command-center
wget https://raw.githubusercontent.com/lunixxx37/unraid-command-center/main/docker-compose.yml
wget -O .env https://raw.githubusercontent.com/lunixxx37/unraid-command-center/main/.env.example
mkdir -p empty
docker compose up -d
```

1. Open `http://<your-server-ip>:8765`.
2. Get the one-time setup token: `docker logs cc-app 2>&1 | grep -i "setup token"`
3. Enter the token, choose a username and a password (at least 12 characters).

Optional data sources (Nginx Proxy Manager, AdGuard Home, persistent syslog, Intel iGPU, CPU pinning) are enabled in `.env` — see the [installation guide](docs/installation.md) and [Unraid setup](docs/unraid-setup.md).

## Configuration

All settings are optional environment variables in `.env`; everything else (intervals, retention, thresholds, ping targets, alert rules, notification channels, language) is configured in the web UI.

| Variable | Default | Purpose |
|---|---|---|
| `TZ` | `Etc/UTC` | Time zone; also places the server on the Geo Map |
| `CC_PORT` | `8765` | Web UI port |
| `CC_DATA_DIR` | `./data` | Database, Geo-IP database and keys |
| `CC_ALLOW_PUBLIC` | `false` | Allow requests from public addresses (not recommended) |
| `CC_SYSLOG_DIR` | `/var/log` | Directory with the syslog file |
| `CC_NPM_LOG_DIR`, `CC_NPM_PROXY_DIR` | – | Nginx Proxy Manager logs and proxy hosts |
| `CC_ADGUARD_DIR_1/2`, `CC_DNS_INSTANCES` | – | AdGuard Home query logs |

The complete list is in [docs/configuration.md](docs/configuration.md).

## Architecture

```
Browser ──HTTP/WebSocket :8765──► cc-app (Node 24, non-root, no capabilities)
                                   ├─ reads /proc, cgroups, emhttp, syslog, NPM logs … (read-only)
                                   ├─ SQLite (history, logs, alerts, settings)
                                   ├─► cc-socket-proxy ──► Docker API (read + start/stop/restart)
                                   └─► cc-agent (root, 2 capabilities, no host /proc)
                                          RAPL power · intel_gpu_top · AdGuard logs · ntfy
```

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, Apache ECharts (charts and the offline world map).
- **Backend:** Node.js 24, TypeScript, Fastify, WebSockets, built-in `node:sqlite` with FTS5.
- **Container:** one image (`ghcr.io/lunixxx37/unraid-command-center`) used by `cc-app` and `cc-agent`.

Why three containers? Mounting the host's `/proc` lets a root process read other containers' environment variables (secrets) even without capabilities. The dashboard therefore runs as `nobody`, and the few root-only files are read by a tiny helper that does not see the host process table. Details: [docs/architecture.md](docs/architecture.md).

## Roadmap

- [x] Live hardware, storage, network, Docker and VM monitoring
- [x] Traffic history and Geo-IP map (offline DB-IP database)
- [x] Log Center with categories, grouping, search and anomaly hints
- [x] Security observations and alert rules with notifications
- [x] English and German UI
- [x] Container images on GitHub Container Registry
- [x] Screenshot gallery
- [x] Public demo video
- [x] Custom Dashboard: own dashboards with templates, themes, device layouts, presentation mode and JSON import/export
- [ ] Demo mode with generated sample data, to try the dashboard without an Unraid server
- [ ] Mask secrets such as access tokens and API keys in collected log lines
- [ ] Custom Dashboard: drag widgets between sections (today: "Move to section…")
- [ ] Custom Dashboard: collectors for GPU video memory, GPU power and GPU fan speed (the widgets exist and show "not collected")
- [ ] Custom Dashboard: share dashboards between users of one installation
- [ ] Custom Dashboard: "Show as table" for charts, better touch editing
- [ ] Host telemetry for NVIDIA (nvidia-smi) and AMD GPUs
- [ ] Per-share disk usage
- [ ] Alert muting ("silence for 1 h") and deletion of custom rules
- [ ] Unraid Community Applications listing (single-container variant)
- [ ] Testing on more hardware: AMD CPUs, several pools, other GPUs (help wanted)
- [ ] More languages (contributions welcome)

## Contributing

Bug reports, ideas, translations and pull requests are welcome.

- Found a bug? [Open an issue](https://github.com/lunixxx37/unraid-command-center/issues/new/choose) with your Unraid version and the container logs.
- Have an idea? Start a thread in [Discussions › Ideas](https://github.com/lunixxx37/unraid-command-center/discussions).
- Want to code? Read [CONTRIBUTING.md](CONTRIBUTING.md) — it explains the dev setup, the design system and the i18n rules.

## Security

The dashboard is meant for your LAN. It requires a login, uses CSRF protection and a strict Content Security Policy, and never exposes the Docker socket directly. Please report vulnerabilities privately — see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). IP geolocation by [DB-IP](https://db-ip.com) (CC BY 4.0). Country borders from [Natural Earth](https://www.naturalearthdata.com/) via `world-atlas` (public domain). See [docs/third-party.md](docs/third-party.md).

Unraid is a trademark of Lime Technology, Inc. This project is not affiliated with or endorsed by Lime Technology.
