// Hardware: CPU (total/per thread, clock, load), RAM (+ZFS ARC), sensors, iGPU, CPU power.
import path from 'node:path';
import os from 'node:os';
import { config } from '../config.js';
import { readText, readNum, listDir, readTextSync } from '../util/fsx.js';
import { parseRangeList, round } from '../util/misc.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { record } from '../core/history.js';
import { every } from '../core/scheduler.js';
import { settings } from '../core/settings.js';
import { agentGet } from '../core/agent.js';
import { L, onLanguageChange } from '../i18n.js';
import { getVms } from './vms.js';
import { pciInfo } from '../util/pci.js';
import fs from 'node:fs';

const SYS = config.sysfs;

// ---------------- CPU ----------------
interface CpuTimes { total: number; idle: number; iowait: number; user: number; system: number; steal: number }
let prev: Map<string, CpuTimes> | null = null;
let topo: { id: number; type: 'P' | 'E'; core: number; maxMhz: number | null; owner: string }[] = [];
let owners: { label: string; cpus: number[] }[] = [];
let cpuModel = '';

function parseStat(text: string): Map<string, CpuTimes> {
  const m = new Map<string, CpuTimes>();
  for (const line of text.split('\n')) {
    if (!line.startsWith('cpu')) continue;
    const p = line.trim().split(/\s+/);
    const v = p.slice(1).map(Number);
    const [user, nice, system, idle, iowait, irq, softirq, steal] = v;
    const total = v.slice(0, 8).reduce((a, b) => a + (b || 0), 0);
    m.set(p[0], { total, idle: idle + iowait, iowait, user: user + nice, system: system + irq + softirq, steal: steal || 0 });
  }
  return m;
}

async function initTopology() {
  const n = os.cpus().length;
  cpuModel = (os.cpus()[0]?.model ?? '').replace(/\(R\)|\(TM\)|CPU|Processor/g, '').replace(/\d+(st|nd|rd|th) Gen /, '').replace(/ @ .*$/, '').replace(/\s+/g, ' ').trim();
  const pcpus = new Set(parseRangeList((await readText(`${SYS}/devices/cpu_core/cpus`))?.trim() ?? ''));
  owners = staticOwners();
  topo = [];
  for (let i = 0; i < n; i++) {
    const core = (await readNum(`${SYS}/devices/system/cpu/cpu${i}/topology/core_id`)) ?? i;
    const maxKhz = await readNum(`${SYS}/devices/system/cpu/cpu${i}/cpufreq/cpuinfo_max_freq`);
    const owner = owners.find((o) => o.cpus.includes(i))?.label ?? '';
    topo.push({ id: i, type: pcpus.size ? (pcpus.has(i) ? 'P' : 'E') : 'P', core, maxMhz: maxKhz ? Math.round(maxKhz / 1000) : null, owner });
  }
}

/** Manual ownership from CC_THREAD_OWNERS ("0-1:Host;2-11:VM Workstation"). */
function staticOwners() {
  if (!config.threadOwners) return [];
  return config.threadOwners.split(';').map((s) => {
    const [range, label] = s.split(':');
    return { label: label?.trim() ?? '', cpus: parseRangeList(range ?? '') };
  });
}

/** Thread ownership derived from the vCPU pinning of running VMs; all other threads belong to the host. */
function deriveOwners(n: number) {
  if (config.threadOwners) return staticOwners();
  const byThread = new Map<number, string[]>();
  for (const vm of getVms()) {
    if (!vm.running) continue;
    for (const set of Object.values<string>(vm.pins ?? {})) for (const c of parseRangeList(set)) {
      const l = byThread.get(c) ?? [];
      if (!l.includes(`VM ${vm.name}`)) l.push(`VM ${vm.name}`);
      byThread.set(c, l);
    }
  }
  const groups = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const label = byThread.get(i)?.join(' / ') ?? 'Host';
    groups.set(label, [...(groups.get(label) ?? []), i]);
  }
  return [...groups.entries()].map(([label, cpus]) => ({ label, cpus }));
}

// ---------------- Sensors ----------------
interface Sensor { id: string; chip: string; label: string; kind: 'cpu' | 'core' | 'board' | 'nvme' | 'acpi' | 'other'; value: number | null; high?: number | null; crit?: number | null; device?: string }
let coreTemps = new Map<number, number>();
let lastSensors: Sensor[] = [];

async function readSensors(): Promise<Sensor[]> {
  const base = `${SYS}/class/hwmon`;
  const out: Sensor[] = [];
  const names = settings().sensorNames;
  const cores = new Map<number, number>();
  for (const h of await listDir(base)) {
    const dir = path.join(base, h);
    const chip = (await readText(path.join(dir, 'name')))?.trim() ?? h;
    let device = '';
    if (chip === 'nvme') {
      // hwmon → nvmeX → serial number (to match the sensor to its disk)
      device = (await readText(path.join(dir, 'device', 'serial')))?.trim() ?? '';
    }
    const files = (await listDir(dir)).filter((f) => /^temp\d+_input$/.test(f)).sort((a, b) => parseInt(a.slice(4)) - parseInt(b.slice(4)));
    for (const f of files) {
      const idx = f.slice(0, -6);
      const raw = await readNum(path.join(dir, f));
      const label = (await readText(path.join(dir, `${idx}_label`)))?.trim() ?? idx;
      const high = await readNum(path.join(dir, `${idx}_max`));
      const crit = await readNum(path.join(dir, `${idx}_crit`));
      let kind: Sensor['kind'] = 'other';
      if (chip === 'coretemp') kind = /^Core/.test(label) ? 'core' : 'cpu';
      else if (chip === 'gigabyte_wmi' || chip.startsWith('nct') || chip.startsWith('it8')) kind = 'board';
      else if (chip === 'nvme') kind = 'nvme';
      else if (chip === 'acpitz') kind = 'acpi';
      const id = `${chip}${device ? '.' + device : ''}.${idx}`;
      const value = raw === null ? null : raw / 1000;
      if (kind === 'core' && value !== null) {
        const m = /Core (\d+)/.exec(label);
        if (m) cores.set(Number(m[1]), value);
      }
      out.push({
        id, chip, kind, device,
        label: names[id] ?? (kind === 'board' && label === idx ? `${L('Mainboard', 'Mainboard')} ${idx.replace('temp', '')}` : chip === 'acpitz' ? `ACPI ${idx.replace('temp', '')}` : label),
        value: round(value, 1),
        high: high && high < 200000 ? high / 1000 : null,
        crit: crit && crit < 200000 ? crit / 1000 : null,
      });
    }
  }
  coreTemps = cores;
  return out;
}

// ---------------- iGPU (sysfs) ----------------
let lastRc6: { t: number; ms: number } | null = null;
let gpuState: any = null;

/** First Intel GPU with a GT (not an SR-IOV virtual function). */
let igpuCard: string | null | undefined;
let igpuName = 'Intel GPU';
function detectIgpu(): string | null {
  if (igpuCard !== undefined) return igpuCard;
  if (config.gpuCard) return (igpuCard = config.gpuCard);
  try {
    const cards = fs.readdirSync(`${SYS}/class/drm`).filter((c) => /^card\d+$/.test(c)).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
    for (const c of cards) {
      const dev = `${SYS}/class/drm/${c}/device`;
      if (fs.existsSync(`${dev}/physfn`)) continue; // SR-IOV virtual function
      if (!fs.existsSync(`${SYS}/class/drm/${c}/gt/gt0/rps_act_freq_mhz`)) continue;
      const addr = fs.realpathSync(dev).split('/').pop() ?? '';
      igpuName = pciInfo(addr).name;
      return (igpuCard = c);
    }
  } catch {
    /* none */
  }
  return (igpuCard = null);
}

async function readGpu() {
  const card = detectIgpu();
  if (!card) {
    sources.unavailable('gpu.igpu', L('No Intel GPU with frequency counters is visible to the host.', 'Auf dem Host ist keine Intel-GPU mit Frequenzzählern sichtbar.'), 'gpu.igpu.none');
    gpuState = null;
    return;
  }
  const gt = `${SYS}/class/drm/${card}/gt/gt0`;
  const act = await readNum(`${gt}/rps_act_freq_mhz`);
  if (act === null) {
    sources.unavailable('gpu.igpu', L('The GPU sysfs path is not visible inside the container.', 'Der GPU-Sysfs-Pfad ist im Container nicht sichtbar.'), undefined, gt);
    gpuState = null;
    return;
  }
  const cur = await readNum(`${gt}/rps_cur_freq_mhz`);
  const max = await readNum(`${gt}/rps_max_freq_mhz`);
  const rp0 = await readNum(`${gt}/rps_RP0_freq_mhz`);
  const rc6ms = await readNum(`${gt}/rc6_residency_ms`);
  const t = Date.now();
  let awake: number | null = null; // share outside RC6 (GPU awake, not necessarily busy)
  if (rc6ms !== null && lastRc6 && t > lastRc6.t) {
    const idle = (rc6ms - lastRc6.ms) / (t - lastRc6.t);
    awake = Math.max(0, Math.min(100, (1 - idle) * 100));
  }
  if (rc6ms !== null) lastRc6 = { t, ms: rc6ms };
  const throttle: string[] = [];
  for (const r of ['pl1', 'pl2', 'pl4', 'prochot', 'ratl', 'thermal', 'vr_tdc', 'vr_thermalert']) {
    if ((await readNum(`${gt}/throttle_reason_${r}`)) === 1) throttle.push(r);
  }
  // Engines from intel_gpu_top (cc-agent), if available
  let engines: Record<string, number> | null = null;
  let enginesState: { state: string; reason?: string } = { state: 'pending' };
  try {
    const g = await agentGet<{ sample: any; ts: number; error?: string }>('/gpu', 2500);
    if (g.sample && Date.now() - g.ts < 15000) {
      engines = {};
      for (const [k, v] of Object.entries<any>(g.sample.engines ?? {})) engines[k] = round(v.busy, 1) ?? 0;
      enginesState = { state: 'ok' };
      sources.ok('gpu.engines');
    } else {
      enginesState = { state: 'unavailable', reason: g.error ?? L('No samples from intel_gpu_top', 'Keine Messwerte von intel_gpu_top') };
      sources.unavailable('gpu.engines', g.error ?? L('No samples from intel_gpu_top', 'Keine Messwerte von intel_gpu_top'));
    }
  } catch (e: any) {
    enginesState = { state: 'error', reason: L('cc-agent not reachable', 'cc-agent nicht erreichbar') };
    sources.error('gpu.engines', L('cc-agent not reachable', 'cc-agent nicht erreichbar'), e?.message);
  }
  sources.ok('gpu.igpu');
  // utilisation = busiest engine (like intel_gpu_top); without engines there is no utilisation (RC6 is not a load measure)
  const busy = engines ? Math.max(0, ...Object.values(engines)) : null;
  gpuState = {
    name: igpuName,
    card,
    freq: { act, cur, max, rp0 },
    busy: round(busy, 1),
    rc6: awake === null ? null : round(100 - awake, 1),
    awake: round(awake, 1),
    throttle,
    engines,
    enginesState,
    sriov: await countVfs(),
  };
  record('gpu.busy', busy);
  record('gpu.freq', act);
  if (engines) for (const [k, v] of Object.entries(engines)) record(`gpu.eng.${k}`, v);
}

let vfCount: number | null = null;
async function countVfs() {
  if (vfCount !== null) return vfCount;
  vfCount = (await readNum(`${SYS}/class/drm/${detectIgpu()}/device/sriov_numvfs`)) ?? 0;
  return vfCount;
}

// ---------------- RAM ----------------
function parseMeminfo(text: string) {
  const m: Record<string, number> = {};
  for (const line of text.split('\n')) {
    const r = /^(\w+):\s+(\d+)/.exec(line);
    if (r) m[r[1]] = Number(r[2]) * 1024;
  }
  return m;
}
async function readArc() {
  const t = await readText(`${config.procSelf}/spl/kstat/zfs/arcstats`);
  if (!t) return null;
  const get = (k: string) => {
    const r = new RegExp(`^${k}\\s+\\d+\\s+(\\d+)`, 'm').exec(t);
    return r ? Number(r[1]) : null;
  };
  return { size: get('size'), cMax: get('c_max'), cMin: get('c_min'), hits: get('hits'), misses: get('misses') };
}

// ---------------- Power (RAPL via cc-agent) ----------------
let powerState: { pkgW: number | null; coreW: number | null } | null = null;
async function readPower() {
  try {
    const p = await agentGet<{ pkgW: number | null; coreW: number | null; ts: number; error?: string }>('/power', 2500);
    if (p.error) {
      sources.unavailable('power.rapl', p.error);
      powerState = null;
    } else {
      powerState = { pkgW: round(p.pkgW, 1), coreW: round(p.coreW, 1) };
      sources.ok('power.rapl');
      record('power.pkg', p.pkgW);
      record('power.core', p.coreW);
    }
  } catch (e: any) {
    sources.error('power.rapl', L('cc-agent not reachable', 'cc-agent nicht erreichbar'), e?.message);
    powerState = null;
  }
}

// ---------------- Collector start ----------------
export let lastCpu: any = null;
export let lastMem: any = null;

export async function startSystem() {
  sources.define('cpu', () => L('CPU utilisation (/proc/stat)', 'CPU-Auslastung (/proc/stat)'), 'Hardware', settings().intervals.fast);
  sources.define('mem', () => L('Memory (/proc/meminfo)', 'Arbeitsspeicher (/proc/meminfo)'), 'Hardware', settings().intervals.fast);
  sources.define('sensors', () => L('Temperature sensors (hwmon)', 'Temperatursensoren (hwmon)'), 'Hardware', settings().intervals.sensors);
  sources.define('gpu.igpu', () => L('Integrated GPU (sysfs)', 'Integrierte GPU (sysfs)'), 'Hardware', settings().intervals.sensors);
  sources.define('gpu.engines', () => L('GPU engines (intel_gpu_top via cc-agent)', 'GPU-Engines (intel_gpu_top via cc-agent)'), 'Hardware', settings().intervals.sensors);
  sources.define('gpu.dgpu', () => L('Discrete GPU', 'Dedizierte GPU'), 'Hardware');
  sources.define('power.rapl', () => L('CPU power (RAPL via cc-agent)', 'CPU-Leistung (RAPL via cc-agent)'), 'Hardware', settings().intervals.sensors);
  sources.define('fans', () => L('Fans', 'Lüfter'), 'Hardware');
  sources.define('zfs.arc', 'ZFS ARC (arcstats)', 'Hardware', settings().intervals.fast);
  const fansReason = () => sources.unavailable('fans', L('No fan sensors are exposed to the host (the board sensor chip has no driver or its bus is disabled).', 'Dem Host stehen keine Lüftersensoren zur Verfügung (kein Treiber für den Sensor-Chip oder dessen Bus ist abgeschaltet).'), 'fans.none');
  fansReason();
  onLanguageChange(fansReason);
  await initTopology();

  every('cpu', () => settings().intervals.fast, async () => {
    const text = await readText(`${config.procSelf}/stat`);
    if (!text) {
      sources.error('cpu', L('/proc/stat not readable', '/proc/stat nicht lesbar'));
      return;
    }
    const cur = parseStat(text);
    const load = (await readText(`${config.procSelf}/loadavg`))?.split(' ').slice(0, 3).map(Number) ?? null;
    const uptime = Number((await readText(`${config.procSelf}/uptime`))?.split(' ')[0] ?? NaN);
    if (prev) {
      const pct = (k: string) => {
        const a = cur.get(k), b = prev!.get(k);
        if (!a || !b) return null;
        const dt = a.total - b.total;
        if (dt <= 0) return null;
        return {
          usage: (1 - (a.idle - b.idle) / dt) * 100,
          iowait: ((a.iowait - b.iowait) / dt) * 100,
          user: ((a.user - b.user) / dt) * 100,
          system: ((a.system - b.system) / dt) * 100,
          steal: ((a.steal - b.steal) / dt) * 100,
        };
      };
      const total = pct('cpu');
      const threads = await Promise.all(
        topo.map(async (t) => {
          const p = pct(`cpu${t.id}`);
          const khz = await readNum(`${SYS}/devices/system/cpu/cpu${t.id}/cpufreq/scaling_cur_freq`);
          return {
            id: t.id, type: t.type, owner: t.owner, core: t.core,
            usage: round(p?.usage, 1), freqMhz: khz ? Math.round(khz / 1000) : null, maxMhz: t.maxMhz,
            temp: coreTemps.get(t.core) ?? null,
          };
        }),
      );
      const freqs = threads.map((t) => t.freqMhz).filter((x): x is number => x !== null);
      const pkgTemp = lastSensors.find((s) => s.kind === 'cpu')?.value ?? null;
      owners = deriveOwners(threads.length);
      for (const th of threads) th.owner = owners.find((o) => o.cpus.includes(th.id))?.label ?? 'Host';
      lastCpu = {
        model: cpuModel,
        threads: threads.length,
        total: round(total?.usage, 1), user: round(total?.user, 1), system: round(total?.system, 1), iowait: round(total?.iowait, 1), steal: round(total?.steal, 1),
        perThread: threads,
        owners: owners.map((o) => {
          const us = threads.filter((t) => o.cpus.includes(t.id)).map((t) => t.usage ?? 0);
          return { ...o, usage: us.length ? round(us.reduce((a, b) => a + b, 0) / us.length, 1) : null };
        }),
        load,
        uptime: Number.isFinite(uptime) ? Math.floor(uptime) : null,
        freq: { avg: freqs.length ? Math.round(freqs.reduce((a, b) => a + b, 0) / freqs.length) : null, max: freqs.length ? Math.max(...freqs) : null },
        temp: { package: pkgTemp, max: coreTemps.size ? Math.max(...coreTemps.values()) : null },
        power: powerState,
        powerQ: sources.q('power.rapl'),
        governor: (await readText(`${SYS}/devices/system/cpu/cpu0/cpufreq/scaling_governor`))?.trim() ?? null,
      };
      record('cpu.total', total?.usage);
      record('cpu.iowait', total?.iowait);
      for (const t of threads) record(`cpu.t${t.id}`, t.usage);
      for (const o of lastCpu.owners) record(`cpu.owner.${o.label}`, o.usage);
      if (load) record('load.1', load[0]);
      record('cpu.freq.avg', lastCpu.freq.avg);
      hub.publish('cpu', lastCpu);
      sources.ok('cpu');
    }
    prev = cur;

    // RAM
    const mi = await readText(`${config.procSelf}/meminfo`);
    if (mi) {
      const m = parseMeminfo(mi);
      const arc = await readArc();
      if (arc) sources.ok('zfs.arc');
      else sources.unavailable('zfs.arc', L('ZFS module not loaded', 'Kein ZFS-Modul geladen'));
      const total = m.MemTotal, free = m.MemFree, avail = m.MemAvailable;
      const cache = (m.Cached ?? 0) + (m.SReclaimable ?? 0) - (m.Shmem ?? 0);
      const buffers = m.Buffers ?? 0;
      const used = total - free - buffers - cache;
      lastMem = {
        total, free, available: avail, used, cache, buffers, shmem: m.Shmem ?? 0,
        usedPct: round((1 - avail / total) * 100, 1),
        swapTotal: m.SwapTotal ?? 0, swapUsed: (m.SwapTotal ?? 0) - (m.SwapFree ?? 0),
        anonHuge: m.AnonHugePages ?? 0,
        arc: arc ? { size: arc.size, cMax: arc.cMax, cMin: arc.cMin, hitRatio: arc.hits && arc.misses !== null ? round((arc.hits / (arc.hits + arc.misses)) * 100, 1) : null } : null,
      };
      record('mem.usedPct', lastMem.usedPct);
      record('mem.used', used);
      record('mem.cache', cache + buffers);
      record('mem.available', avail);
      if (arc?.size) record('mem.arc', arc.size);
      hub.publish('mem', lastMem);
      sources.ok('mem');
    } else sources.error('mem', L('/proc/meminfo not readable', '/proc/meminfo nicht lesbar'));
  });

  every('sensors', () => settings().intervals.sensors, async () => {
    lastSensors = await readSensors();
    if (lastSensors.length) sources.ok('sensors');
    else sources.unavailable('sensors', L('No hwmon sensors visible', 'Keine hwmon-Sensoren sichtbar'));
    for (const s of lastSensors) record(`temp.${s.id}`, s.value);
    await Promise.all([readGpu(), readPower()]);
    hub.publish('sensors', { sensors: lastSensors, fans: sources.q('fans') });
    hub.publish('gpu', {
      igpu: gpuState,
      igpuQ: sources.q('gpu.igpu'),
      igpuTemp: { value: lastSensors.find((s) => s.kind === 'cpu')?.value ?? null, source: 'cpu-package' },
      igpuPower: { state: 'unavailable', reasonKey: 'gpu.igpu.power', reason: L('The integrated GPU has no power counter of its own.', 'Die integrierte GPU hat keinen eigenen Leistungszähler.') },
      dgpu: discreteGpu(),
    });
    hub.publish('power', { ...powerState, q: sources.q('power.rapl') });
    if (lastSensors.find((s) => s.kind === 'cpu')) record('cpu.temp', lastSensors.find((s) => s.kind === 'cpu')!.value);
  });
}

/** Discrete GPU: passed through to a VM (vfio) → no host telemetry. Host-side telemetry (nvidia-smi) is on the roadmap. */
function discreteGpu() {
  for (const vm of getVms()) {
    for (const h of vm.hostdevs ?? []) {
      if (!h.isGpu) continue;
      const reason = L('The card is bound to VM {vm} via vfio and invisible to the host. Utilisation, temperature and memory cannot be measured here.', 'Die Karte ist per vfio an die VM {vm} gebunden und für den Host unsichtbar. Auslastung, Temperatur und Speicher lassen sich hier nicht messen.', { vm: vm.name });
      sources.unavailable('gpu.dgpu', reason, 'gpu.passthrough');
      return { name: h.name, vm: vm.name, addr: h.addr, vmRunning: vm.running, ...sources.q('gpu.dgpu') };
    }
  }
  sources.unavailable('gpu.dgpu', L('No discrete GPU detected (none passed through to a VM).', 'Keine dedizierte GPU erkannt (keine an eine VM durchgereicht).'), 'gpu.none');
  return { name: null, vm: null, addr: null, vmRunning: false, ...sources.q('gpu.dgpu') };
}

export function getSensors() {
  return lastSensors;
}
export function getGpu() {
  return gpuState;
}
export function getPower() {
  return powerState;
}
export function getCpuModel() {
  return cpuModel || (readTextSync('/proc/cpuinfo')?.match(/model name\s*:\s*(.*)/)?.[1] ?? '');
}
