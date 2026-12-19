// RAM Usage `sys.ram` (spec §7.3): memory in use against the total.
// Variants: progress bar · gauge · budget bar (committed per consumer) · history (stacked area).
// Topics `mem`, `membudget`; history `mem.used`, `mem.cache`, `mem.available`, `mem.arc`.
// Limited by design: swap and buffers have no history; the History variant shows them as hatched legend entries.
import { useMemo, type ReactNode } from 'react';
import { MemoryStick, TriangleAlert } from 'lucide-react';
import { Bar, Pill, Ring, SplitBar } from '@/components/ui';
import { RamBudget } from '@/components/domain';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { MemBudget, MemData } from '@/shell/types';
import { useSharedHistory, type Pt } from '../../data/history';
import { SOURCE_RANGES } from '../../data/range';
import { useThrottledTopic } from '../../data/throttle';
import {
  BigValue,
  chartSettings,
  colorSettings,
  DashChart,
  decimalsSetting,
  forVariants,
  formatterFor,
  intervalSetting,
  rangeSetting,
  readBool,
  readChartStyle,
  readEnum,
  StatLayout,
  SubLine,
  thresholdLines,
  thresholdSetting,
  thresholdTone,
  unitSetting,
  useThresholds,
  WidgetSkeleton,
  type DashSeries,
} from '../common';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { cells12, formatOpts, MaybeTip, remPx, ringRem, TonePill, toneOf, useBox, useHeaderNode, useLiveReport } from './shared';

const V = { bar: 'progress-bar', gauge: 'gauge', budget: 'budget-bar', history: 'history' } as const;
const SOURCE_MS = 2000;
/** Default thresholds when neither the setting nor the memory alert rule defines them (§7.3: 85 % / 92 %). */
const FALLBACK = { warn: 85, crit: 92 };
type Emphasis = 'used' | 'available';

const SETTINGS: SettingDef[] = [
  {
    key: 'emphasis',
    tab: 'data',
    section: 'Display',
    label: 'Emphasis',
    control: { kind: 'segmented', options: [{ value: 'used', label: 'Used' }, { value: 'available', label: 'Available' }] },
    default: 'used',
    when: forVariants([V.bar, V.gauge, V.history]),
  },
  { key: 'showCache', tab: 'data', section: 'Display', label: 'Show cache', control: { kind: 'toggle' }, default: true, when: forVariants([V.bar, V.gauge, V.history]) },
  { key: 'showBuffers', tab: 'data', section: 'Display', label: 'Show buffers', help: 'Buffers have no history; live variants only.', control: { kind: 'toggle' }, default: false, when: forVariants([V.bar, V.gauge]) },
  { key: 'showArc', tab: 'data', section: 'Display', label: 'Show ZFS ARC', control: { kind: 'toggle' }, default: true, when: forVariants([V.bar, V.gauge, V.history]) },
  { key: 'showSwap', tab: 'data', section: 'Display', label: 'Show swap', help: 'Swap has no history; live variants only.', control: { kind: 'toggle' }, default: true, when: forVariants([V.bar, V.gauge]) },
  rangeSetting(SOURCE_RANGES.history, [V.history]),
  intervalSetting(SOURCE_MS),
  unitSetting('ram'),
  decimalsSetting(),
  thresholdSetting({ unit: '%', min: 0, max: 100, default: null, help: 'Empty: the values of the memory alert rule (85 % / 92 % unless changed).' }),
  ...colorSettings(
    [
      { key: 'used', label: 'Used' },
      { key: 'arc', label: 'ZFS ARC', default: 'series:8' },
      { key: 'cache', label: 'Cache/buffers', default: 'series:6' },
      { key: 'available', label: 'Available', default: 'series:10' },
    ],
    [V.history],
  ),
  ...chartSettings({ variants: [V.history] }),
];

const HIST_KEYS = ['mem.used', 'mem.arc', 'mem.cache', 'mem.available'];
const extractMem = (d: MemData) => ({ 'mem.used': d.used, 'mem.arc': d.arc?.size ?? null, 'mem.cache': d.cache + d.buffers, 'mem.available': d.available });

/** Value of `m` at (about) the timestamp of `ts` (the series are recorded together, ±1 s). */
function aligned(pts: Pt[]): (ts: number) => number | null {
  const m = new Map(pts.map((p) => [Math.round(p[0] / 1000), p[1]]));
  return (ts) => {
    const s = Math.round(ts / 1000);
    return m.get(s) ?? m.get(s - 1) ?? m.get(s + 1) ?? null;
  };
}

function RamUsage(p: WidgetRenderProps) {
  const { settings: s, variant, interactive } = p;
  const locale = useLocale();
  const isHistory = variant === V.history;
  const isBudget = variant === V.budget;
  const { data: mem, ts } = useThrottledTopic<MemData>('mem', s.interval);
  const { data: budget, ts: bts } = useThrottledTopic<MemBudget>(isBudget ? 'membudget' : '__none', s.interval);
  const th = useThresholds(s, 'thresholds', 'mem.usedPct', FALLBACK);
  const opts = useMemo(() => formatOpts(s), [s]);
  const ram = useMemo(() => formatterFor('ram', s), [s]);
  const emphasis = readEnum<Emphasis>(s.emphasis, ['used', 'available'], 'used');
  const showArc = readBool(s.showArc, true);
  const showCache = readBool(s.showCache, true);
  const cells = cells12(p.size);

  const h = useSharedHistory<MemData>(HIST_KEYS, p.range, { topic: 'mem', extract: extractMem, enabled: isHistory });
  useLiveReport(p.setLive, isHistory ? h.live : true, isHistory && !h.live ? h.fetchedAt : isBudget ? bts : ts, SOURCE_MS, s.interval);

  const usedPct = isBudget && budget ? (budget.usedPct ?? ((budget.total - budget.available) / budget.total) * 100) : (mem?.usedPct ?? null);
  const tone = toneOf(usedPct, th);
  useHeaderNode(p.setHeaderExtra, !isHistory && tone ? <TonePill tone={tone}>{f.pct(usedPct)}</TonePill> : null, `${isHistory}|${tone}|${f.pct(usedPct)}|${locale}`);

  const total = mem?.total ?? budget?.total ?? null;
  const series: DashSeries[] = useMemo(() => {
    const used = h.series['mem.used']?.avg ?? [];
    const arcPts = h.series['mem.arc']?.avg ?? [];
    const arcAt = aligned(arcPts);
    const out: DashSeries[] = [
      {
        key: 'used',
        name: showArc ? t('Used (VMs, containers, Unraid)') : t('Used'),
        data: showArc ? used.map(([x, v]) => [x, v === null ? null : Math.max(0, v - (arcAt(x) ?? 0))] as Pt) : used,
        stack: 'm',
        main: emphasis === 'used',
      },
    ];
    if (showArc && arcPts.length) out.push({ key: 'arc', name: t('ZFS ARC'), data: arcPts, color: 'series:8', stack: 'm' });
    if (showCache) out.push({ key: 'cache', name: t('Cache/buffers'), data: h.series['mem.cache']?.avg ?? [], color: 'series:6', stack: 'm' });
    if (emphasis === 'available') out.push({ key: 'available', name: t('Available'), data: h.series['mem.available']?.avg ?? [], color: 'series:10', dashed: true, main: true, area: false });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h.series, showArc, showCache, emphasis, locale]);

  if (isHistory) {
    if (h.loading && !series.some((x) => x.data.length)) return <WidgetSkeleton shape="chart" />;
    const style = readChartStyle(s);
    const fixedTotal = style.yScale !== 'fixed' && total ? { yScale: 'fixed' as const, yMin: 0, yMax: total } : undefined;
    const showNa = style.legend !== 'off' && cells.h >= 3;
    return (
      <div className="flex h-full min-h-0 flex-col gap-1">
        <DashChart
          series={series}
          range={p.range}
          settings={s}
          style={fixedTotal}
          live={h.live}
          intervalMs={SOURCE_MS}
          stepMs={h.step}
          format={(v) => ram.text(v)}
          thresholds={total ? thresholdLines(th).map((x) => ({ ...x, value: (x.value / 100) * total })) : undefined}
          interactive={interactive}
          setHeaderExtra={p.setHeaderExtra}
          ariaLabel={t('RAM history, used {v}', { v: f.ram(mem ? mem.total - mem.available : null) })}
        />
        {showNa && (
          <div className="flex flex-none flex-wrap items-center gap-1.5">
            {[t('Swap'), t('Buffers')].map((name) => (
              <MaybeTip key={name} on={interactive} content={t('No history is recorded for swap / buffers')}>
                <span className="hatch inline-flex h-5 items-center rounded-[4px] px-1.5 text-2xs text-fg-3">{name}</span>
              </MaybeTip>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (isBudget) {
    if (!budget) return <WidgetSkeleton shape="block" />;
    const content =
      cells.h >= 4 ? (
        <RamBudget budget={budget} mem={mem} compact={cells.h < 6} />
      ) : (
        <BudgetStrip budget={budget} opts={opts} tone={thresholdTone(usedPct, th)} />
      );
    // The domain component has its own tooltips and hover; without interaction the pointer is ignored (§6.1).
    return <div className={`h-full min-h-0 overflow-hidden ${interactive ? '' : 'pointer-events-none'}`}>{content}</div>;
  }

  if (!mem) return <WidgetSkeleton shape="value" />;
  const main = emphasis === 'used' ? mem.used : mem.available;
  const sub = (
    <SubLine
      className="num"
      parts={[
        emphasis === 'used' ? t('{size} available', { size: ram.text(mem.available) }) : t('{size} used', { size: ram.text(mem.used) }),
        showCache ? t('Cache {v}', { v: ram.text(mem.cache) }) : null,
        readBool(s.showBuffers, false) ? t('Buffers {v}', { v: ram.text(mem.buffers) }) : null,
        showArc && mem.arc?.size ? `ARC ${ram.text(mem.arc.size)}` : null,
        readBool(s.showSwap, true) ? mem.swapTotal > 0 ? t('Swap {used} / {total}', { used: ram.text(mem.swapUsed), total: ram.text(mem.swapTotal) }) : <NoSwap /> : null,
      ]}
    />
  );

  if (variant === V.gauge) {
    return <RamGauge usedPct={mem.usedPct} th={th} center={<BigValue value={mem.usedPct} quantity="percent" format={{ decimals: opts.decimals }} secondary tone={thresholdTone(mem.usedPct, th)} />} sub={sub} />;
  }

  return (
    <StatLayout
      value={
        <span className="flex min-w-0 items-baseline gap-2">
          <BigValue value={main} quantity="ram" format={opts} tone={emphasis === 'used' ? thresholdTone(mem.usedPct, th) : undefined} minCh={5} />
          <span className="truncate text-sm text-fg-3">{emphasis === 'used' ? t('of {total}', { total: ram.text(mem.total) }) : t('available of {total}', { total: ram.text(mem.total) })}</span>
        </span>
      }
      sub={
        <>
          <Bar value={mem.usedPct} warn={th.warn} crit={th.crit} className="mb-1.5 mt-0.5" />
          {sub}
        </>
      }
    />
  );
}

function NoSwap() {
  return (
    <Pill tone="warn" icon={<TriangleAlert aria-hidden />}>
      {t('No swap')}
    </Pill>
  );
}

function RamGauge({ usedPct, th, center, sub }: { usedPct: number | null; th: { warn?: number; crit?: number }; center: ReactNode; sub: ReactNode }) {
  const [ref, box] = useBox();
  return (
    <div className="flex h-full min-h-0 flex-col items-center gap-1">
      <div ref={ref} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <Ring value={usedPct} warn={th.warn} crit={th.crit} size={ringRem(box, remPx())} center={center} />
      </div>
      <div className="w-full flex-none text-center">{sub}</div>
    </div>
  );
}

const kindColor = (kind: string) => (kind === 'vm' ? 'var(--cc-series-3)' : kind === 'arc' ? 'var(--cc-series-8)' : kind === 'container' ? 'var(--cc-series-4)' : 'var(--cc-series-10)');

/** Budget bar for small sizes: used value and the committed maximum per consumer as one split bar. */
function BudgetStrip({ budget, opts, tone }: { budget: MemBudget; opts: ReturnType<typeof formatOpts>; tone?: 'warn' | 'crit' }) {
  const items = budget.items.filter((i) => i.max);
  const rest = Math.max(0, budget.total - items.reduce((a, i) => a + (i.max ?? 0), 0));
  return (
    <div className="flex h-full min-h-0 flex-col justify-end gap-1.5">
      <span className="flex min-w-0 items-baseline gap-2">
        <BigValue value={budget.used} quantity="ram" format={opts} tone={tone} minCh={5} />
        <span className="truncate text-xs text-fg-3">{t('committed {pct}', { pct: f.pct(budget.committedPct) })}</span>
      </span>
      <SplitBar
        height="0.75rem"
        total={budget.total}
        parts={[
          ...items.map((i) => ({ value: i.max ?? 0, color: kindColor(i.kind), label: `${i.label} · ${t('maximum {v}', { v: f.ram(i.max) })}` })),
          { value: rest, color: 'var(--cc-bg-2)', label: t('Available for other containers and the host'), hatch: true },
        ]}
      />
    </div>
  );
}

export const ramUsage: WidgetType = {
  type: 'sys.ram',
  category: 'system',
  name: 'RAM Usage',
  description: 'Memory in use against the total.',
  icon: MemoryStick,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: V.bar, label: 'Progress bar' },
    { value: V.gauge, label: 'Gauge' },
    { value: V.budget, label: 'Budget bar' },
    { value: V.history, label: 'History' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['mem'],
  sourceLabel: 'memory',
  intervalMs: SOURCE_MS,
  defaultLink: '/hardware?tab=ram',
  headerDefault: 'compact',
  keywords: ['ram', 'memory', 'swap', 'arc', 'budget'],
  Component: RamUsage,
};
