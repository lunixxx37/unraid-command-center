// GPU Usage `gpu.usage` (spec §7.4): utilisation of the GPU.
// Variants: compact stat · gauge · line chart · engine bars (Render, Video, …). Topic `gpu` (igpu, igpuQ);
// history `gpu.busy`, `gpu.eng.*`. Utilisation = busiest engine (intel_gpu_top); without the engine sampler only the
// clock is known (state Limited, reason from the payload). A passed-through GPU is blocked by the frame (§6.5).
import { useMemo, type ReactNode } from 'react';
import { Gpu } from 'lucide-react';
import { Bar, InfoNote, Ring, Sparkline } from '@/components/ui';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { GpuData } from '@/shell/types';
import { historyKey, useSharedHistory } from '../../data/history';
import { SOURCE_RANGES } from '../../data/range';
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
  rangeSetting,
  readStrings,
  SECTION,
  StatLayout,
  SubLine,
  WidgetSkeleton,
  type DashSeries,
} from '../common';
import type { Option, OptionsContext, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { cells12, formatOpts, remPx, ringRem, useBox, useLiveReport, useSparkHistory } from '../system/shared';
import { GPU_SETTING, GPU_SOURCE_MS, useGpu } from './shared';

const V = { stat: 'compact-stat', gauge: 'gauge', line: 'line-chart', bars: 'engine-bars' } as const;

/** Engines the integrated GPU reports now (names as intel_gpu_top delivers them, e.g. "Render/3D", "Video"). */
export function engineOptions(ctx: OptionsContext): Option[] {
  const eng = ctx.latest<GpuData>('gpu')?.igpu?.engines ?? {};
  return Object.keys(eng).map((k) => ({ value: k, label: k }));
}

const SETTINGS: SettingDef[] = [
  GPU_SETTING,
  {
    key: 'engines',
    tab: 'data',
    section: SECTION.source,
    label: 'Engines shown',
    help: 'Empty: all engines (bars) or the overall utilisation (chart).',
    control: { kind: 'multi', options: engineOptions, auto: true },
    default: [],
    when: forVariants([V.line, V.bars]),
  },
  rangeSetting(SOURCE_RANGES.history, [V.line]),
  intervalSetting(GPU_SOURCE_MS),
  decimalsSetting(),
  ...colorSettings([{ key: 'busy', label: 'Utilisation' }], [V.stat, V.line]),
  ...chartSettings({ variants: [V.line] }),
];

const extractBusy = (d: GpuData) => d.igpu?.busy;

function GpuUsage(p: WidgetRenderProps) {
  const { settings: s, variant, interactive } = p;
  const locale = useLocale();
  const { gpu, ts, igpu } = useGpu(s);
  const pct = useMemo(() => formatterFor('percent', s), [s]);
  const opts = useMemo(() => formatOpts(s), [s]);
  const cells = cells12(p.size);
  const isLine = variant === V.line;
  const chosen = readStrings(s.engines);
  const engines = useMemo(() => Object.entries(igpu?.engines ?? {}).filter(([k]) => !chosen.length || chosen.includes(k)), [igpu?.engines, chosen.join('\u0000')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chart: selected engines, else the overall utilisation.
  const engKeys = useMemo(() => chosen.map((k) => ({ name: k, key: historyKey('gpu.eng.', k) ?? `gpu.eng.${k}` })), [chosen.join('\u0000')]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => (engKeys.length ? engKeys.map((e) => e.key) : ['gpu.busy']), [engKeys]);
  const h = useSharedHistory<GpuData>(keys, p.range, {
    topic: 'gpu',
    extract: (d) => ({ 'gpu.busy': d.igpu?.busy, ...Object.fromEntries(Object.entries(d.igpu?.engines ?? {}).map(([k, v]) => [`gpu.eng.${k}`, v])) }),
    enabled: isLine,
  });
  const spark = useSparkHistory<GpuData>('gpu.busy', 'gpu', extractBusy, variant === V.stat && cells.w >= 3 && !!igpu);
  useLiveReport(p.setLive, isLine ? h.live : true, isLine && !h.live ? h.fetchedAt : ts, GPU_SOURCE_MS, s.interval);

  const series: DashSeries[] = useMemo(
    () => (engKeys.length ? engKeys.map((e, i) => ({ key: e.name, name: e.name, data: h.series[e.key]?.avg ?? [], main: i === 0 })) : [{ key: 'busy', name: t('GPU utilisation'), data: h.series['gpu.busy']?.avg ?? [], main: true }]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engKeys, h.series, locale],
  );

  const sriov = igpu && igpu.sriov > 0 && cells.h >= 3 ? <InfoNote>{t('Load from SR-IOV virtual functions may not be included.')}</InfoNote> : null;

  if (isLine) {
    if (h.loading && !series.some((x) => x.data.length)) return <WidgetSkeleton shape="chart" />;
    return (
      <div className="flex h-full min-h-0 flex-col gap-1.5">
        <DashChart
          series={series}
          range={p.range}
          settings={s}
          live={h.live}
          intervalMs={GPU_SOURCE_MS}
          stepMs={h.step}
          yMode="percent"
          format={(v) => pct.text(v)}
          axisFormat={(v) => `${Math.round(v)}`}
          interactive={interactive}
          setHeaderExtra={p.setHeaderExtra}
          ariaLabel={t('GPU utilisation')}
        />
        {sriov && <div className="flex-none">{sriov}</div>}
      </div>
    );
  }

  if (!gpu) return <WidgetSkeleton shape={variant === V.bars ? 'list' : 'value'} />;
  const busy = igpu?.busy ?? null;
  const naReason = igpu?.enginesState.state !== 'ok' ? (igpu?.enginesState.reason ?? t('GPU utilisation is not measured.')) : undefined;
  const value = <BigValue value={busy} quantity="percent" format={opts} minCh={4} naLabel={busy === null ? t('not measured') : undefined} naReason={busy === null ? naReason : undefined} />;
  const sub = <SubLine className="num" parts={[igpu ? t('Clock {v}', { v: f.ghz(igpu.freq.act) }) : null, igpu?.name ?? gpu.dgpu?.name ?? null]} />;

  if (variant === V.bars) {
    if (!engines.length) return <InfoNote>{naReason ?? t('The GPU reports no engines.')}</InfoNote>;
    return (
      <div className="flex h-full min-h-0 flex-col gap-1">
        <div className="min-h-0 flex-1">
          <FitRows
            items={engines}
            row={([k, v]) => (
              <ListRow
                key={k}
                name={k}
                value={pct.text(v)}
                aside={
                  <span className="block w-20">
                    <Bar value={v} />
                  </span>
                }
              />
            )}
          />
        </div>
        {sriov && <div className="flex-none">{sriov}</div>}
      </div>
    );
  }

  if (variant === V.gauge) return <GpuGauge value={busy} center={<BigValue value={busy} quantity="percent" format={opts} secondary />} sub={sub} />;

  return (
    <StatLayout
      value={value}
      aside={cells.w >= 3 && spark.length > 1 ? <Sparkline data={spark} percent color={1} intervalMs={GPU_SOURCE_MS} ariaLabel={t('GPU utilisation, last 3 minutes')} /> : undefined}
      sub={sub}
    />
  );
}

function GpuGauge({ value, center, sub }: { value: number | null; center: ReactNode; sub: ReactNode }) {
  const [ref, box] = useBox();
  return (
    <div className="flex h-full min-h-0 flex-col items-center gap-1">
      <div ref={ref} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <Ring value={value} size={ringRem(box, remPx())} center={center} />
      </div>
      <div className="w-full flex-none text-center">{sub}</div>
    </div>
  );
}

export const gpuUsage: WidgetType = {
  type: 'gpu.usage',
  category: 'gpu',
  name: 'GPU Usage',
  description: 'Utilisation of the GPU.',
  icon: Gpu,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: V.stat, label: 'Compact stat' },
    { value: V.gauge, label: 'Gauge' },
    { value: V.line, label: 'Line chart' },
    { value: V.bars, label: 'Engine bars' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['gpu.igpu', 'gpu.engines'],
  sourceLabel: 'integrated GPU',
  intervalMs: GPU_SOURCE_MS,
  defaultLink: '/hardware?tab=gpu',
  headerDefault: 'compact',
  keywords: ['gpu', 'igpu', 'graphics', 'transcoding', 'quick sync', 'engines'],
  Component: GpuUsage,
};
