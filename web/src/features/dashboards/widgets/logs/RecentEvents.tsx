// Recent Events `log.events` (spec §7.9, §6.6): important events in plain language. Live from the `events`
// stream; backfilled from /api/logs (log and container log events) and the /api/alerts history. Container state
// changes have no history endpoint: when that kind is selected the footer says since when they are listed.
import { useMemo, useRef, useState } from 'react';
import { History } from 'lucide-react';
import { EventLine } from '@/components/domain/Events';
import { ErrorState } from '@/components/ui';
import { useStream } from '@/lib/live';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import { eventSource, logToEvent, plainText } from '@/pages/overview/data';
import type { Alert, EventItem, LogRow } from '@/shell/types';
import { useSharedApi } from '../../data/api';
import { EmptyNone, WidgetSkeleton } from '../common/blocks';
import { MoreLine, useFitRows } from '../common/lists';
import { readNumber, readStrings } from '../common/settings';
import type { Availability, AvailabilityInput, Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { useLiveReport, useReloadOnReconnect, useWidgetNav } from '../general/runtime';
import { anySourceAvailability, LOG_SOURCES } from './shared';

type Kind = 'alerts' | 'containers' | 'security' | 'logs';
const KINDS: Kind[] = ['alerts', 'containers', 'security', 'logs'];
const KIND_OPTIONS: Option[] = [
  { value: 'alerts', label: 'Alerts' },
  { value: 'containers', label: 'Containers' },
  { value: 'security', label: 'Security' },
  { value: 'logs', label: 'Logs' },
];
const LEVEL_OPTIONS: Option[] = [
  { value: 'auto', label: 'Warnings and selected notices' },
  { value: 'info', label: 'All (notices and above)' },
  { value: 'warn', label: 'Warnings and above' },
  { value: 'crit', label: 'Critical only' },
];

const SETTINGS: SettingDef[] = [
  { key: 'minLevel', tab: 'data', section: 'Filter', label: 'Minimum level', help: 'Selected notices: resolved alerts and container state changes.', control: { kind: 'select', options: LEVEL_OPTIONS }, default: 'auto' },
  { key: 'kinds', tab: 'data', section: 'Filter', label: 'Kinds', control: { kind: 'multi', options: KIND_OPTIONS }, default: [...KINDS] },
  { key: 'rows', tab: 'data', section: 'Filter', label: 'Rows', help: 'At most this many; fewer when the widget is smaller.', control: { kind: 'stepper', min: 3, max: 50, step: 1 }, default: 20 },
];

interface Ev extends EventItem {
  id: string;
  count: number;
}

function kindOf(e: EventItem): Kind {
  if (e.kind === 'alert' || e.kind === 'alert-resolved') return 'alerts';
  if (e.kind === 'docker') return 'containers';
  if (e.kind === 'security') return 'security';
  return 'logs';
}

function readKinds(v: unknown): Kind[] {
  const k = readStrings(v).filter((x): x is Kind => (KINDS as string[]).includes(x));
  return k.length ? k : [...KINDS];
}

function passes(e: EventItem, min: string): boolean {
  if (min === 'info') return true;
  if (min === 'crit') return e.level === 'crit';
  if (min === 'warn') return e.level !== 'info';
  // auto: warnings and above plus the notices that matter (all-clears, container state changes)
  return e.level !== 'info' || e.kind === 'alert-resolved' || e.kind === 'docker';
}

function target(e: EventItem): string {
  if (e.logId) return `/logs?id=${e.logId}`;
  if (e.kind === 'alert' || e.kind === 'alert-resolved') return '/alerts';
  if (e.kind === 'security') return '/security';
  if (e.kind === 'docker' && e.container) return `/docker?c=${encodeURIComponent(e.container)}`;
  if (e.kind === 'anomaly') return `/logs?anomaly=1${e.category ? `&cat=${encodeURIComponent(e.category)}` : ''}`;
  return '/logs';
}

function alertEvents(list: readonly Alert[]): Ev[] {
  const out: Ev[] = [];
  for (const a of list) {
    out.push({ id: `alert:${a.id}`, ts: a.started, kind: 'alert', level: a.level, title: a.title, detail: a.detail ?? undefined, alertId: a.id, count: 1 });
    if (a.ended) out.push({ id: `alert-resolved:${a.id}`, ts: a.ended, kind: 'alert-resolved', level: 'info', title: a.title, alertId: a.id, count: 1 });
  }
  return out;
}

/** Stable id of a live event so backfilled and streamed copies merge. */
function liveId(e: EventItem): string {
  if (e.logId) return `log:${e.logId}`;
  if (e.alertId && (e.kind === 'alert' || e.kind === 'alert-resolved')) return `${e.kind}:${e.alertId}`;
  return `ev:${e.kind}:${e.ts}:${e.container ?? e.ip ?? ''}:${e.title}`;
}

const LIVE_CAP = 150;

function RecentEvents({ settings, variant, interactive, navigable, setLive }: WidgetRenderProps) {
  const locale = useLocale();
  const min = typeof settings.minLevel === 'string' ? settings.minLevel : 'auto';
  const kinds = useMemo(() => readKinds(settings.kinds), [settings.kinds]);
  const maxRows = readNumber(settings.rows, 20, 3, 50);
  const go = useWidgetNav(navigable);
  const [openedAt] = useState(() => Date.now());

  const wantLogs = kinds.includes('logs') || kinds.includes('containers');
  const wantAlerts = kinds.includes('alerts');
  const logs = useSharedApi<{ rows: LogRow[] }>(wantLogs ? '/logs?minSev=2&limit=50' : null, 60_000);
  const alerts = useSharedApi<{ active: Alert[]; history: Alert[] }>(wantAlerts ? '/alerts' : null, 60_000);
  useReloadOnReconnect(() => {
    logs.reload();
    alerts.reload();
  });

  // Live events (raw titles; plain-language titles are built at render so they follow a language switch).
  const [live, setLiveEvents] = useState<(Ev & { isNew?: boolean })[]>([]);
  const recent = useRef<number[]>([]);
  useStream<EventItem>('events', (e) => {
    if (!e || typeof e.title !== 'string') return;
    const now = Date.now();
    recent.current = [...recent.current.filter((x) => now - x < 1000), now];
    const animate = recent.current.length <= 5 && !reducedMotion();
    const id = liveId(e);
    setLiveEvents((cur) => {
      const i = cur.findIndex((x) => x.id === id);
      if (i >= 0) return cur.map((x, j) => (j === i ? { ...x, ...e, id, count: x.count + 1, isNew: animate } : x));
      return [{ ...e, id, count: 1, isNew: animate }, ...cur].slice(0, LIVE_CAP);
    });
  });
  useLiveReport(setLive, true, null);

  const items = useMemo(() => {
    const byId = new Map<string, Ev & { isNew?: boolean }>();
    if (wantLogs) for (const r of logs.data?.rows ?? []) byId.set(`log:${r.id}`, logToEvent(r));
    if (wantAlerts) for (const a of alertEvents([...(alerts.data?.active ?? []), ...(alerts.data?.history ?? [])])) byId.set(a.id, a);
    for (const e of live) {
      const o = byId.get(e.id);
      byId.set(e.id, o ? { ...o, ts: Math.max(o.ts, e.ts), count: Math.max(o.count, e.count), isNew: e.isNew } : e);
    }
    const out: (Ev & { isNew?: boolean })[] = [];
    for (const e of byId.values()) {
      if (!kinds.includes(kindOf(e)) || !passes(e, min)) continue;
      const title = e.kind === 'log' || e.kind === 'security' ? plainText(e.title) : e.title;
      // collapse repeats of the same message from the same source
      const dup = out.find((x) => x.title === title && x.level === e.level && eventSource(x) === eventSource(e));
      if (dup) {
        dup.count += e.count;
        dup.ts = Math.max(dup.ts, e.ts);
        continue;
      }
      out.push({ ...e, title });
    }
    return out.sort((a, b) => b.ts - a.ts);
    // locale: plain-language titles are translated
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logs.data, alerts.data, live, kinds, min, wantLogs, wantAlerts, locale]);

  const compact = variant === 'compact';
  const [fitRef, fits] = useFitRows(compact ? 1.75 : 2);
  const room = Math.min(maxRows, fits);
  const n = items.length > room ? Math.max(0, room - 1) : room;
  const shown = items.slice(0, n);

  const loading = (wantLogs && logs.initial) || (wantAlerts && alerts.initial);
  const err = (wantLogs && logs.error && !logs.data) || (wantAlerts && alerts.error && !alerts.data) ? (logs.error ?? alerts.error) : null;
  const footer = kinds.includes('containers') ? (
    <div className="num flex-none truncate pt-1 text-xs text-fg-3">{t('Container events since {time}', { time: f.timeShort(openedAt) })}</div>
  ) : null;

  let body;
  if (loading && !live.length) body = <WidgetSkeleton shape="list" rows={5} />;
  else if (err && !items.length) body = <ErrorState title={t('Events could not be loaded')} reason={err.message} onRetry={interactive ? () => (logs.reload(), alerts.reload()) : undefined} className="h-full" />;
  else if (!items.length) body = <EmptyNone title={t('No events')} condition={t('Waiting for new entries …')} />;
  else
    body = (
      <>
        <ul className="flex flex-col" aria-label={t('Recent events')}>
          {shown.map((e) => (
            <li key={e.id}>
              {compact ? (
                <div
                  className={`grid h-[1.75rem] grid-cols-[3.75rem_minmax(0,1fr)_auto] items-center gap-2.5 text-sm ${navigable ? 'cursor-pointer hover:bg-surface-2' : ''} ${e.isNew ? 'cc-enter' : ''}`}
                  onClick={navigable ? () => go(target(e)) : undefined}
                >
                  <span className="num text-2xs text-fg-3">{f.timeShort(e.ts)}</span>
                  <span className="truncate text-fg-1" style={{ color: e.level === 'crit' ? 'var(--cc-crit-text)' : e.level === 'warn' ? 'var(--cc-warn-text)' : undefined }}>
                    {e.title}
                  </span>
                  {e.count > 1 ? <span className="cc-count">×{e.count}</span> : <span />}
                </div>
              ) : (
                <EventLine e={{ ...e, container: eventSource(e) }} count={e.count} isNew={e.isNew} onClick={navigable ? () => go(target(e)) : undefined} />
              )}
            </li>
          ))}
        </ul>
        <MoreLine n={items.length - shown.length} />
      </>
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={fitRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {body}
      </div>
      {footer}
    </div>
  );
}

/** Limited while container events are selected: they have no history (§6.6, B6). */
function availability(input: AvailabilityInput): Availability {
  const base = anySourceAvailability([...LOG_SOURCES, 'docker.events', 'security'])(input);
  if (base.state !== 'available') return base;
  const kinds = readKinds(input.settings.kinds);
  return kinds.includes('containers') ? { state: 'limited', reason: 'Container events have no history; they are listed from the moment the dashboard was opened.' } : base;
}

export const recentEvents: WidgetType = {
  type: 'log.events',
  category: 'logs',
  name: 'Recent Events',
  description: 'Important events in plain language.',
  icon: History,
  size: { w: 4, h: 5, minW: 3, minH: 3 },
  mobileH: 4,
  variants: [
    { value: 'event-list', label: 'Event list' },
    { value: 'compact', label: 'Compact (time and title)' },
  ],
  settings: SETTINGS,
  sources: [...LOG_SOURCES, 'docker.events', 'security'],
  sourceLabel: 'event stream, log and alert history',
  availability,
  defaultLink: '/logs?sev=WARNING,ERROR,CRITICAL',
  keywords: ['events', 'alerts', 'activity', 'feed', 'timeline'],
  Component: RecentEvents,
};
