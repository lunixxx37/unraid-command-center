// System Temperature `sys.temp` (spec §7.3): the temperatures that matter.
// Variants: hottest value with source name · sensor list with temperature edge · gauge · line chart.
// Topic `sensors` (and `storage` for disks); history `temp.<sensor>`, `cpu.temp`, `disk.<name>.temp`.
// Thresholds follow the sensor kind (DS §2.5) unless the widget sets its own. Fans are not part of this widget.
import { useMemo, type ReactNode } from 'react';
import { Thermometer } from 'lucide-react';
import { Ring } from '@/components/ui';
import { tempStatus } from '@/lib/chartTheme';
import { t, useLocale } from '@/i18n';
import type { Disk, Sensor, StorageData } from '@/shell/types';
import { historyKey, useSharedHistory } from '../../data/history';
import { SOURCE_RANGES } from '../../data/range';
import { useThrottledTopic } from '../../data/throttle';
import {
  BigValue,
  chartSettings,
  colorSettings,
  colorSlots,
  DashChart,
  decimalsSetting,
  FitRows,
  formatterFor,
  intervalSetting,
  rangeSetting,
  readStrings,
  readThresholds,
  SECTION,
  SubLine,
  thresholdLines,
  thresholdSetting,
  unitSetting,
  WidgetSkeleton,
  type DashSeries,
} from '../common';
import type { Option, OptionsContext, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { formatOpts, remPx, ringRem, TonePill, toneOf, useBox, useHeaderNode, useLiveReport } from './shared';

const V = { hottest: 'hottest-value-with-source-name', list: 'sensor-list-with-temperature-edge', gauge: 'gauge', line: 'line-chart' } as const;
const SOURCE_MS = 3000;
const MAX_SENSORS = 6;
export const DEFAULT_SENSORS = ['cpu', 'disk.max', 'board.max'];

type Kind = 'cpu' | 'board' | 'hdd' | 'ssd' | 'nvme';
const diskKind = (d: Pick<Disk, 'kind'>): Kind => (d.kind === 'nvme' ? 'nvme' : d.kind === 'hdd' ? 'hdd' : 'ssd');
const diskKindLabel = (d: Pick<Disk, 'kind'>) => (d.kind === 'nvme' ? 'NVMe' : d.kind === 'hdd' ? 'HDD' : 'SSD');
const sensorKind = (s: Pick<Sensor, 'kind'>): Kind => (s.kind === 'nvme' ? 'nvme' : s.kind === 'board' || s.kind === 'acpi' ? 'board' : 'cpu');

/** Sensor choices: three automatic entries, every hwmon sensor and every disk with a temperature. */
export function sensorOptions(ctx: OptionsContext): Option[] {
  const sensors = ctx.latest<{ sensors: Sensor[] }>('sensors')?.sensors ?? [];
  const disks = ctx.latest<StorageData>('storage')?.disks ?? [];
  return [
    { value: 'cpu', label: 'CPU package' },
    { value: 'disk.max', label: 'Hottest disk' },
    { value: 'board.max', label: 'Motherboard max.' },
    ...sensors.filter((x) => x.kind !== 'cpu').map((x) => ({ value: x.id, label: `${x.label}${x.device ? ` · ${x.device}` : ''}` })),
    ...disks.filter((d) => d.temp !== null || d.spundown).map((d) => ({ value: `disk:${d.name}`, label: `${d.name} (${diskKindLabel(d)})` })),
  ];
}

const SETTINGS: SettingDef[] = [
  { key: 'sensors', tab: 'data', section: SECTION.source, label: 'Sensors', help: 'Up to 6 sensors.', control: { kind: 'multi', options: sensorOptions, max: MAX_SENSORS }, default: DEFAULT_SENSORS },
  unitSetting('temp'),
  rangeSetting(SOURCE_RANGES.history, [V.line]),
  intervalSetting(SOURCE_MS),
  decimalsSetting(),
  thresholdSetting({ unit: '°C', min: 0, max: 150, default: null, help: 'Empty: thresholds by sensor kind (CPU, board, HDD, SSD, NVMe).' }),
  ...colorSettings(colorSlots(MAX_SENSORS), [V.line]),
  ...chartSettings({ variants: [V.line] }),
];

interface TempRow {
  key: string;
  label: string;
  value: number | null;
  kind: Kind;
  hist: string | null;
  missing?: boolean;
}

/** Selected sensor keys → rows with the current value, kind and history key. */
export function resolveSensors(keys: readonly string[], sensors: readonly Sensor[], disks: readonly Disk[]): TempRow[] {
  return keys.map((k): TempRow => {
    if (k === 'cpu') {
      const s = sensors.find((x) => x.kind === 'cpu');
      return { key: k, label: t('CPU package'), value: s?.value ?? null, kind: 'cpu', hist: 'cpu.temp' };
    }
    if (k === 'disk.max') {
      const d = disks.filter((x) => x.temp !== null).sort((a, b) => (b.temp ?? 0) - (a.temp ?? 0))[0];
      return d ? { key: k, label: `${d.name} (${diskKindLabel(d)})`, value: d.temp, kind: diskKind(d), hist: historyKey('disk.', d.name, '.temp') } : { key: k, label: t('Hottest disk'), value: null, kind: 'hdd', hist: null };
    }
    if (k === 'board.max') {
      const b = sensors.filter((x) => x.kind === 'board' && x.value !== null).sort((a, c) => (c.value ?? 0) - (a.value ?? 0))[0];
      return { key: k, label: t('Motherboard max.'), value: b?.value ?? null, kind: 'board', hist: b ? historyKey('temp.', b.id) : null };
    }
    if (k.startsWith('disk:')) {
      const name = k.slice(5);
      const d = disks.find((x) => x.name === name);
      return { key: k, label: d ? `${d.name} (${diskKindLabel(d)})` : name, value: d?.temp ?? null, kind: d ? diskKind(d) : 'hdd', hist: historyKey('disk.', name, '.temp'), missing: !d };
    }
    const s = sensors.find((x) => x.id === k);
    return { key: k, label: s ? `${s.label}${s.device ? ` · ${s.device}` : ''}` : k, value: s?.value ?? null, kind: s ? sensorKind(s) : 'cpu', hist: historyKey('temp.', k), missing: !s };
  });
}

/** Warning and critical bounds of a sensor kind, derived from tempStatus (DS §2.5). */
const boundsCache = new Map<Kind, { warn?: number; crit?: number }>();
function kindBounds(kind: Kind): { warn?: number; crit?: number } {
  let b = boundsCache.get(kind);
  if (!b) {
    b = {};
    for (let v = 0; v <= 150; v++) {
      const st = tempStatus(v, kind);
      if (st === 'warn' && b.warn === undefined) b.warn = v;
      if (st === 'crit' && b.crit === undefined) b.crit = v;
    }
    boundsCache.set(kind, b);
  }
  return b;
}

const SEVERITY = { ok: 0, warn: 1, crit: 2 } as const;

function SystemTemp(p: WidgetRenderProps) {
  const { settings: s, variant, interactive } = p;
  const locale = useLocale();
  const keys = useMemo(() => {
    const k = readStrings(s.sensors).slice(0, MAX_SENSORS);
    return k.length ? k : DEFAULT_SENSORS;
  }, [s.sensors]);
  const needsDisks = keys.some((k) => k === 'disk.max' || k.startsWith('disk:'));
  const { data: sens, ts } = useThrottledTopic<{ sensors: Sensor[] }>('sensors', s.interval);
  const { data: storage } = useThrottledTopic<StorageData>(needsDisks ? 'storage' : '__none', s.interval);
  const own = useMemo(() => readThresholds(s.thresholds), [s.thresholds]);
  const hasOwn = !!own && (own.warn !== undefined || own.crit !== undefined);
  const opts = useMemo(() => formatOpts(s), [s]);
  const temp = useMemo(() => formatterFor('temp', s), [s]);
  const isLine = variant === V.line;

  const rows = useMemo(() => resolveSensors(keys, sens?.sensors ?? [], storage?.disks ?? []), [keys, sens, storage, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  const tone = (r: TempRow) => (hasOwn ? toneOf(r.value, own!) : tempStatus(r.value, r.kind));
  const withTone = rows.map((r) => ({ ...r, tone: tone(r) }));
  const hottest = withTone.filter((r) => r.value !== null).sort((a, b) => SEVERITY[b.tone ?? 'ok'] - SEVERITY[a.tone ?? 'ok'] || (b.value ?? 0) - (a.value ?? 0))[0];
  const worst = hottest?.tone ?? null;

  const histKeys = useMemo(() => rows.map((r) => r.hist).filter((k): k is string => !!k), [rows.map((r) => r.hist).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = useSharedHistory(histKeys, p.range, { enabled: isLine });
  useLiveReport(p.setLive, isLine ? h.live : true, isLine && !h.live ? h.fetchedAt : ts, SOURCE_MS, s.interval);
  useHeaderNode(p.setHeaderExtra, !isLine && worst ? <TonePill tone={worst} /> : null, `${isLine}|${worst}|${locale}`);

  const series: DashSeries[] = useMemo(() => rows.map((r, i) => ({ key: r.key, name: r.label, data: r.hist ? (h.series[r.hist]?.avg ?? []) : [], main: i === 0 })), [rows, h.series]);

  if (isLine) {
    if (h.loading && !series.some((x) => x.data.length)) return <WidgetSkeleton shape="chart" />;
    return (
      <DashChart
        series={series}
        range={p.range}
        settings={s}
        live={false}
        stepMs={h.step}
        format={(v) => temp.text(v)}
        axisFormat={(v) => temp.parts(v).value}
        thresholds={hasOwn ? thresholdLines(own) : undefined}
        interactive={interactive}
        setHeaderExtra={p.setHeaderExtra}
        ariaLabel={t('Temperatures')}
      />
    );
  }

  if (!sens) return <WidgetSkeleton shape={variant === V.list ? 'list' : 'value'} />;
  const toneOfTop = hottest?.tone === 'ok' ? undefined : (hottest?.tone ?? undefined);

  if (variant === V.list) {
    return (
      <FitRows
        items={withTone}
        rowRem={1.5}
        row={(r) => (
          <li key={r.key} className="grid h-6 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-xs">
            <span className="truncate pl-1.5 text-fg-2" style={{ boxShadow: r.tone ? `inset 2px 0 0 var(--cc-${r.tone})` : undefined }}>
              {r.label}
              {r.missing ? <span className="text-warn-fg"> · {t('missing')}</span> : null}
            </span>
            <span className="num text-right" style={{ color: r.value === null ? 'var(--cc-text-4)' : 'var(--cc-text-1)' }}>
              {temp.text(r.value)}
            </span>
          </li>
        )}
      />
    );
  }

  if (variant === V.gauge) {
    const b = hasOwn ? own! : hottest ? kindBounds(hottest.kind) : {};
    return (
      <TempGauge
        value={hottest?.value ?? null}
        warn={b.warn}
        crit={b.crit}
        center={<BigValue value={hottest?.value ?? null} quantity="temp" format={opts} secondary tone={toneOfTop} />}
        sub={<SubLine className="text-center" parts={[hottest?.label]} />}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col justify-end gap-0.5">
      <BigValue value={hottest?.value ?? null} quantity="temp" format={opts} tone={toneOfTop} minCh={4} />
      <SubLine parts={[hottest?.label ?? t('no value'), rows.length > 1 ? t('hottest of {n}', { n: rows.length }) : null]} />
    </div>
  );
}

function TempGauge({ value, warn, crit, center, sub }: { value: number | null; warn?: number; crit?: number; center: ReactNode; sub: ReactNode }) {
  const [ref, box] = useBox();
  return (
    <div className="flex h-full min-h-0 flex-col items-center gap-1">
      <div ref={ref} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <Ring value={value} warn={warn} crit={crit} size={ringRem(box, remPx())} center={center} />
      </div>
      <div className="w-full flex-none">{sub}</div>
    </div>
  );
}

export const systemTemp: WidgetType = {
  type: 'sys.temp',
  category: 'system',
  name: 'System Temperature',
  description: 'The temperatures that matter.',
  icon: Thermometer,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: V.hottest, label: 'Hottest value with source name' },
    { value: V.list, label: 'Sensor list with temperature edge' },
    { value: V.gauge, label: 'Gauge' },
    { value: V.line, label: 'Line chart' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['sensors'],
  sourceLabel: 'temperature sensors',
  intervalMs: SOURCE_MS,
  defaultLink: '/hardware?tab=sensors',
  headerDefault: 'compact',
  keywords: ['temp', 'temperature', 'sensors', 'heat', 'disk', 'board'],
  Component: SystemTemp,
};

