// Network Throughput (net.throughput), spec §7.6: both directions of one interface together.
// Variants: two values ↓ ↑ · combined total · mirrored mini chart (last hour, live). Sub-line: utilisation,
// connections (topic conns.summary) and error counters, each switchable.
import { useMemo, type ReactNode } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp } from 'lucide-react';
import { Pill } from '@/components/ui';
import { t, tn } from '@/i18n';
import * as f from '@/lib/format';
import type { ConnSummary, NetData } from '@/shell/types';
import { historyKey, useSharedHistory, useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, chartSettings, colorSettings, DashChart, decimalsSetting, formatterFor, intervalSetting, NotFoundBlock, readDecimals, SubLine, unitSetting, useValueSize, WidgetSkeleton, type ValueSize } from '../common';
import { Body, IFACE_SETTING, linkLabel, resolveIface, useElementSize, useReportLive, useSeriesColors } from './kit';

const CHART = ['mirrored-mini-chart'];

const SETTINGS: SettingDef[] = [
  IFACE_SETTING,
  {
    key: 'mode',
    tab: 'data',
    section: 'Content',
    label: 'Directions',
    help: 'Separate shows download and upload, combined shows their sum.',
    control: {
      kind: 'segmented',
      options: [
        { value: 'separate', label: 'Separate' },
        { value: 'combined', label: 'Combined' },
      ],
    },
    default: 'separate',
    when: (_s, v) => v === 'mirrored-mini-chart',
  },
  { key: 'showUtil', tab: 'data', section: 'Sub-line', label: 'Show utilisation', control: { kind: 'toggle' }, default: true },
  { key: 'showConns', tab: 'data', section: 'Sub-line', label: 'Show connections', control: { kind: 'toggle' }, default: true },
  { key: 'showErrors', tab: 'data', section: 'Sub-line', label: 'Show errors', control: { kind: 'toggle' }, default: false },
  unitSetting('rate'),
  decimalsSetting(),
  intervalSetting(2000),
  ...chartSettings({ variants: CHART, legend: false, yScale: false }),
  ...colorSettings(
    [
      { key: 'rx', label: 'Download', default: 'role:primary' },
      { key: 'tx', label: 'Upload', default: 'role:secondary' },
    ],
  ),
];

function Throughput({ settings, variant, interactive, setLive }: WidgetRenderProps) {
  const { data: net, ts } = useThrottledTopic<NetData>('net', settings.interval);
  const { data: cs } = useThrottledTopic<ConnSummary>(settings.showConns !== false ? 'conns.summary' : '__none', settings.interval);
  const r = resolveIface(net, settings.iface);
  const isChart = variant === 'mirrored-mini-chart';
  const rxKey = r.name ? historyKey('net.', r.name, '.rx') : null;
  const txKey = r.name ? historyKey('net.', r.name, '.tx') : null;
  const keys = useMemo(() => [rxKey, txKey].filter((k): k is string => !!k), [rxKey, txKey]);
  const extract = useMemo(() => (d: NetData) => {
    const i = d.ifaces.find((x) => x.name === r.name);
    return { [rxKey ?? '']: i?.rx, [txKey ?? '']: i?.tx };
  }, [rxKey, txKey, r.name]);
  const h = useSharedHistory<NetData>(keys, '1h', { topic: 'net', extract, enabled: isChart });
  const [rxCol, txCol] = useSeriesColors(settings, [
    { key: 'rx', def: 'role:primary' },
    { key: 'tx', def: 'role:secondary' },
  ]);
  const fmt = formatterFor('rate', settings);
  const fo = { unit: settings.unit as string, decimals: readDecimals(settings.decimals) };
  useReportLive(setLive, true, ts, 2000);
  const [measure, box] = useElementSize();
  const valueSize = useValueSize();

  const combinedSeries = useMemo(() => {
    if (!isChart || settings.mode !== 'combined' || !rxKey || !txKey) return null;
    const rx = h.series[rxKey]?.avg ?? [];
    const txMap = new Map((h.series[txKey]?.avg ?? []).map((p) => [p[0], p[1]]));
    return rx.map(([x, v]) => {
      const w = txMap.get(x);
      return [x, v === null && (w === null || w === undefined) ? null : (v ?? 0) + (w ?? 0)] as [number, number | null];
    });
  }, [isChart, settings.mode, h.series, rxKey, txKey]);

  if (!net) return <WidgetSkeleton shape={isChart ? 'chart' : 'value'} />;
  if (r.missing || !r.name) return <NotFoundBlock name={r.name ?? t('Main interface')} />;
  const i = r.iface;
  const errs = i ? i.rxErrs + i.txErrs : null;
  const utilPart = settings.showUtil !== false ? (i?.speedMbit ? t('Utilisation {pct}', { pct: f.pct(i.util) }) : t('no link speed')) : null;
  const connPart = settings.showConns !== false ? tn(cs?.total ?? 0, '{n} connection', '{n} connections', { n: f.count(cs?.total) }) : null;
  const errPart = settings.showErrors === true ? tn(errs ?? 0, '{n} error', '{n} errors', { n: f.count(errs) }) : null;
  const sub = <SubLine parts={[utilPart, connPart, errPart]} />;
  const link = linkLabel(i?.speedMbit);
  const pill = link ? (
    <Pill tone="off" icon={false}>
      {link}
    </Pill>
  ) : undefined;

  if (isChart) {
    const series = combinedSeries
      ? [{ key: 'rx', name: t('Total'), data: combinedSeries, color: rxCol, main: true }]
      : [
          { key: 'rx', name: t('Download'), data: rxKey ? (h.series[rxKey]?.avg ?? []) : [], color: rxCol, main: true },
          { key: 'tx', name: t('Upload'), data: txKey ? (h.series[txKey]?.avg ?? []) : [], color: txCol, negative: true, area: settings.fill !== false },
        ];
    // the sub-line only where the chart keeps its minimum height (header 20 px, chart 64 px, sub-line 16 px, gaps)
    const chartSub = box.h <= 0 || box.h >= CHART_SUB_MIN_REM;
    return (
      <div ref={measure} className="h-full min-h-0 w-full min-w-0">
        <Body>
          <div className="flex min-w-0 flex-none items-baseline gap-3 overflow-hidden text-sm">
            <span className="num inline-flex flex-none items-center gap-1 text-fg-1">
              <ArrowDown className="size-3.5 flex-none" style={{ color: rxCol }} aria-label={t('Download')} />
              {fmt.text(i?.rx)}
            </span>
            <span className="num inline-flex flex-none items-center gap-1 text-fg-1">
              <ArrowUp className="size-3.5 flex-none" style={{ color: txCol }} aria-label={t('Upload')} />
              {fmt.text(i?.tx)}
            </span>
            <span className="ml-auto min-w-0 truncate text-xs text-fg-3">{r.name}</span>
          </div>
          <div className="mt-1 min-h-0 flex-1">
            {h.loading && !keys.some((k) => h.series[k]?.avg.length) ? (
              <WidgetSkeleton shape="chart" />
            ) : (
              <DashChart
                series={series}
                range="1h"
                settings={settings}
                style={{ grid: false }}
                mirrored={!combinedSeries}
                live={h.live}
                intervalMs={2000}
                stepMs={h.step}
                format={fmt.text}
                axisFormat={(v) => fmt.text(v)}
                interactive={interactive}
                ariaLabel={t('Throughput {iface}, last hour: download {rx}, upload {tx}', { iface: r.name, rx: fmt.text(i?.rx), tx: fmt.text(i?.tx) })}
              />
            )}
          </div>
          {chartSub && <div className="mt-1 flex-none">{sub}</div>}
        </Body>
      </div>
    );
  }

  // Key-figure variants: the label row (interface name, link pill) is dropped when the body is too low for it,
  // the name then leads the sub-line (QA Q6: at 3×2 and on Mobile the name overlapped the ↓ value). The two values
  // only wrap onto two lines when the body is tall enough for that. StatBox keeps the values from overlapping the
  // label row even where this estimate is off.
  const name = r.name;
  const fit = fitStat(box, variant === 'combined-total' ? 'combined' : 'two', valueSize, !!pill);
  const nameParts = fit.label ? [] : [name, fit.compactPill ? link : null];
  const statSub = (lines: ReactNode[][]) =>
    fit.subLines > 0 ? (
      <div className="flex min-w-0 flex-col gap-0.5">
        {lines.slice(0, fit.subLines).map((parts, k) => (
          <SubLine key={k} parts={k === 0 ? [...nameParts, ...parts] : parts} />
        ))}
      </div>
    ) : null;

  if (variant === 'combined-total') {
    const total = i && (i.rx !== null || i.tx !== null) ? (i.rx ?? 0) + (i.tx ?? 0) : null;
    const dirs = [`↓ ${fmt.text(i?.rx)}`, `↑ ${fmt.text(i?.tx)}`];
    return (
      <div ref={measure} className="h-full min-h-0 w-full min-w-0">
        <StatBox
          label={fit.label ? name : undefined}
          pill={fit.label ? pill : undefined}
          value={<BigValue value={total} quantity="rate" format={fo} minCh={6} />}
          sub={statSub(fit.subLines >= 2 ? [dirs, [utilPart, connPart, errPart]] : [[...dirs, utilPart, connPart, errPart]])}
        />
      </div>
    );
  }

  return (
    <div ref={measure} className="h-full min-h-0 w-full min-w-0">
      <StatBox
        label={fit.label ? name : undefined}
        pill={fit.label ? pill : undefined}
        value={
          <span className={`flex min-w-0 items-end gap-x-5 gap-y-1 @max-[16rem]:gap-x-3 ${fit.wrap ? 'flex-wrap' : 'flex-nowrap overflow-hidden'}`}>
            <span className="flex flex-none items-center gap-1">
              <ArrowDown className="size-4 flex-none" style={{ color: rxCol }} aria-label={t('Download')} />
              <BigValue value={i?.rx} quantity="rate" format={fo} secondary minCh={5} />
            </span>
            <span className="flex flex-none items-center gap-1">
              <ArrowUp className="size-4 flex-none" style={{ color: txCol }} aria-label={t('Upload')} />
              <BigValue value={i?.tx} quantity="rate" format={fo} secondary minCh={5} />
            </span>
          </span>
        }
        sub={statSub([[utilPart, connPart, errPart]])}
      />
    </div>
  );
}

/**
 * Rendered heights (rem) of the key figures per value size: primary and secondary (one step smaller), DS §3.2.
 * Measured in the browser: figure and unit sit on one baseline in different sizes, so the box is taller than the
 * line height of the figure's text size (xl 31 px instead of 28, 2xl 41 px instead of 36).
 */
const LINE_REM: Record<ValueSize, { primary: number; secondary: number }> = {
  S: { primary: 1.9375, secondary: 1.9375 },
  M: { primary: 2.5625, secondary: 1.9375 },
  L: { primary: 3.375, secondary: 2.5625 },
  XL: { primary: 4.5, secondary: 3.375 },
};
/** Mini chart variant: header row 1.25 + chart minimum 4 + sub-line 1 + two 0.25 gaps. */
const CHART_SUB_MIN_REM = 6.75;
/** One sub-line (and the label row without a pill): 16 px; gap above the sub-lines. */
const ROW_REM = 1;
/** Label row with the link-speed pill: the pill is 20 px high. */
const PILL_ROW_REM = 1.25;
const SUB_GAP_REM = 0.25;

/**
 * Key-figure layout of this widget: label row, values at the bottom, sub-line. Unlike the shared StatLayout (a grid
 * whose value row can shrink to zero, so the values spill upward over the label), the values never shrink here:
 * when the body is too low after all, only the label row gives way (it shrinks and clips) and nothing overlaps.
 */
function StatBox({ label, pill, value, sub }: { label?: ReactNode; pill?: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="@container flex h-full min-h-0 w-full min-w-0 flex-col">
      {(label || pill) && (
        <div className="flex min-h-0 min-w-0 shrink items-center gap-2 overflow-hidden">
          {label && <span className="label-micro min-w-0 truncate">{label}</span>}
          {pill && <span className="ml-auto flex-none">{pill}</span>}
        </div>
      )}
      <div className="flex min-w-0 flex-[1_0_auto] items-end">{value}</div>
      {sub && <div className="mt-1 min-w-0 flex-none">{sub}</div>}
    </div>
  );
}

export interface StatFit {
  /** show the label row (interface name and link pill) */
  label: boolean;
  /** with the label row dropped: the link speed joins the name in the sub-line */
  compactPill: boolean;
  /** sub-lines that fit (0–2) */
  subLines: number;
  /** the two values may wrap onto two lines */
  wrap: boolean;
}

/**
 * Layout of the key-figure variants for a measured body (rem). Unmeasured (0 × 0, first paint and tests) = full
 * layout. Exported for tests.
 */
export function fitStat(box: { w: number; h: number }, kind: 'two' | 'combined', size: ValueSize, pill = true): StatFit {
  const subWanted = kind === 'combined' ? 2 : 1;
  const labelH = pill ? PILL_ROW_REM : ROW_REM;
  if (box.h <= 0) return { label: true, compactPill: false, subLines: subWanted, wrap: true };
  const v = kind === 'combined' ? LINE_REM[size].primary : LINE_REM[size].secondary;
  const subH = (n: number) => (n > 0 ? SUB_GAP_REM + n * ROW_REM + (n - 1) * 0.125 : 0);
  const fits = (label: boolean, subs: number, lines = 1) => (label ? labelH : 0) + v * lines + (lines - 1) * 0.25 + subH(subs) <= box.h + 0.01;
  let label = true;
  let subLines = subWanted;
  if (!fits(label, subLines)) {
    // 1. the name moves into the sub-line, 2. the combined variant joins its two sub-lines, 3. no sub-line
    label = false;
    if (!fits(label, subLines) && subLines > 1) subLines = 1;
    if (!fits(label, subLines)) subLines = 0;
  }
  // Two values side by side need about 2 × (arrow + 5 ch + unit) plus the gap; below that they wrap, if there is room.
  const wrap = kind === 'two' && fits(label, subLines, 2);
  return { label, compactPill: !label && box.w >= 18, subLines, wrap };
}

export const netThroughput: WidgetType = {
  type: 'net.throughput',
  category: 'network',
  name: 'Network Throughput',
  description: 'Download and upload of an interface together.',
  icon: ArrowDownUp,
  size: { w: 3, h: 2, minW: 3, minH: 2 },
  mobileH: 2,
  variants: [
    { value: 'two-values', label: 'Two values ↓ ↑' },
    { value: 'combined-total', label: 'Combined total' },
    { value: 'mirrored-mini-chart', label: 'Mirrored mini chart' },
  ],
  settings: SETTINGS,
  sources: ['net.ifaces', 'net.conns'],
  sourceLabel: 'network interfaces',
  intervalMs: 2000,
  defaultLink: '/network',
  keywords: ['throughput', 'bandwidth', 'speed', 'download', 'upload', 'network'],
  Component: Throughput,
};
