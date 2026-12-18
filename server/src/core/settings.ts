// Runtime settings (persisted in the settings table) with defaults and validation.
import { getSetting, setSetting } from '../db/db.js';

export interface AppSettings {
  /** Language for server-generated texts and the UI */
  language: 'en' | 'de';
  intervals: {
    fast: number; // CPU/RAM/network/containers (ms)
    sensors: number; // temperatures, GPU, power
    conns: number; // connections
    storage: number; // emhttp, SMART
    vms: number;
    services: number;
    ping: number;
  };
  retention: { logsDays: number; logsMaxRows: number; accessDays: number; metrics1mDays: number; metrics15mDays: number; dnsDays: number; alertsDays: number };
  thresholds: { cpuWarn: number; cpuCrit: number; ramWarn: number; ramCrit: number; diskWarn: number; diskCrit: number };
  /** empty = automatic (gateway, DNS server, 1.1.1.1) */
  pingTargets: { id: string; label: string; host: string }[];
  serviceChecks: { autoDiscover: boolean; extra: { id: string; name: string; url: string }[] };
  sensorNames: Record<string, string>;
  /** containers whose outbound targets are VPN endpoints; empty = names containing "vpn" */
  vpnContainers: string[];
  geo: { autoUpdate: boolean };
  logs: { containerLogs: boolean; containerMaxLinesPerSec: number; excludeContainers: string[] };
  /** AdGuard Home instances; empty = as configured on the agent (CC_DNS_INSTANCES) */
  dnsInstances: { id: string; label: string }[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  intervals: { fast: 2000, sensors: 3000, conns: 5000, storage: 30000, vms: 10000, services: 30000, ping: 10000 },
  retention: { logsDays: 14, logsMaxRows: 500000, accessDays: 90, metrics1mDays: 8, metrics15mDays: 400, dnsDays: 30, alertsDays: 180 },
  thresholds: { cpuWarn: 80, cpuCrit: 90, ramWarn: 85, ramCrit: 92, diskWarn: 80, diskCrit: 90 },
  pingTargets: [],
  serviceChecks: { autoDiscover: true, extra: [] },
  sensorNames: {},
  vpnContainers: [],
  geo: { autoUpdate: true },
  logs: { containerLogs: true, containerMaxLinesPerSec: 30, excludeContainers: [] },
  dnsInstances: [],
};

let cache: AppSettings | null = null;

function deepMerge<T>(base: T, over: any): T {
  if (over === null || typeof over !== 'object' || Array.isArray(over)) return (over ?? base) as T;
  const out: any = Array.isArray(base) ? [...(base as any)] : { ...(base as any) };
  for (const k of Object.keys(over)) {
    const b = (base as any)?.[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) ? deepMerge(b, over[k]) : over[k];
  }
  return out;
}

export function settings(): AppSettings {
  if (!cache) cache = deepMerge(DEFAULT_SETTINGS, getSetting('app', {}));
  return cache!;
}

const clamp = (v: any, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/** Validates and stores a partial update. Unknown keys are dropped. */
export function updateSettings(patch: any): AppSettings {
  const cur = settings();
  const next: AppSettings = deepMerge(cur, {});
  if (patch?.language === 'en' || patch?.language === 'de') next.language = patch.language;
  if (patch?.intervals) {
    const I = patch.intervals;
    const d = DEFAULT_SETTINGS.intervals;
    next.intervals = {
      fast: clamp(I.fast ?? cur.intervals.fast, 1000, 10000, d.fast),
      sensors: clamp(I.sensors ?? cur.intervals.sensors, 1000, 30000, d.sensors),
      conns: clamp(I.conns ?? cur.intervals.conns, 2000, 60000, d.conns),
      storage: clamp(I.storage ?? cur.intervals.storage, 10000, 300000, d.storage),
      vms: clamp(I.vms ?? cur.intervals.vms, 3000, 120000, d.vms),
      services: clamp(I.services ?? cur.intervals.services, 10000, 600000, d.services),
      ping: clamp(I.ping ?? cur.intervals.ping, 2000, 120000, d.ping),
    };
  }
  if (patch?.retention) {
    const R = patch.retention, c = cur.retention;
    next.retention = {
      logsDays: clamp(R.logsDays ?? c.logsDays, 1, 90, 14),
      logsMaxRows: clamp(R.logsMaxRows ?? c.logsMaxRows, 10000, 3000000, 500000),
      accessDays: clamp(R.accessDays ?? c.accessDays, 1, 365, 90),
      metrics1mDays: clamp(R.metrics1mDays ?? c.metrics1mDays, 1, 31, 8),
      metrics15mDays: clamp(R.metrics15mDays ?? c.metrics15mDays, 30, 1000, 400),
      dnsDays: clamp(R.dnsDays ?? c.dnsDays, 1, 365, 30),
      alertsDays: clamp(R.alertsDays ?? c.alertsDays, 7, 1000, 180),
    };
  }
  if (patch?.thresholds) {
    const T = patch.thresholds, c = cur.thresholds;
    next.thresholds = {
      cpuWarn: clamp(T.cpuWarn ?? c.cpuWarn, 1, 100, 80), cpuCrit: clamp(T.cpuCrit ?? c.cpuCrit, 1, 100, 90),
      ramWarn: clamp(T.ramWarn ?? c.ramWarn, 1, 100, 85), ramCrit: clamp(T.ramCrit ?? c.ramCrit, 1, 100, 92),
      diskWarn: clamp(T.diskWarn ?? c.diskWarn, 1, 100, 80), diskCrit: clamp(T.diskCrit ?? c.diskCrit, 1, 100, 90),
    };
  }
  if (Array.isArray(patch?.pingTargets)) {
    next.pingTargets = patch.pingTargets
      .filter((t: any) => typeof t?.host === 'string' && /^[a-zA-Z0-9.:-]{1,253}$/.test(t.host))
      .slice(0, 10)
      .map((t: any, i: number) => ({ id: String(t.id ?? `p${i}`).slice(0, 32), label: String(t.label ?? t.host).slice(0, 64), host: t.host }));
  }
  if (patch?.serviceChecks) {
    next.serviceChecks = {
      autoDiscover: patch.serviceChecks.autoDiscover !== false,
      extra: Array.isArray(patch.serviceChecks.extra)
        ? patch.serviceChecks.extra
            .filter((e: any) => typeof e?.url === 'string' && /^https?:\/\/[^\s]{1,300}$/.test(e.url))
            .slice(0, 50)
            .map((e: any, i: number) => ({ id: String(e.id ?? `x${i}`).slice(0, 32), name: String(e.name ?? e.url).slice(0, 64), url: e.url }))
        : cur.serviceChecks.extra,
    };
  }
  if (patch?.sensorNames && typeof patch.sensorNames === 'object') {
    const o: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch.sensorNames)) if (typeof v === 'string' && k.length < 80) o[k] = v.slice(0, 40);
    next.sensorNames = o;
  }
  if (Array.isArray(patch?.vpnContainers)) next.vpnContainers = patch.vpnContainers.filter((s: any) => typeof s === 'string').slice(0, 20);
  if (patch?.geo) next.geo = { autoUpdate: patch.geo.autoUpdate !== false };
  if (patch?.logs) {
    next.logs = {
      containerLogs: patch.logs.containerLogs ?? cur.logs.containerLogs,
      containerMaxLinesPerSec: clamp(patch.logs.containerMaxLinesPerSec ?? cur.logs.containerMaxLinesPerSec, 1, 500, 30),
      excludeContainers: Array.isArray(patch.logs.excludeContainers) ? patch.logs.excludeContainers.filter((s: any) => typeof s === 'string').slice(0, 100) : cur.logs.excludeContainers,
    };
  }
  setSetting('app', next);
  cache = next;
  listeners.forEach((l) => l(next));
  return next;
}

const listeners: ((s: AppSettings) => void)[] = [];
export function onSettingsChange(fn: (s: AppSettings) => void) {
  listeners.push(fn);
}
