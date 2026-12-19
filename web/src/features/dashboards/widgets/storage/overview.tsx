// Storage Overview (sto.overview), spec §7.5: fill level of the array and every pool.
// Variants: fill bars per array / pool · capacity stat (used of total) · split bar by share. Unraid reports a size
// per share only after "Compute" in its UI, so the share split is usually not possible and says so (hatched).
import { useMemo } from 'react';
import { HardDrive } from 'lucide-react';
import { Bar, Pill, Unavailable } from '@/components/ui';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import type { StorageData } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, decimalsSetting, EmptyNone, formatParts, intervalSetting, readDecimals, SECTION, StatLayout, SubLine, WidgetSkeleton } from '../common';
import { Body, MaybeTip, readSelection, Split, useReportLive } from '../network/kit';
import { poolOptions, STORAGE_MS, storageGroups } from './kit';

const SETTINGS: SettingDef[] = [
  { key: 'pools', tab: 'data', section: SECTION.source, label: 'Pools included', control: { kind: 'multi', options: poolOptions, auto: true }, default: [] },
  { key: 'showFree', tab: 'data', section: 'Content', label: 'Show free instead of used', control: { kind: 'toggle' }, default: false },
  { key: 'parityPill', tab: 'data', section: 'Content', label: 'Show parity pill', control: { kind: 'toggle' }, default: true },
  decimalsSetting(),
  intervalSetting(STORAGE_MS),
];

function ParityPill({ st, interactive }: { st: StorageData; interactive: boolean }) {
  const p = st.parity;
  const parity = st.disks.filter((d) => d.role === 'Parity');
  if (p.running)
    return (
      <Pill tone="info" icon={false}>
        {t('Parity check {pct}', { pct: f.pct(p.progressPct) })}
      </Pill>
    );
  if (!parity.length) return null;
  const bad = parity.some((d) => d.status !== 'DISK_OK') || st.array.invalid > 0 || st.array.disabled > 0;
  return bad ? (
    <MaybeTip interactive={interactive} content={t('{disabled} disabled · {invalid} invalid', { disabled: st.array.disabled, invalid: st.array.invalid })}>
      <span>
        <Pill tone="warn">{t('Parity not valid')}</Pill>
      </span>
    </MaybeTip>
  ) : (
    <Pill tone="ok">{t('Parity valid')}</Pill>
  );
}

function StorageOverview({ settings, variant, interactive, setLive }: WidgetRenderProps) {
  const { data: st, ts } = useThrottledTopic<StorageData>('storage', settings.interval);
  useReportLive(setLive, true, ts, STORAGE_MS);
  const decimals = readDecimals(settings.decimals);
  const sel = readSelection(settings.pools);
  const selKey = sel?.join('|') ?? '';
  const groups = useMemo(() => (st ? storageGroups(st).filter((g) => !sel || sel.includes(g.name)) : []), [st, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const showFree = settings.showFree === true;

  if (!st) return <WidgetSkeleton shape={variant === 'capacity-stat' ? 'value' : 'list'} rows={3} />;
  const pill = settings.parityPill !== false ? <ParityPill st={st} interactive={interactive} /> : null;
  if (!groups.length) return <EmptyNone title={t('No array or pool with a size')} />;
  const size = groups.reduce((a, g) => a + g.size, 0);
  const used = groups.reduce((a, g) => a + g.used, 0);
  const pct = size ? (used / size) * 100 : null;
  const sizeText = (v: number) => f.join(formatParts(v, 'size', { decimals }));

  if (variant === 'capacity-stat') {
    return (
      <StatLayout
        label={groups.length === 1 ? groups[0].name : groups.map((g) => g.name).join(' · ')}
        pill={pill}
        value={
          <span className="flex min-w-0 items-baseline gap-2">
            <BigValue value={showFree ? size - used : used} quantity="size" format={{ decimals }} />
            <span className="num truncate text-sm text-fg-3">{showFree ? t('free of {total}', { total: sizeText(size) }) : t('of {total}', { total: sizeText(size) })}</span>
          </span>
        }
        sub={
          <div className="flex flex-col gap-1.5">
            <Bar value={pct} warn={80} crit={90} />
            <SubLine parts={[t('{pct} used', { pct: f.pct(pct) }), t('{size} free', { size: sizeText(size - used) })]} />
          </div>
        }
      />
    );
  }

  if (variant === 'split-bar-by-share') {
    const shares = st.shares.filter((s) => s.used !== null && s.used > 0).sort((a, b) => (b.used ?? 0) - (a.used ?? 0));
    if (!shares.length)
      return (
        <Body className="justify-center">
          <Unavailable compact title={t('Size per share · not reported')} reason={t('Unraid computes the size per share only on request (Shares › Compute). The status file only contains the usage of the target disks, so no per-share value is shown here.')} />
        </Body>
      );
    const shown = shares.slice(0, 6);
    const rest = shares.slice(6).reduce((a, s) => a + (s.used ?? 0), 0);
    const parts = [
      ...shown.map((s, i) => ({ value: s.used ?? 0, color: `var(--cc-series-${(i % 8) + 1})`, label: `${s.name} · ${sizeText(s.used ?? 0)}` })),
      ...(rest ? [{ value: rest, color: 'var(--cc-text-4)', label: `${t('Others')} · ${sizeText(rest)}` }] : []),
    ];
    return (
      <Body>
        <div className="flex flex-none items-baseline justify-between gap-2">
          <span className="num text-sm text-fg-1">{t('{used} of {total}', { used: sizeText(used), total: sizeText(size) })}</span>
          {pill}
        </div>
        <Split interactive={interactive} height="0.75rem" className="mt-2 flex-none" total={size} parts={parts} />
        <ul className="mt-2 min-h-0 flex-1 overflow-hidden">
          {parts.map((p) => (
            <li key={p.label} className="flex h-6 items-center gap-2 text-xs">
              <span className="size-2.5 flex-none rounded-[2px]" style={{ background: p.color }} />
              <span className="truncate text-fg-2">{p.label}</span>
            </li>
          ))}
        </ul>
      </Body>
    );
  }

  // Fill bars per array / pool
  return (
    <Body>
      {pill && <div className="mb-1.5 flex flex-none justify-end">{pill}</div>}
      <div className="grid min-h-0 flex-1 auto-rows-[1.875rem] grid-cols-[minmax(3rem,auto)_minmax(2rem,1fr)_auto] content-start items-center gap-x-2.5 overflow-hidden text-sm">
        {groups.map((g) => (
          <div key={g.name} className="contents">
            <span className="truncate text-fg-2">{g.name}</span>
            <MaybeTip interactive={interactive} content={t('{used} of {total}', { used: sizeText(g.used), total: sizeText(g.size) })}>
              <span className="block">
                <Bar value={g.pct} warn={80} crit={90} ticks={[80, 90]} />
              </span>
            </MaybeTip>
            <span className="num text-right text-xs text-fg-1">{showFree ? t('{size} free', { size: sizeText(g.size - g.used) }) : f.pct(g.pct)}</span>
          </div>
        ))}
      </div>
    </Body>
  );
}

export const stoOverview: WidgetType = {
  type: 'sto.overview',
  category: 'storage',
  name: 'Storage Overview',
  description: 'Fill level of the array and every pool.',
  icon: HardDrive,
  size: { w: 4, h: 3, minW: 3, minH: 2 },
  mobileH: 4,
  variants: [
    { value: 'fill-bars', label: 'Fill bars per array / pool' },
    { value: 'capacity-stat', label: 'Capacity stat (used of total)' },
    { value: 'split-bar-by-share', label: 'Split bar by share' },
  ],
  settings: SETTINGS,
  sources: ['storage.emhttp'],
  sourceLabel: 'Unraid disk state',
  intervalMs: STORAGE_MS,
  defaultLink: '/storage',
  keywords: ['storage', 'array', 'pool', 'capacity', 'fill', 'used', 'free', 'parity'],
  Component: StorageOverview,
};
