# Third-party components and data

Unraid Command Center is released under the [MIT License](../LICENSE). It bundles or downloads the following third-party components. Their licenses are compatible with the MIT License.

## Data

| Component | Use | License |
|---|---|---|
| [DB-IP IP to City Lite](https://db-ip.com/db/download/ip-to-city-lite) | IP geolocation, downloaded at runtime (not part of the image or repository) | CC BY 4.0 — attribution "IP Geolocation by DB-IP" is shown in the UI |
| [world-atlas](https://github.com/topojson/world-atlas) / [Natural Earth](https://www.naturalearthdata.com/) | country borders for the world map | ISC (package) / public domain (data) |
| [hwdata](https://github.com/vcrhonek/hwdata) `pci.ids` | PCI device names (Alpine package in the image) | GPL-2.0-or-later / BSD-3-Clause (database, used as data) |

## Runtime (container image)

| Component | License |
|---|---|
| Node.js | MIT |
| Alpine Linux packages: libvirt-client, igt-gpu-tools, iputils, tini, tzdata, hwdata-pci | various open-source licenses (LGPL, MIT, BSD, public domain) — installed as separate programs, not linked into this project |
| [linuxserver/socket-proxy](https://github.com/linuxserver/docker-socket-proxy) (separate container) | GPL-3.0 (used unmodified as a separate service) |

## Bundled JavaScript libraries

Backend: Fastify, @fastify/cookie, @fastify/static, @fastify/websocket, ws (MIT), Nodemailer (MIT-0).
Frontend: React, React DOM, React Router, zustand, @tanstack/react-virtual, react-grid-layout, lucide-react (MIT / ISC), Apache ECharts and zrender (Apache-2.0), topojson-client (ISC), Geist and Geist Mono fonts via @fontsource-variable (SIL Open Font License 1.1).

The exact versions are pinned in `server/package-lock.json` and `web/package-lock.json`.
