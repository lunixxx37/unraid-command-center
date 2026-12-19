// Failed Login Attempts `sec.logins` (spec §7.7): failed sign-ins (SSH, WebGUI) over time. /api/security timeline
// rows are (bucket, kind, count); the latest attempts come from `sshLogins` plus live `security.event` values.
// Footer "Observation only. The Command Center blocks nothing." A filter by service is not offered ([backend]).
import { useMemo } from 'react';
import { KeyRound, X } from 'lucide-react';
import { useNowCoarse } from '@/lib/live';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import { isFailedLogin } from '@/pages/security/events';
import { BigValue, EmptyOk, FitRows, ListRow, SourceErrorBlock, StatLayout, SubLine, WidgetSkeleton } from '../common';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BucketBars, bucketRange, Content, effectivePeriod, mergeEvents, periodSetting, SECURITY_RANGES, useGo, useHeaderExtra, useReportLive, useSecurity } from './shared';
import { useLiveSecurityEvents } from './SecEvents';

const VARIANTS: Option[] = [
  { value: 'count-24-h', label: 'Count (24 h)' },
  { value: 'bars-per-hour', label: 'Bars per hour' },
  { value: 'latest-attempts', label: 'Latest attempts' },
];

const SETTINGS: SettingDef[] = [periodSetting(SECURITY_RANGES)];

/** "SSH" / "WebGUI" from the (translated) event text of the source; '' when not recognisable. */
const serviceOf = (detail: string) => (/\bSSH\b/.test(detail) ? 'SSH' : /WebGUI/.test(detail) ? 'WebGUI' : '');

function LoginsWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant, size } = p;
  useLocale();
  const period = effectivePeriod(settings, p.range, SECURITY_RANGES);
  const go = useGo(navigable);
  const now = useNowCoarse();
  const minute = Math.floor(now / 60_000);
  const sec = useSecurity();
  const d = sec.data;
  const liveAll = useLiveSecurityEvents();
  const span = period === '7d' ? 7 * 86400e3 : 86400e3;

  // Failed attempts: backfill (sshLogins, recent) and live events, de-duplicated by (time, kind, address).
  const attempts = useMemo(() => {
    const back = [...(d?.sshLogins ?? []).filter((r) => isFailedLogin(r.detail)).map((r) => ({ ...r, kind: 'login_failed' })), ...(d?.recent ?? []).filter((e) => e.kind === 'login_failed')];
    return mergeEvents(back, liveAll.filter((e) => e.kind === 'login_failed'), 100);
  }, [d, liveAll]);

  // Count of the period: timeline (hourly rows) plus live events after the newest backfilled one.
  const count = useMemo(() => {
    if (!d) return null;
    const from = minute * 60_000 - span;
    const base = d.timeline.filter((x) => x.kind === 'login_failed' && x.b + 3600e3 > from).reduce((a, x) => a + x.n, 0);
    const newest = Math.max(0, ...d.recent.filter((e) => e.kind === 'login_failed').map((e) => e.ts));
    return base + liveAll.filter((e) => e.kind === 'login_failed' && e.ts > newest).length;
  }, [d, liveAll, minute, span]);

  const bars = useMemo(() => {
    if (!d) return null;
    const bucketMs = period === '7d' ? 6 * 3600e3 : 3600e3;
    const end = minute * 60_000;
    const buckets = bucketRange(end - span, end, bucketMs);
    const idx = new Map(buckets.map((b, i) => [b, i]));
    const data = buckets.map(() => 0);
    for (const x of d.timeline) {
      if (x.kind !== 'login_failed') continue;
      const i = idx.get(Math.floor(x.b / bucketMs) * bucketMs);
      if (i !== undefined) data[i] += x.n;
    }
    return { buckets, bucketMs, series: [{ key: 'failed', name: t('Failed logins (SSH/WebGUI)'), color: 'var(--cc-warn)', data }] };
  }, [d, period, span, minute]);

  const lastTs = Math.max(sec.ts ?? 0, liveAll[0]?.ts ?? 0) || null;
  useReportLive(p.setLive, true, lastTs, 30_000);
  useHeaderExtra(p.setHeaderExtra, variant !== 'count-24-h' && count !== null ? <span className="num text-xs text-fg-2">{f.count(count)}</span> : null, [variant, count]);

  if (sec.error && !d) return <SourceErrorBlock availability={{ state: 'error', reason: sec.error.message }} onRetry={interactive ? sec.reload : undefined} />;
  if (!d) return <WidgetSkeleton shape={variant === 'count-24-h' ? 'value' : variant === 'bars-per-hour' ? 'chart' : 'list'} />;
  const footer = size.h >= 3 && size.w >= 3 ? <p className="flex-none truncate pt-1 text-2xs text-fg-3">{t('Observation only. The Command Center blocks nothing.')}</p> : null;
  const last = attempts[0];

  if (variant === 'bars-per-hour') {
    return (
      <Content interactive={interactive}>
        <div className="min-h-0 flex-1">{bars && <BucketBars buckets={bars.buckets} bucketMs={bars.bucketMs} series={bars.series} interactive={interactive} ariaLabel={t('Failed logins, {range}: {n}', { range: period === '7d' ? t('7 days') : t('24 hours'), n: f.count(count) })} />}</div>
        {footer}
      </Content>
    );
  }

  if (variant === 'latest-attempts') {
    const from = minute * 60_000 - span;
    const list = attempts.filter((e) => e.ts >= from);
    return (
      <Content interactive={interactive}>
        <div className="min-h-0 flex-1">
          {list.length === 0 ? (
            <EmptyOk title={t('No failed logins')} condition={period === '7d' ? t('in the last 7 days') : t('in the last 24 hours')} />
          ) : (
            <FitRows
              items={list}
              row={(e) => (
                <ListRow
                  key={`${e.ts}|${e.ip ?? ''}`}
                  lead={<X className="size-3.5 text-crit-fg" aria-label={t('failed')} />}
                  name={<span className="num">{e.ip ?? '–'}</span>}
                  meta={serviceOf(e.detail)}
                  value={<span className="text-xs text-fg-3">{Date.now() - e.ts < 86400e3 ? f.timeShort(e.ts) : f.dateShort(e.ts)}</span>}
                  onClick={go && e.ip ? () => go(`/logs?q=${encodeURIComponent(e.ip!)}`) : undefined}
                />
              )}
            />
          )}
        </div>
        {footer}
      </Content>
    );
  }

  // Count (of the period; 24 h by default)
  return (
    <Content interactive={interactive}>
      <StatLayout
        label={size.w >= 3 ? (period === '7d' ? t('7 d') : t('24 h')) : undefined}
        foldLabel="sub"
        value={<BigValue value={count} quantity="count" tone={count && count >= 10 ? 'warn' : undefined} />}
        sub={<SubLine parts={[last ? t('most recent {time}', { time: f.relative(last.ts, now) }) : t('none'), last?.ip && size.w >= 3 ? <span className="num">{last.ip}</span> : null]} />}
      />
      {size.h >= 3 && footer}
    </Content>
  );
}

export const secLogins: WidgetType = {
  type: 'sec.logins',
  category: 'geo-security',
  name: 'Failed Login Attempts',
  description: 'Failed sign-ins over time.',
  icon: KeyRound,
  size: { w: 4, h: 3, minW: 2, minH: 2 },
  mobileH: 4,
  variants: VARIANTS,
  settings: SETTINGS,
  ranges: SECURITY_RANGES,
  sources: ['security'],
  sourceLabel: 'security analysis (syslog)',
  defaultLink: '/security',
  keywords: ['login', 'failed', 'ssh', 'webgui', 'security', 'brute force'],
  Component: LoginsWidget,
};
