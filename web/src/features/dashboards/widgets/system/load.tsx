// System Load `sys.load` (spec §7.3): load average over time.
// Variants: line chart (1-minute load) · three values 1 · 5 · 15 · compact stat. Topic `cpu` (load), history `load.1`.
// Limited by design: history exists for the 1-minute load only; the chart variant says so in a footer sentence.
import { useMemo } from 'react';
import { Activity } from 'lucide-react';
import { InfoNote, Sparkline } from '@/components/ui';
import { t, tn, useLocale } from '@/i18n';
import type { CpuData } from '@/shell/types';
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
  SECTION,
  StatLayout,
  SubLine,
  thresholdLines,
  thresholdSetting,
  thresholdTone,
  useThresholds,
  WidgetSkeleton,
} from '../common';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { cells12, formatOpts, useLiveReport, useSparkHistory } from './shared';

const V = { line: 'line-chart', three: 'three-values', stat: 'compact-stat' } as const;
const SOURCE_MS = 2000;

const SETTINGS: SettingDef[] = [
  { key: 'perThread', tab: 'data', section: SECTION.source, label: 'Per thread', help: 'Divides the load by the number of threads (1.0 = every thread busy).', control: { kind: 'toggle' }, default: false },
  rangeSetting(SOURCE_RANGES.history, [V.line]),
  intervalSetting(SOURCE_MS),
  decimalsSetting(),
  thresholdSetting({ help: 'Drawn as a dashed line in the chart and colours the value.' }),
  ...colorSettings([{ key: 'load', label: 'Load (1 min)' }], [V.line, V.stat]),
  ...chartSettings({ variants: [V.line] }),
];

const extractLoad = (d: CpuData) => d.load?.[0];

function SystemLoad(p: WidgetRenderProps) {
  const { settings: s, variant, interactive } = p;
  const locale = useLocale();
  const isLine = variant === V.line;
  const { data: cpu, ts } = useThrottledTopic<CpuData>('cpu', s.interval);
  const th = useThresholds(s);
  const opts = useMemo(() => formatOpts(s), [s]);
  const num = useMemo(() => formatterFor('number', s), [s]);
  const perThread = readBool(s.perThread, false);
  const threads = cpu?.threads || 0;
  const div = perThread && threads ? threads : 1;
  const cells = cells12(p.size);

  const h = useSharedHistory<CpuData>(['load.1'], p.range, { topic: 'cpu', extract: (d) => ({ 'load.1': d.load?.[0] }), enabled: isLine });
  const spark = useSparkHistory<CpuData>('load.1', 'cpu', extractLoad, variant === V.stat && cells.w >= 3);
  useLiveReport(p.setLive, isLine ? h.live : true, isLine && !h.live ? h.fetchedAt : ts, SOURCE_MS, s.interval);

  const data = h.series['load.1']?.avg;
  const series = useMemo(() => [{ key: 'load', name: t('Load (1 min)'), data: (data ?? []).map(([x, v]) => [x, v === null ? null : v / div] as Pt), main: true }], [data, div, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLine) {
    if (h.loading && !series[0].data.length) return <WidgetSkeleton shape="chart" />;
    return (
      <div className="flex h-full min-h-0 flex-col gap-1.5">
        <DashChart
          series={series}
          range={p.range}
          settings={s}
          live={h.live}
          intervalMs={SOURCE_MS}
          stepMs={h.step}
          format={(v) => num.text(v)}
          thresholds={thresholdLines(th)}
          interactive={interactive}
          setHeaderExtra={p.setHeaderExtra}
          ariaLabel={t('System load (1-minute average)')}
        />
        {cells.h >= 3 && (
          <div className="flex-none">
            <InfoNote>{t('History is recorded for the 1-minute load only.')}</InfoNote>
          </div>
        )}
      </div>
    );
  }

  if (!cpu) return <WidgetSkeleton shape="value" />;
  const load = cpu.load ? cpu.load.map((v) => v / div) : null;
  const threadsLine = threads ? (perThread ? t('per thread · {n} threads', { n: threads }) : tnThreads(threads)) : null;

  if (variant === V.three) {
    const labels = [t('1 min'), t('5 min'), t('15 min')];
    return (
      <div className="@container flex h-full min-h-0 flex-col justify-end gap-1">
        <div className="grid grid-cols-3 gap-3">
          {labels.map((label, i) => (
            <div key={label} className="flex min-w-0 flex-col">
              <BigValue value={load?.[i] ?? null} quantity="number" format={opts} secondary={i > 0} tone={thresholdTone(load?.[i], th)} />
              <span className="label-micro truncate">{label}</span>
            </div>
          ))}
        </div>
        {threadsLine && <SubLine parts={[threadsLine]} />}
      </div>
    );
  }

  return (
    <StatLayout
      value={<BigValue value={load?.[0] ?? null} quantity="number" format={opts} tone={thresholdTone(load?.[0], th)} minCh={4} />}
      aside={cells.w >= 3 && spark.length > 1 ? <Sparkline data={perThread && threads ? spark.map((v) => (v === null ? null : v / threads)) : spark} color={1} ariaLabel={t('System load, last 2 minutes')} /> : undefined}
      sub={<SubLine className="num" parts={[`5 min ${num.text(load?.[1])}`, `15 min ${num.text(load?.[2])}`, threadsLine]} />}
    />
  );
}

const tnThreads = (n: number) => tn(n, '{n} thread', '{n} threads');

export const systemLoad: WidgetType = {
  type: 'sys.load',
  category: 'system',
  name: 'System Load',
  description: 'Load average over time.',
  icon: Activity,
  size: { w: 6, h: 4, minW: 4, minH: 3 },
  mobileH: 4,
  variants: [
    { value: V.line, label: 'Line chart' },
    { value: V.three, label: 'Three values 1 · 5 · 15' },
    { value: V.stat, label: 'Compact stat' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['cpu'],
  sourceLabel: 'load average',
  intervalMs: SOURCE_MS,
  defaultLink: '/hardware',
  keywords: ['load', 'loadavg', 'cpu', 'average'],
  Component: SystemLoad,
};

