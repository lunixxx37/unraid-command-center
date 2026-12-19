// Disk Temperatures (sto.temps), spec §7.5: temperature per disk.
// Variants: list with temperature edge · line chart (history disk.<name>.temp) · hottest disk stat.
// A spun-down disk reads "spun down", a disk without a sensor "–" with "no temperature sensor".
import { useMemo } from 'react';
import { Thermometer } from 'lucide-react';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import { tempKind } from '@/components/domain';
import type { StorageData } from '@/shell/types';
import { historyKey, historyRange, SOURCE_RANGES, useSharedHistory, useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, chartSettings, colorSettings, colorSlots, DashChart, EmptyNone, formatterFor, intervalSetting, MoreLine, NoHistoryPill, rangeSetting, readSeriesColor, StatLayout, SubLine, unitSetting, useFitRows, WidgetSkeleton, type DashSeries } from '../common';
import { Body, MaybeTip, redrawInterval, useReportLive } from '../network/kit';
import { disksSetting, noTempReason, selectDisks, STORAGE_MS, TEMP_LIMITS, tempEdge } from './kit';

const CHART = ['line-chart'];
const noFlash = (d: { kind: string }) => d.kind !== 'flash';

const SETTINGS: SettingDef[] = [
  disksSetting({ help: 'Empty shows every disk except the flash drive.' }),
  unitSetting('temp'),
  { ...rangeSetting(SOURCE_RANGES.history), when: (_s, v) => v === 'line-chart' },
  intervalSetting(STORAGE_MS),
  ...chartSettings({ variants: CHART, defaults: { fill: false } }),
  ...colorSettings(colorSlots(8), CHART),
];

function Temps({ settings, variant, range, interactive, setLive, setHeaderExtra }: WidgetRenderProps) {
  const { data: st, ts } = useThrottledTopic<StorageData>('storage', redrawInterval(settings.interval, variant === 'line-chart' && historyRange(range) !== '1h'));
  const { disks, missing } = useMemo(() => selectDisks(st, settings.disks, noFlash), [st, settings.disks]);
  const isChart = variant === 'line-chart';
  const names = disks.map((d) => d.name).join('|');
  const keyOf = useMemo(() => new Map(disks.map((d) => [d.name, historyKey('disk.', d.name, '.temp')])), [names]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => [...keyOf.values()].filter((k): k is string => !!k), [keyOf]);
  const extract = useMemo(() => (s: StorageData) => Object.fromEntries(s.disks.map((d) => [`disk.${d.name}.temp`, d.temp])), []);
  const h = useSharedHistory<StorageData>(keys, range, { topic: 'storage', extract, enabled: isChart });
  const fmt = formatterFor('temp', settings);
  const [fitRef, fits] = useFitRows();
  useReportLive(setLive, !isChart || h.live, !isChart || h.live ? ts : h.fetchedAt, STORAGE_MS);

  const kinds = useMemo(() => [...new Set(disks.map((d) => tempKind(d.kind)))], [names]); // eslint-disable-line react-hooks/exhaustive-deps
  const lim = kinds.length === 1 ? TEMP_LIMITS[kinds[0]] : null;
  const series = useMemo<DashSeries[]>(
    () => disks.map((d, i) => ({ key: d.name, name: d.name, data: keyOf.get(d.name) ? (h.series[keyOf.get(d.name)!]?.avg ?? []) : [], color: readSeriesColor(settings, String(i + 1), i), main: i === 0 })),
    [names, h.series, keyOf, settings], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!st) return <WidgetSkeleton shape={isChart ? 'chart' : variant === 'hottest-disk' ? 'value' : 'list'} />;
  if (!disks.length) return <EmptyNone title={missing.length ? t('Not found: {name}', { name: missing.join(', ') }) : t('No disks selected')} />;

  if (isChart) {
    return (
      <Body>
        {h.noHistory.length > 0 && (
          <div className="mb-1 flex-none">
            <NoHistoryPill />
          </div>
        )}
        <div className="min-h-0 flex-1">
          {h.loading ? (
            <WidgetSkeleton shape="chart" />
          ) : (
            <DashChart
              series={series}
              range={range}
              settings={settings}
              live={h.live}
              intervalMs={STORAGE_MS}
              stepMs={h.step}
              format={fmt.text}
              axisFormat={(v) => fmt.text(v)}
              thresholds={lim ? [{ value: lim[0], tone: 'warn' }, { value: lim[1], tone: 'crit' }] : undefined}
              interactive={interactive}
              setHeaderExtra={setHeaderExtra}
              ariaLabel={t('Disk temperatures')}
            />
          )}
        </div>
      </Body>
    );
  }

  if (variant === 'hottest-disk') {
    const hot = disks.filter((d) => d.temp !== null).sort((a, b) => (b.temp ?? 0) - (a.temp ?? 0))[0];
    if (!hot) return <EmptyNone title={t('No disk reports a temperature')} condition={t('Spun-down disks report no temperature.')} />;
    const e = tempEdge(hot);
    const spun = disks.filter((d) => d.spundown).length;
    return (
      <StatLayout
        label={hot.name}
        foldLabel="sub"
        value={
          <span className="pl-2" style={{ boxShadow: `inset 2px 0 0 ${e.edge}` }}>
            <BigValue value={hot.temp} quantity="temp" format={{ unit: settings.unit as string }} tone={e.tone} />
          </span>
        }
        sub={<SubLine parts={[t('hottest of {n} disks', { n: disks.length }), spun ? t('{n} spun down', { n: spun }) : null]} />}
      />
    );
  }

  // List with temperature edge
  const room = fits;
  const n = disks.length > room ? Math.max(0, room - 1) : room;
  return (
    <Body>
      <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
        <ul>
          {disks.slice(0, n).map((d) => {
            const e = tempEdge(d);
            return (
              <li key={d.name} className="grid h-[1.875rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 text-sm">
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="truncate text-fg-1">{d.name}</span>
                  {d.pool && <span className="truncate text-2xs text-fg-3 @max-[16rem]:hidden">{d.pool}</span>}
                </span>
                {d.temp === null ? (
                  <MaybeTip interactive={interactive} content={noTempReason(d)}>
                    <span className="num pl-2 text-right text-xs text-fg-3" style={{ boxShadow: 'inset 2px 0 0 var(--cc-line-2)' }}>
                      {d.spundown ? t('spun down') : f.DASH}
                    </span>
                  </MaybeTip>
                ) : (
                  <span className="num pl-2 text-right" style={{ boxShadow: `inset 2px 0 0 ${e.edge}`, color: e.color }}>
                    {fmt.text(d.temp)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <MoreLine n={disks.length - n} />
      </div>
    </Body>
  );
}

export const stoTemps: WidgetType = {
  type: 'sto.temps',
  category: 'storage',
  name: 'Disk Temperatures',
  description: 'Temperature per disk.',
  icon: Thermometer,
  size: { w: 4, h: 4, minW: 3, minH: 2 },
  mobileH: 4,
  variants: [
    { value: 'list', label: 'List with temperature edge' },
    { value: 'line-chart', label: 'Line chart' },
    { value: 'hottest-disk', label: 'Hottest disk stat' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['storage.emhttp'],
  sourceLabel: 'Unraid disk state',
  intervalMs: STORAGE_MS,
  defaultLink: '/storage',
  keywords: ['temperature', 'temp', 'disk', 'hdd', 'nvme', 'hot', 'spun down'],
  Component: Temps,
};
