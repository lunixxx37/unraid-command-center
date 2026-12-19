# Configuration

There are two levels of configuration:

1. **Environment variables** in `.env` (read by `docker-compose.yml`): paths, ports, access policy and values that must be known at start-up.
2. **Settings in the web UI** (*Settings*): everything that can change at runtime. They are stored in the database.

Secrets (Discord webhook, Telegram token, SMTP password) are entered in the UI only. They are stored AES-256-GCM encrypted in the database and are never sent back to the browser.

## Environment variables (`.env`)

### docker-compose.yml

| Name | Default | Required | Purpose | Example |
|---|---|---|---|---|
| `CC_IMAGE` | `ghcr.io/lunixxx37/unraid-command-center` | no | Image repository | |
| `CC_VERSION` | `latest` | no | Image tag | `0.1.0` |
| `TZ` | `Etc/UTC` | no | Time zone for timestamps and cron calculations; places the server on the Geo Map if no coordinates are set | `Europe/Berlin` |
| `CC_PORT` | `8765` | no | Host port of the web UI | `8765` |
| `CC_DATA_DIR` | `./data` | no | Database, Geo-IP database, keys | `/mnt/user/appdata/unraid-command-center/data` |
| `CC_APP_MEMORY` | `768m` | no | Memory limit of `cc-app` | `1g` |
| `CC_SYSLOG_DIR` | `/var/log` | no | Directory containing the syslog file | `/mnt/user/system` |
| `CC_NPM_LOG_DIR` | `./empty` | no | Nginx Proxy Manager log directory | `/mnt/user/appdata/NginxProxyManager/log` |
| `CC_NPM_PROXY_DIR` | `./empty` | no | Nginx Proxy Manager `nginx/proxy_host` directory | `/mnt/user/appdata/NginxProxyManager/nginx/proxy_host` |
| `CC_ADGUARD_DIR_1`, `CC_ADGUARD_DIR_2` | `./empty` | no | AdGuard Home directories containing `querylog.json` | `/mnt/user/appdata/adguard/work/data` |

### Application (`cc-app`)

| Name | Default | Required | Purpose | Example |
|---|---|---|---|---|
| `CC_ALLOW_PUBLIC` | `false` | no | Answer requests from public (non-private) addresses. Also blocks requests whose `X-Forwarded-For` contains a public address. Enabling it is not recommended. | `false` |
| `CC_SERVER_NAME` | Unraid server name | no | Display name | `tower` |
| `CC_SERVER_IP` | from Unraid's network settings | no | Host IP used for service checks and links | `192.0.2.10` |
| `CC_SERVER_LAT`, `CC_SERVER_LON` | from `TZ` | no | Server position on the Geo Map | `52.52`, `13.40` |
| `CC_SERVER_LOCATION` | – | no | Label next to the server marker | `Berlin` |
| `CC_TUNNEL_IPS` | – | no | Comma-separated addresses of a tunnel/NAT in front of the reverse proxy; their requests are shown as "origin hidden" | `10.0.0.1` |
| `CC_THREAD_OWNERS` | auto | no | Manual thread ownership instead of detection from VM pinning | `0-1:Host;2-11:VM Workstation` |
| `CC_MAIN_IFACE` | auto | no | Main network interface for totals and alerts | `eth0` |
| `CC_GEO_AUTODOWNLOAD` | `true` | no | Download the DB-IP City Lite database on first start and monthly | `false` |
| `CC_PROTECTED` | built-in pattern | no | Regular expression (case-insensitive) of container names that require typing the name before stop/restart. Default covers DNS servers, reverse proxies, password managers and VPNs. | `adguard\|vaultwarden` |
| `CC_SESSION_DAYS` | `7` | no | Session lifetime (sliding); "keep me signed in" uses 30 days | `14` |
| `CC_SYSLOG_PATTERN` | `^syslog(-.*\.log)?$` | no | File name pattern of the syslog file inside `CC_SYSLOG_DIR` | |
| `CC_GPU_CARD` | auto | no | DRM card of the integrated GPU | `card0` |

### Agent (`cc-agent`)

| Name | Default | Required | Purpose | Example |
|---|---|---|---|---|
| `CC_DNS_INSTANCES` | – | no | AdGuard Home instances as `id:path` pairs (paths inside the container) | `adguard:/host/adguard1,kids:/host/adguard2` |
| `CC_GPU_DEV` | auto | no | DRM device for `intel_gpu_top` | `/dev/dri/card0` |

## Settings in the web UI

| Section | What you can change |
|---|---|
| Appearance | Language (English/German; also used for notifications), theme (dark/light/system), density, motion, transparency, kiosk scale |
| Polling | Intervals for CPU/RAM/network, sensors, connections, storage, VMs, services, ping |
| Retention | Logs (days, max rows), accesses, 1-minute and 15-minute metrics, DNS, alerts |
| Thresholds | CPU, RAM and disk warning/critical levels used for colours |
| Ping targets | Custom targets; empty = gateway, DNS server and 1.1.1.1 |
| Sensor names | Friendly names for unnamed board sensors |
| VPN containers | Containers whose outbound targets are VPN endpoints (default: names containing "vpn") |
| Container logs | On/off, rate limit per container, excluded containers |
| Service checks | Additional HTTP(S) URLs |
| Geo-IP | Database status, manual update, automatic monthly update |
| Account | Password, sessions, sign out |
| Data sources | State of every source with reason and technical detail |

Alert rules and notification channels are configured under **Alerts › Rules** and **Alerts › Channels**.

## Custom Dashboard

Custom Dashboards need no environment variables. Everything is configured in the editor and stored per user in the database (`CC_DATA_DIR`): dashboards, drafts, the last 10 saved versions, background images, the presentation rotation and your own theme presets. See [custom-dashboard.md](custom-dashboard.md).

URL parameters for bookmarks and wall displays:

| Parameter | Example | Effect |
|---|---|---|
| `d` | `/dashboards?d=<id>` | Open a specific dashboard (the id is shown in the address bar) |
| `mode=edit` | `/dashboards?d=<id>&mode=edit` | Open the editor |
| `present=1` | `/dashboards?d=<id>&present=1` | Presentation mode (inside the window when opened from a URL) |
| `rotate=1` | `…&present=1&rotate=1` | Start the stored rotation |
| `range` | `…&range=6h` | Override the dashboard's default time range (`1h`, `6h`, `24h`, `7d`, `30d`) |
| `view=all` | `/dashboards?view=all` | Management screen |
| `kiosk=1` | `/dashboards?kiosk=1` | Redirects to presentation of the addressed or the default dashboard |

The session lifetime (`CC_SESSION_DAYS`, and 30 days with "Keep me signed in") decides how long an unattended wall display stays signed in.
