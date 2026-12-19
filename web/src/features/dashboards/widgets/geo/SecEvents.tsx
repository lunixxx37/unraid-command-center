// Security Events `sec.events` (spec §7.7, §6.6): what the security view noticed. Backfill /api/security `recent`,
// live from topic `security.event`. That topic is a state topic (it replays its latest value on subscribe and
// collapses values within one flush), so it is consumed as "latest event" and rows are de-duplicated by
// (time, kind, address). "Firewall" is a hatched check item: not monitored.
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, CircleCheck, CircleSlash, OctagonAlert, ShieldAlert, ShieldCheck, ShieldX, TriangleAlert } from 'lucide-react';
import { Pill, Tip } from '@/components/ui';
import { EventLine } from '@/components/domain';
import { useNowCoarse, useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { EventItem } from '@/shell/types';
import { groupEvents, kindLabel, type SecEvent } from '@/pages/security/events';
import { EmptyNone, EmptyOk, FitRows, readEnum, SourceErrorBlock, WidgetSkeleton } from '../common';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BucketBars, bucketRange, Content, effectivePeriod, mergeEvents, periodSetting, readChoice, SECURITY_RANGES, useGo, useReportLive, useSecurity, type BucketSeries, type SecCheck, type SecData } from './shared';

export type SecKind = 'login_failed' | 'login_ok' | 'scanner' | 'auth_4xx' | 'new_port';
export const SEC_KINDS: readonly SecKind[] = ['login_failed', 'login_ok', 'scanner', 'auth_4xx', 'new_port'];
type MinLevel = 'info' | 'warn' | 'crit';

const VARIANTS: Option[] = [
  { value: 'event-list', label: 'Event list' },
  { value: 'situation', label: 'Situation' },
  { value: 'timeline-bars-by-kind', label: 'Timeline bars by kind' },
];

const SETTINGS: SettingDef[] = [
  {
    key: 'kinds',
    tab: 'data',
    section: 'Source',
    label: 'Kinds',
    control: {
      kind: 'multi',
      options: [
        { value: 'login_failed', label: 'Failed logins' },
        { value: 'login_ok', label: 'Successful logins' },
        { value: 'scanner', label: 'Scanner patterns' },
        { value: 'auth_4xx', label: 'Proxy 401/403' },
        { value: 'new_port', label: 'New listening ports' },
      ],
    },
    default: [...SEC_KINDS],
  },
  {
    key: 'minLevel',
    tab: 'data',
    section: 'Source',
    label: 'Minimum level',
    control: {
      kind: 'segmented',
      options: [
        { value: 'info', label: 'All' },
        { value: 'warn', label: 'Warning' },
        { value: 'crit', label: 'Critical' },
      ],
    },
    default: 'info',
  },
  periodSetting(SECURITY_RANGES),
];

const LEVEL_RANK = { info: 0, warn: 1, crit: 2 } as const;
const KIND_COLOR: Record<SecKind, string | number> = { login_failed: 'var(--cc-warn)', auth_4xx: 6, scanner: 3, new_port: 4, login_ok: 1 };
const KIND_NAME: Record<SecKind, string> = { login_failed: 'Failed logins', login_ok: 'Successful logins', scanner: 'Scanner patterns', auth_4xx: 'Proxy 401/403', new_port: 'New listening ports' };

/**
 * Live security events from the state topic: each new latest value is added once (the replay on subscribe and
 * repeated values are dropped by the de-duplication of mergeEvents).
 */
export function useLiveSecurityEvents(cap = 100): SecEvent[] {
  const { data: latest } = useTopic<SecEvent>('security.event');
  const [live, setLive] = useState<SecEvent[]>([]);
  useEffect(() => {
    if (latest && typeof latest.ts === 'number' && typeof latest.kind === 'string') setLive((l) => mergeEvents([], [latest, ...l], cap));
  }, [latest, cap]);
  return live;
}

function stateInfo(s: SecData['state']) {
  switch (s) {
    case 'calm':
      return { tone: 'ok' as const, label: t('Normal'), Icon: ShieldCheck, text: t('No check reports a deviation.') };
    case 'watch':
      return { tone: 'warn' as const, label: t('Watch'), Icon: ShieldAlert, text: t('At least one check deviates. No immediate action appears necessary.') };
    default:
      return { tone: 'crit' as const, label: t('Action needed'), Icon: ShieldX, text: t('At least one check requires a response.') };
  }
}

/** Target of a check item in view mode (the Security page's anchors). */
const CHECK_TARGET: Record<string, string> = { failed_logins: '/security#sec-logins', public_login: '/security#sec-ssh', scanners: '/security#sec-scanner', http_4xx: '/security#sec-scanner', new_ports: '/security#sec-ports', unexpected_in: '/network', firewall: '/security#sec-firewall' };

function CheckItem({ c, interactive, onClick }: { c: SecCheck; interactive: boolean; onClick?: () => void }) {
  const na = c.level === 'unavailable';
  const I = c.level === 'act' ? OctagonAlert : c.level === 'watch' ? TriangleAlert : na ? CircleSlash : CircleCheck;
  const tone = c.level === 'act' ? 'crit' : c.level === 'watch' ? 'warn' : na ? null : 'ok';
  const word = c.level === 'act' ? t('Action needed') : c.level === 'watch' ? t('Watch') : na ? t('not monitored') : t('no issues');
  const row = (
    <div className={`grid h-[1.875rem] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-1 text-sm ${na ? 'hatch rounded-[var(--cc-radius-sm)]' : ''} ${onClick ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`} onClick={onClick}>
      <I className="size-3.5" style={{ color: tone ? `var(--cc-${tone}-text)` : 'var(--cc-text-3)' }} aria-hidden />
      <span className="min-w-0 truncate text-fg-1">
        {c.label}
        <span className="sr-only"> · {word}</span>
      </span>
      <span className="flex items-center gap-1">
        {na ? <Pill tone="na">{t('not monitored')}</Pill> : <span className={`num ${tone === 'ok' ? 'text-fg-2' : 'text-fg-1'}`}>{f.count(c.value)}</span>}
        {onClick && !na && <ChevronRight className="size-3 text-fg-3" aria-hidden />}
      </span>
    </div>
  );
  return <li>{interactive && c.hint ? <Tip content={c.hint}>{row}</Tip> : row}</li>;
}

function SecEventsWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant, size } = p;
  useLocale();
  const period = effectivePeriod(settings, p.range, SECURITY_RANGES);
  const kindKey = readChoice(settings.kinds, SEC_KINDS).join(',');
  const kinds = useMemo(() => new Set(kindKey.split(',').filter(Boolean) as SecKind[]), [kindKey]);
  const minLevel = readEnum<MinLevel>(settings.minLevel, ['info', 'warn', 'crit'], 'info');
  const go = useGo(navigable);
  const now = useNowCoarse();
  const minute = Math.floor(now / 60_000);
  const sec = useSecurity();
  const d = sec.data;
  const live = useLiveSecurityEvents();
  const span = period === '7d' ? 7 * 86400e3 : 86400e3;

  const events = useMemo(() => {
    const from = minute * 60_000 - span;
    return mergeEvents(d?.recent ?? [], live).filter((e) => e.ts >= from && (kinds.has(e.kind as SecKind) || !SEC_KINDS.includes(e.kind as SecKind)) && LEVEL_RANK[e.level] >= LEVEL_RANK[minLevel]);
  }, [d, live, kinds, minLevel, span, minute]);
  const groups = useMemo(() => groupEvents(events), [events]);

  const timeline = useMemo(() => {
    if (!d) return null;
    const bucketMs = period === '7d' ? 6 * 3600e3 : 3600e3;
    const end = minute * 60_000;
    const buckets = bucketRange(end - span, end, bucketMs);
    const idx = new Map(buckets.map((b, i) => [b, i]));
    const data: Partial<Record<SecKind, number[]>> = {};
    for (const k of kinds) data[k] = buckets.map(() => 0);
    for (const x of d.timeline) {
      const arr = data[x.kind as SecKind];
      if (!arr) continue;
      const i = idx.get(Math.floor(x.b / bucketMs) * bucketMs);
      if (i !== undefined) arr[i] += x.n;
    }
    const series: BucketSeries[] = SEC_KINDS.filter((k) => kinds.has(k)).map((k) => ({ key: k, name: t(KIND_NAME[k]), color: KIND_COLOR[k], data: data[k]! }));
    return { buckets, bucketMs, series };
  }, [d, kinds, period, span, minute]);

  const lastTs = Math.max(sec.ts ?? 0, live[0]?.ts ?? 0) || null;
  useReportLive(p.setLive, true, lastTs, 30_000);

  if (sec.error && !d) return <SourceErrorBlock availability={{ state: 'error', reason: sec.error.message }} onRetry={interactive ? sec.reload : undefined} />;
  if (!d) return <WidgetSkeleton shape={variant === 'timeline-bars-by-kind' ? 'chart' : 'list'} />;

  if (variant === 'situation') {
    const st = stateInfo(d.state);
    return (
      <Content interactive={interactive} className="gap-2">
        <div className="flex flex-none items-center gap-2.5">
          <st.Icon className="size-6 flex-none @max-[16rem]:size-5" style={{ color: `var(--cc-${st.tone}-text)` }} aria-hidden />
          <div className="min-w-0">
            <div className="truncate text-lg font-medium tracking-tight text-fg-1">{st.label}</div>
            {size.h >= 3 && <div className="truncate text-xs text-fg-3 @max-[18rem]:hidden">{st.text}</div>}
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <FitRows items={d.checks} row={(c) => <CheckItem key={c.id} c={c} interactive={interactive} onClick={go && CHECK_TARGET[c.id] && c.level !== 'unavailable' ? () => go(CHECK_TARGET[c.id]) : undefined} />} />
        </div>
      </Content>
    );
  }

  if (variant === 'timeline-bars-by-kind') {
    const total = timeline ? timeline.series.reduce((a, s) => a + s.data.reduce((x, y) => x + y, 0), 0) : 0;
    return (
      <Content interactive={interactive} className="gap-1.5">
        <div className="min-h-0 flex-1">
          {timeline && timeline.series.length ? (
            <BucketBars buckets={timeline.buckets} bucketMs={timeline.bucketMs} series={timeline.series} interactive={interactive} ariaLabel={t('Security events per time interval: {n}', { n: f.count(total) })} />
          ) : (
            <EmptyNone title={t('No entries match this filter')} />
          )}
        </div>
        {timeline && size.h >= 3 && (
          <div className="flex flex-none flex-wrap gap-x-3 gap-y-0.5 text-2xs text-fg-3">
            {timeline.series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2 rounded-[2px]" style={{ background: typeof s.color === 'number' ? `var(--cc-series-${s.color})` : s.color }} />
                {s.name}
              </span>
            ))}
          </div>
        )}
      </Content>
    );
  }

  // Event list
  const freshSince = d.recent[0]?.ts ?? 0;
  return (
    <Content interactive={interactive}>
      {groups.length === 0 ? (
        minLevel === 'info' ? (
          <EmptyOk title={t('No security events')} condition={period === '7d' ? t('in the last 7 days') : t('in the last 24 hours')} />
        ) : (
          <EmptyNone title={t('No entries match this filter')} />
        )
      ) : (
        <div className="min-h-0 flex-1">
          <FitRows
            items={groups}
            rowRem={2}
            row={(g, i) => {
              const e: EventItem = { ts: g.ts, kind: 'security', level: g.level, title: g.title.replace(/\//g, '/\u200b'), container: kindLabel(g.kind), ip: g.ip };
              return (
                <li key={`${g.ts}-${g.kind}-${i}`} className="h-8 min-w-0 overflow-hidden [&>div]:!py-1.5 [&>div]:whitespace-nowrap">
                  <EventLine e={e} count={g.count} isNew={g.ts > freshSince} onClick={go ? () => go(`/logs?q=${encodeURIComponent(g.ip ?? g.query)}`) : undefined} />
                </li>
              );
            }}
          />
        </div>
      )}
    </Content>
  );
}

export const secEvents: WidgetType = {
  type: 'sec.events',
  category: 'geo-security',
  name: 'Security Events',
  description: 'What the security view noticed.',
  icon: ShieldAlert,
  size: { w: 5, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: VARIANTS,
  settings: SETTINGS,
  ranges: SECURITY_RANGES,
  sources: ['security'],
  sourceLabel: 'security analysis',
  defaultLink: '/security',
  keywords: ['security', 'events', 'scanner', 'login', 'ports', 'firewall', 'situation'],
  Component: SecEventsWidget,
};
