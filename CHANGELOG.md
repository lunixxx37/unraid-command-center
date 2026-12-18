# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] – 2026-12-18

First public beta.

### Added

- Real-time dashboard for Unraid with live updates over WebSockets and history up to 30 days (SQLite rollups).
- **Overview** with a customizable widget grid (24 widgets), layouts per screen size and a wall/kiosk profile.
- **Hardware:** CPU per thread with ownership derived from VM pinning, clock, load, package power (RAPL), temperature sensors, memory and ZFS ARC, RAM budget, Intel iGPU frequency/RC6/engines, detection of GPUs passed through to VMs.
- **Storage:** array, pools and devices with SMART (from Unraid's cache), temperatures, fill levels, live I/O and parity check progress.
- **Network and Traffic:** throughput per interface, latency and packet loss, connections per namespace with filters, listening ports, traffic history and top consumers.
- **Geo Map:** offline world map of reverse-proxy accesses, direct and outbound connections (DB-IP City Lite, Natural Earth borders), live trails, "origin hidden" handling for tunnels.
- **Docker** monitoring with start/stop/restart (confirmation, protected containers) through a filtered socket proxy; **VMs** (read-only).
- **Log Center:** syslog, container logs, Docker events, proxy errors and Unraid notifications with categories, severities, grouping, full-text search, anomaly hints and export.
- **Security Center:** logins, scanner patterns, suspicious IPs and new listening ports (observation only).
- **Alerts:** metric and event rules with duration, hysteresis and flapping protection; ntfy (reusing Unraid's agent), Discord, Telegram and e-mail.
- **Services:** availability checks with uptime bars, reverse-proxy targets, AdGuard Home statistics, backup status and cron schedules.
- English and German user interface; server-generated texts follow the selected language.
- Security: first-run setup token, scrypt passwords, CSRF protection, strict CSP, LAN-only by default, non-root container without capabilities, read-only mounts, encrypted secrets.
- Docker image on GHCR, docker-compose setup with an init container, Unraid templates, CI and release workflows.

### Known issues

- Tested on one Unraid 7.3 server (Intel CPU with iGPU, ZFS cache pool, XFS array). Other hardware may expose different sensors.
- No host telemetry for NVIDIA/AMD GPUs yet; GPUs passed through to VMs cannot be measured by design.
- Per-share disk usage, alert muting and deleting custom rules are not implemented.
- Containers on the host network cannot be separated from host traffic.

[Unreleased]: https://github.com/lunixxx37/unraid-command-center/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/lunixxx37/unraid-command-center/releases/tag/v0.1.0
