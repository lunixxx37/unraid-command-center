// Shared parts of the GPU widgets (spec §7.4): the GPU select (setting 'gpu': 'auto' | 'igpu' | 'dgpu', the values the
// availability resolver reads), the throttled GPU payload and the content shown when a GPU value is not collected.
import { NaValue } from '@/components/ui';
import { t } from '@/i18n';
import type { GpuData } from '@/shell/types';
import { knownGpus, selectGpu, type GpuChoice } from '../availability';
import { availabilityReason, SECTION } from '../common';
import { useThrottledTopic } from '../../data/throttle';
import type { Option, OptionsContext, SettingDef, WidgetRenderProps } from '../types';

export const GPU_SOURCE_MS = 3000;
export const GPU_CHOICES = ['auto', 'igpu', 'dgpu'] as const;

/** GPU options: Automatic, then the GPUs the host reports (a passed-through card names its VM). */
export function gpuOptions(ctx: OptionsContext): Option[] {
  const known = knownGpus(ctx.latest<GpuData>('gpu'));
  const named = new Map(known.map((g) => [g.value, g]));
  const label = (v: GpuChoice, generic: string) => {
    const g = named.get(v);
    if (!g) return generic;
    const base = `${generic}${g.name ? ` · ${g.name}` : ''}`;
    return g.vm ? `${base} · VM ${g.vm}` : base;
  };
  return [
    { value: 'auto', label: 'Automatic', hint: 'The first GPU with telemetry.' },
    { value: 'igpu', label: label('igpu', 'iGPU'), disabled: !named.has('igpu') && known.length > 0 },
    { value: 'dgpu', label: label('dgpu', 'dGPU'), disabled: !named.has('dgpu') && known.length > 0 },
  ];
}

/** D: GPU (§7.4). Offered on every GPU widget; with a single GPU "Automatic" is that GPU. */
export const GPU_SETTING: SettingDef = {
  key: 'gpu',
  tab: 'data',
  section: SECTION.source,
  label: 'GPU',
  help: 'A GPU passed through to a VM can be chosen; it shows the VM it belongs to.',
  control: { kind: 'select', options: gpuOptions },
  default: 'auto',
};

/** GPU payload (throttled by the widget's Update interval) and the GPU the widget shows. */
export function useGpu(settings: Record<string, unknown>) {
  const { data, ts } = useThrottledTopic<GpuData>('gpu', settings.interval);
  const which = selectGpu(data, settings.gpu);
  return { gpu: data, ts, which, igpu: which === 'igpu' ? (data?.igpu ?? null) : null };
}

/**
 * Content of a widget whose value the Command Center does not collect (VRAM, GPU power, GPU fan; §7.2). The frame
 * normally shows the hatched block instead; this only renders if a later source reports the value as usable before
 * the widget learns to read it.
 */
export function NotCollectedValue({ availability }: Pick<WidgetRenderProps, 'availability'>) {
  return (
    <div className="flex h-full min-h-0 items-end">
      <NaValue size="xl" label={t('Not collected yet')} reason={availabilityReason(availability)} />
    </div>
  );
}
