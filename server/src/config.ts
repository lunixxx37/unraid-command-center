// Central configuration. Everything is configurable through environment variables;
// the defaults match the provided docker-compose.yml. Instance-specific values
// (server IP, GPU, thread owners, ping targets, location) are detected at runtime.
import path from 'node:path';

const env = (k: string, d: string) => process.env[k] ?? d;
const envBool = (k: string, d: boolean) => {
  const v = process.env[k];
  if (v === undefined || v === '') return d;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
};
const envList = (k: string) => (process.env[k] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const envNum = (k: string): number | null => {
  const v = process.env[k];
  if (v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export const config = {
  port: Number(env('CC_PORT', '8765')),
  host: env('CC_LISTEN', '0.0.0.0'),
  dataDir: env('CC_DATA', '/data'),
  webDir: env('CC_WEB', path.resolve(process.cwd(), 'web')),
  /** Allow access from public (non-RFC1918) addresses. Default: LAN only. */
  allowPublic: envBool('CC_ALLOW_PUBLIC', false),
  trustProxy: envBool('CC_TRUST_PROXY', false),
  sessionDays: Number(env('CC_SESSION_DAYS', '7')),

  // Host paths (mounted read-only)
  hostProc: env('CC_HOST_PROC', '/host/proc'),
  hostCgroup: env('CC_HOST_CGROUP', '/host/cgroup'),
  emhttp: env('CC_EMHTTP', '/host/emhttp'),
  syslogDir: env('CC_SYSLOG_DIR', '/host/syslog'),
  syslogPattern: env('CC_SYSLOG_PATTERN', '^syslog(-.*\\.log)?$'),
  npmLogDir: env('CC_NPM_LOG', '/host/npm/log'),
  npmProxyDir: env('CC_NPM_PROXY', '/host/npm/proxy_host'),
  notifyDir: env('CC_NOTIFY', '/host/notifications'),
  libvirtSock: env('CC_LIBVIRT_SOCK', '/host/libvirt/libvirt-sock-ro'),
  sysfs: env('CC_SYSFS', '/sys'),
  procSelf: env('CC_PROC', '/proc'),

  dockerUrl: env('CC_DOCKER', 'http://cc-socket-proxy:2375'),
  agentUrl: env('CC_AGENT', 'http://cc-agent:8766'),

  /** Display name; default: Unraid server name from emhttp */
  serverName: process.env.CC_SERVER_NAME || undefined,
  /** Host IP; default: detected from Unraid's network configuration */
  serverIp: process.env.CC_SERVER_IP || undefined,
  /** Server location for the Geo Map; default: derived from the time zone (TZ) */
  serverLat: envNum('CC_SERVER_LAT'),
  serverLon: envNum('CC_SERVER_LON'),
  serverLocation: process.env.CC_SERVER_LOCATION || undefined,

  /** Optional manual thread ownership, e.g. "0-1:Host;2-11:VM Workstation". Default: derived from VM pins and container cpusets. */
  threadOwners: process.env.CC_THREAD_OWNERS || '',
  /** Addresses of a tunnel/NAT in front of the reverse proxy whose real client origin is unknown. */
  tunnelIps: envList('CC_TUNNEL_IPS'),
  /** Main network interface for traffic totals and alerts (e.g. eth0, bond0). Default: auto-detect. */
  mainIface: process.env.CC_MAIN_IFACE || '',
  /** DRM card of the integrated Intel GPU (e.g. card0). Default: auto-detect. */
  gpuCard: process.env.CC_GPU_CARD || '',
  geoDbUrl: env('CC_GEO_URL', 'https://download.db-ip.com/free/dbip-city-lite-{YYYY}-{MM}.mmdb.gz'),
  geoAutoDownload: envBool('CC_GEO_AUTODOWNLOAD', true),
  /** Containers that belong to the Command Center itself (cannot be stopped from the UI). */
  selfContainers: env('CC_SELF', 'cc-app,cc-agent,cc-socket-proxy,cc-init').split(','),
  /** Containers that require typing the name before stop/restart (regex, case-insensitive). */
  protectedPattern: new RegExp(env('CC_PROTECTED', 'adguard|pihole|pi-hole|unbound|nginx-proxy|nginxproxymanager|swag|traefik|caddy|vaultwarden|bitwarden|wireguard|tailscale'), 'i'),
  version: '0.1.0',
};

export type Config = typeof config;
