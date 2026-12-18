// Stacked bars over time buckets (security trend, alert trend). ECharts via useEChart, colours from CSS variables.
import { useMemo } from 'react';
import { useEChart, seriesColor } from '@/components/ui';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import { t as tr, useLocale } from '@/i18n';

export interface BarSeries {
  key: string;
  name: string;
  /** CSS variable (var(--cc-…)) or series number */
  color: string | number;
  data: number[];
}

export function StackedBars({ buckets, bucketMs, series, height = '9rem', ariaLabel, unit = '' }: { buckets: number[]; bucketMs: number; series: BarSeries[]; height?: string; ariaLabel: string; unit?: string }) {
  const t = useChartTheme();
  const locale = useLocale();
  const option = useMemo(() => {
    const label = (ts: number) => (bucketMs >= 86400e3 ? f.dateShort(ts) : bucketMs >= 3 * 3600e3 ? `${f.dateShort(ts)} ${f.timeShort(ts)}` : f.timeShort(ts));
    return {
      animation: !reducedMotion(),
      animationDuration: 300,
      grid: { left: 4, right: 8, top: 10, bottom: 2, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: t.line1 } },
        backgroundColor: t.surface3,
        borderWidth: 0,
        padding: [8, 10],
        extraCssText: `border-radius:7px;box-shadow:0 12px 32px -8px rgb(0 0 0 / .7), 0 0 0 1px ${t.line2};`,
        formatter: (ps: any[]) => {
          if (!ps.length) return '';
          const ts = buckets[ps[0].dataIndex];
          const head = bucketMs >= 86400e3 ? f.dateShort(ts) : `${f.dateShort(ts)} · ${f.timeShort(ts)}–${f.timeShort(ts + bucketMs)}`;
          const rows = ps
            .filter((p) => p.value)
            .map((p) => `<div class="cc-ctip-r"><i style="background:${p.color}"></i><span>${p.seriesName}</span><b>${f.count(p.value)}${unit}</b></div>`)
            .join('');
          return `<div class="cc-ctip"><div class="cc-ctip-h">${head}</div>${rows || `<div class="cc-ctip-r"><span>${tr('no entries')}</span></div>`}</div>`;
        },
      },
      xAxis: {
        type: 'category',
        data: buckets.map(label),
        axisLine: { lineStyle: { color: t.line2 } },
        axisTick: { show: false },
        axisLabel: { color: t.text3, fontFamily: t.fontMono, fontSize: 11, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitNumber: 3,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: t.grid } },
        axisLabel: { color: t.text3, fontFamily: t.fontMono, fontSize: 11, formatter: (v: number) => f.count(v) },
      },
      series: series.map((s, i) => ({
        id: s.key,
        name: s.name,
        type: 'bar',
        stack: 'a',
        barMaxWidth: 14,
        data: s.data,
        itemStyle: { color: seriesColor(t, s.color, i), borderRadius: 0 },
        emphasis: { disabled: true },
      })),
    };
  }, [t, buckets, bucketMs, series, unit, locale]);
  const { ref } = useEChart(option, [option], { notMerge: true });
  return <div ref={ref} role="img" aria-label={ariaLabel} style={{ width: '100%', height }} />;
}

/** Time → bucket start (local days for day buckets). */
export function bucketOf(ts: number, bucketMs: number): number {
  if (bucketMs >= 86400e3) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  return Math.floor(ts / bucketMs) * bucketMs;
}

/** Consecutive buckets from `from` to `to`. */
export function bucketRange(from: number, to: number, bucketMs: number): number[] {
  const out: number[] = [];
  if (bucketMs >= 86400e3) {
    const d = new Date(bucketOf(from, bucketMs));
    while (d.getTime() <= to) {
      out.push(d.getTime());
      d.setDate(d.getDate() + 1);
    }
    return out;
  }
  for (let b = bucketOf(from, bucketMs); b <= to; b += bucketMs) out.push(b);
  return out;
}
