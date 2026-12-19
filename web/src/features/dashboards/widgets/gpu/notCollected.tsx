// VRAM Usage `gpu.vram`, GPU Power Consumption `gpu.power`, GPU Fan Speed `gpu.fan` (spec §7.2, §7.4).
// Not collected on any server today ([backend]): the resolver returns 'not-collected' and the frame shows the hatched
// block with the reason and "Instead: …". Their settings and variants are complete, so a dashboard keeps them for a
// server or a version that collects the values; the content component is a placeholder until then.
import { Fan, MemoryStick, Zap } from 'lucide-react';
import { SOURCE_RANGES } from '../../data/range';
import { chartSettings, colorSettings, decimalsSetting, intervalSetting, rangeSetting, thresholdSetting } from '../common';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { GPU_SETTING, GPU_SOURCE_MS, NotCollectedValue } from './shared';

function NotCollected(p: WidgetRenderProps) {
  return <NotCollectedValue availability={p.availability} />;
}

// ---------------------------------------------------------------- VRAM

const VRAM_V = { bar: 'progress-bar', gauge: 'gauge', stat: 'compact-stat' } as const;
const VRAM_SETTINGS: SettingDef[] = [
  GPU_SETTING,
  {
    key: 'emphasis',
    tab: 'data',
    section: 'Display',
    label: 'Emphasis',
    control: { kind: 'segmented', options: [{ value: 'used', label: 'Used' }, { value: 'free', label: 'Free' }] },
    default: 'used',
  },
  intervalSetting(GPU_SOURCE_MS),
  decimalsSetting(),
  thresholdSetting({ unit: '%', min: 0, max: 100, default: null }),
];

export const gpuVram: WidgetType = {
  type: 'gpu.vram',
  category: 'gpu',
  name: 'VRAM Usage',
  description: 'Video memory in use.',
  icon: MemoryStick,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: VRAM_V.bar, label: 'Progress bar' },
    { value: VRAM_V.gauge, label: 'Gauge' },
    { value: VRAM_V.stat, label: 'Compact stat' },
  ],
  settings: VRAM_SETTINGS,
  sources: ['gpu.igpu'],
  sourceLabel: 'GPU memory',
  intervalMs: GPU_SOURCE_MS,
  defaultLink: '/hardware?tab=gpu',
  headerDefault: 'compact',
  keywords: ['vram', 'gpu', 'video memory', 'memory'],
  Component: NotCollected,
};

// ---------------------------------------------------------------- GPU power

const POWER_V = { stat: 'compact-stat', line: 'line-chart' } as const;
const POWER_SETTINGS: SettingDef[] = [
  GPU_SETTING,
  rangeSetting(SOURCE_RANGES.history, [POWER_V.line]),
  intervalSetting(GPU_SOURCE_MS),
  decimalsSetting(),
  ...colorSettings([{ key: 'power', label: 'Power' }], [POWER_V.line]),
  ...chartSettings({ variants: [POWER_V.line] }),
];

export const gpuPower: WidgetType = {
  type: 'gpu.power',
  category: 'gpu',
  name: 'GPU Power Consumption',
  description: 'Electrical power of the GPU.',
  icon: Zap,
  size: { w: 2, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: POWER_V.stat, label: 'Compact stat' },
    { value: POWER_V.line, label: 'Line chart' },
  ],
  settings: POWER_SETTINGS,
  ranges: [...SOURCE_RANGES.history],
  sources: ['gpu.igpu'],
  sourceLabel: 'GPU power',
  intervalMs: GPU_SOURCE_MS,
  defaultLink: '/hardware?tab=gpu',
  headerDefault: 'compact',
  keywords: ['gpu', 'power', 'watt', 'energy'],
  Component: NotCollected,
};

// ---------------------------------------------------------------- GPU fan

const FAN_V = { stat: 'compact-stat', gauge: 'gauge' } as const;
const FAN_SETTINGS: SettingDef[] = [
  GPU_SETTING,
  {
    key: 'unit',
    tab: 'data',
    section: 'Format',
    label: 'Unit',
    control: { kind: 'segmented', options: [{ value: 'rpm', label: 'RPM' }, { value: 'pct', label: '%' }] },
    default: 'rpm',
  },
  intervalSetting(),
  decimalsSetting(),
];

export const gpuFan: WidgetType = {
  type: 'gpu.fan',
  category: 'gpu',
  name: 'GPU Fan Speed',
  description: 'Fan speed of the GPU.',
  icon: Fan,
  size: { w: 2, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: FAN_V.stat, label: 'Compact stat (RPM or %)' },
    { value: FAN_V.gauge, label: 'Gauge' },
  ],
  settings: FAN_SETTINGS,
  sources: ['fans'],
  sourceLabel: 'GPU fan',
  defaultLink: '/hardware?tab=gpu',
  headerDefault: 'compact',
  keywords: ['gpu', 'fan', 'rpm', 'cooling'],
  Component: NotCollected,
};
