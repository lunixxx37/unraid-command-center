// ECharts base and time-series wrapper (DESIGN §6.5, §9.3).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as echarts from 'echarts/core';
import { LineChart, BarChart, HeatmapChart, ScatterChart, EffectScatterChart, LinesChart, MapChart, PieChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, DataZoomComponent, MarkLineComponent, MarkAreaComponent, VisualMapComponent, GeoComponent, AxisPointerComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { LegacyGridContainLabel } from 'echarts/features';
import { useChartTheme, type ChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import { hexA } from './Sparkline';
import * as f from '@/lib/format';
import { t as tr } from '@/i18n';

// PieChart: donut variant of Custom Dashboard widgets (spec §16.1); gauges use the existing Ring, so no GaugeChart.
echarts.use([LineChart, BarChart, HeatmapChart, ScatterChart, EffectScatterChart, LinesChart, MapChart, PieChart, GridComponent, TooltipComponent, DataZoomComponent, MarkLineComponent, MarkAreaComponent, VisualMapComponent, GeoComponent, AxisPointerComponent, CanvasRenderer, LegacyGridContainLabel]);
export { echarts };

/** One ECharts instance per element, created once; ResizeObserver (100 ms debounce); paused while hidden. */
export function useEChart(option: echarts.EChartsCoreOption | null, deps: unknown[], opts: { onInit?: (c: echarts.ECharts) => void; notMerge?: boolean } = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const pending = useRef<echarts.EChartsCoreOption | null>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current!;
    const c = echarts.init(el, undefined, { renderer: 'canvas' });
    chart.current = c;
    opts.onInit?.(c);
    let t: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => c.resize({ animation: { duration: 0 } }), 100);
    });
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '100px' });
    io.observe(el);
    const vis = () => {
      if (!document.hidden && pending.current) {
        c.setOption(pending.current, { lazyUpdate: true });
        pending.current = null;
      }
    };
    document.addEventListener('visibilitychange', vis);
    return () => {
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', vis);
      c.dispose();
      chart.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const c = chart.current;
    if (!c || !option) return;
    if (document.hidden || !visible) {
      pending.current = option;
      return;
    }
    c.setOption(option, { lazyUpdate: true, notMerge: opts.notMerge });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, visible]);
  return { ref, chart };
}

/** Hatch pattern for data gaps. */
let hatchCache: { col: string; c: HTMLCanvasElement } | null = null;
export function hatchPattern(col: string): HTMLCanvasElement {
  if (hatchCache?.col === col) return hatchCache.c;
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const x = c.getContext('2d')!;
  x.strokeStyle = col;
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(0, 8);
  x.lineTo(8, 0);
  x.moveTo(-2, 2);
  x.lineTo(2, -2);
  x.moveTo(6, 10);
  x.lineTo(10, 6);
  x.stroke();
  hatchCache = { col, c };
  return c;
}

/**
 * Series colour: a series number 1–10, a CSS variable ('var(--cc-…)') or a concrete colour; default by index.
 * Variables resolve against the host of the given theme (the app root or a scoped ChartThemeProvider, §6.2).
 */
export function seriesColor(t: ChartTheme, c: number | string | undefined, i: number): string {
  if (typeof c === 'number') return t.series[c - 1];
  if (typeof c === 'string') {
    if (c.startsWith('var(')) return t.resolveVar(c.slice(4, -1).trim());
    return c;
  }
  return t.series[i % 10];
}

/** "nice" upper bound 1–2–5 × 10ⁿ */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * e) return m * e;
  return 10 * e;
}

/** Sticky y-axis maximum: grows immediately, shrinks only after 30 s below 40 %. */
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
    else if (now - s.lowSince > 30000) {
      s.cur = want;
      s.lowSince = 0;
    }
  } else s.lowSince = 0;
  return s.cur || want;
}

export interface TsSeries {
  key: string;
  name: string;
  data: [number, number | null][];
  color?: number | string;
  area?: boolean;
  main?: boolean;
  dashed?: boolean;
  /** mirrored below the zero line (upload) */
  negative?: boolean;
  stack?: string;
  hidden?: boolean;
}

export interface TimeSeriesProps {
  series: TsSeries[];
  /** window width in ms (live: now − window … now) */
  windowMs?: number;
  /** fixed axis bounds (historical) */
  xMin?: number;
  xMax?: number;
  live?: boolean;
  intervalMs?: number;
  yMode?: 'percent' | 'auto';
  yMax?: number;
  format: (v: number | null) => string;
  axisFormat?: (v: number) => string;
  thresholds?: { value: number; tone: 'warn' | 'crit'; label?: string }[];
  mirrored?: boolean;
  height?: string; // CSS height; default fills the container
  zoomStrip?: boolean;
  /** data step (for gap detection) */
  stepMs?: number;
  markers?: { ts: number; label: string }[];
  ariaLabel?: string;
  group?: string;
}

function axisTimeFormat(span: number) {
  return (v: number) => (span <= 86400e3 ? f.timeShort(v) : span <= 8 * 86400e3 ? `${f.dateShort(v).split(',')[0]} ${f.timeShort(v)}` : f.dateShort(v).replace(/^\w+\.,?\s*/, ''));
}

export function TimeSeries({ series, windowMs = 3600e3, xMin, xMax, live, intervalMs = 2000, yMode = 'auto', yMax, format, axisFormat, thresholds, mirrored, height, zoomStrip, stepMs, markers, ariaLabel, group }: TimeSeriesProps) {
  const t = useChartTheme();
  const first = useRef(true);
  const reduced = reducedMotion();
  const now = Date.now();
  const min = xMin ?? now - windowMs;
  const max = xMax ?? now;
  const visibleSeries = series.filter((s) => !s.hidden);
  const rawMax = Math.max(0, ...visibleSeries.flatMap((s) => s.data.map((d) => (d[1] === null ? 0 : Math.abs(d[1])))));
  const sticky = useStickyMax(rawMax, yMode !== 'percent' && yMax === undefined);
  const top = yMode === 'percent' ? 100 : yMax ?? sticky;

  // gaps longer than 3 steps become hatched bands
  const gaps = useMemo(() => {
    const out: [number, number][] = [];
    const main = series.find((s) => s.main) ?? series[0];
    if (!main || !stepMs) return out;
    const pts = main.data.filter((d) => d[1] !== null);
    // adapt the threshold to the local point density (1 h histories mix 1-minute averages and 2 s raw values)
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i][0] - pts[i - 1][0];
      const prev = i > 1 ? pts[i - 1][0] - pts[i - 2][0] : Infinity;
      const next = i < pts.length - 1 ? pts[i + 1][0] - pts[i][0] : Infinity;
      const local = Math.min(prev, next);
      const thr = Math.max(stepMs, Number.isFinite(local) ? local : stepMs) * 3.5;
      if (d > thr) out.push([pts[i - 1][0], pts[i][0]]);
    }
    if (!live && pts.length && pts[0][0] - min > stepMs * 3.5) out.unshift([min, pts[0][0]]);
    return out;
  }, [series, stepMs, live, min]);

  const option = useMemo(() => {
    const span = max - min;
    const af = axisFormat ?? ((v: number) => format(v));
    const pattern = hatchPattern(t.naHatch);
    const o: any = {
      animation: !reduced,
      animationDuration: first.current ? 420 : 0,
      animationDurationUpdate: live && !reduced ? intervalMs : 300,
      animationEasingUpdate: live ? 'linear' : 'cubicOut',
      grid: { left: 8, right: 12, top: 14, bottom: zoomStrip ? 40 : 4, containLabel: true },
      tooltip: {
        trigger: 'axis',
        transitionDuration: 0,
        backgroundColor: t.surface3,
        borderWidth: 0,
        padding: [8, 10],
        extraCssText: `border-radius:7px;box-shadow:0 12px 32px -8px rgb(0 0 0 / .7), 0 0 0 1px ${t.line2};`,
        axisPointer: { type: 'line', lineStyle: { color: t.line3, width: 1 }, animation: false },
        // DOM nodes with textContent, never an HTML string: series names carry container and VM names (SEC-5)
        formatter: (ps: any[]) => {
          if (!ps.length) return '';
          const ts = ps[0].axisValue;
          const el = (tag: string, cls?: string, text?: string) => {
            const n = document.createElement(tag);
            if (cls) n.className = cls;
            if (text !== undefined) n.textContent = text;
            return n;
          };
          const root = el('div', 'cc-ctip');
          root.appendChild(el('div', 'cc-ctip-h', span <= 86400e3 ? `${f.dateShort(ts)} · ${f.time(ts)}` : f.dateTime(ts)));
          const gap = gaps.find(([a, b]) => ts > a && ts < b);
          if (gap) {
            const r = el('div', 'cc-ctip-r');
            r.appendChild(el('span', undefined, tr('No data {from}–{to}', { from: f.timeShort(gap[0]), to: f.timeShort(gap[1]) })));
            root.appendChild(r);
            return root;
          }
          for (const p of ps) {
            const v = Array.isArray(p.value) ? p.value[1] : p.value;
            const s = series.find((x) => x.key === p.seriesId);
            const r = el('div', 'cc-ctip-r');
            const sw = el('i');
            if (typeof p.color === 'string') sw.style.background = p.color;
            r.appendChild(sw);
            r.appendChild(el('span', undefined, String(p.seriesName ?? '')));
            r.appendChild(el('b', undefined, v === null || v === undefined ? '–' : format(s?.negative ? Math.abs(v) : v)));
            root.appendChild(r);
          }
          return root;
        },
      },
      xAxis: {
        type: 'time',
        min,
        max,
        axisLine: { lineStyle: { color: t.line2 } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: t.text3, fontFamily: t.fontMono, fontSize: 11, hideOverlap: true, formatter: axisTimeFormat(span) },
      },
      yAxis: {
        type: 'value',
        min: mirrored ? -top : 0,
        max: top,
        splitNumber: 4,
        interval: mirrored ? top / 2 : undefined,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: t.grid, width: 1 } },
        axisLabel: { color: t.text3, fontFamily: t.fontMono, fontSize: 11, formatter: (v: number) => af(Math.abs(v)) },
      },
      dataZoom: zoomStrip
        ? [
            { type: 'inside', zoomOnMouseWheel: false, moveOnMouseMove: false, moveOnMouseWheel: false },
            { type: 'slider', height: 20, bottom: 6, borderColor: t.line1, backgroundColor: t.bg2, fillerColor: t.accentBg, dataBackground: { lineStyle: { color: t.line3 }, areaStyle: { color: t.line1 } }, selectedDataBackground: { lineStyle: { color: t.accent }, areaStyle: { color: t.accentBg } }, handleStyle: { color: t.surface3, borderColor: t.line3 }, moveHandleStyle: { color: t.line2 }, textStyle: { color: t.text3, fontFamily: t.fontMono, fontSize: 10 }, labelFormatter: (v: number) => f.dateTime(v) },
          ]
        : [{ type: 'inside', zoomOnMouseWheel: false, moveOnMouseMove: false, moveOnMouseWheel: false }],
      series: series.map((s, i) => {
        const col = seriesColor(t, s.color, i);
        const isMain = s.main ?? i === 0;
        return {
          id: s.key,
          name: s.name,
          type: 'line',
          stack: s.stack,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 4,
          smooth: 0.25,
          smoothMonotone: 'x',
          sampling: 'lttb',
          connectNulls: false,
          clip: true,
          silent: false,
          data: s.hidden ? [] : s.negative ? s.data.map(([x, y]) => [x, y === null ? null : -y]) : s.data,
          lineStyle: { width: isMain ? 1.75 : 1.5, color: col, type: s.dashed ? [6, 3] : 'solid', cap: 'round' },
          itemStyle: { color: col },
          emphasis: { disabled: true },
          areaStyle: s.area || (isMain && s.area !== false) ? { color: new echarts.graphic.LinearGradient(0, s.negative ? 1 : 0, 0, s.negative ? 0 : 1, [{ offset: 0, color: hexA(col, 0.22) }, { offset: 1, color: hexA(col, 0) }]) } : undefined,
          markLine:
            i === 0 && (thresholds?.length || mirrored)
              ? {
                  silent: true,
                  symbol: 'none',
                  animation: false,
                  label: { show: false },
                  data: [
                    ...(thresholds ?? []).map((th) => ({ yAxis: th.value, lineStyle: { color: th.tone === 'crit' ? t.crit : t.warn, type: [3, 4], width: 1 } })),
                    ...(mirrored ? [{ yAxis: 0, lineStyle: { color: t.line3, type: 'solid', width: 1 } }] : []),
                  ],
                }
              : undefined,
          markArea:
            i === 0 && gaps.length
              ? { silent: true, itemStyle: { color: { image: pattern, repeat: 'repeat' } as any }, data: gaps.map(([a, b]) => [{ xAxis: a }, { xAxis: b }]) }
              : undefined,
        };
      }),
    };
    // live head at the last point of the main series
    const main = series.find((s) => s.main) ?? series[0];
    if (live && main && !main.hidden) {
      const last = [...main.data].reverse().find((d) => d[1] !== null);
      if (last) {
        const col = seriesColor(t, main.color, 0);
        o.series.push({ id: '__head', type: 'scatter', silent: true, symbolSize: 7, z: 5, data: [[last[0], main.negative ? -(last[1] as number) : last[1]]], itemStyle: { color: col, borderColor: t.surface1, borderWidth: 3, shadowBlur: 10, shadowColor: col }, tooltip: { show: false } });
      }
    }
    if (markers?.length) {
      o.series[0].markLine = o.series[0].markLine ?? { silent: true, symbol: 'none', animation: false, data: [] };
      o.series[0].markLine.data.push(...markers.map((m) => ({ xAxis: m.ts, lineStyle: { color: t.info, width: 1, type: 'solid' }, label: { show: true, formatter: m.label, color: t.info, fontSize: 10, position: 'insideEndTop' } })));
    }
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, min, max, top, t, thresholds, mirrored, live, intervalMs, zoomStrip, gaps, markers, reduced]);

  const { ref, chart } = useEChart(option, [option], {
    onInit: (c) => {
      if (group) {
        (c as any).group = group;
        echarts.connect(group);
      }
    },
  });
  useEffect(() => {
    first.current = false;
  }, []);
  void chart;
  return <div ref={ref} role="img" aria-label={ariaLabel} style={{ width: '100%', height: height ?? '100%', minHeight: '6rem' }} />;
}

/** Legend in the panel header (click hides a series, double-click isolates it). */
export function Legend({ items, hidden, onToggle, onIsolate }: { items: { key: string; name: ReactNode; color: number | string; dashed?: boolean }[]; hidden: Set<string>; onToggle: (k: string) => void; onIsolate?: (k: string) => void }) {
  const t = useChartTheme();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {items.map((it, i) => {
        const off = hidden.has(it.key);
        const col = seriesColor(t, it.color, i);
        return (
          <button key={it.key} className="inline-flex items-center gap-1.5 whitespace-nowrap" style={{ color: off ? 'var(--cc-text-4)' : 'var(--cc-text-2)' }} onClick={() => onToggle(it.key)} onDoubleClick={() => onIsolate?.(it.key)} aria-pressed={!off}>
            <span style={{ width: '0.625rem', height: 2, background: off ? 'transparent' : col, outline: off ? `1px solid ${col}` : undefined, borderTop: it.dashed ? `2px dashed ${col}` : undefined }} />
            {it.name}
          </button>
        );
      })}
    </div>
  );
}

export function useHidden(initial: string[] = []) {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initial));
  const toggle = (k: string) =>
    setHidden((h) => {
      const n = new Set(h);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });
  const isolate = (k: string, all: string[]) => setHidden(new Set(all.filter((x) => x !== k)));
  return { hidden, toggle, isolate };
}

/** Server history ([ts, avg, min, max]) → [ts, value] pairs. */
export function toPairs(points: [number, number | null, number | null, number | null][] | undefined, scale = 1): [number, number | null][] {
  return (points ?? []).map((p) => [p[0], p[1] === null ? null : p[1] * scale]);
}
