// CPU Core Usage `sys.cores` (spec §7.3): utilisation of every logical CPU, grouped by owner.
// Variants: cell heatmap with owner brackets · bars per thread · history heatmap (thread × time).
// The cell grid follows components/domain/ThreadHeatmap (same heat scale, owner brackets and colours); it is its own
// component because the widget adds the cell value choice (utilisation · clock · temperature), optional grouping and
// P/E split, adapts the cell size to the widget and must drop tooltips and hover when the content is not interactive.
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { Grid3x3, Lock } from 'lucide-react';
import { InfoNote } from '@/components/ui';
import { heatLevel, tempLevel, useChartTheme } from '@/lib/chartTheme';
import { useMedia } from '@/lib/hooks';
import { RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { CpuData, CpuThread } from '@/shell/types';
import { useSharedHistory, type Pt } from '../../data/history';
import { historyRange, SOURCE_RANGES } from '../../data/range';
import { useThrottledTopic } from '../../data/throttle';
import { forVariants, intervalSetting, rangeSetting, readBool, readEnum, SECTION, WidgetSkeleton } from '../common';
import type { SettingDef, WidgetRange, WidgetRenderProps, WidgetType } from '../types';
import { cells12, MaybeTip, useBox, useLiveReport } from './shared';

const V = { cells: 'cell-heatmap-with-owner-brackets', bars: 'bars-per-thread', history: 'history-heatmap' } as const;
const SOURCE_MS = 2000;
type CellValue = 'usage' | 'clock' | 'temp';

const SETTINGS: SettingDef[] = [
  {
    key: 'cellValue',
    tab: 'data',
    section: SECTION.source,
    label: 'Value in the cell',
    control: { kind: 'segmented', options: [{ value: 'usage', label: 'Utilisation' }, { value: 'clock', label: 'Clock' }, { value: 'temp', label: 'Temperature' }] },
    default: 'usage',
    when: forVariants([V.cells, V.bars]),
  },
  { key: 'groupByOwner', tab: 'data', section: SECTION.source, label: 'Group by owner', control: { kind: 'toggle' }, default: true },
  { key: 'splitPE', tab: 'data', section: SECTION.source, label: 'Split P/E rows', control: { kind: 'toggle' }, default: true },
  rangeSetting(SOURCE_RANGES.history, [V.history]),
  intervalSetting(SOURCE_MS, [V.cells, V.bars]),
];

// ---------------------------------------------------------------- grouping

// Owner labels come from the server: "Host", "VM <name>" or "VM a / VM b" when threads are shared.
const isHost = (owner: string) => /^Host/i.test(owner);
const isShared = (owner: string) => owner.includes('/');
const exclusive = (owner: string) => !!owner && !isHost(owner) && !isShared(owner);
function ownerColor(owner: string): string {
  if (isHost(owner)) return 'var(--cc-line-3)';
  if (isShared(owner)) return 'var(--cc-series-7)';
  return 'var(--cc-series-3)';
}

interface Group {
  owner: string;
  threads: CpuThread[];
}
interface Row {
  type: 'P' | 'E' | null;
  groups: Group[];
}

export function buildRows(threads: readonly CpuThread[], splitPE: boolean, groupByOwner: boolean): Row[] {
  const types: ('P' | 'E' | null)[] = splitPE ? ['P', 'E'] : [null];
  return types
    .map((type) => {
      const ts = type ? threads.filter((x) => x.type === type) : [...threads];
      const groups: Group[] = [];
      if (!groupByOwner) {
        if (ts.length) groups.push({ owner: '', threads: ts });
      } else {
        for (const x of ts) {
          const g = groups[groups.length - 1];
          const owner = x.owner || t('unknown');
          if (g && g.owner === owner) g.threads.push(x);
          else groups.push({ owner, threads: [x] });
        }
      }
      return { type, groups };
    })
    .filter((r) => r.groups.length > 0);
}

/** Heat level, short cell text and bar fraction of a thread for the chosen cell value. */
function cellOf(x: CpuThread, mode: CellValue): { lvl: number; text: string; frac: number | null } {
  switch (mode) {
    case 'clock': {
      const pct = x.freqMhz !== null && x.maxMhz ? (x.freqMhz / x.maxMhz) * 100 : null;
      return { lvl: heatLevel(pct), text: x.freqMhz === null ? f.DASH : f.dec(x.freqMhz / 1000, 1), frac: pct === null ? null : pct / 100 };
    }
    case 'temp': {
      const tl = tempLevel(x.temp, 'cpu');
      return { lvl: tl < 0 ? -1 : [0, 2, 4, 5, 6][tl], text: x.temp === null ? f.DASH : String(Math.round(x.temp)), frac: x.temp === null ? null : Math.min(1, x.temp / 100) };
    }
    default:
      return { lvl: heatLevel(x.usage), text: x.usage === null ? f.DASH : String(Math.round(x.usage)), frac: x.usage === null ? null : x.usage / 100 };
  }
}

function threadTip(x: CpuThread, mode: CellValue): string {
  const base = t('Thread {id} · {type}-core {core} · {usage} · {freq} · owned by {owner}', { id: x.id, type: x.type, core: x.core, usage: f.pct(x.usage), freq: f.ghz(x.freqMhz), owner: x.owner });
  return mode === 'temp' ? `${base} · ${f.temp(x.temp)}` : base;
}

// ---------------------------------------------------------------- cell grid (heatmap and bars)

interface GridProps {
  rows: Row[];
  mode: CellValue;
  bars: boolean;
  interactive: boolean;
  onOpen?: (id: number) => void;
  /** widest row in threads, for the cell width estimate */
  widest: number;
}

function CellGrid({ rows, mode, bars, interactive, onOpen, widest }: GridProps) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, box] = useBox();
  const cellW = widest ? (box.w - 24) / widest : 0;
  const showNum = cellW >= 18;
  const showId = cellW >= 30 && !bars;
  const grouped = rows.some((r) => r.groups.some((g) => g.owner));
  const showLabels = grouped && box.h >= rows.length * 44;
  return (
    <div ref={ref} className={`flex min-h-0 flex-1 flex-col gap-2 ${bars ? '' : 'justify-center'}`} onMouseLeave={() => setHover(null)}>
      {rows.map((r, ri) => (
        <div key={r.type ?? ri} className={`flex min-h-0 flex-1 items-stretch gap-2 ${bars ? '' : showLabels ? 'max-h-[4.25rem]' : 'max-h-[3.25rem]'}`}>
          {rows.length > 1 || r.type ? <span className="num flex w-3 flex-none items-end pb-1 text-xs text-fg-3">{r.type}</span> : null}
          <div className="flex min-w-0 flex-1 gap-2">
            {r.groups.map((g, gi) => (
              <div key={gi} className="flex min-w-0 flex-col gap-1" style={{ flex: g.threads.length }}>
                {g.owner && showLabels && (
                  <div className="flex flex-none items-center gap-1 truncate text-2xs text-fg-3">
                    {exclusive(g.owner) && <Lock className="size-3 flex-none" aria-hidden />}
                    <span className="truncate">{exclusive(g.owner) ? `${g.owner} · ${t('exclusive')}` : g.owner}</span>
                  </div>
                )}
                {g.owner && <div className="h-px w-full flex-none" style={{ background: ownerColor(g.owner) }} />}
                <div className="flex min-h-0 flex-1 items-stretch gap-[3px]">
                  {g.threads.map((x) => {
                    const c = cellOf(x, mode);
                    const dim = interactive && hover !== null && hover !== x.id;
                    const dark = c.lvl >= 5;
                    const cell = bars ? (
                      <div className="relative h-full min-w-0 flex-1 overflow-hidden rounded-[2px] bg-bg-2" style={{ opacity: dim ? 0.35 : 1 }}>
                        <span
                          className="absolute inset-x-0 bottom-0 transition-[height]"
                          style={{ height: `${(c.frac ?? 0) * 100}%`, background: c.lvl < 0 ? 'transparent' : `var(--cc-heat-${Math.max(2, c.lvl)})`, transitionDuration: 'var(--cc-dur-value)' }}
                        />
                        {showNum && <span className="num absolute inset-x-0 top-0.5 text-center text-[0.625rem] text-fg-2">{c.text}</span>}
                      </div>
                    ) : (
                      <div
                        className="relative flex h-full min-h-[0.75rem] min-w-0 flex-1 items-center justify-center rounded-[3px] transition-[background-color,opacity]"
                        style={{ background: c.lvl < 0 ? 'var(--cc-bg-2)' : `var(--cc-heat-${c.lvl})`, opacity: dim ? 0.35 : 1, transitionDuration: 'var(--cc-dur-value)' }}
                      >
                        {showId && (
                          <span className="num absolute left-1 top-0.5 text-[0.5rem] leading-none" style={{ color: dark ? 'var(--cc-text-on-accent)' : 'var(--cc-text-3)' }}>
                            {x.id}
                          </span>
                        )}
                        {showNum && (
                          <span className="num text-[0.6875rem]" style={{ color: dark ? 'var(--cc-text-on-accent)' : 'var(--cc-text-2)' }}>
                            {c.text}
                          </span>
                        )}
                      </div>
                    );
                    return (
                      <MaybeTip key={x.id} on={interactive} content={threadTip(x, mode)}>
                        <div
                          className={`flex h-full min-w-0 flex-1 ${interactive && onOpen ? 'cursor-pointer' : ''}`}
                          onMouseEnter={interactive ? () => setHover(x.id) : undefined}
                          onClick={interactive && onOpen ? () => onOpen(x.id) : undefined}
                        >
                          {cell}
                        </div>
                      </MaybeTip>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ScaleLegend({ mode, cpu }: { mode: CellValue; cpu: CpuData }) {
  const ends = mode === 'temp' ? ['30 °C', '95 °C'] : mode === 'clock' ? ['0 %', t('max. clock')] : ['0 %', '100 %'];
  return (
    <div className="flex flex-none flex-wrap items-center gap-x-4 gap-y-1 pl-5 text-2xs text-fg-3">
      <span className="inline-flex items-center gap-1.5">
        {ends[0]}
        <span className="flex">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <span key={i} className="h-2 w-3" style={{ background: `var(--cc-heat-${i})` }} />
          ))}
        </span>
        {ends[1]}
      </span>
      <span className="num ml-auto">
        {t('Clock')} {f.ghz(cpu.freq.avg)}
        {cpu.governor ? ` · Governor ${cpu.governor}` : ''}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- history heatmap (thread × time)

const HEAT_VARS = [0, 1, 2, 3, 4, 5, 6].map((i) => `--cc-heat-${i}`);

function HistoryHeatmap({ order, series, range, interactive }: { order: CpuThread[]; series: Record<string, { avg: Pt[] }>; range: WidgetRange; interactive: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ref, box] = useBox();
  const theme = useChartTheme();
  const [hover, setHover] = useState<{ id: number; ts: number; v: number | null } | null>(null);
  const span = RANGE_MS[historyRange(range)];
  const labelW = box.h / Math.max(1, order.length) >= 9 ? 22 : 0;

  // Buckets per thread: average of the points that fall into each column.
  const plotW = Math.max(0, box.w - labelW);
  const cols = Math.max(12, Math.floor(plotW / 3));
  const grid = useMemo(() => {
    const now = Date.now();
    const min = now - span;
    return {
      min,
      rows: order.map((x) => {
        const sum = new Float64Array(cols);
        const cnt = new Uint32Array(cols);
        for (const [ts, v] of series[`cpu.t${x.id}`]?.avg ?? []) {
          if (v === null || ts < min) continue;
          const i = Math.min(cols - 1, Math.floor(((ts - min) / span) * cols));
          sum[i] += v;
          cnt[i]++;
        }
        return Array.from(sum, (s, i) => (cnt[i] ? s / cnt[i] : null));
      }),
    };
  }, [order, series, span, cols]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !plotW || !box.h) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(plotW * dpr);
    c.height = Math.round(box.h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const cs = getComputedStyle(c);
    const heat = HEAT_VARS.map((v) => cs.getPropertyValue(v).trim() || theme.accent);
    const empty = cs.getPropertyValue('--cc-bg-2').trim() || theme.bg2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, plotW, box.h);
    const rh = box.h / Math.max(1, grid.rows.length);
    const cw = plotW / cols;
    grid.rows.forEach((row, r) => {
      const y = r * rh;
      const hh = Math.max(1, rh - (rh >= 6 ? 1 : 0));
      row.forEach((v, i) => {
        const lvl = heatLevel(v);
        ctx.fillStyle = lvl < 0 ? empty : heat[lvl];
        ctx.fillRect(i * cw, y, Math.ceil(cw), hh);
      });
    });
  }, [grid, plotW, box.h, cols, theme]);

  const onMove = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    const r = e.currentTarget.getBoundingClientRect();
    const row = Math.floor(((e.clientY - r.top) / r.height) * order.length);
    const col = Math.floor(((e.clientX - r.left) / r.width) * cols);
    const x = order[row];
    if (!x || col < 0 || col >= cols) return setHover(null);
    setHover({ id: x.id, ts: grid.min + ((col + 0.5) / cols) * span, v: grid.rows[row][col] });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-1">
      <div ref={ref} className="relative flex min-h-0 flex-1 overflow-hidden">
        {labelW > 0 && (
          <div className="flex flex-none flex-col" style={{ width: labelW }}>
            {order.map((x) => (
              <span key={x.id} className="num flex min-h-0 flex-1 items-center text-[0.5625rem] leading-none text-fg-3">
                {x.id}
              </span>
            ))}
          </div>
        )}
        <canvas ref={canvas} role="img" aria-label={t('CPU utilisation per thread over time')} className="min-w-0 flex-1" style={{ height: box.h || undefined }} onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </div>
      <div className="num flex flex-none items-center justify-between gap-2 text-2xs text-fg-3">
        <span>{span <= 86400e3 ? f.timeShort(grid.min) : f.dateShort(grid.min)}</span>
        {hover ? (
          <span className="truncate text-fg-2">
            {t('Thread {id}', { id: hover.id })} · {span <= 86400e3 ? f.timeShort(hover.ts) : f.dateTime(hover.ts)} · {f.pct(hover.v)}
          </span>
        ) : null}
        <span>{t('now')}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- widget

function CoreUsage(p: WidgetRenderProps) {
  const { settings: s, variant, interactive, navigable } = p;
  const { data: cpu, ts } = useThrottledTopic<CpuData>('cpu', variant === V.history ? 'live' : s.interval);
  const navigate = useNavigate();
  const smallScreen = useMedia('(max-width: 639px)');
  const isHistory = variant === V.history;
  const historyOmitted = isHistory && (smallScreen || p.device === 'mobile');
  const mode = readEnum<CellValue>(s.cellValue, ['usage', 'clock', 'temp'], 'usage');
  const group = readBool(s.groupByOwner, true);
  const split = readBool(s.splitPE, true);
  const cells = cells12(p.size);

  const threadSig = cpu ? cpu.perThread.map((x) => `${x.id}:${x.type}:${x.owner}`).join(',') : '';
  // Structure only changes with the topology; values are read from the current payload below.
  const rows = useMemo(() => (cpu ? buildRows(cpu.perThread, split, group) : []), [threadSig, split, group]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveRows = useMemo(() => {
    if (!cpu) return rows;
    const byId = new Map(cpu.perThread.map((x) => [x.id, x]));
    return rows.map((r) => ({ ...r, groups: r.groups.map((g) => ({ ...g, threads: g.threads.map((x) => byId.get(x.id) ?? x) })) }));
  }, [rows, cpu]);
  const order = useMemo(() => rows.flatMap((r) => r.groups.flatMap((g) => g.threads)), [rows]);
  const keys = useMemo(() => order.map((x) => `cpu.t${x.id}`), [order]);
  const h = useSharedHistory<CpuData>(keys, p.range, {
    topic: 'cpu',
    extract: (d) => Object.fromEntries(d.perThread.map((x) => [`cpu.t${x.id}`, x.usage])),
    enabled: isHistory && !historyOmitted && keys.length > 0,
  });

  useLiveReport(p.setLive, isHistory ? h.live : true, isHistory && !h.live ? h.fetchedAt : ts, SOURCE_MS, isHistory ? undefined : s.interval);

  if (!cpu) return <WidgetSkeleton shape={isHistory ? 'chart' : 'block'} />;

  if (isHistory) {
    if (historyOmitted) return <InfoNote>{t('Available on larger screens.')}</InfoNote>;
    if (h.loading && !Object.values(h.series).some((x) => x.avg.length)) return <WidgetSkeleton shape="chart" />;
    return <HistoryHeatmap order={order} series={h.series} range={p.range} interactive={interactive} />;
  }

  const widest = Math.max(1, ...liveRows.map((r) => r.groups.reduce((a, g) => a + g.threads.length, 0)));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <CellGrid rows={liveRows} mode={mode} bars={variant === V.bars} interactive={interactive} widest={widest} onOpen={navigable ? (id) => navigate(`/hardware?thread=${id}`) : undefined} />
      {cells.h >= 4 && cells.w >= 4 && <ScaleLegend mode={mode} cpu={cpu} />}
    </div>
  );
}

export const coreUsage: WidgetType = {
  type: 'sys.cores',
  category: 'system',
  name: 'CPU Core Usage',
  description: 'Utilisation of every logical CPU, grouped by owner.',
  icon: Grid3x3,
  size: { w: 5, h: 4, minW: 4, minH: 3 },
  mobileH: 4,
  variants: [
    { value: V.cells, label: 'Cell heatmap with owner brackets' },
    { value: V.bars, label: 'Bars per thread' },
    { value: V.history, label: 'History heatmap' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['cpu'],
  sourceLabel: 'CPU utilisation per thread',
  intervalMs: SOURCE_MS,
  defaultLink: '/hardware',
  keywords: ['cpu', 'cores', 'threads', 'heatmap', 'pinning', 'vm'],
  Component: CoreUsage,
};
