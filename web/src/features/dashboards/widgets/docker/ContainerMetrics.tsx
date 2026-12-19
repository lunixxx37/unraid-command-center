// Container CPU Usage `dkr.cpu`, Container RAM Usage `dkr.ram`, Container Network Traffic `dkr.net` (spec §7.8).
// One file for the three per-container metric widgets: they share the container choice, the top list and the
// history charts (history keys ctr.<name>.cpu|mem|rx|tx, key rule §6.6). Read-only.
import { useMemo } from 'react';
import { ArrowDownUp, Cpu, MemoryStick } from 'lucide-react';
import { Pill } from '@/components/ui';
import { getLatest } from '@/lib/live';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { Container, CpuData } from '@/shell/types';
import { SOURCE_RANGES, useThrottledTopic, type Pt } from '../../data';
import { chartSettings, colorSettings, colorSlots, DashChart, decimalsSetting, defaultSeriesColor, formatterFor, unitSetting, DirectionSplit, EmptyNone, FitRows, FitTopList, intervalSetting, NoHistoryPill, rangeSetting, readEnum, WidgetSkeleton, type DashSeries } from '../common';
import type { Option, SettingDef, WidgetRange, WidgetRenderProps, WidgetType } from '../types';
import { Content, effectivePeriod, useGo, useReportLive } from '../geo/shared';
import { chooseContainers, containerSettings, DOCKER_MS, netOf, useContainerHistory, useStickyNames, type DockerPayload } from './shared';

const HISTORY: WidgetRange[] = [...SOURCE_RANGES.history];
/** Series in the chart variants ("Lines (top 5)"). */
const CHART_N = 5;
const SUFFIX_CPU = ['cpu'] as const;
const SUFFIX_MEM = ['mem'] as const;
const SUFFIX_NET = ['rx', 'tx'] as const;

/** Settings shared by the three widgets: containers, update interval (list), time range and chart style (charts). */
function metricSettings(listVariants: string[], chartVariants: string[], extra: SettingDef[], format: SettingDef[]): SettingDef[] {
  return [
    ...containerSettings(),
    ...extra,
    ...format,
    rangeSetting(HISTORY, chartVariants),
    intervalSetting(DOCKER_MS, listVariants),
    ...chartSettings({ variants: chartVariants }),
    ...colorSettings(colorSlots(CHART_N), chartVariants),
  ];
}

/** Live list of the chosen containers (running ones for Auto). */
function useChosen(p: WidgetRenderProps, measure: (c: Container) => number | null) {
  const { data, ts } = useThrottledTopic<DockerPayload>('docker', p.settings.interval);
  useReportLive(p.setLive, true, ts, DOCKER_MS);
  const auto = p.settings.pick !== 'selected';
  const list = useMemo(() => {
    const all = data?.containers ?? [];
    return chooseContainers(auto ? all.filter((c) => c.state === 'running') : all, p.settings, measure);
    // measure is a module-level function per widget
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, auto, p.settings.pick, p.settings.containers]);
  return { data, list };
}

/** Header/footer pill for names that cannot have history (§6.6). */
function NoHistoryNote({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <div className="flex flex-none items-center gap-1.5 truncate pt-1 text-2xs text-fg-3">
      <NoHistoryPill />
      <span className="truncate">{names.join(', ')}</span>
    </div>
  );
}

// ---------------------------------------------------------------- CPU

const cpuOf = (c: Container) => c.cpu;
type CpuScale = 'thread' | 'host';

function CpuWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant } = p;
  const chart = variant !== 'top-list';
  const scale = readEnum<CpuScale>(settings.scale, ['thread', 'host'], 'thread');
  const threads = scale === 'host' ? getLatest<CpuData>('cpu')?.threads ?? null : null;
  const factor = threads ? 1 / threads : 1;
  const { data, list } = useChosen(p, cpuOf);
  const go = useGo(navigable);
  const range = effectivePeriod(settings, p.range, HISTORY);
  const names = useStickyNames(list.slice(0, CHART_N).map((c) => c.name), settings.pick === 'selected' ? 0 : 60_000);
  const h = useContainerHistory(names, SUFFIX_CPU, range, (c) => c.cpu, chart);
  const stacked = variant === 'stacked-area';
  const series = useMemo<DashSeries[]>(
    () => names.map((n, i) => ({ key: n, name: n, data: scalePts(h.seriesOf(n, 'cpu'), factor), stack: stacked ? 'a' : undefined, area: stacked ? true : undefined, color: defaultSeriesColor(i) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [names, h.series, factor, stacked],
  );

  if (!data) return <WidgetSkeleton shape={chart ? 'chart' : 'list'} />;
  if (!list.length) return <Empty interactive={interactive} />;
  const fmt = formatterFor('percent', settings).text;
  const scaleNote = scale === 'host' && threads ? t('% of host') : t('100 % = one thread');
  if (chart)
    return (
      <Content interactive={interactive}>
        {h.loading ? (
          <WidgetSkeleton shape="chart" />
        ) : (
          <DashChart series={series} range={range} settings={settings} live={h.live} intervalMs={DOCKER_MS} stepMs={h.step} format={fmt} interactive={interactive} setHeaderExtra={p.setHeaderExtra} ariaLabel={t('CPU per container')} className="min-h-0 flex-1" />
        )}
        <NoHistoryNote names={h.noHistoryNames} />
      </Content>
    );
  return (
    <Content interactive={interactive} className="gap-1">
      <div className="min-h-0 flex-1">
        <FitTopList items={list} name={(c) => c.name} value={(c) => (c.cpu ?? 0) * factor} display={(c) => fmt(c.cpu === null ? null : c.cpu * factor)} onClick={go ? (c) => go(`/docker?c=${encodeURIComponent(c.name)}`) : undefined} />
      </div>
      <p className="flex-none truncate text-2xs text-fg-3">{scaleNote}</p>
    </Content>
  );
}

const scalePts = (pts: Pt[], k: number): Pt[] => (k === 1 ? pts : pts.map(([x, y]) => [x, y === null ? null : y * k]));

// ---------------------------------------------------------------- RAM

const memOf = (c: Container) => c.mem;
type RamMode = 'absolute' | 'relative';

function RamWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant } = p;
  const chart = variant !== 'top-list';
  const mode = readEnum<RamMode>(settings.mode, ['absolute', 'relative'], 'absolute');
  const rel = mode === 'relative';
  const { data, list } = useChosen(p, rel ? (c) => c.memPct ?? memOf(c) : memOf);
  const go = useGo(navigable);
  const range = effectivePeriod(settings, p.range, HISTORY);
  const names = useStickyNames(list.slice(0, CHART_N).map((c) => c.name), settings.pick === 'selected' ? 0 : 60_000);
  const h = useContainerHistory(names, SUFFIX_MEM, range, (c) => c.mem, chart);
  const stacked = variant === 'stacked-area';
  const limits = useMemo(() => Object.fromEntries((data?.containers ?? []).map((c) => [c.name, c.memLimit])), [data]);
  const limitKey = names.map((n) => limits[n] ?? 0).join(',');
  const series = useMemo<DashSeries[]>(
    () =>
      names.map((n, i) => {
        const lim = limits[n];
        const pts = h.seriesOf(n, 'mem');
        return { key: n, name: n, data: rel ? (lim ? scalePts(pts, 100 / lim) : []) : pts, stack: stacked && !rel ? 'a' : undefined, area: stacked ? true : undefined, color: defaultSeriesColor(i) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [names, h.series, rel, stacked, limitKey],
  );

  if (!data) return <WidgetSkeleton shape={chart ? 'chart' : 'list'} />;
  if (!list.length) return <Empty interactive={interactive} />;
  const ram = formatterFor('ram', settings).text;
  if (chart) {
    const unlimited = rel ? names.filter((n) => !limits[n]) : [];
    return (
      <Content interactive={interactive}>
        {h.loading ? (
          <WidgetSkeleton shape="chart" />
        ) : (
          <DashChart series={series} range={range} settings={settings} live={h.live} intervalMs={DOCKER_MS} stepMs={h.step} format={rel ? (v) => f.pct(v) : ram} yMode={rel ? 'percent' : 'auto'} interactive={interactive} setHeaderExtra={p.setHeaderExtra} ariaLabel={t('Memory per container')} className="min-h-0 flex-1" />
        )}
        {unlimited.length > 0 && <p className="flex-none truncate pt-1 text-2xs text-fg-3">{t('No memory limit: {names}', { names: unlimited.join(', ') })}</p>}
        <NoHistoryNote names={h.noHistoryNames} />
      </Content>
    );
  }
  return (
    <Content interactive={interactive}>
      <FitTopList
        items={list}
        name={(c) => c.name}
        value={(c) => (rel ? c.memPct ?? 0 : c.mem ?? 0)}
        display={(c) =>
          rel ? (
            c.memPct !== null ? (
              <span title={`${ram(c.mem)} / ${ram(c.memLimit)}`}>{f.pct(c.memPct)}</span>
            ) : (
              <span className="text-fg-3">
                {ram(c.mem)} · {t('no limit')}
              </span>
            )
          ) : (
            ram(c.mem)
          )
        }
        onClick={go ? (c) => go(`/docker?c=${encodeURIComponent(c.name)}`) : undefined}
      />
    </Content>
  );
}

// ---------------------------------------------------------------- Network

const netTotal = (c: Container) => netOf(c);

function NetWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant } = p;
  const chart = variant === 'mirrored-lines';
  const { data, list } = useChosen(p, netTotal);
  const go = useGo(navigable);
  const range = effectivePeriod(settings, p.range, HISTORY);
  // Host-network containers have no own numbers and no history: not charted.
  const names = useStickyNames(list.filter((c) => !c.netShared).slice(0, CHART_N).map((c) => c.name), settings.pick === 'selected' ? 0 : 60_000);
  const h = useContainerHistory(names, SUFFIX_NET, range, (c, s) => (c.netShared ? null : s === 'rx' ? c.netRx : c.netTx), chart);
  const series = useMemo<DashSeries[]>(() => {
    // Receive series first (numbered colour slot = position), then send. A send series is keyed by its container's
    // slot number, so DashChart resolves `colors.<n>` for it and both directions of a container share one colour.
    const rx: DashSeries[] = names.map((n, i) => ({ key: `${n}.rx`, name: `${n} ↓`, data: h.seriesOf(n, 'rx'), color: defaultSeriesColor(i) }));
    const tx: DashSeries[] = names.map((n, i) => ({ key: String(i + 1), name: `${n} ↑`, data: h.seriesOf(n, 'tx'), negative: true, dashed: true, noLegend: true, color: defaultSeriesColor(i) }));
    return [...rx, ...tx];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names, h.series]);

  const rate = formatterFor('rate', settings).text;
  if (!data) return <WidgetSkeleton shape={chart ? 'chart' : 'list'} />;
  if (!list.length) return <Empty interactive={interactive} />;
  if (chart)
    return (
      <Content interactive={interactive}>
        {h.loading ? (
          <WidgetSkeleton shape="chart" />
        ) : (
          <DashChart series={series} range={range} settings={settings} mirrored live={h.live} intervalMs={DOCKER_MS} stepMs={h.step} format={rate} interactive={interactive} setHeaderExtra={p.setHeaderExtra} ariaLabel={t('Network traffic per container')} className="min-h-0 flex-1" />
        )}
        <NoHistoryNote names={h.noHistoryNames} />
      </Content>
    );
  const open = go ? (c: Container) => go(`/docker?c=${encodeURIComponent(c.name)}`) : undefined;
  return (
    <Content interactive={interactive}>
      <FitRows
        items={list}
        max={12}
        row={(c) => (
          <li key={c.id} className={`grid h-[1.875rem] grid-cols-[minmax(0,1fr)_minmax(3rem,32%)_auto] items-center gap-2.5 text-sm @max-[16rem]:grid-cols-[minmax(0,1fr)_auto] ${open ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`} onClick={open ? () => open(c) : undefined}>
            <span className="truncate text-fg-1">{c.name}</span>
            {c.netShared ? (
              <>
                <span className="min-w-0 @max-[16rem]:hidden">
                  <Pill tone="na" tip={interactive ? t('Host network, container cannot be separated') : undefined}>
                    {t('Network not separable')}
                  </Pill>
                </span>
                <span className="num text-right text-fg-4">–</span>
              </>
            ) : (
              <>
                <span className="@max-[16rem]:hidden">
                  <DirectionSplit rx={c.netRx} tx={c.netTx} rxLabel={t('Download')} txLabel={t('Upload')} format={rate} />
                </span>
                <span className="num text-right text-fg-1">{rate(netOf(c))}</span>
              </>
            )}
          </li>
        )}
      />
    </Content>
  );
}

function Empty({ interactive }: { interactive: boolean }) {
  return (
    <Content interactive={interactive}>
      <EmptyNone title={t('No running containers')} />
    </Content>
  );
}

// ---------------------------------------------------------------- definitions

const CPU_VARIANTS: Option[] = [
  { value: 'top-list', label: 'Top list' },
  { value: 'lines-top-5', label: 'Lines (top 5)' },
  { value: 'stacked-area', label: 'Stacked area' },
];
const RAM_VARIANTS: Option[] = [
  { value: 'top-list', label: 'Top list' },
  { value: 'lines', label: 'Lines' },
  { value: 'stacked-area', label: 'Stacked area' },
];
const NET_VARIANTS: Option[] = [
  { value: 'top-list-with-split-bar', label: 'Top list with ↓ / ↑ split bar' },
  { value: 'mirrored-lines', label: 'Mirrored lines' },
];

export const dkrCpu: WidgetType = {
  type: 'dkr.cpu',
  category: 'docker',
  name: 'Container CPU Usage',
  description: 'CPU per container.',
  icon: Cpu,
  size: { w: 5, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: CPU_VARIANTS,
  settings: metricSettings(
    ['top-list'],
    ['lines-top-5', 'stacked-area'],
    [
      {
        key: 'scale',
        tab: 'data',
        section: 'Format',
        label: 'Scale',
        control: {
          kind: 'segmented',
          options: [
            { value: 'thread', label: '100 % = one thread' },
            { value: 'host', label: '% of host' },
          ],
        },
        default: 'thread',
      },
    ],
    [decimalsSetting()],
  ),
  ranges: HISTORY,
  sources: ['docker.api', 'docker.cgroups'],
  sourceLabel: 'Docker',
  intervalMs: DOCKER_MS,
  defaultLink: '/docker',
  keywords: ['docker', 'container', 'cpu', 'usage', 'top'],
  Component: CpuWidget,
};

export const dkrRam: WidgetType = {
  type: 'dkr.ram',
  category: 'docker',
  name: 'Container RAM Usage',
  description: 'Memory per container.',
  icon: MemoryStick,
  size: { w: 5, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: RAM_VARIANTS,
  settings: metricSettings(
    ['top-list'],
    ['lines', 'stacked-area'],
    [
      {
        key: 'mode',
        tab: 'data',
        section: 'Format',
        label: 'Memory as',
        control: {
          kind: 'segmented',
          options: [
            { value: 'absolute', label: 'Absolute' },
            { value: 'relative', label: 'Relative to limit' },
          ],
        },
        default: 'absolute',
      },
    ],
    [unitSetting('ram'), decimalsSetting()],
  ),
  ranges: HISTORY,
  sources: ['docker.api', 'docker.cgroups'],
  sourceLabel: 'Docker',
  intervalMs: DOCKER_MS,
  defaultLink: '/docker',
  keywords: ['docker', 'container', 'ram', 'memory', 'top'],
  Component: RamWidget,
};

export const dkrNet: WidgetType = {
  type: 'dkr.net',
  category: 'docker',
  name: 'Container Network Traffic',
  description: 'Traffic per container.',
  icon: ArrowDownUp,
  size: { w: 5, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: NET_VARIANTS,
  settings: metricSettings(['top-list-with-split-bar'], ['mirrored-lines'], [], [unitSetting('rate'), decimalsSetting()]),
  ranges: HISTORY,
  sources: ['docker.api', 'docker.cgroups'],
  sourceLabel: 'Docker',
  intervalMs: DOCKER_MS,
  defaultLink: '/docker',
  keywords: ['docker', 'container', 'network', 'traffic', 'download', 'upload'],
  Component: NetWidget,
};
