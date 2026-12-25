# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.1] – 2026-12-25

### Fixed

- Storage page: on servers that boot from an internal pool, the page crashed with "id duplicates: …" because Unraid lists each boot device twice in `disks.ini`, as a pool member and as the boot device ([#9](https://github.com/lunixxx37/unraid-command-center/issues/9)). Each device now appears once, with a "Boot" tag; device counts, combined disk I/O and disk alerts no longer count it twice. A pool used only for booting shows the usage of the boot partition, and an internal boot device is no longer described as a USB flash drive.
- An error on one page no longer replaces the whole app. The page shows the error with a Retry button; navigation, status bar and the other pages stay usable.
- Glass surfaces (drawers, dialogs, popovers, the top status bar and the presentation-mode controls) had no blur in Chrome, Edge and other Chromium browsers, so page content showed through sharply. The CSS minifier treated `backdrop-filter` and `-webkit-backdrop-filter` as duplicates and kept only the prefixed one; the build now has explicit browser targets and keeps both.
- Charts: after a change of the y-axis maximum (for example the Latency chart going from 100 to 500 ms), old axis labels no longer crawl across the new ones for several seconds; the axis settles in 300 ms. Power-of-ten and percent axes use even steps (0/25/50/75/100 instead of 0/30/60/90/100). Also applies to Custom Dashboard charts.
- Charts follow size changes of their container frame by frame, so they no longer keep the old width for a moment after a layout change such as the editor's Desktop/Tablet/Mobile switch.
- Geo Map: cluster labels no longer overlap each other or the server marker, and the last timeline label is no longer clipped.
- Toasts with the same text (or the same key) replace each other instead of stacking; applying several theme presets in a row shows one "Preset … applied" toast.
- Presentation mode: the critical-alert banner no longer repeats the container name when the alert title already contains it.
- Custom Dashboard properties: long variant names such as "Compact stat with sparkline" wrap instead of being cut off.
- Overview edit mode: the gear and close buttons no longer cover the status badges in widget headers.

## [0.2.0] – 2026-12-19

### Added

- **Custom Dashboard** (beta): build your own dashboards in a visual editor. Sidebar entry below Overview, key `D`. Guide: [docs/custom-dashboard.md](docs/custom-dashboard.md).
  - 51 widgets in eight categories (System, GPU, Storage, Network, Geo & Security, Docker, Logs & Events, General), each with variants and its own data, visualization and appearance settings. Widgets without a data source on the server stay visible with a hatched "unavailable" state and a reason.
  - Seven templates plus a blank dashboard: Main Overview, Network Monitoring, Hardware Monitoring, Security Dashboard, Docker Overview, Minimal Dashboard, Full Screen NOC Dashboard.
  - Editor with widget library (search, categories, live preview, "available on this server only"), a canvas with the real live widgets, sections, groups, an Outline tree, multi-selection, copy/paste, align tools and a properties panel. Every operation has a keyboard path.
  - Separate Desktop, Tablet and Mobile layouts; Tablet and Mobile are derived automatically until customised; layout checks; an Arrange view for phones.
  - Design mode with seven theme presets (Midnight Dark, Cyber Blue, Aurora, Minimal Dark, High Contrast, Clean Light, NOC Command Center), colour roles with contrast check, style and layout settings, gradient or image backgrounds and own presets.
  - Background images: upload by drop or "Choose image" (PNG, JPEG or WebP up to 40 MiB), scaled in the browser to at most 3840 px on the long edge and re-encoded as WebP (JPEG where the browser cannot encode WebP; PNG or WebP with alpha for transparent images) within 1 MiB, then stored as a same-origin asset. Placement with a free focal point (drag in the preview, X / Y fields, arrow keys or the 3 × 3 presets), zoom (100–400 % for Cover, 25–400 % for Contain and Tile), "Reset position", and "Position on canvas" to drag the image on the dashboard itself (`Ctrl` + wheel zooms). Dim, baked blur and "Fixed while scrolling". A "Background image" button in the Dashboard panel opens the Background tab.
  - See-through widgets: Design › Style › "Widget surface" sets the opacity of every widget surface at once (20–100 %; content is never dimmed) and an optional frosted glass blur (2–24 px) behind see-through widgets. A widget's own Appearance › Opacity wins; Transparent widgets stay transparent; sections with a background follow the opacity without glass. Surfaces become opaque under the app's "Reduce transparency" setting. Presets reset both values; own presets store them.
  - Autosaved drafts with a local browser mirror; viewers see the saved version until Save. Undo/redo (100 steps), the last 10 saved versions with preview and restore, conflict handling between tabs and devices, a leave guard.
  - Presentation mode for wall displays: no app chrome, fullscreen, rotation through several dashboards, progress line, clock overlay, Fit-screen scaling, burn-in protection, critical alert banner and glow, wake lock (HTTPS only).
  - JSON export and import with an inline review (errors, warnings, adjustments, checks against this server). Imported files are treated as data only; ids are regenerated, links are restricted to http, https and mailto, images are re-encoded and size-checked.
  - Management screen with blueprint thumbnails, list view, search, duplicate, set default, and "Recently deleted" (restore within 7 days).
  - Command palette entries per dashboard, "New dashboard" and "Present <default>".
- Server: `/api/dashboards` routes with per-route body limits, soft delete, versions, image assets with upload quotas (60 new images or 16 MiB per user and 24 h, 256 MiB in total), and the tables `dashboards`, `dashboard_versions` and `dashboard_assets`.
- Web unit tests with Vitest (`npm test` in `web/`).

### Changed

- The 6 h range is available everywhere ranges are offered (`1 h · 6 h · 24 h · 7 d · 30 d`), including the **Traffic** page with its totals and resolution footer.
- The chart theme is scoped: charts, sparklines, the world map and stacked bars read their colours from the nearest themed element instead of the page root. Other pages look unchanged.
- History requests also return the maximum per bucket, used for peak lines and peak values.
- Kiosk mode's pointer hiding, burn-in shift and wake lock moved into a shared wall-display hook used by kiosk mode and presentation mode. The burn-in offset is now reset when kiosk mode ends.
- The help dialog lists `D` and explains that `F` starts presentation mode on Custom Dashboard pages; on those pages `?kiosk=1` redirects to presentation.
- The world map accepts an option to hide location labels.
- Toasts are not shown while a dashboard is presented.

### Fixed

- Chart tooltips on app pages are built as DOM nodes; series names (for example VM and container names) can no longer inject markup.
- A wake lock that was granted after kiosk mode had ended is released.

### Known issues

- VRAM Usage, GPU Power Consumption and GPU Fan Speed are not collected yet and show the unavailable state on every server.
- Widgets cannot be dragged between sections; use "Move to section…", cut and paste, or the Outline.
- The size scale of a dashboard applies in presentation mode only; the editor and view mode render at 100 %.
- Touch editing is basic and has had little testing on real touch devices.
- Dashboards cannot be shared between users of one installation (use export and import). Background images are stored by content and are not tied to an owner.
- Local draft mirrors are not removed at sign-out; they expire when the editor opens.
- Charts have no "Show as table" view yet.
- The Custom Dashboard has been tested on one Unraid 7.3 server with an Intel CPU and integrated GPU.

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

[Unreleased]: https://github.com/lunixxx37/unraid-command-center/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/lunixxx37/unraid-command-center/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/lunixxx37/unraid-command-center/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/lunixxx37/unraid-command-center/releases/tag/v0.1.0
