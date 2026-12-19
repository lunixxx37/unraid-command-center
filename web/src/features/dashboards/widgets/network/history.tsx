// Traffic History (net.history), spec §7.6: traffic of one interface over a chosen period.
// Variants: mirrored areas · stacked · lines. Totals row (volume ↓ ↑ from /api/traffic, peaks from the history
// maximum); volumes do not exist for 1 h and read "–" with "from 6 h". Peak line = per-bucket maximum.
import { useMemo } from 'react';
import { Activity } from 'lucide-react';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import { RANGE_MS } from '@/lib/series';
import type { NetData } from '@/shell/types';
import { historyKey, historyRange, SOURCE_RANGES, useSharedHistory, useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { chartSettings, colorSettings, DashChart, decimalsSetting, EmptyNone, formatterFor, NoHistoryPill, NotFoundBlock, rangeSetting, SourceErrorBlock, unitSetting, WidgetSkeleton, type DashSeries } from '../common';
import { Body, IFACE_SETTING, MaybeTip, peakOf, peakTime, redrawInterval, resolveIface, useReportLive, useSeriesColors } from './kit';
import { hasVolume, ifaceVolume, useTraffic } from './traffic';

const SETTINGS: SettingDef[] = [
  IFACE_SETTING,
  rangeSetting(SOURCE_RANGES.history),
  { key: 'totals', tab: 'data', section: 'Totals row', label: 'Totals row', help: 'Volume ↓ ↑ and peaks of the range. Volumes need a range of 6 h or more.', control: { kind: 'toggle' }, default: false },
  unitSetting('rate'),
  decimalsSetting(),
  { key: 'peakLine', tab: 'viz', section: 'Chart', label: 'Peak line (maximum)', help: 'Dashed line of the highest value per interval.', control: { kind: 'toggle' }, default: false },
  { key: 'zoomStrip', tab: 'viz', section: 'Chart', label: 'Zoom strip', control: { kind: 'toggle' }, default: false },
  ...chartSettings(),
  ...colorSettings([
    { key: 'rx', label: 'Download', default: 'role:primary' },
    { key: 'tx', label: 'Upload', default: 'role:secondary' },
  ]),
];

function Cell({ label, value, sub, tip, interactive }: { label: string; value: string; sub?: string; tip?: string; interactive: boolean }) {
  return (
    <div className="min-w-0 border-line-1 px-2.5 first:pl-0 [&:not(:first-child)]:border-l">
      <div className="label-micro truncate">{label}</div>
      <MaybeTip interactive={interactive} content={tip}>
        <div className="num truncate text-sm text-fg-1">{value}</div>
      </MaybeTip>
      {sub && <div className="num truncate text-2xs text-fg-3">{sub}</div>}
    </div>
  );
}

function History({ settings, variant, range, interactive, size, setLive, setHeaderExtra }: WidgetRenderProps) {
  const { data: net, ts } = useThrottledTopic<NetData>('net', redrawInterval(0, historyRange(range) !== '1h'));
  const r = resolveIface(net, settings.iface);
  const rxKey = r.name ? historyKey('net.', r.name, '.rx') : null;
  const txKey = r.name ? historyKey('net.', r.name, '.tx') : null;
  const keys = useMemo(() => [rxKey, txKey].filter((k): k is string => !!k), [rxKey, txKey]);
  const extract = useMemo(() => (d: NetData) => {
    const i = d.ifaces.find((x) => x.name === r.name);
    return { [rxKey ?? '']: i?.rx, [txKey ?? '']: i?.tx };
  }, [rxKey, txKey, r.name]);
  const h = useSharedHistory<NetData>(keys, range, { topic: 'net', extract });
  const showTotals = settings.totals === true && size.h >= 4;
  const tr = useTraffic(showTotals ? range : null);
  const [rxCol, txCol] = useSeriesColors(settings, [
    { key: 'rx', def: 'role:primary' },
    { key: 'tx', def: 'role:secondary' },
  ]);
  const fmt = formatterFor('rate', settings);
  useReportLive(setLive, h.live, h.live ? ts : h.fetchedAt, h.live ? 2000 : undefined);

  const rx = rxKey ? h.series[rxKey] : undefined;
  const tx = txKey ? h.series[txKey] : undefined;
  const peakLine = settings.peakLine === true;
  const series = useMemo<DashSeries[]>(() => {
    const stacked = variant === 'stacked';
    const mirrored = variant === 'mirrored-areas' || !variant;
    const lines = variant === 'lines';
    const out: DashSeries[] = [
      { key: 'rx', name: t('Download'), data: rx?.avg ?? [], color: rxCol, main: true, stack: stacked ? 's' : undefined, area: lines ? false : undefined },
      { key: 'tx', name: t('Upload'), data: tx?.avg ?? [], color: txCol, negative: mirrored, stack: stacked ? 's' : undefined, area: lines ? false : mirrored ? settings.fill !== false : undefined },
    ];
    if (peakLine) {
      out.push({ key: 'rx.peak', name: t('Peak ↓'), data: rx?.max ?? [], color: rxCol, dashed: true, noLegend: true, area: false });
      out.push({ key: 'tx.peak', name: t('Peak ↑'), data: tx?.max ?? [], color: txCol, dashed: true, noLegend: true, area: false, negative: mirrored });
    }
    return out;
  }, [variant, rx, tx, rxCol, txCol, peakLine, settings.fill]);

  // Empty state only after a response: a chart without any value (e.g. a new interface) is not a blank panel.
  const hasPoints = useMemo(() => [rx, tx].some((sr) => sr?.avg.some((p) => p[1] !== null)), [rx, tx]);
  const pkRx = useMemo(() => peakOf(rx?.max), [rx]);
  const pkTx = useMemo(() => peakOf(tx?.max), [tx]);

  if (!net) return <WidgetSkeleton shape="chart" />;
  if (r.missing || !r.name) return <NotFoundBlock name={r.name ?? t('Main interface')} />;
  const spanMs = RANGE_MS[historyRange(range)];
  const vol = ifaceVolume(tr.data, r.name);
  const volOk = hasVolume(range);
  const volText = (v: number | null) => (volOk ? (tr.initial ? f.DASH : f.size(v)) : f.DASH);
  const volSub = volOk ? undefined : t('from 6 h');
  const volTip = volOk ? undefined : t('Volumes are only available for ranges of 6 h or more.');

  return (
    <Body>
      <div className="min-h-0 flex-1">
        {h.error && !keys.some((k) => h.series[k]?.avg.length) ? (
          <SourceErrorBlock availability={{ state: 'error', reason: 'History could not be loaded' }} onRetry={interactive ? h.reload : undefined} />
        ) : keys.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <NoHistoryPill />
          </div>
        ) : h.loading ? (
          <WidgetSkeleton shape="chart" />
        ) : !hasPoints ? (
          <EmptyNone title={t('No traffic recorded in this range')} condition={t('Values of {iface} are recorded every few seconds.', { iface: r.name })} />
        ) : (
          <DashChart
            series={series}
            range={range}
            settings={settings}
            style={variant === 'lines' ? { fill: false } : undefined}
            mirrored={variant === 'mirrored-areas' || !variant}
            live={h.live}
            intervalMs={2000}
            stepMs={h.step}
            format={fmt.text}
            axisFormat={(v) => fmt.text(v)}
            zoomStrip={settings.zoomStrip === true && historyRange(range) !== '1h' && size.h >= 4}
            interactive={interactive}
            setHeaderExtra={setHeaderExtra}
            ariaLabel={t('Traffic {iface} {range}: peak download {rx}, peak upload {tx}', { iface: r.name, range, rx: fmt.text(pkRx.v), tx: fmt.text(pkTx.v) })}
          />
        )}
      </div>
      {showTotals && (
        <div className="mt-2 grid flex-none grid-cols-4 border-t border-line-1 pt-2 @max-[22rem]:grid-cols-2 @max-[22rem]:gap-y-1.5">
          <Cell label={t('Total ↓')} value={volText(vol.rx)} sub={volSub} tip={volTip} interactive={interactive} />
          <Cell label={t('Total ↑')} value={volText(vol.tx)} sub={volSub} tip={volTip} interactive={interactive} />
          <Cell label={t('Peak ↓')} value={fmt.text(pkRx.v)} sub={peakTime(pkRx.ts, spanMs)} interactive={interactive} />
          <Cell label={t('Peak ↑')} value={fmt.text(pkTx.v)} sub={peakTime(pkTx.ts, spanMs)} interactive={interactive} />
        </div>
      )}
    </Body>
  );
}

export const netHistory: WidgetType = {
  type: 'net.history',
  category: 'network',
  name: 'Traffic History',
  description: 'Traffic of an interface over a chosen period.',
  icon: Activity,
  size: { w: 7, h: 5, minW: 4, minH: 3 },
  mobileH: 4,
  variants: [
    { value: 'mirrored-areas', label: 'Mirrored areas' },
    { value: 'stacked', label: 'Stacked' },
    { value: 'lines', label: 'Lines' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['net.ifaces'],
  sourceLabel: 'network interfaces',
  intervalMs: 2000,
  defaultLink: '/traffic',
  keywords: ['traffic', 'history', 'volume', 'bandwidth', 'download', 'upload', 'peak'],
  Component: History,
};
