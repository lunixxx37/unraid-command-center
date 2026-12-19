// GPU Temperature `gpu.temp` (spec §7.4): temperature of the GPU. Variants: compact stat · gauge · line chart.
// Substitute value (§6.5): an integrated GPU has no sensor of its own; the collector reports the CPU package
// temperature, the resolver returns Limited with the pill "= CPU package" (drawn by the frame) and the history is
// `cpu.temp`. Without any temperature the frame shows the unavailable block.
import { useMemo, type ReactNode } from 'react';
import { ThermometerSun } from 'lucide-react';
import { Ring } from '@/components/ui';
import { t } from '@/i18n';
import type { GpuData } from '@/shell/types';
import { useSharedHistory } from '../../data/history';
import { SOURCE_RANGES } from '../../data/range';
import {
  BigValue,
  chartSettings,
  colorSettings,
  DashChart,
  decimalsSetting,
  formatterFor,
  intervalSetting,
  rangeSetting,
  StatLayout,
  SubLine,
  thresholdLines,
  thresholdSetting,
  thresholdTone,
  unitSetting,
  useThresholds,
  WidgetSkeleton,
} from '../common';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { formatOpts, remPx, ringRem, useBox, useLiveReport } from '../system/shared';
import { GPU_SETTING, GPU_SOURCE_MS, useGpu } from './shared';

const V = { stat: 'compact-stat', gauge: 'gauge', line: 'line-chart' } as const;
/** Without a setting and an alert rule: the CPU bounds of DS §2.5, since the value is the CPU package today. */
const FALLBACK = { warn: 80, crit: 95 };

const SETTINGS: SettingDef[] = [
  GPU_SETTING,
  unitSetting('temp'),
  rangeSetting(SOURCE_RANGES.history, [V.line]),
  intervalSetting(GPU_SOURCE_MS),
  decimalsSetting(),
  thresholdSetting({ unit: '°C', min: 0, max: 150, default: null, help: 'Empty: the values of the CPU temperature alert rule.' }),
  ...colorSettings([{ key: 'temp', label: 'Temperature' }], [V.line]),
  ...chartSettings({ variants: [V.line] }),
];

/** History key of the shown temperature: the substitute is recorded as the CPU package temperature. */
function historyKeyOf(gpu: GpuData | undefined): string | null {
  return gpu?.igpuTemp?.source === 'cpu-package' ? 'cpu.temp' : null;
}

function GpuTemp(p: WidgetRenderProps) {
  const { settings: s, variant, interactive } = p;
  const { gpu, ts, which } = useGpu(s);
  const th = useThresholds(s, 'thresholds', 'cpu.temp', FALLBACK);
  const opts = useMemo(() => formatOpts(s), [s]);
  const temp = useMemo(() => formatterFor('temp', s), [s]);
  const isLine = variant === V.line;
  // A passed-through GPU has no host-visible temperature; the substitute belongs to the integrated GPU.
  const value = which === 'dgpu' ? null : (gpu?.igpuTemp?.value ?? null);
  const key = historyKeyOf(gpu);

  const h = useSharedHistory<GpuData>(key ? [key] : [], p.range, { topic: 'gpu', extract: (d) => (key ? { [key]: d.igpuTemp?.value } : {}), enabled: isLine && !!key });
  useLiveReport(p.setLive, isLine ? h.live : true, isLine && !h.live ? h.fetchedAt : ts, GPU_SOURCE_MS, s.interval);
  const data = key ? h.series[key]?.avg : undefined;
  const series = useMemo(() => [{ key: 'temp', name: t('GPU temperature'), data: data ?? [], main: true }], [data]);

  if (isLine) {
    if (!gpu || (h.loading && !series[0].data.length)) return <WidgetSkeleton shape="chart" />;
    return (
      <DashChart
        series={series}
        range={p.range}
        settings={s}
        live={h.live}
        intervalMs={GPU_SOURCE_MS}
        stepMs={h.step}
        format={(v) => temp.text(v)}
        axisFormat={(v) => temp.parts(v).value}
        thresholds={thresholdLines(th)}
        interactive={interactive}
        setHeaderExtra={p.setHeaderExtra}
        ariaLabel={t('GPU temperature')}
      />
    );
  }

  if (!gpu) return <WidgetSkeleton shape="value" />;
  const tone = thresholdTone(value, th);
  const name = which === 'igpu' ? (gpu.igpu?.name ?? null) : (gpu.dgpu?.name ?? null);
  if (variant === V.gauge) return <TempRing value={value} th={th} center={<BigValue value={value} quantity="temp" format={opts} secondary tone={tone} />} sub={<SubLine className="text-center" parts={[name]} />} />;
  return <StatLayout value={<BigValue value={value} quantity="temp" format={opts} tone={tone} minCh={4} />} sub={<SubLine parts={[name]} />} />;
}

function TempRing({ value, th, center, sub }: { value: number | null; th: { warn?: number; crit?: number }; center: ReactNode; sub: ReactNode }) {
  const [ref, box] = useBox();
  return (
    <div className="flex h-full min-h-0 flex-col items-center gap-1">
      <div ref={ref} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <Ring value={value} warn={th.warn} crit={th.crit} size={ringRem(box, remPx())} center={center} />
      </div>
      <div className="w-full flex-none">{sub}</div>
    </div>
  );
}

export const gpuTemp: WidgetType = {
  type: 'gpu.temp',
  category: 'gpu',
  name: 'GPU Temperature',
  description: 'Temperature of the GPU.',
  icon: ThermometerSun,
  size: { w: 2, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: V.stat, label: 'Compact stat' },
    { value: V.gauge, label: 'Gauge' },
    { value: V.line, label: 'Line chart' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['gpu.igpu', 'sensors'],
  sourceLabel: 'GPU temperature',
  intervalMs: GPU_SOURCE_MS,
  defaultLink: '/hardware?tab=gpu',
  headerDefault: 'compact',
  keywords: ['gpu', 'temperature', 'temp', 'igpu', 'heat'],
  Component: GpuTemp,
};
