// Docker area: states, sorting, dependencies (DESIGN §6.11, §7.7, §10.4).
import { api } from '@/lib/api';
import { t } from '@/i18n';
import type { Container } from '@/shell/types';

export type Group = 'error' | 'running' | 'stopped';
export type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'off';

export interface CState {
  group: Group;
  tone: Tone;
  /** Word shown in the pill (§12.1, lower case) */
  label: string;
  /** Values not reliable yet (starting) → skeleton */
  transient: boolean;
}

/** Exit codes that mean a normal stop (0, SIGINT, SIGKILL after timeout, SIGTERM). */
const CLEAN_EXIT = new Set([0, 130, 137, 143]);

export function stateOf(c: Container): CState {
  if (c.state === 'running') {
    if (c.health === 'unhealthy') return { group: 'error', tone: 'warn', label: t('unhealthy'), transient: false };
    if (c.health === 'starting') return { group: 'running', tone: 'info', label: t('starting'), transient: true };
    return { group: 'running', tone: 'ok', label: t('running'), transient: false };
  }
  if (c.state === 'restarting') return { group: 'error', tone: 'info', label: t('restarting'), transient: true };
  if (c.state === 'paused') return { group: 'stopped', tone: 'off', label: t('paused'), transient: false };
  if (c.state === 'created') return { group: 'stopped', tone: 'off', label: t('created'), transient: false };
  if (c.state === 'dead' || c.oomKilled || (c.exitCode !== null && !CLEAN_EXIT.has(c.exitCode))) return { group: 'error', tone: 'crit', label: t('crashed'), transient: false };
  return { group: 'stopped', tone: 'off', label: t('stopped'), transient: false };
}

export const GROUP_RANK: Record<Group, number> = { error: 0, running: 1, stopped: 2 };

export type SortKey = 'name' | 'cpu' | 'mem' | 'net' | 'uptime';
/** Sort options; call at render time so the labels follow the active language. */
export const sortOptions = (): { value: SortKey; label: string }[] => [
  { value: 'name', label: t('Name') },
  { value: 'cpu', label: 'CPU' },
  { value: 'mem', label: 'RAM' },
  { value: 'net', label: t('Network') },
  { value: 'uptime', label: 'Uptime' },
];

export const netOf = (c: Container) => (c.netShared || c.netRx === null || c.netTx === null ? null : c.netRx + c.netTx);
export const uptimeSec = (c: Container, now: number) => (c.state === 'running' && c.startedAt ? Math.max(0, (now - c.startedAt) / 1000) : null);

/** Errors first, then running, then stopped; within each group by the selected key. */
export function sortContainers(list: Container[], key: SortKey, now: number): Container[] {
  const val = (c: Container): number | string | null => {
    switch (key) {
      case 'cpu': return c.cpu;
      case 'mem': return c.mem;
      case 'net': return netOf(c);
      case 'uptime': return uptimeSec(c, now);
      default: return c.name.toLowerCase();
    }
  };
  return [...list].sort((a, b) => {
    const g = GROUP_RANK[stateOf(a).group] - GROUP_RANK[stateOf(b).group];
    if (g) return g;
    const va = val(a), vb = val(b);
    if (key === 'name') return String(va).localeCompare(String(vb), 'de');
    if (va === null && vb === null) return a.name.localeCompare(b.name, 'de');
    if (va === null) return 1;
    if (vb === null) return -1;
    return (vb as number) - (va as number);
  });
}

export function matches(c: Container, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return [c.name, c.image, c.networkMode, ...c.networks.map((n) => `${n.name} ${n.ip ?? ''}`), ...c.ports.map((p) => `${p.pub ?? ''} ${p.priv}`)].some((x) => x.toLowerCase().includes(s));
}

/** Compact port label: ":8443", ":8080→80". */
export function portLabel(p: Container['ports'][number]): string {
  return p.pub ? (p.pub === p.priv ? `:${p.pub}` : `:${p.pub}→${p.priv}`) : `${p.priv}/${p.type}`;
}

export function primaryIp(c: Container): string | null {
  return c.networks.find((n) => n.ip)?.ip ?? null;
}

/** CPU pins "0,1,16-19" → set of threads. */
export function parseCpuset(s: string | null): Set<number> {
  const out = new Set<number>();
  if (!s) return out;
  for (const part of s.split(',')) {
    const [a, b] = part.split('-').map((x) => Number(x.trim()));
    if (!Number.isFinite(a)) continue;
    for (let i = a; i <= (Number.isFinite(b) ? b : a); i++) out.add(i);
  }
  return out;
}

// ---------- Details ----------
export interface ContainerDetail extends Container {
  env: string[];
  mounts: { src: string; dst: string; rw: boolean; type: string }[];
  restartPolicy: string | null;
  privileged: boolean;
  capAdd: string[];
  devices: string[];
  labels: Record<string, string>;
  cmd: string[] | null;
  entrypoint: string[] | null;
}

const detailCache = new Map<string, { ts: number; p: Promise<ContainerDetail | null> }>();
export function loadDetail(name: string, maxAgeMs = 300e3): Promise<ContainerDetail | null> {
  const hit = detailCache.get(name);
  if (hit && Date.now() - hit.ts < maxAgeMs) return hit.p;
  const p = api.get<ContainerDetail>(`/docker/containers/${encodeURIComponent(name)}`).catch(() => null);
  detailCache.set(name, { ts: Date.now(), p });
  return p;
}

// ---------- Dependencies (§10.4) ----------
export interface Dependency {
  other: string;
  /** uses: this container uses `other`; usedBy: `other` uses this container */
  dir: 'uses' | 'usedBy' | 'compose';
  via: string;
}

/**
 * Dependencies derived from real data: shared Compose project, network mode "container:…" and
 * environment variable names that mention another container by name (e.g. APP_DB_HOST → a container named "db").
 * Variable values are never read, only their names.
 */
export async function findDependencies(target: Container, all: Container[]): Promise<Dependency[]> {
  const out: Dependency[] = [];
  const byKey = new Map(all.map((c) => [c.name.toLowerCase(), c]));
  const byId = new Map(all.map((c) => [c.id, c]));
  const netRef = (c: Container) => {
    if (!c.networkMode.startsWith('container:')) return null;
    const ref = c.networkMode.slice(10);
    return byId.get(ref) ?? all.find((x) => x.id.startsWith(ref)) ?? byKey.get(ref.toLowerCase()) ?? null;
  };
  // Network mode
  const mine = netRef(target);
  if (mine) out.push({ other: mine.name, dir: 'uses', via: t('network of {name}', { name: mine.name }) });
  for (const c of all) if (c !== target && netRef(c)?.id === target.id) out.push({ other: c.name, dir: 'usedBy', via: t('uses its network') });
  // Compose project
  if (target.compose) for (const c of all) if (c !== target && c.compose === target.compose) out.push({ other: c.name, dir: 'compose', via: t('Compose project {name}', { name: target.compose }) });
  // Variable names
  const details = await Promise.all(all.map((c) => loadDetail(c.name)));
  const tokens = (env: string) => env.toLowerCase().split(/[_\W]+/).filter(Boolean);
  const tgtKey = target.name.toLowerCase();
  details.forEach((d, i) => {
    const c = all[i];
    if (!d || c.id === target.id) return;
    const hit = d.env.find((e) => !e.startsWith('HOST_') && tokens(e).includes(tgtKey));
    if (hit) out.push({ other: c.name, dir: 'usedBy', via: hit });
  });
  const own = details[all.findIndex((c) => c.id === target.id)];
  if (own)
    for (const e of own.env) {
      if (e.startsWith('HOST_')) continue;
      for (const t of tokens(e)) {
        const o = byKey.get(t);
        if (o && o.id !== target.id && !out.some((x) => x.other === o.name && x.dir === 'uses')) out.push({ other: o.name, dir: 'uses', via: e });
      }
    }
  return out;
}

/** Why a protected container is critical (§10.4). Which containers are protected comes from the server (`protected` flag). */
export const criticalReason = () => t('Other services may depend on this container. Protected containers are set with CC_PROTECTED.');

export type Action = 'start' | 'stop' | 'restart';
/** Button label for an action. */
export const actionVerb = (a: Action) => ({ start: t('Start'), stop: t('Stop'), restart: t('Restart') })[a];
/** Progress label while an action runs. */
export const actionBusy = (a: Action) => ({ start: t('starting …'), stop: t('stopping …'), restart: t('restarting …') })[a];
/** Toast title after an action: "{name} started". */
export const actionDone = (a: Action, name: string) => ({ start: t('{name} started', { name }), stop: t('{name} stopped', { name }), restart: t('{name} restarted', { name }) })[a];
/** Toast title when an action fails. */
export const actionFailed = (a: Action) => ({ start: t('Start failed'), stop: t('Stop failed'), restart: t('Restart failed') })[a];

export const selfStopTip = () => t('Would shut down this interface');
export const selfRestartTip = () => t('This container is managed through Unraid');
