// History by severity (DESIGN §7.9): stacked bars per time bucket, drag or click = time filter.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEChart, hexA } from '@/components/ui';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import { t as tr, useLocale } from '@/i18n';
import { SEVS } from './model';

export interface Bucket { b: number; severity: number; n: number }

const STEP = 300e3; // server buckets: 5 min

/** Pick the bucket width so that at most ~120 bars are drawn (multiple of 5 min). */
export function bucketSize(spanMs: number): number {
  const raw = spanMs / 120;
  const nice = [STEP, 2 * STEP, 3 * STEP, 6 * STEP, 12 * STEP, 24 * STEP, 48 * STEP, 72 * STEP, 144 * STEP, 288 * STEP];
  return nice.find((n) => n >= raw) ?? nice[nice.length - 1];
}

export function Histogram({ timeline, xMin, xMax, sel, onSelect, height }: { timeline: Bucket[]; xMin: number; xMax: number; sel: { from: number; to: number } | null; onSelect: (from: number, to: number) => void; height: string }) {
  const t = useChartTheme();
  const locale = useLocale();
  const size = bucketSize(xMax - xMin);
  const series = useMemo(() => {
    const per: Map<number, number>[] = SEVS.map(() => new Map());
    for (const r of timeline) {
      const k = Math.floor(r.b / size) * size;
      const m = per[r.severity];
      if (m) m.set(k, (m.get(k) ?? 0) + r.n);
    }
    return per.map((m) => [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, n]) => [k + size / 2, n] as [number, number]));
  }, [timeline, size]);
  const colors = [t.off, t.info, t.warn, hexA(t.crit, 0.7), t.crit];

  const option = useMemo(
    () => ({
      animation: !reducedMotion(),
      animationDuration: 300,
      grid: { left: 4, right: 8, top: 6, bottom: 2, containLabel: true },
      tooltip: {
        trigger: 'axis',
        transitionDuration: 0,
        backgroundColor: t.surface3,
        borderWidth: 0,
        padding: [8, 10],
        extraCssText: 'border-radius:var(--cc-radius-md);box-shadow:var(--cc-shadow-popover);',
        axisPointer: { type: 'shadow', shadowStyle: { color: t.line1 } },
        formatter: (ps: any[]) => {
          if (!ps.length) return '';
          const mid = ps[0].value[0] as number;
          const a = mid - size / 2;
          const rows = ps
            .filter((p) => p.value[1] > 0)
            .reverse()
            .map((p) => `<div class="cc-ctip-r"><i style="background:${p.color}"></i><span>${p.seriesName}</span><b>${f.count(p.value[1])}</b></div>`)
            .join('');
          return `<div class="cc-ctip"><div class="cc-ctip-h">${f.dateShort(a)} · ${f.timeShort(a)}–${f.timeShort(a + size)}</div>${rows || `<div class="cc-ctip-r"><span>${tr('no entries')}</span></div>`}</div>`;
        },
      },
      xAxis: {
        type: 'time',
        min: xMin,
        max: xMax,
        axisLine: { lineStyle: { color: t.line2 } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: t.text3, fontFamily: t.fontMono, fontSize: 11, hideOverlap: true, formatter: (v: number) => (xMax - xMin <= 86400e3 ? f.timeShort(v) : f.dateShort(v)) },
      },
      yAxis: { type: 'value', splitNumber: 2, axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { color: t.grid } }, axisLabel: { color: t.text3, fontFamily: t.fontMono, fontSize: 10, formatter: (v: number) => f.count(v) } },
      series: SEVS.map((s, i) => ({
        id: s,
        name: s,
        type: 'bar',
        stack: 'sev',
        data: series[i],
        barMaxWidth: 14,
        barCategoryGap: '20%',
        itemStyle: { color: colors[i], borderRadius: 0 },
        emphasis: { disabled: true },
        markArea:
          i === 0 && sel
            ? { silent: true, itemStyle: { color: t.accentBg, borderColor: t.lineAccent, borderWidth: 1 }, data: [[{ xAxis: Math.max(sel.from, xMin) }, { xAxis: Math.min(sel.to, xMax) }]] }
            : undefined,
      })),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, xMin, xMax, t, sel, size, locale],
  );
  const { ref, chart } = useEChart(option, [option], { notMerge: true });

  // Drag = range, click = one bucket
  const drag = useRef<{ x0: number; t0: number } | null>(null);
  const [box, setBox] = useState<{ l: number; w: number } | null>(null);
  const cb = useRef(onSelect);
  cb.current = onSelect;
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const zr = c.getZr();
    const toTime = (x: number) => {
      const v = c.convertFromPixel({ gridIndex: 0 }, [x, 0]) as number[] | number;
      return Array.isArray(v) ? v[0] : v;
    };
    const down = (e: any) => {
      if (!c.containPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY])) return;
      drag.current = { x0: e.offsetX, t0: toTime(e.offsetX) };
    };
    const move = (e: any) => {
      if (!drag.current) return;
      const l = Math.min(drag.current.x0, e.offsetX), w = Math.abs(e.offsetX - drag.current.x0);
      setBox(w > 3 ? { l, w } : null);
    };
    const up = (e: any) => {
      const d = drag.current;
      drag.current = null;
      setBox(null);
      if (!d) return;
      const t1 = toTime(e.offsetX);
      if (Math.abs(e.offsetX - d.x0) > 6) cb.current(Math.min(d.t0, t1), Math.max(d.t0, t1));
      else {
        const a = Math.floor(d.t0 / size) * size;
        cb.current(a, a + size);
      }
    };
    zr.on('mousedown', down);
    zr.on('mousemove', move);
    zr.on('mouseup', up);
    zr.on('globalout', () => {
      drag.current = null;
      setBox(null);
    });
    return () => {
      zr.off('mousedown', down);
      zr.off('mousemove', move);
      zr.off('mouseup', up);
    };
  }, [chart, size]);

  return (
    <div className="relative cursor-crosshair select-none" style={{ height }}>
      <div ref={ref} className="size-full" role="img" aria-label={tr('Log entries per time bucket by severity. Drag to select a time range.')} />
      {box && <div className="pointer-events-none absolute bottom-0.5 top-1.5 border border-line-accent bg-accent-bg" style={{ left: box.l, width: box.w }} />}
    </div>
  );
}
