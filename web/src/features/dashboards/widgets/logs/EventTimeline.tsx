// System Event Timeline `log.timeline` (spec §7.9): when things happened. Stacked bars by severity from
// /api/logs/stats `timeline` (5-minute buckets, widened to at most ~120 bars) with event markers: the last boot
// (from the uptime), the most recent parity check (`parity.lastStart` / `lastEnd`) and container crashes in the
// range (from /api/logs). Earlier boots and parity runs are not known; the marker labels say "last …".
import { useMemo } from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { ErrorState, useEChart, type echarts } from '@/components/ui';
import { hexA } from '@/components/ui/Sparkline';
import { useChartTheme } from '@/lib/chartTheme';
import { useTopic } from '@/lib/live';
import { reducedMotion } from '@/lib/prefs';
import { RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import { bucketSize } from '@/pages/logs/Histogram';
import type { LogRow, StatusBar, StorageData } from '@/shell/types';
import { useSharedApi } from '../../data/api';
import { historyRange, rangeLabel, rangeRefreshMs, SOURCE_RANGES } from '../../data/range';
import { EmptyNone, WidgetSkeleton } from '../common/blocks';
import { rangeSetting, readStrings } from '../common/settings';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { useHeaderSlot } from '../general/runtime';
import { anySourceAvailability, LOG_SOURCES, SEV_KEYS, SEV_NAMES, SEVERITY_ITEMS, useLogStats } from './shared';

const MARKER_OPTIONS: Option[] = [
  { value: 'boot', label: 'Last boot' },
  { value: 'parity', label: 'Last parity check' },
  { value: 'crashes', label: 'Container crashes' },
];

const SETTINGS: SettingDef[] = [
  rangeSetting(SOURCE_RANGES.logs),
  { key: 'severities', tab: 'data', section: 'Filter', label: 'Severities', control: { kind: 'multi', options: SEVERITY_ITEMS }, default: ['info', 'warning', 'error', 'critical'] },
  { key: 'markers', tab: 'data', section: 'Markers', label: 'Event markers', help: 'Only the last boot and the most recent parity check are known.', control: { kind: 'multi', options: MARKER_OPTIONS }, default: ['boot', 'parity', 'crashes'] },
];

interface Marker {
  ts: number;
  end?: number;
  label: string;
  kind: 'boot' | 'parity' | 'crash';
}

/** Tooltip as DOM nodes (textContent only; container names never become markup). */
function tipNode(ps: { value: [number, number]; color?: string; seriesName?: string }[], size: number): HTMLElement {
  const root = document.createElement('div');
  root.className = 'cc-ctip';
  if (!ps.length) return root;
  const mid = ps[0].value[0];
  const a = mid - size / 2;
  const head = document.createElement('div');
  head.className = 'cc-ctip-h';
  head.textContent = `${f.dateShort(a)} · ${f.timeShort(a)}–${f.timeShort(a + size)}`;
  root.appendChild(head);
  const rows = ps.filter((p) => p.value[1] > 0).reverse();
  if (!rows.length) {
    const r = document.createElement('div');
    r.className = 'cc-ctip-r';
    const s = document.createElement('span');
    s.textContent = t('no entries');
    r.appendChild(s);
    root.appendChild(r);
  }
  for (const p of rows) {
    const r = document.createElement('div');
    r.className = 'cc-ctip-r';
    const i = document.createElement('i');
    if (typeof p.color === 'string') i.style.background = p.color;
    const s = document.createElement('span');
    s.textContent = p.seriesName ?? '';
    const b = document.createElement('b');
    b.textContent = f.count(p.value[1]);
    r.append(i, s, b);
    root.appendChild(r);
  }
  return root;
}

function EventTimeline({ settings, range, interactive, setHeaderExtra }: WidgetRenderProps) {
  const theme = useChartTheme();
  const locale = useLocale();
  const r = historyRange(range);
  const stats = useLogStats(r);
  const sevs = useMemo(() => {
    const keys = readStrings(settings.severities);
    const set = new Set(SEV_KEYS.map((k, i) => (keys.includes(k) ? i : -1)).filter((i) => i >= 0));
    return set.size ? set : new Set([1, 2, 3, 4]);
  }, [settings.severities]);
  const markers = useMemo(() => new Set(readStrings(settings.markers)), [settings.markers]);

  // Marker sources: subscribed only when the marker is shown.
  const status = useTopic<StatusBar>(markers.has('boot') ? 'status' : '__none').data;
  const storage = useTopic<StorageData>(markers.has('parity') ? 'storage' : '__none').data;
  const crashes = useSharedApi<{ rows: LogRow[] }>(markers.has('crashes') ? '/logs?cat=docker&minSev=3&limit=100' : null, rangeRefreshMs(r));

  // Rounded to the minute so live payloads do not rebuild the chart every 2 s.
  const bootTs = status?.uptime ? Math.round((Date.now() - status.uptime * 1000) / 60_000) * 60_000 : null;
  const parityStart = storage?.parity?.lastStart ?? null;
  const parityEnd = storage?.parity?.running ? null : (storage?.parity?.lastEnd ?? null);
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const xMax = now + 60_000;
  const xMin = xMax - RANGE_MS[r];
  const size = bucketSize(xMax - xMin);

  const marks = useMemo(() => {
    const out: Marker[] = [];
    if (markers.has('boot') && bootTs && bootTs >= xMin) out.push({ ts: bootTs, label: t('last boot'), kind: 'boot' });
    if (markers.has('parity') && parityStart && (parityEnd ?? xMax) >= xMin) out.push({ ts: Math.max(parityStart, xMin), end: parityEnd ?? xMax, label: t('last parity check'), kind: 'parity' });
    if (markers.has('crashes'))
      for (const row of crashes.data?.rows ?? []) {
        if (row.source !== 'docker' || row.category !== 'docker' || row.ts < xMin) continue;
        out.push({ ts: row.ts, label: row.app ?? 'docker', kind: 'crash' });
        if (out.length > 40) break;
      }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers, bootTs, parityStart, parityEnd, crashes.data, xMin, xMax, locale]);

  const series = useMemo(() => {
    const per: Map<number, number>[] = SEV_NAMES.map(() => new Map());
    for (const b of stats.data?.timeline ?? []) {
      if (!sevs.has(b.severity)) continue;
      const k = Math.floor(b.b / size) * size;
      const m = per[b.severity];
      if (m) m.set(k, (m.get(k) ?? 0) + b.n);
    }
    return per.map((m) => [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, n]) => [k + size / 2, n] as [number, number]));
  }, [stats.data, sevs, size]);
  const empty = series.every((s) => !s.length);

  const colors = useMemo(() => [theme.off, theme.info, theme.warn, hexA(theme.crit, 0.7), theme.crit], [theme]);

  const option = useMemo((): echarts.EChartsCoreOption => {
    const animate = !reducedMotion();
    const markColor = (k: Marker['kind']) => (k === 'crash' ? theme.crit : k === 'parity' ? theme.info : theme.text3);
    const lines = marks.filter((m) => m.end === undefined);
    const areas = marks.filter((m) => m.end !== undefined);
    return {
      animation: animate,
      animationDuration: 300,
      grid: { left: 4, right: 10, top: 18, bottom: 2, containLabel: true },
      tooltip: {
        show: interactive,
        trigger: 'axis',
        transitionDuration: 0,
        backgroundColor: theme.surface3,
        borderWidth: 0,
        padding: [8, 10],
        textStyle: { color: theme.text1 },
        axisPointer: { type: 'shadow', shadowStyle: { color: theme.line1 } },
        formatter: (ps: unknown) => tipNode((Array.isArray(ps) ? ps : [ps]) as never, size),
      },
      xAxis: {
        type: 'time',
        min: xMin,
        max: xMax,
        axisLine: { lineStyle: { color: theme.line2 } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: theme.text3, fontFamily: theme.fontMono, fontSize: 11, hideOverlap: true, formatter: (v: number) => (xMax - xMin <= 86_400_000 ? f.timeShort(v) : f.dateShort(v)) },
      },
      yAxis: {
        type: 'value',
        splitNumber: 2,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: theme.grid } },
        axisLabel: { color: theme.text3, fontFamily: theme.fontMono, fontSize: 10, formatter: (v: number) => f.count(v) },
      },
      series: [
        ...SEV_NAMES.map((s, i) => ({
          id: s,
          name: s,
          type: 'bar',
          stack: 'sev',
          silent: !interactive,
          data: sevs.has(i) ? series[i] : [],
          barMaxWidth: 14,
          barCategoryGap: '20%',
          itemStyle: { color: colors[i], borderRadius: 0 },
          emphasis: { disabled: true },
        })),
        {
          id: '__markers',
          type: 'line',
          data: [],
          silent: true,
          tooltip: { show: false },
          markLine: lines.length
            ? {
                silent: true,
                symbol: 'none',
                animation: false,
                data: lines.map((m) => ({
                  xAxis: m.ts,
                  lineStyle: { color: markColor(m.kind), width: 1, type: m.kind === 'boot' ? [4, 3] : 'solid' },
                  label: { show: m.kind !== 'crash' || lines.length <= 6, formatter: m.label, color: markColor(m.kind), fontSize: 10, position: 'insideEndTop' },
                })),
              }
            : undefined,
          markArea: areas.length
            ? {
                silent: true,
                data: areas.map((m) => [
                  { xAxis: m.ts, itemStyle: { color: hexA(theme.info, 0.1) }, label: { show: true, formatter: m.label, color: theme.info, fontSize: 10, position: 'insideTopLeft' } },
                  { xAxis: m.end },
                ]),
              }
            : undefined,
        },
      ],
    };
  }, [series, sevs, colors, marks, theme, xMin, xMax, size, interactive]);
  const { ref } = useEChart(stats.data ? option : null, [option], { notMerge: true });

  // Static legend of the severities in the header.
  const legendSig = `${[...sevs].join(',')}|${colors.join(',')}|${locale}`;
  useHeaderSlot(
    setHeaderExtra,
    <span className="flex items-center gap-2.5 text-2xs text-fg-3">
      {SEV_NAMES.map((s, i) =>
        sevs.has(i) ? (
          <span key={s} className="inline-flex items-center gap-1">
            <i className="inline-block size-2 rounded-[2px]" style={{ background: colors[i] }} aria-hidden />
            {s}
          </span>
        ) : null,
      )}
    </span>,
    legendSig,
  );

  // The chart element stays mounted (the ECharts instance is created once); states are drawn on top of it.
  const failed = !!stats.error && !stats.data;
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div
        ref={ref}
        role="img"
        aria-label={t('Log entries by severity, {range}', { range: rangeLabel(r) })}
        className={`min-h-0 w-full flex-1 ${stats.data ? '' : 'invisible'}`}
        style={{ minHeight: '3rem' }}
      />
      {stats.initial && (
        <div className="absolute inset-0">
          <WidgetSkeleton shape="chart" />
        </div>
      )}
      {failed && (
        <div className="absolute inset-0">
          <ErrorState title={t('Log statistics could not be loaded')} reason={stats.error?.message} onRetry={interactive ? stats.reload : undefined} className="h-full" />
        </div>
      )}
      {empty && !!stats.data && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <EmptyNone title={t('No log entries in the last {range}', { range: rangeLabel(r) })} />
        </div>
      )}
    </div>
  );
}

export const eventTimeline: WidgetType = {
  type: 'log.timeline',
  category: 'logs',
  name: 'System Event Timeline',
  description: 'When things happened.',
  icon: ChartNoAxesColumn,
  size: { w: 8, h: 3, minW: 4, minH: 2 },
  mobileH: 4,
  variants: [{ value: 'stacked-bars-by-severity', label: 'Stacked bars by severity' }],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.logs],
  sources: LOG_SOURCES,
  sourceLabel: 'log statistics',
  availability: anySourceAvailability(LOG_SOURCES),
  defaultLink: '/logs',
  keywords: ['timeline', 'history', 'severity', 'boot', 'parity', 'crash'],
  Component: EventTimeline,
};
