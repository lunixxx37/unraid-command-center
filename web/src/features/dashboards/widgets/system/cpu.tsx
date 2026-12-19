// CPU Usage `sys.cpu` (spec §7.3): total CPU utilisation at a glance.
// Variants: compact stat with sparkline · gauge · line chart · bar. Topic `cpu`, history `cpu.total`, `cpu.owner.*`.
import { useMemo, type ReactNode } from 'react';
import { Cpu } from 'lucide-react';
import { Bar, Ring, Sparkline } from '@/components/ui';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { CpuData } from '@/shell/types';
import { historyKey, useSharedHistory } from '../../data/history';
import { SOURCE_RANGES } from '../../data/range';
import { useThrottledTopic } from '../../data/throttle';
import {
  BigValue,
  chartSettings,
  colorSettings,
  DashChart,
  decimalsSetting,
  FitRows,
  forVariants,
  formatterFor,
  intervalSetting,
  ListRow,
  NoHistoryPill,
  rangeSetting,
  readBool,
  readEnum,
  SECTION,
  StatLayout,
  SubLine,
  thresholdLines,
  thresholdSetting,
  thresholdTone,
  useThresholds,
  WidgetSkeleton,
  type DashSeries,
} from '../common';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { cells12, formatOpts, MaybeTip, remPx, ringRem, TonePill, toneOf, useBox, useHeaderNode, useLiveReport, useSparkHistory } from './shared';

const V = { stat: 'compact-stat-with-sparkline', gauge: 'gauge', line: 'line-chart', bar: 'bar' } as const;
const LIVE_VARIANTS = [V.stat, V.gauge, V.bar];
const SOURCE_MS = 2000;
type SeriesMode = 'total' | 'owners';

const SETTINGS: SettingDef[] = [
  { key: 'showTemp', tab: 'data', section: 'Sub-line', label: 'Show temperature', control: { kind: 'toggle' }, default: true, when: forVariants(LIVE_VARIANTS) },
  { key: 'showPower', tab: 'data', section: 'Sub-line', label: 'Show power', control: { kind: 'toggle' }, default: true, when: forVariants(LIVE_VARIANTS) },
  { key: 'showLoad', tab: 'data', section: 'Sub-line', label: 'Show load', control: { kind: 'toggle' }, default: true, when: forVariants(LIVE_VARIANTS) },
  {
    key: 'series',
    tab: 'data',
    section: SECTION.source,
    label: 'Series',
    help: 'Per owner shows the host and every VM with pinned threads.',
    control: { kind: 'segmented', options: [{ value: 'total', label: 'Total' }, { value: 'owners', label: 'Per owner' }] },
    default: 'total',
    when: forVariants([V.line, V.bar]),
  },
  rangeSetting(SOURCE_RANGES.history, [V.line]),
  intervalSetting(SOURCE_MS),
  decimalsSetting(),
  thresholdSetting({ unit: '%', min: 0, max: 100, default: null, help: 'Empty: the values of the CPU alert rule.' }),
  ...colorSettings([{ key: 'total', label: 'Total' }], [V.stat, V.line]),
  ...chartSettings({ variants: [V.line] }),
];

const extractTotal = (d: CpuData) => d.total;

function CpuUsage(p: WidgetRenderProps) {
  const { settings: s, variant, interactive } = p;
  const locale = useLocale();
  const { data: cpu, ts } = useThrottledTopic<CpuData>('cpu', s.interval);
  const th = useThresholds(s, 'thresholds', 'cpu.total');
  const fmt = useMemo(() => formatterFor('percent', s), [s]);
  const opts = useMemo(() => formatOpts(s), [s]);
  const mode = readEnum<SeriesMode>(s.series, ['total', 'owners'], 'total');
  const isLine = variant === V.line;
  const cells = cells12(p.size);

  // ---- line chart history (total or per owner) ----
  const owners = cpu?.owners ?? [];
  const ownerSig = owners.map((o) => o.label).join('\u0000');
  const ownerKeys = useMemo(() => owners.map((o) => ({ label: o.label, key: historyKey('cpu.owner.', o.label) ?? `cpu.owner.${o.label}` })), [ownerSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => (mode === 'owners' ? ownerKeys.map((o) => o.key) : ['cpu.total']), [mode, ownerKeys]);
  const h = useSharedHistory<CpuData>(keys, p.range, {
    topic: 'cpu',
    extract: (d) => Object.fromEntries([['cpu.total', d.total], ...d.owners.map((o) => [`cpu.owner.${o.label}`, o.usage])]),
    enabled: isLine,
  });
  const spark = useSparkHistory<CpuData>('cpu.total', 'cpu', extractTotal, variant === V.stat && cells.w >= 3);

  useLiveReport(p.setLive, isLine ? h.live : true, isLine && !h.live ? h.fetchedAt : ts, SOURCE_MS, s.interval);

  const tone = toneOf(cpu?.total, th);
  useHeaderNode(p.setHeaderExtra, !isLine && tone ? <TonePill tone={tone} /> : null, `${isLine}|${tone}|${locale}`);

  const series: DashSeries[] = useMemo(() => {
    if (mode === 'owners')
      return ownerKeys.map((o, i) => ({ key: o.key, name: o.label, data: h.series[o.key]?.avg ?? [], color: /^host/i.test(o.label) ? 'series:10' : `series:${3 + (i % 6)}`, main: i === 0 }));
    return [{ key: 'total', name: t('Total CPU'), data: h.series['cpu.total']?.avg ?? [], main: true }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ownerKeys, h.series, locale]);

  if (isLine) {
    if (h.loading && !series.some((x) => x.data.length)) return <WidgetSkeleton shape="chart" />;
    return (
      <div className="flex h-full min-h-0 flex-col gap-1">
        {h.noHistory.length > 0 && (
          <div className="flex-none">
            <NoHistoryPill />
          </div>
        )}
        <DashChart
          series={series}
          range={p.range}
          settings={s}
          live={h.live}
          intervalMs={SOURCE_MS}
          stepMs={h.step}
          yMode="percent"
          format={(v) => fmt.text(v)}
          axisFormat={(v) => `${Math.round(v)}`}
          thresholds={mode === 'total' ? thresholdLines(th) : undefined}
          interactive={interactive}
          setHeaderExtra={p.setHeaderExtra}
          ariaLabel={t('CPU utilisation')}
        />
      </div>
    );
  }

  if (!cpu) return <WidgetSkeleton shape="value" />;

  const sub = (
    <SubLine
      className="num"
      parts={[
        readBool(s.showTemp, true) ? f.temp(cpu.temp.package) : null,
        readBool(s.showPower, true) ? (
          cpu.powerQ?.state === 'unavailable' || !cpu.power ? (
            <MaybeTip on={interactive} content={cpu.powerQ?.reason ?? t('not measurable')}>
              <span className="text-fg-4" aria-label={t('not measurable')}>
                {f.DASH} W
              </span>
            </MaybeTip>
          ) : (
            f.watt(cpu.power.pkgW)
          )
        ) : null,
        readBool(s.showLoad, true) ? (
          <span>
            <span className="font-sans">{t('Load')}</span> {cpu.load ? f.dec(cpu.load[0], 2) : f.DASH}
          </span>
        ) : null,
      ]}
    />
  );
  const value = <BigValue value={cpu.total} quantity="percent" format={opts} tone={thresholdTone(cpu.total, th)} minCh={4} />;

  if (variant === V.gauge) return <CpuGauge value={cpu.total} th={th} center={<BigValue value={cpu.total} quantity="percent" format={opts} secondary tone={thresholdTone(cpu.total, th)} />} sub={sub} />;

  if (variant === V.bar) {
    if (mode === 'owners') {
      return (
        <FitRows
          items={owners}
          row={(o) => (
            <ListRow
              key={o.label}
              name={o.label}
              value={fmt.text(o.usage)}
              aside={
                <span className="block w-20">
                  <Bar value={o.usage} warn={th.warn} crit={th.crit} />
                </span>
              }
            />
          )}
        />
      );
    }
    return (
      <div className="@container flex h-full min-h-0 flex-col justify-end gap-1.5">
        <div className="flex min-w-0 items-end">{value}</div>
        <Bar value={cpu.total} warn={th.warn} crit={th.crit} />
        {sub}
      </div>
    );
  }

  return (
    <StatLayout
      value={value}
      aside={cells.w >= 3 && spark.length > 1 ? <Sparkline data={spark} percent color={1} ariaLabel={t('CPU utilisation, last 2 minutes')} /> : undefined}
      sub={sub}
    />
  );
}

function CpuGauge({ value, th, center, sub }: { value: number | null; th: { warn?: number; crit?: number }; center: ReactNode; sub: ReactNode }) {
  const [ref, box] = useBox();
  const rem = remPx();
  return (
    <div className="flex h-full min-h-0 flex-col items-center gap-1">
      <div ref={ref} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <Ring value={value} warn={th.warn} crit={th.crit} size={ringRem(box, rem)} center={center} />
      </div>
      <div className="flex-none">{sub}</div>
    </div>
  );
}

export const cpuUsage: WidgetType = {
  type: 'sys.cpu',
  category: 'system',
  name: 'CPU Usage',
  description: 'Total CPU utilisation at a glance.',
  icon: Cpu,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: V.stat, label: 'Compact stat with sparkline' },
    { value: V.gauge, label: 'Gauge' },
    { value: V.line, label: 'Line chart' },
    { value: V.bar, label: 'Bar' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['cpu'],
  sourceLabel: 'CPU utilisation',
  intervalMs: SOURCE_MS,
  defaultLink: '/hardware',
  headerDefault: 'compact',
  keywords: ['cpu', 'processor', 'load', 'usage', 'utilisation'],
  Component: CpuUsage,
};
