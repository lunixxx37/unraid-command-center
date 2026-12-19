// Disk I/O (sto.io), spec §7.5: read and write rates of the disks.
// Variants: mirrored chart (read above, write below; combined or per device) · bars per device · compact stat.
// Devices are chosen by disk name (sdX names can change between boots) and mapped to the device of the current
// payload. Live rates come from topic `diskio`, history from io.<device>.read / .write. Utilisation has no
// history; it is shown live in the bars variant only.
import { useMemo } from 'react';
import { ArrowDownUp } from 'lucide-react';
import { Bar } from '@/components/ui';
import { t } from '@/i18n';
import type { StorageData } from '@/shell/types';
import { historyKey, historyRange, SOURCE_RANGES, useSharedHistory, useThrottledTopic, type Pt } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, chartSettings, colorSettings, colorSlots, DashChart, decimalsSetting, EmptyNone, formatterFor, intervalSetting, MoreLine, rangeSetting, readDecimals, readSeriesColor, StatLayout, SubLine, useFitRows, WidgetSkeleton, type DashSeries } from '../common';
import { Body, MaybeTip, redrawInterval, useReportLive, useSeriesColors } from '../network/kit';
import { disksSetting, selectDisks, STORAGE_MS } from './kit';

type DiskIo = Record<string, { read: number | null; write: number | null; util: number | null }>;
const CHART = ['mirrored-chart'];
const isPerDevice = (s: Record<string, unknown>) => s.mode === 'per-device';

const SETTINGS: SettingDef[] = [
  { ...disksSetting({ help: 'Empty shows all disks.' }), key: 'devices', label: 'Devices' },
  {
    key: 'mode',
    tab: 'data',
    section: 'Source',
    label: 'Show',
    control: {
      kind: 'segmented',
      options: [
        { value: 'combined', label: 'Combined' },
        { value: 'per-device', label: 'Per device' },
      ],
    },
    default: 'combined',
    when: (_s, v) => v !== 'bars-per-device',
  },
  { ...rangeSetting(SOURCE_RANGES.history), when: (_s, v) => v === 'mirrored-chart' || !v },
  decimalsSetting(),
  intervalSetting(STORAGE_MS),
  ...chartSettings({ variants: CHART }),
  ...colorSettings(
    [
      { key: 'read', label: 'Read', default: 'role:primary' },
      { key: 'write', label: 'Write', default: 'role:secondary' },
    ],
  ).map((d) => ({ ...d, when: (s: Record<string, unknown>) => !isPerDevice(s) })),
  ...colorSettings(colorSlots(8), CHART).map((d) => ({ ...d, when: (s: Record<string, unknown>, v: string) => (v === 'mirrored-chart' || !v) && isPerDevice(s) })),
];

/** Sum of several series, aligned to the step (points of one sample may differ by a few ms). */
function sumSeries(list: Pt[][], step: number): Pt[] {
  const st = Math.max(1000, step);
  const m = new Map<number, number | null>();
  for (const pts of list)
    for (const [x, v] of pts) {
      const k = Math.round(x / st) * st;
      const cur = m.get(k);
      m.set(k, v === null ? (cur ?? null) : (cur ?? 0) + v);
    }
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

function DiskIoWidget({ settings, variant, range, interactive, setLive, setHeaderExtra }: WidgetRenderProps) {
  const longChart = (variant === 'mirrored-chart' || !variant) && historyRange(range) !== '1h';
  const { data: st } = useThrottledTopic<StorageData>('storage', redrawInterval(settings.interval, longChart));
  const { data: io, ts } = useThrottledTopic<DiskIo>('diskio', redrawInterval(settings.interval, longChart));
  const { disks, missing } = useMemo(() => selectDisks(st, settings.devices), [st, settings.devices]);
  const devs = useMemo(() => disks.map((d) => ({ name: d.name, device: d.device })), [disks.map((d) => `${d.name}:${d.device}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const isChart = variant === 'mirrored-chart' || !variant;
  const perDevice = isPerDevice(settings);
  const keys = useMemo(() => devs.flatMap((d) => [historyKey('io.', d.device, '.read'), historyKey('io.', d.device, '.write')]).filter((k): k is string => !!k), [devs]);
  const extract = useMemo(() => (x: DiskIo) => Object.fromEntries(Object.entries(x).flatMap(([dev, v]) => [[`io.${dev}.read`, v.read], [`io.${dev}.write`, v.write]])), []);
  const h = useSharedHistory<DiskIo>(keys, range, { topic: 'diskio', extract, enabled: isChart });
  const [readCol, writeCol] = useSeriesColors(settings, [
    { key: 'read', def: 'role:primary' },
    { key: 'write', def: 'role:secondary' },
  ]);
  const fmt = formatterFor('io', settings);
  const [fitRef, fits] = useFitRows(2.25);
  useReportLive(setLive, !isChart || h.live, !isChart || h.live ? ts : h.fetchedAt, STORAGE_MS);

  const series = useMemo<DashSeries[]>(() => {
    if (!isChart) return [];
    if (!perDevice) {
      const r = sumSeries(devs.map((d) => h.series[`io.${d.device}.read`]?.avg ?? []), h.step);
      const w = sumSeries(devs.map((d) => h.series[`io.${d.device}.write`]?.avg ?? []), h.step);
      return [
        { key: 'read', name: t('Read'), data: r, color: readCol, main: true },
        { key: 'write', name: t('Write'), data: w, color: writeCol, negative: true, area: settings.fill !== false },
      ];
    }
    return devs.flatMap((d, i) => {
      const col = readSeriesColor(settings, String(i + 1), i);
      return [
        { key: d.name, name: d.name, data: h.series[`io.${d.device}.read`]?.avg ?? [], color: col, main: i === 0, area: false },
        { key: `${d.name}.w`, name: `${d.name} · ${t('Write')}`, data: h.series[`io.${d.device}.write`]?.avg ?? [], color: col, negative: true, area: false, noLegend: true },
      ];
    });
  }, [isChart, perDevice, devs, h.series, h.step, readCol, writeCol, settings]);

  if (!st || (!io && !isChart)) return <WidgetSkeleton shape={isChart ? 'chart' : variant === 'compact-stat' ? 'value' : 'list'} />;
  if (!devs.length) return <EmptyNone title={missing.length ? t('Not found: {name}', { name: missing.join(', ') }) : t('No disks selected')} />;
  const rate = (dev: string) => io?.[dev] ?? { read: null, write: null, util: null };
  const totR = devs.reduce((a, d) => a + (rate(d.device).read ?? 0), 0);
  const totW = devs.reduce((a, d) => a + (rate(d.device).write ?? 0), 0);

  if (isChart) {
    return (
      <Body>
        <div className="min-h-0 flex-1">
          {h.loading ? (
            <WidgetSkeleton shape="chart" />
          ) : (
            <DashChart
              series={series}
              range={range}
              settings={settings}
              mirrored
              live={h.live}
              intervalMs={STORAGE_MS}
              stepMs={h.step}
              format={fmt.text}
              axisFormat={(v) => fmt.text(v)}
              interactive={interactive}
              setHeaderExtra={setHeaderExtra}
              ariaLabel={t('Disk I/O: read {r}, write {w}', { r: fmt.text(totR), w: fmt.text(totW) })}
            />
          )}
        </div>
      </Body>
    );
  }

  if (variant === 'compact-stat') {
    const busiest = [...devs].sort((a, b) => (rate(b.device).read ?? 0) + (rate(b.device).write ?? 0) - ((rate(a.device).read ?? 0) + (rate(a.device).write ?? 0)))[0];
    const busy = busiest && (rate(busiest.device).read ?? 0) + (rate(busiest.device).write ?? 0) > 0 ? busiest : null;
    return (
      <StatLayout
        label={devs.length === 1 ? devs[0].name : t('{n} devices', { n: devs.length })}
        value={
          <span className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-1">
            <span className="flex items-baseline gap-1">
              <span className="text-xs" style={{ color: readCol }}>
                R
              </span>
              <BigValue value={totR} quantity="io" format={{ decimals: readDecimals(settings.decimals) }} secondary minCh={5} />
            </span>
            <span className="flex items-baseline gap-1">
              <span className="text-xs" style={{ color: writeCol }}>
                W
              </span>
              <BigValue value={totW} quantity="io" format={{ decimals: readDecimals(settings.decimals) }} secondary minCh={5} />
            </span>
          </span>
        }
        sub={<SubLine parts={[busy ? t('busiest {name}', { name: busy.name }) : t('idle')]} />}
      />
    );
  }

  // Bars per device: read and write relative to the busiest value
  const top = Math.max(1, ...devs.flatMap((d) => [rate(d.device).read ?? 0, rate(d.device).write ?? 0]));
  const room = fits;
  const n = devs.length > room ? Math.max(0, room - 1) : room;
  return (
    <Body>
      <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
        <ul>
          {devs.slice(0, n).map((d) => {
            const v = rate(d.device);
            return (
              <li key={d.name} className="grid h-[2.25rem] grid-cols-[minmax(3rem,25%)_minmax(2rem,1fr)_4.5rem_3rem] items-center gap-x-2.5 text-xs @max-[18rem]:grid-cols-[minmax(3rem,25%)_minmax(2rem,1fr)_4.5rem]">
                <span className="truncate text-sm text-fg-1">{d.name}</span>
                <span className="flex flex-col gap-1">
                  <span className="cc-bar" style={{ height: '0.3125rem' }}>
                    <i style={{ transform: `scaleX(${(v.read ?? 0) / top})`, background: readCol }} />
                  </span>
                  <span className="cc-bar" style={{ height: '0.3125rem' }}>
                    <i style={{ transform: `scaleX(${(v.write ?? 0) / top})`, background: writeCol }} />
                  </span>
                </span>
                <span className="num flex flex-col text-right leading-4 text-fg-1">
                  <span>{fmt.text(v.read)}</span>
                  <span>{fmt.text(v.write)}</span>
                </span>
                <MaybeTip interactive={interactive} content={t('Utilisation (live only, no history)')}>
                  <span className="flex items-center gap-1 @max-[18rem]:hidden">
                    <Bar value={v.util} className="min-w-3 flex-1" />
                  </span>
                </MaybeTip>
              </li>
            );
          })}
        </ul>
        <MoreLine n={devs.length - n} />
      </div>
    </Body>
  );
}

export const stoIo: WidgetType = {
  type: 'sto.io',
  category: 'storage',
  name: 'Disk I/O',
  description: 'Read and write rates of the disks.',
  icon: ArrowDownUp,
  size: { w: 6, h: 4, minW: 4, minH: 3 },
  mobileH: 4,
  variants: [
    { value: 'mirrored-chart', label: 'Mirrored chart (read above, write below)' },
    { value: 'bars-per-device', label: 'Bars per device' },
    { value: 'compact-stat', label: 'Compact stat' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['storage.io', 'storage.emhttp'],
  sourceLabel: 'disk I/O',
  intervalMs: STORAGE_MS,
  defaultLink: '/storage',
  keywords: ['io', 'disk', 'read', 'write', 'throughput', 'mb/s'],
  Component: DiskIoWidget,
};
