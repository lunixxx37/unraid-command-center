// Download Speed (net.down) and Upload Speed (net.up), spec §7.6: current receive / send rate of one interface.
// Variants: compact stat with sparkline · gauge against the link speed · line chart. Sub-line "Peak in range"
// uses the per-bucket maximum of the history (averages under-report peaks).
import { useMemo } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Pill, Ring, Sparkline } from '@/components/ui';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import { RANGE_MS } from '@/lib/series';
import type { NetData } from '@/shell/types';
import { historyKey, historyRange, SOURCE_RANGES, useSharedHistory, useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import {
  BigValue,
  chartSettings,
  colorSettings,
  DashChart,
  decimalsSetting,
  formatterFor,
  intervalSetting,
  readDecimals,
  NotFoundBlock,
  rangeSetting,
  StatLayout,
  SubLine,
  unitSetting,
  WidgetSkeleton,
} from '../common';
import { Body, IFACE_SETTING, linkLabel, MaybeTip, peakOf, peakTime, redrawInterval, resolveIface, useReportLive, useSeriesColors } from './kit';

type Dir = 'rx' | 'tx';
const VARIANTS = ['compact-stat', 'gauge', 'line-chart'] as const;

function speedSettings(dir: Dir): SettingDef[] {
  return [
    IFACE_SETTING,
    unitSetting('rate'),
    decimalsSetting(),
    {
      key: 'subline',
      tab: 'data',
      section: 'Sub-line',
      label: 'Sub-line',
      control: {
        kind: 'segmented',
        options: [
          { value: 'none', label: 'None' },
          { value: 'peak', label: 'Peak in range' },
        ],
      },
      default: 'peak',
    },
    { ...rangeSetting(SOURCE_RANGES.history), when: (s, v) => v === 'line-chart' || s.subline === 'peak' },
    intervalSetting(2000),
    ...chartSettings({ variants: ['line-chart'], legend: false }),
    ...colorSettings([{ key: dir, label: dir === 'rx' ? 'Download' : 'Upload', default: dir === 'rx' ? 'role:primary' : 'role:secondary' }]),
  ];
}

/** Ring diameter in rem from the widget's grid cells (rows of 3.5 rem, minus the header). */
function ringRem(size: { w: number; h: number; cols: number }): number {
  const byH = size.h * 3.5 - 3.25;
  const byW = (size.w / size.cols) * 12 * 4.5 - 2;
  return Math.max(3.75, Math.min(11, byH, byW));
}

function makeSpeed(dir: Dir) {
  return function SpeedWidget({ settings, variant, range, interactive, size, setLive }: WidgetRenderProps) {
    const longChart = variant === 'line-chart' && historyRange(range) !== '1h';
    const { data: net, ts } = useThrottledTopic<NetData>('net', redrawInterval(settings.interval, longChart));
    const r = resolveIface(net, settings.iface);
    const key = r.name ? historyKey('net.', r.name, `.${dir}`) : null;
    const keys = useMemo(() => (key ? [key] : []), [key]);
    const extract = useMemo(() => (d: NetData) => ({ [key ?? '']: d.ifaces.find((i) => i.name === r.name)?.[dir] }), [key, r.name]);
    const wantPeak = settings.subline === 'peak';
    const isChart = variant === 'line-chart';
    const h = useSharedHistory<NetData>(keys, range, { topic: 'net', extract, enabled: isChart || wantPeak });
    // sparkline: the last 2 minutes of the live-extended hour (shared with a 1 h chart of the same interface)
    const spark = useSharedHistory<NetData>(keys, '1h', { topic: 'net', extract, enabled: variant === 'compact-stat' });
    const [color] = useSeriesColors(settings, [{ key: dir, def: dir === 'rx' ? 'role:primary' : 'role:secondary' }]);
    const fmt = formatterFor('rate', settings);

    useReportLive(setLive, !longChart, longChart ? h.fetchedAt : ts, longChart ? undefined : 2000);

    const series = key ? h.series[key] : undefined;
    const peak = useMemo(() => peakOf(series?.max), [series]);
    const sparkData = useMemo(() => (key ? (spark.series[key]?.avg ?? []).slice(-60).map((p) => p[1]) : []), [spark.series, key]);

    if (!net) return <WidgetSkeleton shape={isChart ? 'chart' : 'value'} />;
    if (r.missing || !r.name) return <NotFoundBlock name={r.name ?? t('Main interface')} />;
    const value = r.iface?.[dir] ?? null;
    const word = dir === 'rx' ? t('Download') : t('Upload');
    const Arrow = dir === 'rx' ? ArrowDown : ArrowUp;
    const spanMs = RANGE_MS[historyRange(range)];
    const sub = wantPeak ? (
      <SubLine parts={[peak.v === null ? t('Peak {value}', { value: f.DASH }) : t('Peak {value} · {time}', { value: fmt.text(peak.v), time: peakTime(peak.ts, spanMs) })]} />
    ) : null;
    // inline content (no inline-flex box), so the label truncates with an ellipsis wherever it is placed
    const label = (
      <>
        <Arrow className="mr-1 inline-block size-3 align-[-0.125rem]" style={{ color }} aria-hidden />
        {r.name}
      </>
    );

    if (isChart) {
      return (
        <Body>
          <div className="min-h-0 flex-1">
            {h.loading && !series?.avg.length ? (
              <WidgetSkeleton shape="chart" />
            ) : (
              <DashChart
                series={[{ key: dir, name: word, data: series?.avg ?? [], color, main: true }]}
                range={range}
                settings={settings}
                live={h.live}
                intervalMs={2000}
                stepMs={h.step}
                format={fmt.text}
                interactive={interactive}
                ariaLabel={t('{name} {iface}: {value}', { name: word, iface: r.name, value: fmt.text(value) })}
              />
            )}
          </div>
          {sub && <div className="mt-1 flex-none">{sub}</div>}
        </Body>
      );
    }

    const speed = r.iface?.speedMbit ?? null;
    if (variant === 'gauge' && speed) {
      const pct = value === null ? null : Math.min(100, ((value * 8) / (speed * 1e6)) * 100);
      return (
        <Body className="items-center justify-center gap-1">
          <Ring value={pct} size={ringRem(size)} center={<BigValue value={value} quantity="rate" format={{ unit: settings.unit as string, decimals: readDecimals(settings.decimals) }} secondary />} label={t('of {link}', { link: linkLabel(speed) ?? '' })} />
          {sub}
        </Body>
      );
    }

    // Compact stat (also the gauge without a link speed: no scale exists for the ring)
    const pill =
      variant === 'gauge' ? (
        <MaybeTip interactive={interactive} content={t('The interface reports no link speed, so there is no scale for a gauge.')}>
          <span>
            <Pill tone="off" icon={false}>
              {t('No link speed')}
            </Pill>
          </span>
        </MaybeTip>
      ) : undefined;
    return (
      <StatLayout
        label={label}
        pill={pill}
        foldLabel="sub"
        wideValue
        value={<BigValue value={value} quantity="rate" format={{ unit: settings.unit as string, decimals: readDecimals(settings.decimals) }} minCh={6} />}
        aside={variant === 'compact-stat' && sparkData.length > 1 ? <Sparkline data={sparkData} color={color} height={2.25} ariaLabel={t('{name} rate, last 2 minutes', { name: word })} /> : undefined}
        sub={sub}
      />
    );
  };
}

const VARIANT_OPTIONS = [
  { value: VARIANTS[0], label: 'Compact stat with sparkline' },
  { value: VARIANTS[1], label: 'Gauge', hint: 'needs a link speed' },
  { value: VARIANTS[2], label: 'Line chart' },
];

export const netDown: WidgetType = {
  type: 'net.down',
  category: 'network',
  name: 'Download Speed',
  description: 'Current receive rate of an interface.',
  icon: ArrowDown,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: VARIANT_OPTIONS,
  settings: speedSettings('rx'),
  ranges: [...SOURCE_RANGES.history],
  sources: ['net.ifaces'],
  sourceLabel: 'network interfaces',
  intervalMs: 2000,
  defaultLink: '/traffic',
  keywords: ['speed', 'download', 'receive', 'rx', 'bandwidth', 'network'],
  Component: makeSpeed('rx'),
};

export const netUp: WidgetType = {
  type: 'net.up',
  category: 'network',
  name: 'Upload Speed',
  description: 'Current send rate of an interface.',
  icon: ArrowUp,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: VARIANT_OPTIONS,
  settings: speedSettings('tx'),
  ranges: [...SOURCE_RANGES.history],
  sources: ['net.ifaces'],
  sourceLabel: 'network interfaces',
  intervalMs: 2000,
  defaultLink: '/traffic',
  keywords: ['speed', 'upload', 'send', 'tx', 'bandwidth', 'network'],
  Component: makeSpeed('tx'),
};
