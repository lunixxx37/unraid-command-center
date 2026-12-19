// Uptime `sys.uptime` (spec §7.3): time since boot. Variants: duration · boot date and time · both. Topic `cpu` (uptime).
import { Timer } from 'lucide-react';
import * as f from '@/lib/format';
import { t, tn } from '@/i18n';
import type { CpuData } from '@/shell/types';
import { useThrottledTopic } from '../../data/throttle';
import { formatSetting, intervalSetting, readEnum, SubLine, WidgetSkeleton } from '../common';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { useLiveReport } from './shared';

const V = { duration: 'duration', boot: 'boot-date-and-time', both: 'both' } as const;
const SOURCE_MS = 2000;
type Fmt = 'short' | 'long';

const SETTINGS: SettingDef[] = [
  formatSetting(
    [
      { value: 'short', label: 'Short ("3 d 4 h")' },
      { value: 'long', label: 'Long ("3 days 4 hours")' },
    ],
    'short',
  ),
  intervalSetting(SOURCE_MS),
];

/** "3 days 4 hours 12 minutes" (up to the three largest units; seconds only below one minute). */
export function longDuration(sec: number | null | undefined): string {
  if (!f.isNum(sec) || sec < 0) return f.DASH;
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (sec < 60) return tn(Math.floor(sec), '{n} second', '{n} seconds');
  const parts: string[] = [];
  if (d) parts.push(tn(d, '{n} day', '{n} days'));
  if (h || d) parts.push(tn(h, '{n} hour', '{n} hours'));
  parts.push(tn(m, '{n} minute', '{n} minutes'));
  return parts.slice(0, 3).join(' ');
}

function Uptime(p: WidgetRenderProps) {
  const { settings: s, variant } = p;
  const { data: cpu, ts } = useThrottledTopic<CpuData>('cpu', s.interval);
  useLiveReport(p.setLive, true, ts, SOURCE_MS, s.interval);
  const fmt = readEnum<Fmt>(s.format, ['short', 'long'], 'short');
  const up = cpu?.uptime ?? null;
  // Boot time rounded to the minute, so it does not jitter with the sampling time.
  const boot = up !== null && ts !== null ? Math.round((ts - up * 1000) / 60_000) * 60_000 : null;

  if (!cpu) return <WidgetSkeleton shape="value" />;
  const dur = fmt === 'long' ? longDuration(up) : f.duration(up);
  const bootText = boot === null ? f.DASH : `${f.date(boot)} ${f.timeShort(boot)}`;
  const oneRow = p.size.h <= 1;
  const big = fmt === 'long' ? 'text-xl' : 'text-2xl';

  if (variant === V.boot) {
    return (
      <div className={`flex h-full min-h-0 min-w-0 flex-col ${oneRow ? 'justify-center' : 'justify-end'}`}>
        <span className={`val num truncate tracking-tight text-fg-1 ${oneRow ? 'text-lg' : 'text-xl'}`}>{bootText}</span>
        {!oneRow && <SubLine parts={[t('booted')]} />}
      </div>
    );
  }
  return (
    <div className={`flex h-full min-h-0 min-w-0 flex-col ${oneRow ? 'justify-center' : 'justify-end'}`}>
      <span className={`val truncate tracking-tight text-fg-1 ${oneRow ? 'text-lg' : big}`}>{dur}</span>
      {variant === V.both && !oneRow && <SubLine className="num" parts={[t('since {time}', { time: bootText })]} />}
    </div>
  );
}

export const uptime: WidgetType = {
  type: 'sys.uptime',
  category: 'system',
  name: 'Uptime',
  description: 'Time since boot.',
  icon: Timer,
  size: { w: 2, h: 2, minW: 2, minH: 1 },
  mobileH: 2,
  variants: [
    { value: V.duration, label: 'Duration' },
    { value: V.boot, label: 'Boot date and time' },
    { value: V.both, label: 'Both' },
  ],
  settings: SETTINGS,
  sources: ['cpu'],
  sourceLabel: 'system uptime',
  intervalMs: SOURCE_MS,
  defaultLink: '/hardware',
  headerDefault: 'compact',
  keywords: ['uptime', 'boot', 'restart', 'running since'],
  Component: Uptime,
};
