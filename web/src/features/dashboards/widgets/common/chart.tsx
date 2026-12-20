// DashChart: time-series chart of dashboard widgets (DS §6.5) bound to the common chart settings (§7.1):
// line thickness, fill, smooth, legend (off / header / below), grid, animate, colours, Y scale, thresholds.
// Built on useEChart of components/ui/charts (one instance per element, resize + visibility handling).
// Colours come from the scoped chart theme (useChartTheme) and the stored colour references.
// Tooltips are built as DOM nodes with textContent: series names (container, VM names) are never parsed as HTML.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { echarts, hatchPattern, Legend, niceMax, tsTransition, useEChart, useHidden, yStep, Y_AXIS_SETTLE } from '@/components/ui/charts';
import { hexA } from '@/components/ui/Sparkline';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import { RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { ColorValue } from '../../model/types';
import type { WidgetRange } from '../types';
import type { Pt } from '../../data/history';
import { historyRange, rangeLabel } from '../../data/range';
import { readHostColors, resolveColor, type HostColors } from './colors';
import { readChartStyle, readSeriesColor, type ChartStyle } from './settings';

export interface DashSeries {
  key: string;
  /** display name (already translated, or a data name such as a container) */
  name: string;
  data: Pt[];
  /** colour default of this series when the widget's Colours setting does not override it */
  color?: ColorValue;
  /** main series: thicker line, area fill, live head (default: the first series) */
  main?: boolean;
  dashed?: boolean;
  /** drawn below the zero line (upload in mirrored charts) */
  negative?: boolean;
  /** stack id: stacked areas */
  stack?: string;
  /** force area fill on/off for this series (default: main series or stacked, if Fill area is on) */
  area?: boolean;
  /** not part of the legend (e.g. a peak line that belongs to another series) */
  noLegend?: boolean;
}

export interface ChartThreshold {
  value: number;
  tone: 'warn' | 'crit';
}

export interface DashChartProps {
  series: DashSeries[];
  /** shown range; sets the x window (now − range … now) unless xMin/xMax are given */
  range: WidgetRange;
  xMin?: number;
  xMax?: number;
  /** widget settings: chart style keys and `colors.<key>` */
  settings: Record<string, unknown>;
  /** style overrides on top of the settings (e.g. a variant that never fills) */
  style?: Partial<ChartStyle>;
  /** live window (head dot, linear update animation) */
  live?: boolean;
  intervalMs?: number;
  /** data step for gap detection (hatched bands for gaps > 3 steps) */
  stepMs?: number;
  /** value formatter (tooltip) */
  format: (v: number | null) => string;
  /** axis formatter (default: format) */
  axisFormat?: (v: number) => string;
  /** 'percent' = fixed 0–100 axis unless the Y scale is fixed */
  yMode?: 'percent' | 'auto';
  thresholds?: ChartThreshold[];
  mirrored?: boolean;
  zoomStrip?: boolean;
  markers?: { ts: number; label: string }[];
  /** false in edit / thumbnail mode: no tooltip, legend not clickable */
  interactive?: boolean;
  /** frame header slot (WidgetRenderProps.setHeaderExtra) for legend mode 'header' */
  setHeaderExtra?: (node: ReactNode) => void;
  ariaLabel?: string;
  className?: string;
}

/** Sticky y maximum: grows immediately, shrinks only after 30 s below 40 % (as components/ui TimeSeries). */
function useStickyMax(max: number, enabled: boolean): number {
  const st = useRef({ cur: 0, lowSince: 0 });
  if (!enabled) return max;
  const want = niceMax(max * 1.08);
  const s = st.current;
  const now = Date.now();
  if (want > s.cur) {
    s.cur = want;
    s.lowSince = 0;
  } else if (max < s.cur * 0.4) {
    if (!s.lowSince) s.lowSince = now;
    else if (now - s.lowSince > 30_000) {
      s.cur = want;
      s.lowSince = 0;
    }
  } else s.lowSince = 0;
  return s.cur || want;
}

function axisTimeFormat(span: number) {
  return (v: number) => (span <= 86400e3 ? f.timeShort(v) : span <= 8 * 86400e3 ? `${f.dateShort(v).split(',')[0]} ${f.timeShort(v)}` : f.dateShort(v).replace(/^\w+\.,?\s*/, ''));
}

/**
 * Gaps longer than 3.5 local steps between the values of a series (hatched bands, DS §6.5). The local step is the
 * spacing of the data before the gap (else after it): a 1 h history mixes 1-minute averages with 2 s raw values,
 * and a minute average covers the minute after its timestamp, so the hand-over to the raw values is no gap.
 * `windowStart` (not live): the missing start of the window before the first value counts as a gap too.
 * Exported for tests.
 */
export function findGaps(data: readonly Pt[], stepMs: number | undefined, windowStart: number | null = null): [number, number][] {
  const out: [number, number][] = [];
  if (!stepMs) return out;
  const pts = data.filter((d) => d[1] !== null);
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i][0] - pts[i - 1][0];
    const before = i > 1 ? pts[i - 1][0] - pts[i - 2][0] : Infinity;
    const after = i < pts.length - 1 ? pts[i + 1][0] - pts[i][0] : Infinity;
    const local = Number.isFinite(before) ? before : after;
    const thr = Math.max(stepMs, Number.isFinite(local) ? local : stepMs) * 3.5;
    if (d > thr) out.push([pts[i - 1][0], pts[i][0]]);
  }
  if (windowStart !== null && pts.length && pts[0][0] - windowStart > stepMs * 3.5) out.unshift([windowStart, pts[0][0]]);
  return out;
}

/**
 * The series with a null point in the middle of every gap (findGaps), so the line and its area break there
 * (connectNulls: false) instead of running straight across the missing time. The history API returns no points
 * for missing time, it does not send nulls. Returns the input array when nothing is inserted. Exported for tests.
 */
export function breakGaps(data: readonly Pt[], stepMs: number | undefined): Pt[] {
  const gaps = findGaps(data, stepMs);
  if (!gaps.length) return data as Pt[];
  const ends = new Map(gaps);
  const out: Pt[] = [];
  // timestamp of the last value, as long as no null followed it (an existing null already breaks the line)
  let last: number | null = null;
  for (const p of data) {
    if (p[1] === null) {
      last = null;
      out.push(p);
      continue;
    }
    if (last !== null && ends.get(last) === p[0]) out.push([Math.round((last + p[0]) / 2), null]);
    out.push(p);
    last = p[0];
  }
  return out;
}

interface TipParam {
  axisValue: number;
  value: unknown;
  seriesId?: string;
  seriesName?: string;
  color?: unknown;
}

/** Tooltip content as DOM (classes from app.css .cc-ctip). */
function tooltipNode(ps: TipParam[], span: number, gaps: [number, number][], negative: Set<string>, format: (v: number | null) => string): HTMLElement {
  const root = document.createElement('div');
  root.className = 'cc-ctip';
  if (!ps.length) return root;
  const ts = ps[0].axisValue;
  const head = document.createElement('div');
  head.className = 'cc-ctip-h';
  head.textContent = span <= 86400e3 ? `${f.dateShort(ts)} · ${f.time(ts)}` : f.dateTime(ts);
  root.appendChild(head);
  const gap = gaps.find(([a, b]) => ts > a && ts < b);
  const row = (color: string | null, name: string, val: string | null) => {
    const r = document.createElement('div');
    r.className = 'cc-ctip-r';
    if (color !== null) {
      const i = document.createElement('i');
      i.style.background = color;
      r.appendChild(i);
    }
    const s = document.createElement('span');
    s.textContent = name;
    r.appendChild(s);
    if (val !== null) {
      const b = document.createElement('b');
      b.textContent = val;
      r.appendChild(b);
    }
    root.appendChild(r);
  };
  if (gap) {
    row(null, t('No data {from}–{to}', { from: f.timeShort(gap[0]), to: f.timeShort(gap[1]) }), null);
    return root;
  }
  for (const p of ps) {
    if (p.seriesId === '__head') continue;
    const raw = Array.isArray(p.value) ? (p.value[1] as unknown) : p.value;
    const v = typeof raw === 'number' ? (negative.has(p.seriesId ?? '') ? Math.abs(raw) : raw) : null;
    row(typeof p.color === 'string' ? p.color : null, p.seriesName ?? '', v === null ? f.DASH : format(v));
  }
  return root;
}

/**
 * End of the visible window. Taken from the data (the last point of any series), not from the render time, so a
 * re-render without new data keeps the same window and does not rebuild the option (PERF-1). The wall clock still
 * moves the window when no data arrives (a gap at the end shows), but only once per `quantumMs`.
 */
export function windowEnd(series: readonly Pick<DashSeries, 'data'>[], quantumMs: number, nowMs = Date.now()): number {
  let last = 0;
  for (const s of series) {
    const d = s.data;
    if (d.length && d[d.length - 1][0] > last) last = d[d.length - 1][0];
  }
  const q = Math.max(1000, quantumMs);
  return Math.max(last, Math.floor(nowMs / q) * q);
}

/**
 * Text summary of the shown series for the chart's accessible name (§13, A11Y-8): per series the latest value and
 * the minimum and maximum of the visible window, e.g. "nginx 12 % (min 3 %, max 40 %)".
 */
export function chartSummary(series: readonly Pick<DashSeries, 'name' | 'data' | 'negative'>[], format: (v: number) => string): string {
  return series
    .map((s) => {
      let latest: number | null = null;
      let min = Infinity;
      let max = -Infinity;
      for (const [, raw] of s.data) {
        if (raw === null || !Number.isFinite(raw)) continue;
        const v = s.negative ? Math.abs(raw) : raw;
        latest = v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      if (latest === null) return t('{name}: no data', { name: s.name });
      return t('{name} {latest} (min {min}, max {max})', { name: s.name, latest: format(latest), min: format(min), max: format(max) });
    })
    .join('; ');
}

/** Value-stable copy of a small prop array (inline `thresholds={[…]}` would otherwise change every render). */
function useStable<T>(v: T): T {
  const sig = JSON.stringify(v ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => v, [sig]);
}

export const DashChart = memo(function DashChart(props: DashChartProps) {
  const { series, range, settings, live = false, intervalMs = 2000, stepMs, format, axisFormat, yMode = 'auto', mirrored, zoomStrip, interactive = true, setHeaderExtra, ariaLabel, className = '' } = props;
  const theme = useChartTheme();
  const locale = useLocale();
  const styleKey = JSON.stringify(props.style ?? null);
  const style = useMemo(() => ({ ...readChartStyle(settings), ...props.style }), [settings, styleKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Host-scoped colours ChartTheme lacks (Accent role, background) are read from the chart's own element.
  const hostRef = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HostColors>({});
  useLayoutEffect(() => {
    const next = readHostColors(hostRef.current);
    setHost((h) => (h.background === next.background && h.highlight === next.highlight ? h : next));
  }, [theme]);

  const colors = useMemo(() => series.map((s, i) => resolveColor(readSeriesColor(settings, s.key, i) ?? s.color, theme, i, host)), [series, settings, theme, host]);

  const legendItems = useMemo(() => series.map((s, i) => ({ key: s.key, name: s.name, color: colors[i], dashed: s.dashed, noLegend: s.noLegend })).filter((x) => !x.noLegend), [series, colors]);
  const { hidden, toggle, isolate } = useHidden();
  // Legend clicks only where the content is interactive (not in the editor canvas or thumbnails).
  const onToggle = (k: string) => {
    if (interactive) toggle(k);
  };
  const onIsolate = (k: string) => {
    if (interactive) isolate(k, legendItems.map((x) => x.key));
  };
  const showLegend = style.legend !== 'off' && legendItems.length > 1;
  const legendNode = showLegend ? <Legend items={legendItems} hidden={hidden} onToggle={onToggle} onIsolate={onIsolate} /> : null;
  const legendInHeader = style.legend === 'header' && !!setHeaderExtra;

  // Legend in the frame header: set when its content changes, cleared on unmount or mode change. The setter is
  // read from a ref so a frame that passes a new function on every render cannot cause an update loop.
  const headerRef = useRef(setHeaderExtra);
  headerRef.current = setHeaderExtra;
  const legendSig = `${legendInHeader}|${showLegend}|${legendItems.map((x) => `${x.key}:${x.name}:${x.color}:${x.dashed ? 1 : 0}`).join(',')}|${[...hidden].join(',')}|${interactive}|${locale}`;
  useEffect(() => {
    const set = headerRef.current;
    if (!set || !legendInHeader) return;
    set(legendNode);
    return () => set(null);
  }, [legendSig]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- window and y axis ----
  const thresholds = useStable(props.thresholds);
  const markers = useStable(props.markers);
  const now = windowEnd(series, live ? intervalMs : Math.max(stepMs ?? 0, 60_000));
  const min = props.xMin ?? now - RANGE_MS[historyRange(range)];
  const max = props.xMax ?? now;
  const stacked = series.some((s) => s.stack);
  const rawMax = useMemo(() => {
    const visible = series.filter((s) => !hidden.has(s.key));
    if (stacked) {
      // stacked: the sum per timestamp is what must fit
      const sums = new Map<number, number>();
      for (const s of visible) for (const [ts, v] of s.data) if (v !== null) sums.set(ts, (sums.get(ts) ?? 0) + Math.abs(v));
      let top = 0;
      for (const v of sums.values()) if (v > top) top = v;
      return top;
    }
    let m = 0;
    for (const s of visible) for (const d of s.data) if (d[1] !== null && Math.abs(d[1]) > m) m = Math.abs(d[1]);
    return m;
  }, [series, hidden, stacked]);
  const fixedScale = style.yScale === 'fixed';
  const sticky = useStickyMax(rawMax, !fixedScale && yMode !== 'percent');
  const top = fixedScale ? (style.yMax ?? 100) : yMode === 'percent' ? 100 : sticky;
  const bottom = mirrored ? -top : fixedScale ? (style.yMin ?? 0) : 0;
  // the second after a y rescale uses the short transition (see tsTransition in components/ui/charts)
  const scale = useRef({ top, at: 0 });
  const nowMs = Date.now();
  if (scale.current.top !== top) scale.current = { top, at: nowMs };
  const rescaling = nowMs - scale.current.at < 1000;

  const main = series.find((s) => s.main) ?? series[0];
  const gaps = useMemo(() => (main ? findGaps(main.data, stepMs, live ? null : min) : []), [main, stepMs, live, min]);
  // every series breaks at its own gaps (a secondary series may miss values the main series has)
  const lineData = useMemo(() => series.map((s) => breakGaps(s.data, stepMs)), [series, stepMs]);
  const reduced = reducedMotion();
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);

  const option = useMemo(() => {
    const span = max - min;
    const af = axisFormat ?? ((v: number) => format(v));
    const animate = style.animate && !reduced;
    const negative = new Set(series.filter((s) => s.negative).map((s) => s.key));
    const pattern = hatchPattern(theme.naHatch);
    const mainIdx = Math.max(0, series.indexOf(main));
    const out: echarts.EChartsCoreOption & { series: Record<string, unknown>[] } = {
      animation: animate,
      animationDuration: animate && first.current ? 420 : 0,
      ...(animate ? tsTransition(live, false, intervalMs, rescaling) : { animationDurationUpdate: 0, animationEasingUpdate: 'cubicOut' as const }),
      grid: { left: 8, right: 12, top: 14, bottom: zoomStrip ? 40 : 4, containLabel: true },
      tooltip: {
        show: interactive,
        trigger: 'axis',
        transitionDuration: 0,
        backgroundColor: theme.surface3,
        borderWidth: 0,
        padding: [8, 10],
        textStyle: { color: theme.text1 },
        extraCssText: `border-radius:7px;box-shadow:0 12px 32px -8px rgb(0 0 0 / .7), 0 0 0 1px ${theme.line2};`,
        axisPointer: { type: 'line', lineStyle: { color: theme.line3, width: 1 }, animation: false },
        formatter: (ps: TipParam[] | TipParam) => tooltipNode(Array.isArray(ps) ? ps : [ps], span, gaps, negative, format),
      },
      xAxis: {
        type: 'time',
        min,
        max,
        axisLine: { lineStyle: { color: theme.line2 } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: theme.text3, fontFamily: theme.fontMono, fontSize: 11, hideOverlap: true, formatter: axisTimeFormat(span) },
      },
      yAxis: {
        type: 'value',
        min: bottom,
        max: top,
        splitNumber: 4,
        interval: mirrored ? top / 2 : bottom === 0 ? yStep(top, af) : undefined,
        ...(animate ? Y_AXIS_SETTLE : {}),
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: style.grid, lineStyle: { color: theme.grid, width: 1 } },
        axisLabel: { color: theme.text3, fontFamily: theme.fontMono, fontSize: 11, formatter: (v: number) => af(mirrored ? Math.abs(v) : v) },
      },
      dataZoom: zoomStrip
        ? [
            { type: 'inside', disabled: !interactive, zoomOnMouseWheel: false, moveOnMouseMove: false, moveOnMouseWheel: false },
            { type: 'slider', show: interactive, height: 20, bottom: 6, borderColor: theme.line1, backgroundColor: theme.bg2, fillerColor: theme.accentBg, dataBackground: { lineStyle: { color: theme.line3 }, areaStyle: { color: theme.line1 } }, selectedDataBackground: { lineStyle: { color: theme.accent }, areaStyle: { color: theme.accentBg } }, handleStyle: { color: theme.surface3, borderColor: theme.line3 }, moveHandleStyle: { color: theme.line2 }, textStyle: { color: theme.text3, fontFamily: theme.fontMono, fontSize: 10 }, labelFormatter: (v: number) => f.dateTime(v) },
          ]
        : [{ type: 'inside', disabled: !interactive, zoomOnMouseWheel: false, moveOnMouseMove: false, moveOnMouseWheel: false }],
      series: series.map((s, i) => {
        const col = colors[i];
        const isMain = i === mainIdx;
        const width = isMain ? style.lineWidth : Math.max(1, style.lineWidth - 0.25);
        const wantArea = s.area ?? (style.fill && (isMain || !!s.stack));
        const off = hidden.has(s.key);
        const marks = [
          ...(i === mainIdx ? (thresholds ?? []).map((th) => ({ yAxis: th.value, lineStyle: { color: th.tone === 'crit' ? theme.crit : theme.warn, type: [3, 4], width: 1 } })) : []),
          ...(i === mainIdx && mirrored ? [{ yAxis: 0, lineStyle: { color: theme.line3, type: 'solid', width: 1 } }] : []),
          ...(i === mainIdx ? (markers ?? []).map((m) => ({ xAxis: m.ts, lineStyle: { color: theme.info, width: 1, type: 'solid' }, label: { show: true, formatter: m.label, color: theme.info, fontSize: 10, position: 'insideEndTop' } })) : []),
        ];
        return {
          id: s.key,
          name: s.name,
          type: 'line',
          stack: s.stack,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 4,
          smooth: style.smooth ? 0.25 : false,
          smoothMonotone: 'x',
          sampling: 'lttb',
          connectNulls: false,
          clip: true,
          silent: !interactive,
          data: off ? [] : s.negative ? lineData[i].map(([x, y]) => [x, y === null ? null : -y]) : lineData[i],
          lineStyle: { width, color: col, type: s.dashed ? [6, 3] : 'solid', cap: 'round' },
          itemStyle: { color: col },
          emphasis: { disabled: true },
          areaStyle: wantArea
            ? { color: new echarts.graphic.LinearGradient(0, s.negative ? 1 : 0, 0, s.negative ? 0 : 1, [{ offset: 0, color: hexA(col, s.stack ? 0.32 : 0.22) }, { offset: 1, color: hexA(col, s.stack ? 0.08 : 0) }]) }
            : undefined,
          markLine: marks.length ? { silent: true, symbol: 'none', animation: false, label: { show: false }, data: marks } : undefined,
          markArea: i === mainIdx && gaps.length ? { silent: true, itemStyle: { color: { image: pattern, repeat: 'repeat' } }, data: gaps.map(([a, b]) => [{ xAxis: a }, { xAxis: b }]) } : undefined,
        };
      }),
    };
    // live head at the last point of the main series
    if (live && main && !hidden.has(main.key)) {
      const last = [...main.data].reverse().find((d) => d[1] !== null);
      if (last && last[1] !== null) {
        const col = colors[mainIdx];
        out.series.push({ id: '__head', type: 'scatter', silent: true, symbolSize: 7, z: 5, data: [[last[0], main.negative ? -last[1] : last[1]]], itemStyle: { color: col, borderColor: theme.surface1, borderWidth: 3, shadowBlur: 10, shadowColor: col }, tooltip: { show: false } });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, lineData, colors, min, max, top, bottom, rescaling, theme, style, thresholds, mirrored, live, intervalMs, zoomStrip, gaps, markers, reduced, interactive, hidden, locale]);

  // Merge updates keep the smooth live animation; when the set of series changes (fewer containers, live head
  // gone) the option is replaced instead, otherwise ECharts would keep the removed series.
  const idSig = option.series.map((s) => String(s.id)).join('\u0000');
  const prevSig = useRef<string | null>(null);
  const notMerge = prevSig.current !== null && prevSig.current !== idSig;
  useEffect(() => {
    prevSig.current = idSig;
  }, [idSig]);
  const { ref } = useEChart(option, [option], { notMerge });

  const below = showLegend && !legendInHeader;
  // the accessible name carries a text summary of the values, not just the title (A11Y-8)
  const formatRef = useRef(format);
  formatRef.current = format;
  const visibleSeries = useMemo(() => series.filter((s) => !hidden.has(s.key)), [series, hidden]);
  const summary = useMemo(() => chartSummary(visibleSeries, (v) => formatRef.current(v)), [visibleSeries, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = ariaLabel ? t('{title}, {range}: {values}', { title: ariaLabel, range: rangeLabel(range), values: summary }) : summary;
  return (
    <div ref={hostRef} className={`flex h-full min-h-0 w-full flex-col ${className}`}>
      <div ref={ref} role="img" aria-label={label} className="min-h-0 w-full flex-1" style={{ minHeight: '4rem' }} />
      {below && <div className="mt-1.5 flex-none">{legendNode}</div>}
    </div>
  );
});
