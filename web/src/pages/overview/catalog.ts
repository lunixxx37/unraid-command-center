// Widget catalog (DESIGN §8.2). Sizes refer to 16 columns; minimum sizes are capped at the column count.
import type { ComponentType } from 'react';
import { t } from '@/i18n';
import { getLatest } from '@/lib/live';
import type { GpuData } from '@/shell/types';
import type { SettingDef, WidgetProps } from './kit';
import { CLOCK_SECONDS, KpiClock, KpiCpu, KpiNet, KpiPower, KpiRam, KpiStorage, KpiTemps, KpiWorkloads, NET_IFACE, TEMP_SENSORS } from './widgets/Kpi';
import { ChartLoad, ChartNet, LOAD_SERIES, LOAD_THRESHOLD, NetLatency, PING_TARGETS, RANGE_SETTING } from './widgets/Charts';
import { AlertsActive, ALERT_MIN, DOCKER_COUNT, DOCKER_SORT, DockerTop, EVENT_CATS, EVENT_MIN, EventsStream, SERVICES_PICK, SERVICES_RANGE, ServicesUptime, StorageDisks, VmsList } from './widgets/Lists';
import { CpuThreads, DNS_INSTANCE, DnsAdguard, GEO_RANGE, GeoSummary, GpuIgpu, RamBudgetWidget, SecurityState, TasksNext } from './widgets/Status';

/** Catalog groups (English source strings; translate with t() when rendering). */
export type Group = 'Metrics' | 'Charts' | 'Lists' | 'Status';
export const GROUPS: Group[] = ['Metrics', 'Charts', 'Lists', 'Status'];

export interface WidgetDef {
  id: string;
  /** English source string; render with t() */
  title: string;
  group: Group;
  /** English source string; render with t() */
  desc: string;
  min: [number, number];
  def: [number, number];
  settings?: SettingDef[];
  Comp: ComponentType<WidgetProps>;
  /** Source unavailable → reason (the catalog shows a hatched pill); evaluated on render, returns translated text */
  unavailable?: () => string | null;
}

export const CATALOG: WidgetDef[] = [
  { id: 'kpi.cpu', title: 'CPU', group: 'Metrics', desc: 'Utilisation, trend, temperature, power and load.', min: [2, 2], def: [3, 2], Comp: KpiCpu },
  { id: 'kpi.ram', title: 'Memory', group: 'Metrics', desc: 'Used of total with thresholds, available, swap.', min: [2, 2], def: [3, 2], Comp: KpiRam },
  { id: 'kpi.net', title: 'Network', group: 'Metrics', desc: 'Live receive and send rates, utilisation, errors, connections.', min: [3, 2], def: [4, 2], settings: [NET_IFACE], Comp: KpiNet },
  { id: 'kpi.storage', title: 'Storage', group: 'Metrics', desc: 'Fill level of the array and pools, parity status.', min: [2, 2], def: [3, 2], Comp: KpiStorage },
  { id: 'kpi.workloads', title: 'Containers · VMs', group: 'Metrics', desc: 'Running of total with a status matrix.', min: [2, 2], def: [3, 2], Comp: KpiWorkloads },
  { id: 'kpi.temps', title: 'Temperatures', group: 'Metrics', desc: 'CPU, hottest disk, motherboard or sensors of your choice.', min: [2, 2], def: [3, 2], settings: [TEMP_SENSORS], Comp: KpiTemps },
  {
    id: 'kpi.power', title: 'CPU power', group: 'Metrics', desc: 'Package power (RAPL), trend, energy since midnight.', min: [2, 2], def: [3, 2], Comp: KpiPower,
    unavailable: () => {
      const q = getLatest<{ q?: { state: string; reason?: string } }>('power')?.q;
      return q?.state === 'unavailable' ? q.reason ?? t('not measurable') : null;
    },
  },
  { id: 'kpi.clock', title: 'Clock', group: 'Metrics', desc: 'Server time, date and uptime.', min: [2, 2], def: [3, 2], settings: [CLOCK_SECONDS], Comp: KpiClock },
  { id: 'chart.load', title: 'System load', group: 'Charts', desc: 'Total CPU and the VM share, with threshold.', min: [4, 4], def: [9, 6], settings: [LOAD_SERIES, LOAD_THRESHOLD, RANGE_SETTING], Comp: ChartLoad },
  { id: 'chart.net', title: 'Throughput', group: 'Charts', desc: 'Receive and send as a mirrored chart.', min: [4, 3], def: [6, 4], settings: [NET_IFACE, RANGE_SETTING], Comp: ChartNet },
  { id: 'net.latency', title: 'Latency', group: 'Charts', desc: 'Ping to gateway, DNS and internet, with packet loss.', min: [3, 2], def: [4, 3], settings: [PING_TARGETS], Comp: NetLatency },
  { id: 'ram.budget', title: 'RAM budget', group: 'Status', desc: 'Commitment per consumer against usage, thresholds, note when there is no swap.', min: [5, 5], def: [7, 6], Comp: RamBudgetWidget },
  { id: 'cpu.threads', title: 'CPU threads', group: 'Status', desc: 'Utilisation per thread, grouped by owner.', min: [4, 4], def: [5, 4], Comp: CpuThreads },
  { id: 'geo.summary', title: 'External access', group: 'Status', desc: 'Access types with tunnel share, top countries, outbound destinations.', min: [3, 4], def: [5, 4], settings: [GEO_RANGE], Comp: GeoSummary },
  { id: 'storage.disks', title: 'Storage', group: 'Lists', desc: 'Disks with temperature, fill level, I/O and parity check.', min: [4, 4], def: [5, 5], Comp: StorageDisks },
  { id: 'docker.top', title: 'Containers', group: 'Lists', desc: 'Top consumers and containers that need attention.', min: [3, 4], def: [4, 5], settings: [DOCKER_SORT, DOCKER_COUNT], Comp: DockerTop },
  { id: 'vms.list', title: 'VMs', group: 'Lists', desc: 'Status, CPU and dedicated RAM per VM.', min: [3, 3], def: [4, 4], Comp: VmsList },
  {
    id: 'gpu.igpu', title: 'iGPU', group: 'Status', desc: 'Utilisation, clock and engines of the integrated GPU; a passed-through discrete GPU is shown as a note.', min: [3, 3], def: [4, 4], Comp: GpuIgpu,
    unavailable: () => {
      const g = getLatest<GpuData>('gpu');
      return g && g.igpuQ.state === 'unavailable' ? g.igpuQ.reason ?? t('unavailable') : null;
    },
  },
  { id: 'alerts.active', title: 'Active alerts', group: 'Lists', desc: 'Open alerts as compact cards with totals.', min: [3, 3], def: [3, 5], settings: [ALERT_MIN], Comp: AlertsActive },
  { id: 'events.stream', title: 'Events', group: 'Lists', desc: 'Important events in plain language, live.', min: [3, 4], def: [4, 5], settings: [EVENT_MIN, EVENT_CATS], Comp: EventsStream },
  { id: 'services.uptime', title: 'Services', group: 'Status', desc: 'Availability of selected services as bars.', min: [4, 3], def: [7, 4], settings: [SERVICES_PICK, SERVICES_RANGE], Comp: ServicesUptime },
  {
    id: 'dns.adguard', title: 'DNS', group: 'Status', desc: 'Queries, blocked, trend and top blocked domains.', min: [3, 3], def: [4, 4], settings: [DNS_INSTANCE], Comp: DnsAdguard,
    unavailable: () => {
      const d = getLatest<{ instances: { q: { state: string; reason?: string } }[] }>('dns');
      if (d && !d.instances.length) return t('No AdGuard instance configured');
      return d && d.instances.every((i) => i.q.state === 'unavailable') ? d.instances[0].q.reason ?? t('unavailable') : null;
    },
  },
  { id: 'security.state', title: 'Security status', group: 'Status', desc: 'Status in three levels and the most important checks.', min: [3, 3], def: [4, 4], Comp: SecurityState },
  { id: 'tasks.next', title: 'Upcoming tasks', group: 'Status', desc: 'Mover, backup, scrub and parity check with time until start.', min: [3, 2], def: [4, 3], Comp: TasksNext },
];

export const BY_ID: Record<string, WidgetDef> = Object.fromEntries(CATALOG.map((w) => [w.id, w]));

/** Minimum and default size for a column count. */
export function sizeFor(def: WidgetDef, cols: number): { minW: number; minH: number; w: number; h: number } {
  const minW = Math.min(cols, Math.max(1, def.min[0]));
  // Wall (24 columns): proportionally larger; smaller grids keep the default width, capped at the column count
  const w = Math.min(cols, Math.max(minW, cols > 16 ? Math.round((def.def[0] * cols) / 16) : def.def[0]));
  return { minW, minH: def.min[1], w, h: def.def[1] };
}
