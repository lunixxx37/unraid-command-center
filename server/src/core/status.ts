// Assembles the status bar and the memory budget from the individual collectors.
import { config } from '../config.js';
import { hub } from './hub.js';
import { every } from './scheduler.js';
import { sources } from './source.js';
import { lastCpu, lastMem } from '../collectors/system.js';
import { getContainers } from '../collectors/docker.js';
import { getVms } from '../collectors/vms.js';
import { getStorage, varIni } from '../collectors/storage.js';
import { serverIp } from '../collectors/network.js';
import { activeAlerts } from '../alerts/engine.js';
import { settings } from './settings.js';
import { L } from '../i18n.js';

export function statusBar() {
  const alerts = activeAlerts() as any[];
  const openAlerts = alerts.filter((a) => a.ended === null);
  const crit = openAlerts.filter((a) => a.level === 'crit').length;
  const warn = openAlerts.filter((a) => a.level === 'warn').length;
  const containers = getContainers();
  const conns = hub.getLatest<any>('conns.summary');
  const st = getStorage();
  const sourceErrors = sources.list().filter((s) => s.state === 'error').length;
  return {
    name: config.serverName ?? varIni.NAME ?? 'Unraid',
    ip: serverIp ?? config.serverIp ?? null,
    version: varIni.version ?? null,
    uptime: lastCpu?.uptime ?? null,
    system: crit ? 'crit' : warn ? 'warn' : 'ok',
    cpuTemp: lastCpu?.temp?.package ?? null,
    gpuTemp: { value: lastCpu?.temp?.package ?? null, source: 'cpu-package' },
    containers: { running: containers.filter((c) => c.state === 'running').length, total: containers.length },
    connections: conns?.total ?? null,
    alerts: { crit, warn, info: openAlerts.filter((a) => a.level === 'info').length },
    parity: st?.parity?.running ? { progressPct: st.parity.progressPct, etaSec: st.parity.etaSec } : null,
    arrayState: st?.array?.state ?? null,
    sourceErrors,
    serverTime: Date.now(),
    tz: process.env.TZ ?? null,
  };
}

/** Memory budget: committed consumers (VMs, ARC maximum, container limits) versus current usage. */
export function memBudget() {
  const m = lastMem;
  if (!m) return null;
  const vms = getVms().filter((v) => v.running);
  const ctrs = getContainers().filter((c) => c.state === 'running');
  const limited = ctrs.filter((c) => c.memLimit && c.memLimit < m.total);
  const unlimited = ctrs.filter((c) => !c.memLimit || c.memLimit >= m.total);
  const items: { id: string; label: string; kind: 'vm' | 'arc' | 'container' | 'rest'; max: number | null; used: number | null }[] = [];
  for (const v of vms) items.push({ id: `vm:${v.name}`, label: `VM ${v.name}`, kind: 'vm', max: v.memory, used: v.memoryRss ?? v.memory });
  if (m.arc) items.push({ id: 'arc', label: 'ZFS-ARC', kind: 'arc', max: m.arc.cMax, used: m.arc.size });
  for (const c of limited.sort((a, b) => (b.memLimit ?? 0) - (a.memLimit ?? 0))) items.push({ id: `ctr:${c.name}`, label: c.name, kind: 'container', max: c.memLimit, used: c.mem });
  const unlimitedUsed = unlimited.reduce((a, c) => a + (c.mem ?? 0), 0);
  items.push({ id: 'ctr:other', label: L('Other containers ({n}, no limit)', 'Übrige Container ({n}, ohne Limit)', { n: unlimited.length }), kind: 'container', max: null, used: unlimitedUsed });
  const committed = items.reduce((a, i) => a + (i.max ?? 0), 0);
  const t = settings().thresholds;
  return {
    total: m.total, used: m.total - m.available, available: m.available, cache: m.cache + m.buffers, swap: m.swapTotal,
    usedPct: m.usedPct, committed, committedPct: (committed / m.total) * 100,
    items,
    thresholds: { warn: t.ramWarn, crit: t.ramCrit },
    note: m.swapTotal ? L('VM memory is reserved in full.', 'VM-Speicher ist fest reserviert.') : L('VM memory is reserved in full. Without swap the host can freeze instead of ending processes when memory runs out.', 'VM-Speicher ist fest reserviert. Ohne Swap kann der Server bei vollem Speicher einfrieren, statt Prozesse zu beenden.'),
  };
}

export function startStatus() {
  every('status', () => 2000, () => {
    hub.publish('status', statusBar());
    const b = memBudget();
    if (b) hub.publish('membudget', b);
  });
}
