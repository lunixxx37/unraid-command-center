// Critical Errors `log.critical` (spec §7.9): errors that need attention. Rows from /api/logs (newest first, kept
// within the period) plus live rows from the `logs` stream; the count comes from /api/logs/stats of the period.
import { useMemo, useRef, useState } from 'react';
import { OctagonAlert } from 'lucide-react';
import { Count, Dot, ErrorState } from '@/components/ui';
import { useStream } from '@/lib/live';
import { RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import { t, tn } from '@/i18n';
import type { LogRow } from '@/shell/types';
import { useSharedApi } from '../../data/api';
import { historyRange, rangeLabel, rangeRefreshMs, SOURCE_RANGES } from '../../data/range';
import { EmptyOk, WidgetSkeleton } from '../common/blocks';
import { FitRows } from '../common/lists';
import { rangeSetting } from '../common/settings';
import { BigValue } from '../common/values';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { useHeaderSlot, useLiveReport, useReloadOnReconnect, useWidgetNav } from '../general/runtime';
import { anySourceAvailability, LOG_SOURCES, mergeRows, rowLink, rowOrigin, rowTime, useLogStats } from './shared';

const SETTINGS: SettingDef[] = [
  {
    key: 'severities',
    tab: 'data',
    section: 'Filter',
    label: 'Severities',
    control: {
      kind: 'segmented',
      options: [
        { value: 'error-critical', label: 'ERROR and CRITICAL' },
        { value: 'critical', label: 'CRITICAL only' },
      ],
    },
    default: 'error-critical',
  },
  { ...rangeSetting(SOURCE_RANGES.logs), label: 'Period' },
];

function CriticalErrors({ settings, variant, range, interactive, navigable, setLive, setHeaderExtra }: WidgetRenderProps) {
  const critOnly = settings.severities === 'critical';
  const minSev = critOnly ? 4 : 3;
  const r = historyRange(range);
  const go = useWidgetNav(navigable);

  const rowsApi = useSharedApi<{ rows: LogRow[] }>(`/logs?sev=${critOnly ? 'CRITICAL' : 'ERROR,CRITICAL'}&limit=50`, rangeRefreshMs(r));
  const stats = useLogStats(r);
  useReloadOnReconnect(rowsApi.reload);

  const [live, setLiveRows] = useState<LogRow[]>([]);
  const minRef = useRef(minSev);
  minRef.current = minSev;
  useStream<LogRow>('logs', (row) => {
    if (!row || typeof row.id !== 'number' || row.severity < minRef.current) return;
    setLiveRows((cur) => mergeRows(cur, [row], 60));
  });
  useLiveReport(setLive, true, null);

  const now = Date.now();
  const from = now - RANGE_MS[r];
  const rows = useMemo(() => mergeRows(rowsApi.data?.rows ?? [], live, 60).filter((x) => x.severity >= minSev && (x.lastTs ?? x.ts) >= from), [rowsApi.data, live, minSev, Math.floor(from / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = useMemo(() => {
    if (!stats.data) return null;
    let n = 0;
    for (const c of stats.data.byCat) if (c.severity >= minSev) n += c.n;
    // rows that arrived after the statistics were fetched
    const since = stats.ts ?? 0;
    for (const x of live) if (x.ts > since) n += Math.max(1, x.count);
    return n;
  }, [stats.data, stats.ts, live, minSev]);

  const showPill = variant === 'list' && count !== null && count > 0;
  useHeaderSlot(setHeaderExtra, showPill ? <Count n={f.count(count)} tone="crit" /> : null, showPill ? String(count) : '');

  if ((rowsApi.initial || stats.initial) && !live.length) return <WidgetSkeleton shape={variant === 'list' ? 'list' : 'value'} />;
  if (rowsApi.error && !rowsApi.data) return <ErrorState title={t('Errors could not be loaded')} reason={rowsApi.error.message} onRetry={interactive ? rowsApi.reload : undefined} className="h-full" />;
  const total = count ?? rows.length;
  if (!total && !rows.length) return <EmptyOk title={t('No critical errors in the last {range}', { range: rangeLabel(r) })} />;

  const row = (x: LogRow) => (
    <li
      key={x.id}
      className={`grid h-[1.875rem] grid-cols-[4.75rem_auto_minmax(0,1fr)_auto] items-center gap-2.5 text-sm ${navigable ? 'cursor-pointer hover:bg-surface-2' : ''}`}
      onClick={navigable ? () => go(rowLink(x)) : undefined}
    >
      <span className="num text-xs text-fg-3">{rowTime(x.lastTs ?? x.ts, now)}</span>
      <Dot tone="crit" />
      <span className="min-w-0 truncate text-fg-1">
        <span className="num mr-1.5 text-xs text-fg-3">{rowOrigin(x)}</span>
        {x.message}
      </span>
      {x.count > 1 ? <span className="cc-count">×{x.count}</span> : <span />}
    </li>
  );

  if (variant === 'count' || variant === 'count-with-the-latest-entry') {
    const latest = rows[0];
    return (
      <div className="@container flex h-full min-h-0 flex-col justify-end gap-1.5">
        <div className="flex min-w-0 items-end gap-2">
          <BigValue value={total} quantity="count" tone={total > 0 ? 'crit' : undefined} minCh={2} />
          <span className="pb-1 text-sm text-fg-3">{tn(total, 'error in {range}', 'errors in {range}', { range: rangeLabel(r) })}</span>
        </div>
        {variant === 'count-with-the-latest-entry' && latest && (
          <div className="min-w-0 border-t border-line-1 pt-1.5 @max-[14rem]:hidden">
            <ul>{row(latest)}</ul>
          </div>
        )}
      </div>
    );
  }
  return <FitRows items={rows} row={row} />;
}

export const criticalErrors: WidgetType = {
  type: 'log.critical',
  category: 'logs',
  name: 'Critical Errors',
  description: 'Errors that need attention.',
  icon: OctagonAlert,
  size: { w: 4, h: 4, minW: 3, minH: 2 },
  mobileH: 4,
  variants: [
    { value: 'list', label: 'List' },
    { value: 'count', label: 'Count' },
    { value: 'count-with-the-latest-entry', label: 'Count with the latest entry' },
  ],
  settings: SETTINGS,
  ranges: [...SOURCE_RANGES.logs],
  sources: LOG_SOURCES,
  sourceLabel: 'log pipeline',
  availability: anySourceAvailability(LOG_SOURCES),
  defaultLink: '/logs?sev=ERROR,CRITICAL',
  keywords: ['errors', 'critical', 'log', 'problems'],
  Component: CriticalErrors,
};
