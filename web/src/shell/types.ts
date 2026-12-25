// Types of the main server payloads (see docs/architecture.md › API).
import type { SourceQ } from '@/components/ui/states';

export interface StatusBar {
  name: string; ip: string | null; version: string | null; uptime: number | null; system: 'ok' | 'warn' | 'crit';
  cpuTemp: number | null; gpuTemp: { value: number | null; source: string };
  containers: { running: number; total: number }; connections: number | null;
  alerts: { crit: number; warn: number; info: number };
  parity: { progressPct: number | null; etaSec: number | null } | null; arrayState: string | null; sourceErrors: number; serverTime: number; tz: string | null;
}

export interface CpuThread { id: number; type: 'P' | 'E'; owner: string; core: number; usage: number | null; freqMhz: number | null; maxMhz: number | null; temp: number | null }
export interface CpuData {
  model: string; threads: number; total: number | null; user: number | null; system: number | null; iowait: number | null; steal: number | null;
  perThread: CpuThread[]; owners: { label: string; cpus: number[]; usage: number | null }[];
  load: [number, number, number] | null; uptime: number | null; freq: { avg: number | null; max: number | null };
  temp: { package: number | null; max: number | null }; power: { pkgW: number | null; coreW: number | null } | null; powerQ: SourceQ; governor: string | null;
}
export interface MemData {
  total: number; free: number; available: number; used: number; cache: number; buffers: number; shmem: number; usedPct: number | null;
  swapTotal: number; swapUsed: number; anonHuge: number; arc: { size: number | null; cMax: number | null; cMin: number | null; hitRatio: number | null } | null;
}
export interface MemBudget {
  total: number; used: number; available: number; cache: number; swap: number; usedPct: number | null; committed: number; committedPct: number;
  items: { id: string; label: string; kind: 'vm' | 'arc' | 'container' | 'rest'; max: number | null; used: number | null }[];
  thresholds: { warn: number; crit: number }; note: string;
}
export interface Sensor { id: string; chip: string; label: string; kind: 'cpu' | 'core' | 'board' | 'nvme' | 'acpi' | 'other'; value: number | null; high?: number | null; crit?: number | null; device?: string }
export interface GpuData {
  igpu: { name: string; card: string; freq: { act: number | null; cur: number | null; max: number | null; rp0: number | null }; busy: number | null; rc6: number | null; awake: number | null; throttle: string[]; engines: Record<string, number> | null; enginesState: { state: string; reason?: string }; sriov: number } | null;
  igpuQ: SourceQ; igpuTemp: { value: number | null; source: string }; igpuPower: SourceQ; dgpu: SourceQ & { name: string; vm: string };
}
export interface Disk {
  name: string; device: string; kind: 'hdd' | 'ssd' | 'nvme' | 'flash'; role: string; model: string; serial: string; size: number | null; status: string; color: string; spundown: boolean;
  temp: number | null; tempState: string; reads: number; writes: number; errors: number; fs: string | null; fsStatus: string | null; fsSize: number | null; fsFree: number | null; fsUsed: number | null; fsProfile: string | null;
  warnPct: number | null; critPct: number | null; pool: string | null; boot?: boolean; io: { read: number | null; write: number | null; util: number | null } | null;
  smart: { kind: string; health: 'ok' | 'warn' | 'crit' | 'unknown'; issues: string[]; powerOnHours: number | null; wear: number | null } | null;
}
export interface StorageData {
  array: { state: string | null; fsState: string | null; disabled: number; invalid: number; missing: number; moverActive: boolean };
  parity: { running: boolean; action: string | null; progressPct: number | null; rate: number | null; etaSec: number | null; errors: number; lastStart: number | null; lastEnd: number | null; lastExit: number | null; correcting: boolean; pausedOrStopped: boolean };
  disks: Disk[]; pools: Record<string, string>; shares: { name: string; comment: string; useCache: string; pool: string | null; free: number | null; used: number | null; color: string }[];
}
export interface Iface { name: string; kind: string; vm: string | null; rx: number | null; tx: number | null; rxTotal: number; txTotal: number; rxErrs: number; txErrs: number; rxDrop: number; txDrop: number; speedMbit: number | null; util: number | null }
export interface NetData { main: string | null; ifaces: Iface[]; veth: { count: number; rx: number | null; tx: number | null }; serverIp: string | null }
export interface Container {
  id: string; name: string; image: string; state: string; status: string; health: string | null; created: number; startedAt: number | null; finishedAt: number | null; exitCode: number | null; restarts: number; oomKilled: boolean;
  ports: { priv: number; pub: number | null; type: string }[]; networks: { name: string; ip: string | null; mac?: string }[]; networkMode: string; pid: number | null; memLimit: number | null; cpuset: string | null;
  webui: string | null; compose: string | null; protected: boolean; self: boolean;
  cpu: number | null; mem: number | null; memPct: number | null; netRx: number | null; netTx: number | null; netRxTotal: number | null; netTxTotal: number | null; blkRead: number | null; blkWrite: number | null; pids: number | null; netShared: boolean;
}
export interface Vm {
  name: string; state: string; running: boolean; autostart: boolean; vcpus: number; pins: Record<string, string>; emulatorPin: string | null; memory: number | null; memoryRss: number | null;
  hostdevs: { addr: string; name: string }[]; disks: { dev: string; file: string }[]; ifaces: { dev: string | null; mac: string; bridge: string | null }[];
  cpu: number | null; cpuOfVcpus: number | null; netRx: number | null; netTx: number | null; diskRead: number | null; diskWrite: number | null; os: string | null;
}
export interface LogRow { id: number; ts: number; lastTs: number; source: string; category: string; severity: number; sev: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL'; host: string | null; app: string | null; message: string; count: number; anomaly: number; meta: any }
export interface EventItem { ts: number; kind: string; level: 'info' | 'warn' | 'crit'; title: string; detail?: string; logId?: number; alertId?: number; container?: string; ip?: string | null; category?: string }
export interface Alert { id: number; rule_id: string; subject: string | null; level: 'info' | 'warn' | 'crit'; title: string; detail: string | null; value: number | null; started: number; ended: number | null; acked: number | null; archived: number | null; notified: string | null }
export interface ServiceState { id: string; name: string; group: string; target: string; kind: 'tcp' | 'http'; ok: boolean | null; ms: number | null; error: string | null; failStreak: number; lastChange: number; container?: string | null; domains?: string[]; everOk: boolean; lastOk: number | null }
export interface PingState { label: string; host: string; rtt: number | null; loss: number | null; ts: number; error?: string }
export interface ConnSummary { total: number; inbound: number; outbound: number; public: number; namespaces: number; volume: SourceQ }
export interface GeoLive { ts: number; dir: 'in' | 'out'; type: 'http' | 'tunnel' | 'direct' | 'outbound'; ip: string; host?: string; path?: string; status?: number | null; port?: number; owner?: string; service?: string | null; vpn?: boolean; country: string | null; cc: string | null; city: string | null; lat: number | null; lon: number | null; acc: 'city' | 'country' | null }
