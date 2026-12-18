// Network: interfaces (host namespace), connections per namespace (host + containers), ping/latency.
import path from 'node:path';
import { execFile } from 'node:child_process';
import { config } from '../config.js';
import { readText, parseIni } from '../util/fsx.js';
import { isPrivateIp, normalizeIp } from '../util/ip.js';
import { round } from '../util/misc.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { record } from '../core/history.js';
import { every } from '../core/scheduler.js';
import { settings } from '../core/settings.js';
import { parseNetDev, parseSockets, type SockRow } from './netparse.js';
import { getContainers } from './docker.js';
import { getVmIfaces } from './vms.js';
import { L, onLanguageChange } from '../i18n.js';
import { hexToIp } from '../util/ip.js';

const HOSTNET = () => path.join(config.hostProc, '1', 'net');

// ---------------- Interfaces ----------------
let prevDev = new Map<string, { t: number; rx: number; tx: number }>();
let ifaces: any[] = [];
let linkSpeeds: Record<string, number> = {};
export let serverIp: string | null = config.serverIp ?? null;

function ifaceKind(n: string): string {
  if (n === 'lo') return 'loopback';
  if (/^(eth|en)/.test(n)) return 'physical';
  if (/^bond/.test(n)) return 'bond';
  if (n === 'docker0' || /^br-/.test(n)) return 'docker-bridge';
  if (/^br\d/.test(n) || n === 'virbr0') return 'bridge';
  if (/^veth/.test(n)) return 'container';
  if (/^vnet/.test(n)) return 'vm';
  if (/^shim/.test(n)) return 'shim';
  if (/^(tunl|wg|tun|tap)/.test(n)) return 'tunnel';
  return 'other';
}

/**
 * Main network interface: CC_MAIN_IFACE if set, otherwise the physical interface with the
 * highest total traffic, then the first physical one, then "eth0".
 */
export function mainInterface(): string {
  if (config.mainIface) return config.mainIface;
  const phys = ifaces.filter((i) => i.kind === 'physical');
  if (!phys.length) return 'eth0';
  return phys.reduce((a, b) => (b.rxTotal + b.txTotal > a.rxTotal + a.txTotal ? b : a)).name;
}

async function readLinkSpeeds() {
  const speeds: Record<string, number> = {};
  for (const b of ['bond0', 'bond1']) {
    const t = await readText(path.join(HOSTNET(), 'bonding', b));
    if (!t) continue;
    const slaves = [...t.matchAll(/Slave Interface: (\S+)[\s\S]*?Speed: (\d+) Mbps/g)];
    let max = 0;
    for (const s of slaves) {
      speeds[s[1]] = Number(s[2]);
      max = Math.max(max, Number(s[2]));
    }
    if (max) speeds[b] = max;
  }
  const net = await readText(path.join(config.emhttp, 'network.ini'));
  if (net) {
    const eth0 = parseIni(net).eth0 ?? {};
    if (!serverIp && eth0['IPADDR:0']) serverIp = eth0['IPADDR:0'];
    if (eth0.BRNAME && speeds[eth0.BRNICS ?? '']) speeds[eth0.BRNAME] = speeds[eth0.BRNICS];
  }
  linkSpeeds = speeds;
}

async function readIfaces() {
  const text = await readText(path.join(HOSTNET(), 'dev'));
  if (!text) {
    sources.unavailable('net.ifaces', L('The host /proc is not mounted.', 'Das Host-/proc ist nicht eingebunden.'), undefined, `${HOSTNET()}/dev`);
    return;
  }
  const t = Date.now();
  const rows = parseNetDev(text);
  const next = new Map<string, { t: number; rx: number; tx: number }>();
  const vmIf = getVmIfaces();
  const out: any[] = [];
  let vethRx = 0, vethTx = 0, vethN = 0;
  for (const r of rows) {
    next.set(r.name, { t, rx: r.rxBytes, tx: r.txBytes });
    const p = prevDev.get(r.name);
    const dt = p ? (t - p.t) / 1000 : 0;
    const rx = p && dt > 0 ? Math.max(0, (r.rxBytes - p.rx) / dt) : null;
    const tx = p && dt > 0 ? Math.max(0, (r.txBytes - p.tx) / dt) : null;
    const kind = ifaceKind(r.name);
    if (kind === 'container') {
      vethN++;
      vethRx += rx ?? 0;
      vethTx += tx ?? 0;
    }
    const speed = linkSpeeds[r.name] ?? null;
    out.push({
      name: r.name, kind, vm: vmIf[r.name] ?? null,
      rx: round(rx, 0), tx: round(tx, 0), rxTotal: r.rxBytes, txTotal: r.txBytes,
      rxErrs: r.rxErrs, txErrs: r.txErrs, rxDrop: r.rxDrop, txDrop: r.txDrop,
      speedMbit: speed,
      util: speed && rx !== null && tx !== null ? round((Math.max(rx, tx) * 8) / (speed * 1e6) * 100, 2) : null,
    });
    if (kind !== 'container' && kind !== 'loopback') {
      record(`net.${r.name}.rx`, rx);
      record(`net.${r.name}.tx`, tx);
    }
  }
  record('net.veth.rx', vethRx);
  record('net.veth.tx', vethTx);
  prevDev = next;
  ifaces = out;
  sources.ok('net.ifaces');
  const main = mainInterface();
  hub.publish('net', {
    main: out.some((i) => i.name === main) ? main : null,
    ifaces: out.filter((i) => i.kind !== 'container'),
    veth: { count: vethN, rx: round(vethRx, 0), tx: round(vethTx, 0) },
    serverIp,
  });
}

// ---------------- Connections ----------------
export interface Conn {
  proto: 'tcp' | 'udp'; state: string; dir: 'in' | 'out' | 'local' | 'listen';
  lip: string; lport: number; rip: string; rport: number;
  owner: string; ownerKind: 'host' | 'container'; service: string | null; scope: 'lan' | 'public' | 'loopback';
  firstSeen: number;
}

const firstSeen = new Map<string, number>();
let conns: Conn[] = [];
let listening: { proto: string; port: number; addr: string; owner: string; service: string | null; hostNs: boolean }[] = [];
const connListeners: ((c: Conn[], fresh: Conn[]) => void)[] = [];
export function onConnections(fn: (all: Conn[], fresh: Conn[]) => void) {
  connListeners.push(fn);
}

const WELL_KNOWN: Record<number, string> = {
  22: 'SSH', 53: 'DNS', 80: 'HTTP', 111: 'rpcbind', 123: 'NTP', 139: 'SMB', 443: 'HTTPS', 445: 'SMB', 514: 'Syslog', 563: 'NNTPS', 119: 'NNTP',
  853: 'DNS-over-TLS', 993: 'IMAPS', 587: 'SMTP', 465: 'SMTPS', 1194: 'OpenVPN', 1900: 'SSDP', 5353: 'mDNS', 7090: 'unbalanced',
  32400: 'Plex', 51820: 'WireGuard', 3478: 'STUN', 5900: 'VNC', 5901: 'VNC', 5700: 'VNC (WebSocket)', 1234: 'QEMU',
};

async function readSocks(netDir: string): Promise<SockRow[] | null> {
  const parts = await Promise.all([
    readText(path.join(netDir, 'tcp')), readText(path.join(netDir, 'tcp6')), readText(path.join(netDir, 'udp')), readText(path.join(netDir, 'udp6')),
  ]);
  if (parts.every((p) => p === null)) return null;
  return [
    ...(parts[0] ? parseSockets(parts[0], 'tcp') : []), ...(parts[1] ? parseSockets(parts[1], 'tcp') : []),
    ...(parts[2] ? parseSockets(parts[2], 'udp') : []), ...(parts[3] ? parseSockets(parts[3], 'udp') : []),
  ];
}

async function readConns() {
  const host = await readSocks(HOSTNET());
  if (!host) {
    sources.unavailable('net.conns', L('The host /proc is not mounted.', 'Das Host-/proc ist nicht eingebunden.'), undefined, `${HOSTNET()}/tcp`);
    return;
  }
  const t = Date.now();
  const containers = getContainers();
  // published ports → container
  const pubMap = new Map<string, string>();
  for (const c of containers) for (const p of c.ports) if (p.pub) pubMap.set(`${p.type}/${p.pub}`, c.name);
  const hostPlex = containers.find((c) => c.state === 'running' && c.networkMode === 'host' && /plex/i.test(c.image))?.name;

  const namespaces: { owner: string; kind: 'host' | 'container'; rows: SockRow[] }[] = [{ owner: 'Host', kind: 'host', rows: host }];
  for (const c of containers) {
    if (c.state !== 'running' || !c.pid || c.netShared) continue;
    const rows = await readSocks(path.join(config.hostProc, String(c.pid), 'net'));
    if (rows) namespaces.push({ owner: c.name, kind: 'container', rows });
  }
  const all: Conn[] = [];
  const lis: typeof listening = [];
  const seenKeys = new Set<string>();
  for (const ns of namespaces) {
    const listenPorts = new Set<string>();
    for (const r of ns.rows) {
      if ((r.proto === 'tcp' && r.state === 'LISTEN') || (r.proto === 'udp' && r.state === 'UNCONN' && r.rport === 0)) {
        listenPorts.add(`${r.proto}/${r.lport}`);
      }
    }
    for (const r of ns.rows) {
      const lip = normalizeIp(r.lip), rip = normalizeIp(r.rip);
      const isListen = (r.proto === 'tcp' && r.state === 'LISTEN') || (r.proto === 'udp' && r.rport === 0);
      let owner = ns.owner;
      // Host network: Plex runs in the host namespace – attribute its port to the host-network container
      if (ns.kind === 'host' && r.lport === 32400 && hostPlex) owner = hostPlex;
      const pubOwner = ns.kind === 'host' ? pubMap.get(`${r.proto}/${r.lport}`) : undefined;
      if (isListen) {
        if (lip === '127.0.0.1' || lip === '::1') continue;
        if (r.proto === 'udp' && r.lport >= 32768) continue;
        lis.push({ proto: r.proto, port: r.lport, addr: lip, owner: pubOwner ?? owner, service: WELL_KNOWN[r.lport] ?? pubOwner ?? (ns.kind === 'container' ? ns.owner : null), hostNs: ns.kind === 'host' });
        continue;
      }
      if (r.proto === 'udp' && r.state !== 'ESTABLISHED') continue;
      if (r.state === 'TIME_WAIT' || r.state === 'CLOSE') continue;
      const loop = rip.startsWith('127.') || rip === '::1';
      const dir: Conn['dir'] = loop ? 'local' : listenPorts.has(`${r.proto}/${r.lport}`) ? 'in' : 'out';
      const scope: Conn['scope'] = loop ? 'loopback' : isPrivateIp(rip) ? 'lan' : 'public';
      const svcPort = dir === 'in' ? r.lport : r.rport;
      const service = dir === 'in' ? pubOwner ?? WELL_KNOWN[svcPort] ?? (ns.kind === 'container' ? ns.owner : null) : WELL_KNOWN[svcPort] ?? null;
      const key = `${ns.owner}|${r.proto}|${lip}:${r.lport}|${rip}:${r.rport}`;
      seenKeys.add(key);
      if (!firstSeen.has(key)) firstSeen.set(key, t);
      all.push({ proto: r.proto, state: r.state, dir, lip, lport: r.lport, rip, rport: r.rport, owner: pubOwner && dir === 'in' ? pubOwner : owner, ownerKind: ns.kind, service, scope, firstSeen: firstSeen.get(key)! });
    }
  }
  for (const k of firstSeen.keys()) if (!seenKeys.has(k)) firstSeen.delete(k);
  const fresh = all.filter((c) => c.firstSeen === t);
  conns = all;
  listening = dedupeListen(lis);
  const est = all.filter((c) => c.state === 'ESTABLISHED' && c.scope !== 'loopback');
  record('conns.established', est.length);
  record('conns.public', est.filter((c) => c.scope === 'public').length);
  sources.ok('net.conns');
  hub.publish('conns.summary', {
    total: est.length,
    inbound: est.filter((c) => c.dir === 'in').length,
    outbound: est.filter((c) => c.dir === 'out').length,
    public: est.filter((c) => c.scope === 'public').length,
    namespaces: namespaces.length,
    volume: { state: 'unavailable', reasonKey: 'conn.volume', reason: volumeReason() },
  });
  if (hub.hasSubscribers('conns')) hub.publish('conns', { conns: all.slice(0, 5000), listening, ts: t });
  for (const l of connListeners) l(all, fresh);
}

const volumeReason = () =>
  L('conntrack accounting is disabled on the server. The Command Center does not change server settings.', 'conntrack-Accounting ist auf dem Server ausgeschaltet. Das Command Center ändert keine Servereinstellungen.');

function dedupeListen(l: typeof listening) {
  const m = new Map<string, (typeof listening)[0]>();
  for (const x of l) {
    const k = `${x.proto}/${x.port}/${x.owner}`;
    if (!m.has(k)) m.set(k, x);
  }
  return [...m.values()].sort((a, b) => a.port - b.port);
}

// ---------------- Ping ----------------
/** Default gateway of the host network namespace (from /proc/net/route). */
async function defaultGateway(): Promise<string | null> {
  const t = await readText(path.join(HOSTNET(), 'route'));
  for (const line of (t ?? '').split('\n').slice(1)) {
    const p = line.trim().split(/\s+/);
    if (p[1] === '00000000' && p[2] && p[2] !== '00000000') return hexToIp(p[2]);
  }
  return null;
}
let autoTargets: { id: string; label: string; host: string }[] = [{ id: 'inet', label: 'Internet (1.1.1.1)', host: '1.1.1.1' }];
async function refreshAutoTargets() {
  const out: { id: string; label: string; host: string }[] = [];
  const gw = await defaultGateway();
  if (gw) out.push({ id: 'gw', label: L('Gateway', 'Gateway'), host: gw });
  const net = await readText(path.join(config.emhttp, 'network.ini'));
  const dns = net ? Object.values(parseIni(net)).map((sec) => sec.DNS_SERVER1).find((v) => v && /^[0-9.]+$/.test(v)) : undefined;
  if (dns && dns !== gw) out.push({ id: 'dns', label: L('DNS server', 'DNS-Server'), host: dns });
  out.push({ id: 'inet', label: 'Internet (1.1.1.1)', host: '1.1.1.1' });
  autoTargets = out;
}
function autoPingTargets() {
  return autoTargets;
}
let pingState: Record<string, { label: string; host: string; rtt: number | null; loss: number | null; ts: number; error?: string }> = {};
function ping(host: string): Promise<{ rtt: number | null; loss: number | null; error?: string }> {
  return new Promise((resolve) => {
    execFile('ping', ['-c', '3', '-i', '0.3', '-W', '1', '-q', host], { timeout: 8000 }, (err, stdout, stderr) => {
      const loss = /(\d+(?:\.\d+)?)% packet loss/.exec(stdout);
      const rtt = /= [\d.]+\/([\d.]+)\//.exec(stdout);
      if (!loss) return resolve({ rtt: null, loss: null, error: (stderr || err?.message || L('ping failed', 'ping fehlgeschlagen')).toString().trim().slice(0, 200) });
      resolve({ rtt: rtt ? Number(rtt[1]) : null, loss: Number(loss[1]) });
    });
  });
}

export function getConns() {
  return conns;
}
export function getListening() {
  return listening;
}
export function getIfaces() {
  return ifaces;
}
export function getPing() {
  return pingState;
}

export async function startNetwork() {
  sources.define('net.ifaces', () => L('Network interfaces (host /proc)', 'Netzwerk-Interfaces (Host-/proc)'), 'Network', settings().intervals.fast);
  sources.define('net.conns', () => L('Connections (/proc/net/tcp per namespace)', 'Verbindungen (/proc/net/tcp je Namespace)'), 'Network', settings().intervals.conns);
  sources.define('net.ping', () => L('Latency/packet loss (ICMP)', 'Latenz/Paketverlust (ICMP)'), 'Network', settings().intervals.ping);
  sources.define('net.volume', () => L('Volume per connection', 'Volumen je Verbindung'), 'Network');
  const volumeUnavailable = () => sources.unavailable('net.volume', volumeReason(), 'conn.volume');
  volumeUnavailable();
  onLanguageChange(volumeUnavailable);
  await readLinkSpeeds();
  await refreshAutoTargets().catch(() => {});
  every('pingtargets', () => 600000, refreshAutoTargets, { immediate: false });
  every('linkspeed', () => 300000, readLinkSpeeds, { immediate: false });
  every('ifaces', () => settings().intervals.fast, readIfaces);
  every('conns', () => settings().intervals.conns, readConns);
  every('ping', () => settings().intervals.ping, async () => {
    const targets = settings().pingTargets.length ? settings().pingTargets : autoPingTargets();
    const res = await Promise.all(targets.map((tg) => ping(tg.host)));
    const next: typeof pingState = {};
    let anyOk = false;
    targets.forEach((tg, i) => {
      const r = res[i];
      if (r.loss !== null) anyOk = true;
      next[tg.id] = { label: tg.label, host: tg.host, rtt: r.rtt, loss: r.loss, ts: Date.now(), error: r.error };
      record(`ping.${tg.id}.rtt`, r.rtt);
      record(`ping.${tg.id}.loss`, r.loss);
    });
    pingState = next;
    if (anyOk) sources.ok('net.ping');
    else sources.error('net.ping', L('Ping not possible', 'Ping nicht möglich'), res[0]?.error);
    hub.publish('ping', pingState);
  });
}
