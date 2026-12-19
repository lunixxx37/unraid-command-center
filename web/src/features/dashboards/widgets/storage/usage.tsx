// Disk Usage (sto.usage), spec §7.5: fill level per disk, pool or share.
// Variants: bar list · table (size, used, free) · fullest disk only. Thresholds default to each disk's own
// warning / critical levels from Unraid, else 80 % / 90 %. Parity rows read "no usage (parity)".
import { useMemo } from 'react';
import { ChartBarBig } from 'lucide-react';
import { Bar } from '@/components/ui';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import type { StorageData } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import type { Option, OptionsContext, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, decimalsSetting, EmptyNone, formatParts, intervalSetting, MoreLine, readDecimals, readThresholds, SECTION, StatLayout, SubLine, thresholdSetting, thresholdTone, useFitRows, WidgetSkeleton } from '../common';
import { Body, MaybeTip, NO_HOVER, readSelection, useReportLive } from '../network/kit';
import { fillPct, sortDisks, STORAGE_MS, storageGroups } from './kit';

type Scope = 'disks' | 'pools' | 'shares';

function selectionOptions(ctx: OptionsContext): Option[] {
  const st = ctx.latest<StorageData>('storage');
  if (!st) return [];
  return [
    ...sortDisks(st.disks).map((d) => ({ value: d.name, label: d.name, hint: 'disk' })),
    ...storageGroups(st).map((g) => ({ value: g.name, label: g.name, hint: 'pool' })),
    ...st.shares.map((s) => ({ value: s.name, label: s.name, hint: 'share' })),
  ];
}

const SETTINGS: SettingDef[] = [
  {
    key: 'scope',
    tab: 'data',
    section: SECTION.source,
    label: 'Scope',
    control: {
      kind: 'segmented',
      options: [
        { value: 'disks', label: 'Disks' },
        { value: 'pools', label: 'Pools' },
        { value: 'shares', label: 'Shares' },
      ],
    },
    default: 'disks',
  },
  { key: 'selection', tab: 'data', section: SECTION.source, label: 'Selection', help: 'Empty shows everything of the chosen scope.', control: { kind: 'multi', options: selectionOptions, auto: true }, default: [] },
  {
    key: 'sort',
    tab: 'data',
    section: SECTION.source,
    label: 'Sort by',
    control: {
      kind: 'segmented',
      options: [
        { value: 'fill', label: 'Fill' },
        { value: 'name', label: 'Name' },
      ],
    },
    default: 'name',
  },
  decimalsSetting(),
  intervalSetting(STORAGE_MS),
  thresholdSetting({ unit: '%', min: 0, max: 100, help: 'Empty: each disk\'s own levels from Unraid, else 80 % and 90 %.' }),
];

interface Item {
  key: string;
  name: string;
  meta?: string;
  size: number | null;
  used: number | null;
  free: number | null;
  pct: number | null;
  parity?: boolean;
  warn: number;
  crit: number;
}

function items(st: StorageData, scope: Scope, th: { warn?: number; crit?: number } | null): Item[] {
  const W = th?.warn;
  const C = th?.crit;
  if (scope === 'pools')
    return storageGroups(st).map((g) => ({ key: g.name, name: g.name, size: g.size, used: g.used, free: g.size - g.used, pct: g.pct, warn: W ?? 80, crit: C ?? 90 }));
  if (scope === 'shares')
    return st.shares.map((s) => {
      const size = s.used !== null && s.free !== null ? s.used + s.free : null;
      return { key: s.name, name: s.name, meta: s.pool ?? undefined, size, used: s.used, free: s.free, pct: size && s.used !== null ? (s.used / size) * 100 : null, warn: W ?? 80, crit: C ?? 90 };
    });
  return sortDisks(st.disks).map((d) => ({
    key: d.name,
    name: d.name,
    meta: d.pool ?? undefined,
    size: d.fsSize ?? d.size,
    used: d.fsUsed,
    free: d.fsFree ?? (d.fsSize !== null && d.fsUsed !== null ? d.fsSize - d.fsUsed : null),
    pct: fillPct(d),
    parity: d.role === 'Parity',
    warn: W ?? d.warnPct ?? 80,
    crit: C ?? d.critPct ?? 90,
  }));
}

function Usage({ settings, variant, interactive, setLive }: WidgetRenderProps) {
  const { data: st, ts } = useThrottledTopic<StorageData>('storage', settings.interval);
  useReportLive(setLive, true, ts, STORAGE_MS);
  const [fitRef, fits] = useFitRows();
  const scope: Scope = settings.scope === 'pools' || settings.scope === 'shares' ? settings.scope : 'disks';
  const decimals = readDecimals(settings.decimals);
  const th = readThresholds(settings.thresholds);
  const sel = readSelection(settings.selection);
  const sizeText = (v: number | null) => f.join(formatParts(v, 'size', { decimals }));
  const pctText = (v: number | null) => f.join(formatParts(v, 'percent', { decimals }));

  const list = useMemo(() => {
    if (!st) return [];
    let l = items(st, scope, th);
    if (sel) l = l.filter((i) => sel.includes(i.key));
    if (settings.sort === 'fill') l = [...l].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
    return l;
  }, [st, scope, th?.warn, th?.crit, sel?.join('|'), settings.sort]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!st) return <WidgetSkeleton shape={variant === 'fullest-disk-only' ? 'value' : 'list'} rows={5} />;
  if (!list.length) return <EmptyNone title={t('Nothing to show for this selection')} />;

  if (variant === 'fullest-disk-only') {
    const top = list.filter((i) => !i.parity && i.pct !== null).sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))[0];
    if (!top) return <EmptyNone title={t('No fill level reported')} />;
    return (
      <StatLayout
        label={top.name}
        value={<BigValue value={top.pct} quantity="percent" format={{ decimals }} tone={thresholdTone(top.pct, { warn: top.warn, crit: top.crit })} />}
        sub={
          <div className="flex flex-col gap-1.5">
            <Bar value={top.pct} warn={top.warn} crit={top.crit} ticks={[top.warn, top.crit]} />
            <SubLine parts={[t('{used} of {total}', { used: sizeText(top.used), total: sizeText(top.size) }), t('{size} free', { size: sizeText(top.free) })]} />
          </div>
        }
      />
    );
  }

  const room = fits;
  const n = list.length > room ? Math.max(0, room - 1) : room;
  const fill = (i: Item) =>
    i.parity ? (
      <span className="truncate text-xs text-fg-3">{t('no usage (parity)')}</span>
    ) : i.pct === null ? (
      <MaybeTip interactive={interactive} content={scope === 'shares' ? t('Unraid reports no size for this share.') : undefined}>
        <span className="text-xs text-fg-4">{f.DASH}</span>
      </MaybeTip>
    ) : (
      <Bar value={i.pct} warn={i.warn} crit={i.crit} ticks={[i.warn, i.crit]} />
    );

  if (variant === 'table') {
    return (
      <Body>
        <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
          <table className={`cc-table ${interactive ? '' : NO_HOVER} [&_td]:!h-[1.875rem]`} style={{ tableLayout: 'fixed' }}>
            <thead>
              <tr>
                <th scope="col">{t('Name')}</th>
                <th scope="col" className="r @max-[20rem]:hidden" style={{ width: '5rem', textAlign: 'right' }}>
                  {t('Size')}
                </th>
                <th scope="col" className="r" style={{ width: '5rem', textAlign: 'right' }}>
                  {t('Used')}
                </th>
                <th scope="col" className="r @max-[26rem]:hidden" style={{ width: '5rem', textAlign: 'right' }}>
                  {t('Free')}
                </th>
                <th scope="col" style={{ width: '4rem', textAlign: 'right' }}>
                  %
                </th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, Math.max(0, n - 1)).map((i) => (
                <tr key={i.key}>
                  <td title={interactive ? i.name : undefined}>{i.name}</td>
                  <td className="num @max-[20rem]:hidden" style={{ textAlign: 'right' }}>
                    {sizeText(i.size)}
                  </td>
                  <td className="num" style={{ textAlign: 'right' }}>
                    {i.parity ? f.DASH : sizeText(i.used)}
                  </td>
                  <td className="num @max-[26rem]:hidden" style={{ textAlign: 'right' }}>
                    {i.parity ? f.DASH : sizeText(i.free)}
                  </td>
                  <td className="num" style={{ textAlign: 'right', color: thresholdTone(i.pct, i) ? `var(--cc-${thresholdTone(i.pct, i)}-text)` : undefined }}>
                    {i.parity ? f.DASH : pctText(i.pct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <MoreLine n={list.length - Math.max(0, n - 1)} />
        </div>
      </Body>
    );
  }

  // Bar list
  return (
    <Body>
      <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
        <ul>
          {list.slice(0, n).map((i) => (
            <li key={i.key} className="grid h-[1.875rem] grid-cols-[minmax(3.5rem,30%)_minmax(2rem,1fr)_3rem] items-center gap-x-2.5 text-sm">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate text-fg-1">{i.name}</span>
                {i.meta && <span className="truncate text-2xs text-fg-3 @max-[18rem]:hidden">{i.meta}</span>}
              </span>
              {fill(i)}
              <span className="num text-right text-xs" style={{ color: i.parity || i.pct === null ? 'var(--cc-text-4)' : thresholdTone(i.pct, i) ? `var(--cc-${thresholdTone(i.pct, i)}-text)` : 'var(--cc-text-1)' }}>
                {i.parity ? f.DASH : pctText(i.pct)}
              </span>
            </li>
          ))}
        </ul>
        <MoreLine n={list.length - n} />
      </div>
    </Body>
  );
}

export const stoUsage: WidgetType = {
  type: 'sto.usage',
  category: 'storage',
  name: 'Disk Usage',
  description: 'Fill level per disk, pool or share.',
  icon: ChartBarBig,
  size: { w: 4, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: [
    { value: 'bar-list', label: 'Bar list' },
    { value: 'table', label: 'Table (size, used, free)' },
    { value: 'fullest-disk-only', label: 'Fullest disk only' },
  ],
  settings: SETTINGS,
  sources: ['storage.emhttp'],
  sourceLabel: 'Unraid disk state',
  intervalMs: STORAGE_MS,
  defaultLink: '/storage',
  keywords: ['disk', 'usage', 'fill', 'capacity', 'pool', 'share', 'free'],
  Component: Usage,
};
