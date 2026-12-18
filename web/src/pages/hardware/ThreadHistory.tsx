// Thread history (§6.6 form 2): ECharts heatmap, one row per thread grouped by owner, 60 columns across the time range.
import { useMemo, useRef } from 'react';
import { t, useLocale } from '@/i18n';
import { useNavigate } from 'react-router';
import { Panel, Skeleton, ErrorState, useEChart, hexA } from '@/components/ui';
import { useChartTheme } from '@/lib/chartTheme';
import { useHistory, type Range, RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import type { CpuData } from '@/shell/types';
import { type Owner, ownerLine, ownerTarget } from './owners';
import { cpuList } from './shared';

const COLS = 60;
const BOUNDS = [0, 5, 20, 35, 50, 70, 90];
const ROW_REM = 0.875;
const GAP_ROWS = 1; // spacing between owners (one empty row)

function rootPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export function ThreadHistory({ owners, threads, range, selected, onSelect, className }: { owners: Owner[]; threads: number; range: Range; selected: number | null; onSelect: (id: number | null) => void; className?: string }) {
  const theme = useChartTheme();
  const nav = useNavigate();
  const locale = useLocale();
  const keys = useMemo(() => Array.from({ length: threads }, (_, i) => `cpu.t${i}`), [threads]);
  const extract = useMemo(() => (d: CpuData) => Object.fromEntries(d.perThread.map((x) => [`cpu.t${x.id}`, x.usage])), []);
  const h = useHistory(keys, range, 'cpu', extract);

  // Row layout: owner groups with an empty row in between
  const layout = useMemo(() => {
    const rows: (number | null)[] = [];
    const groups: { owner: Owner; start: number; n: number }[] = [];
    const seen = new Set<number>();
    owners.forEach((o, i) => {
      if (i > 0) for (let g = 0; g < GAP_ROWS; g++) rows.push(null);
      const ids = o.cpus.filter((c) => c < threads && !seen.has(c));
      ids.forEach((c) => seen.add(c));
      groups.push({ owner: o, start: rows.length, n: ids.length });
      rows.push(...ids);
    });
    const rest = keys.map((_, i) => i).filter((i) => !seen.has(i));
    if (rest.length) {
      rows.push(null, ...rest);
    }
    return { rows, groups };
  }, [owners, threads, keys]);

  const now = Date.now();
  const span = RANGE_MS[range];
  const from = now - span;
  const colMs = span / COLS;

  const cells = useMemo(() => {
    // Value v (0–100); dimmed rows are encoded as −1−v and painted pale via the visualMap
    const out: [number, number, number][] = [];
    layout.rows.forEach((tid, y) => {
      if (tid === null) return;
      const pts = h.data[`cpu.t${tid}`] ?? [];
      const sum = new Array(COLS).fill(0), cnt = new Array(COLS).fill(0);
      for (const [ts, v] of pts) {
        if (v === null) continue;
        const c = Math.floor((ts - from) / colMs);
        if (c < 0 || c >= COLS) continue;
        sum[c] += v;
        cnt[c]++;
      }
      for (let c = 0; c < COLS; c++) {
        if (!cnt[c]) continue;
        const v = sum[c] / cnt[c];
        const r = Math.round(v * 10) / 10;
        out.push([c, y, selected !== null && selected !== tid ? -1 - r : r]);
      }
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h.data, layout, theme, selected, range, Math.floor(now / colMs)]);

  const rowPx = ROW_REM * rootPx();
  const height = layout.rows.length * rowPx + 28;
  const option = useMemo(
    () => ({
      animation: false,
      grid: { left: 26, right: 8, top: 2, bottom: 24 },
      tooltip: {
        trigger: 'item',
        transitionDuration: 0,
        backgroundColor: theme.surface3,
        borderWidth: 0,
        padding: [8, 10],
        extraCssText: `border-radius:7px;box-shadow:0 12px 32px -8px rgb(0 0 0 / .7), 0 0 0 1px ${theme.line2};`,
        formatter: (p: any) => {
          const [c, y, raw] = p.value as [number, number, number];
          const v = raw < 0 ? -1 - raw : raw;
          const tid = layout.rows[y];
          const o = layout.groups.find((g) => y >= g.start && y < g.start + g.n)?.owner;
          const a = from + c * colMs;
          return `<div class="cc-ctip"><div class="cc-ctip-h">${f.timeShort(a)}–${f.timeShort(a + colMs)}</div><div class="cc-ctip-r"><span>${t('Thread {id}', { id: tid })}${o ? ` · ${o.label}` : ''}</span><b>${f.pct(v, true)}</b></div></div>`;
        },
      },
      xAxis: {
        type: 'category',
        data: Array.from({ length: COLS }, (_, i) => from + i * colMs),
        axisLine: { lineStyle: { color: theme.line2 } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: theme.text3, fontFamily: theme.fontMono, fontSize: 11, interval: 11, formatter: (v: string) => (span <= 86400e3 ? f.timeShort(Number(v)) : f.dateShort(Number(v))) },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: layout.rows.map((r) => (r === null ? '' : String(r))),
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: theme.text3, fontFamily: theme.fontMono, fontSize: 9, interval: 0 },
      },
      visualMap: {
        show: false,
        type: 'piecewise',
        dimension: 2,
        pieces: [
          ...BOUNDS.map((lo, i) => ({ gte: lo, lt: BOUNDS[i + 1] ?? 1000, color: theme.heat[i] })),
          ...BOUNDS.map((lo, i) => ({ gt: -1 - (BOUNDS[i + 1] ?? 1000), lte: -1 - lo, color: hexA(theme.heat[i], 0.28) })),
        ],
      },
      series: [{ type: 'heatmap', data: cells, progressive: 0, emphasis: { disabled: true }, itemStyle: { borderWidth: 0 } }],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cells, theme, layout, locale],
  );
  const live = useRef({ layout, onSelect });
  live.current = { layout, onSelect };
  const { ref } = useEChart(option, [option], {
    onInit: (c) => {
      c.on('click', (p: any) => {
        const tid = live.current.layout.rows[p.value?.[1]];
        if (tid !== undefined && tid !== null) live.current.onSelect(tid);
      });
    },
  });

  return (
    <Panel title={t('Thread history')} meta={t('{n} columns of {d}', { n: COLS, d: f.duration(colMs / 1000) })} className={className} live={h.live}>
      {h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : (
        <div className="relative flex gap-2">
          {/* Owner brackets on the left, aligned to the rows */}
          <div className="relative w-28 flex-none max-md:w-20" style={{ height }}>
            {layout.groups.map((g) => (
              <button
                key={g.owner.label}
                type="button"
                className="absolute inset-x-0 flex items-center justify-end gap-1.5 pr-2 text-right text-2xs text-fg-3 hover:text-fg-1"
                style={{ top: 2 + g.start * rowPx, height: g.n * rowPx, borderRight: `1px solid ${ownerLine(g.owner)}` }}
                onClick={() => nav(ownerTarget(g.owner))}
                title={t('Threads {list}', { list: cpuList(g.owner.cpus) })}
              >
                <span className="line-clamp-2 leading-tight">{g.owner.label}</span>
              </button>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            {h.loading && !Object.keys(h.data).length && <Skeleton className="absolute inset-0" />}
            <div ref={ref} style={{ height, width: '100%' }} role="img" aria-label={t('Usage per thread over {range}', { range })} />
          </div>
        </div>
      )}
    </Panel>
  );
}
