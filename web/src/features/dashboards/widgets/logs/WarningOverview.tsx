// Warning Overview `log.warnings` (spec §7.9): warnings by origin, from /api/logs/stats of the period
// (bars per category, total count) and /api/logs (latest warning rows).
import { useMemo } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Dot, ErrorState } from '@/components/ui';
import { RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import { t, tn } from '@/i18n';
import { catLabel } from '@/pages/logs/model';
import type { LogRow } from '@/shell/types';
import { useSharedApi } from '../../data/api';
import { historyRange, rangeLabel, rangeRefreshMs, SOURCE_RANGES } from '../../data/range';
import { EmptyOk, WidgetSkeleton } from '../common/blocks';
import { FitRows, FitTopList } from '../common/lists';
import { rangeSetting } from '../common/settings';
import { BigValue } from '../common/values';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { useWidgetNav } from '../general/runtime';
import { anySourceAvailability, categoryOptions, LOG_SOURCES, readCategories, rowLink, rowOrigin, rowTime, useLogStats } from './shared';

const SETTINGS: SettingDef[] = [
  { ...rangeSetting(SOURCE_RANGES.logs), label: 'Period' },
  { key: 'categories', tab: 'data', section: 'Filter', label: 'Categories', help: 'None selected = all categories.', control: { kind: 'multi', options: categoryOptions }, default: [] },
];

function WarningOverview({ settings, variant, range, interactive, navigable }: WidgetRenderProps) {
  const r = historyRange(range);
  const cats = useMemo(() => readCategories(settings.categories), [settings.categories]);
  const go = useWidgetNav(navigable);
  const stats = useLogStats(r);
  const isList = variant === 'list';
  const listPath = isList ? `/logs?sev=WARNING&limit=50${cats.length ? `&cat=${[...cats].sort().join(',')}` : ''}` : null;
  const rowsApi = useSharedApi<{ rows: LogRow[] }>(listPath, rangeRefreshMs(r));

  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of stats.data?.byCat ?? []) {
      if (c.severity !== 2 || (cats.length && !cats.includes(c.category))) continue;
      m.set(c.category, (m.get(c.category) ?? 0) + c.n);
    }
    return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n);
  }, [stats.data, cats]);
  const total = byCat.reduce((s, x) => s + x.n, 0);

  const now = Date.now();
  const from = now - RANGE_MS[r];
  const rows = useMemo(() => (rowsApi.data?.rows ?? []).filter((x) => (x.lastTs ?? x.ts) >= from), [rowsApi.data, Math.floor(from / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps

  const api = isList ? rowsApi : stats;
  if (api.initial) return <WidgetSkeleton shape={variant === 'count' ? 'value' : 'list'} />;
  if (api.error && !api.data) return <ErrorState title={t('Warnings could not be loaded')} reason={api.error.message} onRetry={interactive ? api.reload : undefined} className="h-full" />;
  if (isList ? !rows.length : !total) return <EmptyOk title={t('No warnings in the last {range}', { range: rangeLabel(r) })} />;

  if (variant === 'count')
    return (
      <div className="flex h-full min-h-0 flex-col justify-end gap-1">
        <div className="flex min-w-0 items-end gap-2">
          <BigValue value={total} quantity="count" minCh={2} />
          <span className="pb-1 text-sm text-fg-3">{tn(total, 'warning in {range}', 'warnings in {range}', { range: rangeLabel(r) })}</span>
        </div>
        {byCat[0] && (
          <div className="truncate text-xs text-fg-3">
            {t('Most from {category}', { category: catLabel(byCat[0].key) })} · <span className="num">{f.count(byCat[0].n)}</span>
          </div>
        )}
      </div>
    );

  if (isList)
    return (
      <FitRows
        items={rows}
        row={(x) => (
          <li
            key={x.id}
            className={`grid h-[1.875rem] grid-cols-[4.75rem_auto_minmax(0,1fr)_auto] items-center gap-2.5 text-sm ${navigable ? 'cursor-pointer hover:bg-surface-2' : ''}`}
            onClick={navigable ? () => go(rowLink(x)) : undefined}
          >
            <span className="num text-xs text-fg-3">{rowTime(x.lastTs ?? x.ts, now)}</span>
            <Dot tone="warn" />
            <span className="min-w-0 truncate text-fg-1">
              <span className="num mr-1.5 text-xs text-fg-3">{rowOrigin(x)}</span>
              {x.message}
            </span>
            {x.count > 1 ? <span className="cc-count">×{x.count}</span> : <span />}
          </li>
        )}
      />
    );

  return (
    <FitTopList
      items={byCat}
      name={(x) => catLabel(x.key)}
      value={(x) => x.n}
      display={(x) => f.count(x.n)}
      color="var(--cc-warn)"
      max={12}
      onClick={navigable ? (x) => go(`/logs?cat=${encodeURIComponent(x.key)}&sev=WARNING`) : undefined}
    />
  );
}

export const warningOverview: WidgetType = {
  type: 'log.warnings',
  category: 'logs',
  name: 'Warning Overview',
  description: 'Warnings by origin.',
  icon: TriangleAlert,
  size: { w: 4, h: 3, minW: 3, minH: 2 },
  mobileH: 4,
  variants: [
    { value: 'bars-by-category', label: 'Bars by category' },
    { value: 'count', label: 'Count' },
    { value: 'list', label: 'List' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.logs],
  sources: LOG_SOURCES,
  sourceLabel: 'log statistics',
  availability: anySourceAvailability(LOG_SOURCES),
  defaultLink: '/logs?sev=WARNING',
  keywords: ['warnings', 'log', 'categories'],
  Component: WarningOverview,
};
