// Live Log Stream `log.stream` (spec §7.9): log rows as they arrive. Backfilled from /api/logs with the widget's
// filters, then fed by the `logs` stream. Filtering happens in the widget (the socket-wide setLogFilter is never
// used), so several streams with different filters work side by side.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { ErrorState } from '@/components/ui';
import { useDebounced } from '@/lib/hooks';
import { useStream } from '@/lib/live';
import { reducedMotion } from '@/lib/prefs';
import { t, tn } from '@/i18n';
import type { LogRow } from '@/shell/types';
import { useSharedApi } from '../../data/api';
import { EmptyNone, WidgetSkeleton } from '../common/blocks';
import { readBool, SECTION } from '../common/settings';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { useLiveReport, useReloadOnReconnect, useWidgetNav } from '../general/runtime';
import {
  anySourceAvailability,
  backfillPath,
  categoryOptions,
  groupRepeats,
  LOG_SOURCE_OPTIONS,
  LOG_SOURCES,
  makeFilter,
  mergeRows,
  rowEdgeStyle,
  rowLink,
  rowOrigin,
  rowPasses,
  rowTime,
  SEV_STYLE,
  SEVERITY_OPTIONS,
  SevLabel,
  type ShownRow,
} from './shared';

const VARIANTS = ['compact-rows', 'with-source-column', 'wrapped-messages'] as const;
/** Rows kept in memory per widget. */
const CAP = 300;
const BACKFILL = 150;
/** Live rows are applied in batches (the server flushes every 400 ms). */
const FLUSH_MS = 300;

const SETTINGS: SettingDef[] = [
  { key: 'minSeverity', tab: 'data', section: 'Filter', label: 'Minimum severity', control: { kind: 'select', options: SEVERITY_OPTIONS }, default: 'info' },
  { key: 'categories', tab: 'data', section: 'Filter', label: 'Categories', help: 'None selected = all categories.', control: { kind: 'multi', options: categoryOptions }, default: [] },
  { key: 'sources', tab: 'data', section: 'Filter', label: 'Sources', help: 'None selected = all sources.', control: { kind: 'multi', options: LOG_SOURCE_OPTIONS }, default: [] },
  { key: 'text', tab: 'data', section: 'Filter', label: 'Text filter', help: 'Rows must contain every word.', control: { kind: 'text', maxLength: 120 }, default: '' },
  { key: 'group', tab: 'data', section: SECTION.format, label: 'Group repeats ×n', control: { kind: 'toggle' }, default: true },
  { key: 'follow', tab: 'data', section: SECTION.format, label: 'Follow new rows', help: 'Keeps the newest row in view.', control: { kind: 'toggle' }, default: true },
];

function Row({ s, variant, onOpen, isNew }: { s: ShownRow; variant: string; onOpen?: () => void; isNew: boolean }) {
  const r = s.row;
  const st = SEV_STYLE[r.sev] ?? SEV_STYLE.INFO;
  const msgStyle = { color: st.msg, fontWeight: r.sev === 'CRITICAL' ? 500 : 400 };
  const count = s.count > 1 ? <span className="cc-count">×{s.count}</span> : <span />;
  const click = onOpen ? 'cursor-pointer hover:bg-surface-2' : '';
  if (variant === 'wrapped-messages')
    return (
      <div role="row" className={`flex flex-col gap-0.5 px-2.5 py-1 font-mono text-sm ${click} ${isNew ? 'cc-enter' : ''}`} style={rowEdgeStyle(r.sev)} onClick={onOpen}>
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="num text-fg-3">{rowTime(r.ts)}</span>
          <SevLabel sev={r.sev} />
          <span className="min-w-0 truncate text-fg-3">{rowOrigin(r)}</span>
          <span className="ml-auto flex-none">{count}</span>
        </div>
        <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]" style={msgStyle}>
          {r.message}
        </div>
      </div>
    );
  const withSource = variant === 'with-source-column';
  return (
    <div
      role="row"
      className={`grid h-[1.625rem] items-center gap-2 px-2.5 font-mono text-sm ${withSource ? 'grid-cols-[4.75rem_4.75rem_7rem_minmax(0,1fr)_auto] @max-[30rem]:grid-cols-[4.75rem_7rem_minmax(0,1fr)_auto]' : 'grid-cols-[4.75rem_4.75rem_minmax(0,1fr)_auto] @max-[24rem]:grid-cols-[4.75rem_minmax(0,1fr)_auto]'} ${click} ${isNew ? 'cc-enter' : ''}`}
      style={rowEdgeStyle(r.sev)}
      onClick={onOpen}
    >
      <span className="num text-xs text-fg-3">{rowTime(r.ts)}</span>
      <span className={withSource ? '@max-[30rem]:hidden' : '@max-[24rem]:hidden'}>
        <SevLabel sev={r.sev} />
      </span>
      {withSource && <span className="truncate text-xs text-fg-3">{rowOrigin(r)}</span>}
      <span className="truncate" style={msgStyle}>
        {r.message}
      </span>
      {count}
    </div>
  );
}

function LogStream({ settings, variant, interactive, navigable, setLive }: WidgetRenderProps) {
  // keyed by the filter values, so a frame that passes a new settings object each render does not refilter
  const filterSig = JSON.stringify([settings.minSeverity, settings.categories, settings.sources, settings.text]);
  const filter = useMemo(() => makeFilter(settings), [filterSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const group = readBool(settings.group, true);
  const follow = readBool(settings.follow, true);
  const go = useWidgetNav(navigable);

  // Backfill: newest rows matching the filter. The text filter is also sent to the full-text search (debounced
  // while the user types in the properties panel); rows are filtered again on the client.
  const q = useDebounced(typeof settings.text === 'string' ? settings.text : '', 400);
  const path = backfillPath(filter, BACKFILL, q);
  const back = useSharedApi<{ rows: LogRow[] }>(path, 0, { maxAgeMs: 15_000 });
  useReloadOnReconnect(back.reload);

  // Live rows: collected in a buffer and applied in batches.
  const [live, setLiveRows] = useState<LogRow[]>([]);
  const [fresh, setFresh] = useState<Set<number>>(() => new Set());
  const buf = useRef<LogRow[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  useEffect(() => {
    // a new filter starts over from its own backfill
    setLiveRows([]);
    buf.current = [];
  }, [path]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  useStream<LogRow>('logs', (r) => {
    if (!r || typeof r.id !== 'number' || !rowPasses(r, filterRef.current)) return;
    buf.current.push(r);
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const batch = buf.current;
      buf.current = [];
      if (!batch.length) return;
      setLiveRows((cur) => mergeRows(cur, batch, CAP));
      // animate only small batches (no motion storms)
      if (batch.length <= 5 && !reducedMotion()) setFresh(new Set(batch.map((x) => x.id)));
    }, FLUSH_MS);
  });
  useLiveReport(setLive, true, null);

  const rows = useMemo(() => {
    const base = (back.data?.rows ?? []).filter((r) => rowPasses(r, filter));
    // oldest first: the newest row is at the bottom, like a terminal
    return groupRepeats(mergeRows(base, live, CAP).reverse(), group);
  }, [back.data, live, filter, group]);

  // Follow: keep the bottom in view unless the user scrolled up (interactive only).
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [held, setHeld] = useState(0);
  const lastLen = useRef(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const added = Math.max(0, rows.length - lastLen.current);
    lastLen.current = rows.length;
    if (follow && (atBottom.current || !interactive)) {
      el.scrollTop = el.scrollHeight;
      setHeld(0);
    } else if (added) setHeld((n) => n + added);
  }, [rows, follow, interactive]);
  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    if (atBottom.current) setHeld(0);
  };
  const jump = () => {
    const el = box.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setHeld(0);
  };

  if (back.initial && !live.length) return <WidgetSkeleton shape="list" rows={6} />;
  if (back.error && !back.data && !live.length)
    return <ErrorState title={t('Log rows could not be loaded')} reason={back.error.message} onRetry={interactive ? back.reload : undefined} className="h-full" />;
  if (!rows.length) return <EmptyNone title={t('No log rows match the filter')} condition={t('Waiting for new entries …')} />;

  const v = (VARIANTS as readonly string[]).includes(variant) ? variant : VARIANTS[0];
  return (
    <div className="@container relative flex h-full min-h-0 flex-col">
      <div
        ref={box}
        role="table"
        aria-label={t('Live log stream')}
        aria-live="off"
        onScroll={interactive ? onScroll : undefined}
        className={`min-h-0 flex-1 ${interactive ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden'}`}
      >
        <div className="flex min-h-full flex-col justify-end">
          {rows.map((s) => (
            <Row key={s.key} s={s} variant={v} isNew={fresh.has(s.row.id)} onOpen={navigable ? () => go(rowLink(s.row)) : undefined} />
          ))}
        </div>
      </div>
      {interactive && held > 0 && (
        <button type="button" className="cc-pill absolute bottom-2 left-1/2 -translate-x-1/2 shadow-raised" data-tone="accent" onClick={jump}>
          {tn(held, '{n} new row', '{n} new rows')}
        </button>
      )}
    </div>
  );
}

export const logStream: WidgetType = {
  type: 'log.stream',
  category: 'logs',
  name: 'Live Log Stream',
  description: 'Log rows as they arrive.',
  icon: ScrollText,
  size: { w: 8, h: 5, minW: 4, minH: 3 },
  mobileH: 4,
  variants: [
    { value: 'compact-rows', label: 'Compact rows' },
    { value: 'with-source-column', label: 'With source column' },
    { value: 'wrapped-messages', label: 'Wrapped messages' },
  ],
  settings: SETTINGS,
  sources: LOG_SOURCES,
  sourceLabel: 'log pipeline',
  availability: anySourceAvailability(LOG_SOURCES),
  defaultLink: '/logs',
  keywords: ['log', 'syslog', 'tail', 'stream', 'messages'],
  Component: LogStream,
};
