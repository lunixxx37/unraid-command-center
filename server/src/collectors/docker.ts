// Docker: list/details via the socket proxy, CPU/RAM/IO from cgroup v2, network from /host/proc/<pid>/net/dev.
import path from 'node:path';
import { config } from '../config.js';
import { readText } from '../util/fsx.js';
import { errMsg, round, sleep } from '../util/misc.js';
import { L } from '../i18n.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { record } from '../core/history.js';
import { every } from '../core/scheduler.js';
import { settings } from '../core/settings.js';
import { parseNetDev } from './netparse.js';

export async function dockerApi(p: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  return fetch(config.dockerUrl + p, { ...init, signal: init.signal ?? AbortSignal.timeout(timeoutMs) });
}
export async function dockerJson<T>(p: string): Promise<T> {
  const r = await dockerApi(p);
  if (!r.ok) throw new Error(`Docker ${p}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export interface ContainerInfo {
  id: string; name: string; image: string; state: string; status: string; health: string | null;
  created: number; startedAt: number | null; finishedAt: number | null; exitCode: number | null; restarts: number; oomKilled: boolean;
  ports: { priv: number; pub: number | null; type: string; ip?: string }[];
  networks: { name: string; ip: string | null; mac?: string }[];
  networkMode: string; pid: number | null; memLimit: number | null; cpuset: string | null;
  webui: string | null; compose: string | null; protected: boolean; self: boolean;
  cpu: number | null; mem: number | null; memPct: number | null; netRx: number | null; netTx: number | null; netRxTotal: number | null; netTxTotal: number | null;
  blkRead: number | null; blkWrite: number | null; pids: number | null; netShared: boolean;
}

const inspectCache = new Map<string, { key: string; data: any }>();
const prevCg = new Map<string, { t: number; usage: number; rx: number | null; tx: number | null; rb: number; wb: number }>();
let containers: ContainerInfo[] = [];

function resolveWebui(tpl: string | undefined, c: any, ip: string | null): string | null {
  if (!tpl) return null;
  const hostIp = config.serverIp ?? '';
  let u = tpl.replace(/\[IP\]/g, c.HostConfig?.NetworkMode?.startsWith('br') && ip ? ip : hostIp);
  u = u.replace(/\[PORT:(\d+)\]/g, (_, p) => {
    const b = c.HostConfig?.PortBindings?.[`${p}/tcp`]?.[0]?.HostPort;
    return b ?? p;
  });
  return /^https?:\/\//.test(u) && !u.includes('[') ? u : null;
}

async function readCg(id: string) {
  const dir = path.join(config.hostCgroup, 'docker', id);
  const cpuStat = await readText(path.join(dir, 'cpu.stat'));
  if (cpuStat === null) return null;
  const usage = Number(/usage_usec (\d+)/.exec(cpuStat)?.[1] ?? NaN);
  const mem = Number((await readText(path.join(dir, 'memory.current')))?.trim());
  const memStat = await readText(path.join(dir, 'memory.stat'));
  const inactiveFile = Number(/inactive_file (\d+)/.exec(memStat ?? '')?.[1] ?? 0);
  const maxRaw = (await readText(path.join(dir, 'memory.max')))?.trim();
  const io = (await readText(path.join(dir, 'io.stat'))) ?? '';
  let rb = 0, wb = 0;
  for (const m of io.matchAll(/rbytes=(\d+) wbytes=(\d+)/g)) {
    rb += Number(m[1]);
    wb += Number(m[2]);
  }
  const pids = Number((await readText(path.join(dir, 'pids.current')))?.trim());
  return { usage, mem: Number.isFinite(mem) ? mem - inactiveFile : null, max: maxRaw && maxRaw !== 'max' ? Number(maxRaw) : null, rb, wb, pids: Number.isFinite(pids) ? pids : null };
}

async function readNet(pid: number) {
  const t = await readText(path.join(config.hostProc, String(pid), 'net', 'dev'));
  if (!t) return null;
  let rx = 0, tx = 0;
  for (const i of parseNetDev(t)) {
    if (i.name === 'lo') continue;
    rx += i.rxBytes;
    tx += i.txBytes;
  }
  return { rx, tx };
}

async function refresh() {
  const list = await dockerJson<any[]>('/containers/json?all=1');
  sources.ok('docker.api');
  const t = Date.now();
  const out: ContainerInfo[] = [];
  let cgOk = 0;
  for (const s of list) {
    const key = `${s.Id}:${s.State}:${s.Status}`;
    let ins = inspectCache.get(s.Id);
    if (!ins || ins.key !== key) {
      try {
        ins = { key, data: await dockerJson<any>(`/containers/${s.Id}/json`) };
        inspectCache.set(s.Id, ins);
      } catch {
        ins = { key, data: null };
      }
    }
    const c = ins.data ?? {};
    const name = (s.Names?.[0] ?? '').replace(/^\//, '');
    const running = s.State === 'running';
    const networks = Object.entries<any>(c.NetworkSettings?.Networks ?? s.NetworkSettings?.Networks ?? {}).map(([n, v]) => ({ name: n, ip: v.IPAddress || null, mac: v.MacAddress || undefined }));
    const networkMode = c.HostConfig?.NetworkMode ?? s.HostConfig?.NetworkMode ?? '';
    const netShared = networkMode === 'host' || networkMode.startsWith('container:');
    const pid = running ? c.State?.Pid || null : null;
    let cpu: number | null = null, mem: number | null = null, netRx: number | null = null, netTx: number | null = null;
    let blkRead: number | null = null, blkWrite: number | null = null, pids: number | null = null, memLimit: number | null = c.HostConfig?.Memory || null;
    let rxTot: number | null = null, txTot: number | null = null;
    if (running) {
      const cg = await readCg(s.Id);
      if (cg) {
        cgOk++;
        mem = cg.mem;
        pids = cg.pids;
        if (cg.max) memLimit = cg.max;
        const net = pid && !netShared ? await readNet(pid) : null;
        rxTot = net?.rx ?? null;
        txTot = net?.tx ?? null;
        const p = prevCg.get(s.Id);
        if (p && t > p.t) {
          const dt = (t - p.t) / 1000;
          cpu = Math.max(0, ((cg.usage - p.usage) / 1e6 / dt) * 100); // 100 % = one thread
          if (net && p.rx !== null && p.tx !== null) {
            netRx = Math.max(0, (net.rx - p.rx) / dt);
            netTx = Math.max(0, (net.tx - p.tx) / dt);
          }
          blkRead = Math.max(0, (cg.rb - p.rb) / dt);
          blkWrite = Math.max(0, (cg.wb - p.wb) / dt);
        }
        prevCg.set(s.Id, { t, usage: cg.usage, rx: net?.rx ?? null, tx: net?.tx ?? null, rb: cg.rb, wb: cg.wb });
      }
    } else prevCg.delete(s.Id);
    const labels = c.Config?.Labels ?? s.Labels ?? {};
    const ip = networks.find((n) => n.ip)?.ip ?? null;
    const info: ContainerInfo = {
      id: s.Id, name, image: s.Image, state: s.State, status: s.Status,
      health: c.State?.Health?.Status ?? null,
      created: s.Created * 1000,
      startedAt: c.State?.StartedAt && !c.State.StartedAt.startsWith('0001') ? Date.parse(c.State.StartedAt) : null,
      finishedAt: c.State?.FinishedAt && !c.State.FinishedAt.startsWith('0001') ? Date.parse(c.State.FinishedAt) : null,
      exitCode: c.State?.ExitCode ?? null, restarts: c.RestartCount ?? 0, oomKilled: !!c.State?.OOMKilled,
      ports: (s.Ports ?? [])
        .filter((p: any) => !p.IP || p.IP === '0.0.0.0' || p.IP === '::' ? true : true)
        .reduce((acc: any[], p: any) => {
          if (!acc.some((x) => x.priv === p.PrivatePort && x.pub === (p.PublicPort ?? null) && x.type === p.Type)) acc.push({ priv: p.PrivatePort, pub: p.PublicPort ?? null, type: p.Type });
          return acc;
        }, []),
      networks, networkMode, pid, memLimit, cpuset: c.HostConfig?.CpusetCpus || null,
      webui: resolveWebui(labels['net.unraid.docker.webui'], c, ip),
      compose: labels['com.docker.compose.project'] ?? null,
      protected: config.protectedPattern.test(name),
      self: config.selfContainers.includes(name),
      cpu: round(cpu, 1), mem, memPct: mem !== null && memLimit ? round((mem / memLimit) * 100, 1) : null,
      netRx: round(netRx, 0), netTx: round(netTx, 0), netRxTotal: rxTot, netTxTotal: txTot,
      blkRead: round(blkRead, 0), blkWrite: round(blkWrite, 0), pids, netShared,
    };
    out.push(info);
    if (running) {
      record(`ctr.${name}.cpu`, info.cpu);
      record(`ctr.${name}.mem`, info.mem);
      if (!netShared) {
        record(`ctr.${name}.rx`, info.netRx);
        record(`ctr.${name}.tx`, info.netTx);
      }
    }
  }
  for (const id of inspectCache.keys()) if (!list.some((s) => s.Id === id)) inspectCache.delete(id);
  containers = out.sort((a, b) => a.name.localeCompare(b.name));
  if (cgOk || !out.some((c) => c.state === 'running')) sources.ok('docker.cgroups');
  else sources.unavailable('docker.cgroups', L('The host\'s cgroup files are not mounted.', 'Die cgroup-Dateien des Hosts sind nicht eingebunden.'), undefined, `${config.hostCgroup}/docker`);
  const running = out.filter((c) => c.state === 'running');
  record('docker.running', running.length);
  hub.publish('docker', { containers, q: sources.q('docker.api') });
}

// ---- Events (Stream) ----
type EventHandler = (ev: { action: string; name: string; id: string; ts: number; attrs: Record<string, string> }) => void;
const eventHandlers: EventHandler[] = [];
export function onDockerEvent(fn: EventHandler) {
  eventHandlers.push(fn);
}

async function eventLoop() {
  for (;;) {
    try {
      const filters = encodeURIComponent(JSON.stringify({ type: ['container'] }));
      const ctrl = new AbortController();
      const r = await fetch(`${config.dockerUrl}/events?filters=${filters}`, { signal: ctrl.signal });
      if (!r.ok || !r.body) throw new Error(`events HTTP ${r.status}`);
      sources.ok('docker.events');
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          try {
            const e = JSON.parse(line);
            const action = String(e.Action ?? e.status ?? '');
            if (action.startsWith('exec_')) continue;
            const ev = { action, name: e.Actor?.Attributes?.name ?? '', id: e.Actor?.ID ?? e.id ?? '', ts: Math.floor((e.timeNano ?? e.time * 1e9) / 1e6), attrs: e.Actor?.Attributes ?? {} };
            for (const h of eventHandlers) h(ev);
            if (['start', 'die', 'stop', 'restart', 'health_status', 'oom', 'destroy', 'create', 'pause', 'unpause'].some((a) => action.startsWith(a))) {
              setTimeout(() => void refresh().catch(() => {}), 300);
            }
          } catch {
            /* ignore */
          }
        }
      }
      throw new Error('events stream ended');
    } catch (e) {
      sources.error('docker.events', L('Docker event stream interrupted', 'Docker-Ereignisstrom unterbrochen'), errMsg(e));
      await sleep(10000);
    }
  }
}

export async function containerAction(id: string, action: 'start' | 'stop' | 'restart'): Promise<{ ok: boolean; status: number; message?: string }> {
  const r = await dockerApi(`/containers/${encodeURIComponent(id)}/${action}${action === 'start' ? '' : '?t=20'}`, { method: 'POST' }, 60000);
  const txt = r.ok ? '' : await r.text().catch(() => '');
  setTimeout(() => void refresh().catch(() => {}), 500);
  return { ok: r.ok || r.status === 304, status: r.status, message: txt.slice(0, 300) };
}

/** Decode a (multiplexed) Docker log stream into lines. */
export function demux(buf: Buffer, tty: boolean): { stream: 'stdout' | 'stderr'; line: string }[] {
  const out: { stream: 'stdout' | 'stderr'; line: string }[] = [];
  if (tty) {
    for (const l of buf.toString('utf8').split('\n')) if (l) out.push({ stream: 'stdout', line: l.replace(/\r$/, '') });
    return out;
  }
  let off = 0;
  while (off + 8 <= buf.length) {
    const type = buf[off];
    const len = buf.readUInt32BE(off + 4);
    if (off + 8 + len > buf.length) break;
    const s = buf.subarray(off + 8, off + 8 + len).toString('utf8');
    for (const l of s.split('\n')) if (l) out.push({ stream: type === 2 ? 'stderr' : 'stdout', line: l.replace(/\r$/, '') });
    off += 8 + len;
  }
  return out;
}

export async function containerLogs(id: string, tail = 300): Promise<{ ts: number | null; stream: string; line: string }[]> {
  const c = containers.find((x) => x.id === id);
  const ins = inspectCache.get(id)?.data;
  const r = await dockerApi(`/containers/${encodeURIComponent(id)}/logs?stdout=1&stderr=1&timestamps=1&tail=${Math.min(5000, Math.max(1, tail))}`, {}, 15000);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return demux(buf, !!ins?.Config?.Tty).map((x) => {
    const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s(.*)$/.exec(x.line);
    return { ts: m ? Date.parse(m[1]) : null, stream: x.stream, line: (m ? m[2] : x.line).slice(0, 4000) };
  }).filter(() => !!c || true);
}

export function getContainers() {
  return containers;
}
export function getInspect(id: string) {
  return inspectCache.get(id)?.data ?? null;
}

export async function startDocker() {
  sources.define('docker.api', () => L('Docker API (socket proxy)', 'Docker-API (Socket-Proxy)'), 'Docker', settings().intervals.fast);
  sources.define('docker.cgroups', () => L('Container resources (cgroup v2)', 'Container-Ressourcen (cgroup v2)'), 'Docker', settings().intervals.fast);
  sources.define('docker.events', () => L('Docker events', 'Docker-Ereignisse'), 'Docker');
  every('docker', () => Math.max(settings().intervals.fast, 2000), async () => {
    try {
      await refresh();
    } catch (e) {
      sources.error('docker.api', L('Socket proxy not responding', 'Socket-Proxy antwortet nicht'), errMsg(e));
      throw e;
    }
  });
  void eventLoop();
}
