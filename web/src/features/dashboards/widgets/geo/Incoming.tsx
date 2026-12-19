// Incoming Connections `geo.incoming` (spec §7.7, §6.6): the latest inbound accesses. Backfill from /api/geo for the
// period, then the stream geo.live (dir 'in'). Tunnel accesses read "Origin hidden" (hatched pill).
import { useMemo, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { InfoNote, Pill } from '@/components/ui';
import { useStream } from '@/lib/live';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { GeoLive } from '@/shell/types';
import type { GeoResp } from '@/pages/geo/types';
import { KindMark, place } from '@/pages/geo/marks';
import { BigValue, EmptyNone, FitRows, ListRow, SourceErrorBlock, StatLayout, SubLine, WidgetSkeleton } from '../common';
import { forVariants } from '../common/settings';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BucketBars, Content, countSetting, effectivePeriod, GEO_RANGES, geoRefreshMs, periodSetting, readChoice, readCount, useGeo, useGo, useHeaderExtra, useReportLive, type BucketSeries } from './shared';

type Kind = 'http' | 'tunnel' | 'direct';
const KINDS: readonly Kind[] = ['http', 'tunnel', 'direct'];

const VARIANTS: Option[] = [
  { value: 'live-list', label: 'Live list' },
  { value: 'count-stat', label: 'Count stat' },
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
        { value: 'http', label: 'HTTP via reverse proxy' },
        { value: 'tunnel', label: 'Origin hidden (tunnel)' },
        { value: 'direct', label: 'Direct network connection' },
      ],
    },
    default: [...KINDS],
  },
  periodSetting(GEO_RANGES),
  countSetting('rows', 'Rows', 8, 3, 30, forVariants(['live-list'])),
];

export interface InRow {
  ts: number;
  ip: string;
  kind: Kind;
  host: string | null;
  path: string | null;
  port: number | null;
  city: string | null;
  country: string | null;
  cc: string | null;
  /** 1 = city, 2 = country only */
  acc: number | null;
}

const rowKey = (r: Pick<InRow, 'ts' | 'ip' | 'kind'>) => `${r.ts}|${r.kind}|${r.ip}`;

function fromLive(e: GeoLive): InRow | null {
  if (e.dir === 'out' || e.type === 'outbound') return null;
  return { ts: e.ts, ip: e.ip, kind: e.type === 'tunnel' ? 'tunnel' : e.type === 'direct' ? 'direct' : 'http', host: e.host ?? null, path: e.path ?? null, port: e.port ?? null, city: e.city, country: e.country, cc: e.cc, acc: e.acc === 'city' ? 1 : e.acc === 'country' ? 2 : null };
}

/** Backfill rows and live rows, newest first, de-duplicated by (time, kind, address) and filtered by kind. */
export function mergeIncoming(d: GeoResp | undefined, live: readonly InRow[], kinds: ReadonlySet<Kind>, cap = 120): InRow[] {
  const seen = new Set<string>();
  const out: InRow[] = [];
  const back: InRow[] = (d?.recent ?? []).map((r) => ({ ts: r.ts, ip: r.ip, kind: r.kind === 'tunnel' ? 'tunnel' : 'http', host: r.host, path: r.path, port: null, city: r.city, country: r.country, cc: r.cc, acc: r.acc }));
  for (const r of [...live, ...back]) {
    if (!kinds.has(r.kind)) continue;
    const k = rowKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  out.sort((a, b) => b.ts - a.ts);
  return out.slice(0, cap);
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

function IncomingWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, size, variant } = p;
  const period = effectivePeriod(settings, p.range, GEO_RANGES);
  const kindKey = readChoice(settings.kinds, KINDS).join(',');
  const kinds = useMemo(() => new Set(kindKey.split(',').filter(Boolean) as Kind[]), [kindKey]);
  const rows = readCount(settings.rows, 8, 3, 30);
  const go = useGo(navigable);
  const geo = useGeo(period, 'inbound');
  const d = geo.data;

  // Live rows (stream geo.live, inbound only). Kept independent of the filter, so changing it needs no reload.
  const [live, setLiveRows] = useState<InRow[]>([]);
  useStream<GeoLive>('geo.live', (e) => {
    const r = fromLive(e);
    if (r) setLiveRows((l) => [r, ...l].slice(0, 120));
  });
  const merged = useMemo(() => mergeIncoming(d, live, kinds), [d, live, kinds]);

  // Counts of the period (data) plus live accesses that arrived after the last response.
  const totals = useMemo(() => {
    const since = d ? Math.max(0, ...(d.recent ?? []).map((r) => r.ts)) : 0;
    const extra = { http: 0, tunnel: 0, direct: 0 };
    for (const r of live) if (r.ts > since) extra[r.kind]++;
    const http = (d?.httpTotal ?? sum((d?.http ?? []).map((r) => r.n))) + extra.http;
    const tunnel = (d?.tunnel ?? 0) + extra.tunnel;
    const direct = sum((d?.direct ?? []).map((r) => r.n)) + extra.direct;
    return { http, tunnel, direct, total: (kinds.has('http') ? http : 0) + (kinds.has('tunnel') ? tunnel : 0) + (kinds.has('direct') ? direct : 0) };
  }, [d, live, kinds]);

  const timeline = useMemo(() => {
    if (!d?.timeline) return null;
    const bucket = d.timeline.bucket;
    const start = Math.floor(d.from / bucket) * bucket;
    const now = Date.now();
    const keys: number[] = [];
    for (let b = start; b <= now; b += bucket) keys.push(b);
    const http = keys.map(() => 0);
    const tunnel = keys.map(() => 0);
    for (const r of d.timeline.rows) {
      const i = Math.floor((Math.floor(r.b / bucket) * bucket - start) / bucket);
      if (i < 0 || i >= keys.length) continue;
      (r.kind === 'tunnel' ? tunnel : http)[i] += r.n;
    }
    const series: BucketSeries[] = [];
    if (kinds.has('tunnel')) series.push({ key: 'tunnel', name: t('Origin hidden'), color: 'hatch', data: tunnel });
    if (kinds.has('http')) series.push({ key: 'http', name: 'HTTP', color: 'var(--cc-map-http)', data: http });
    return { keys, bucket, series };
  }, [d, kinds]);

  const lastTs = Math.max(geo.ts ?? 0, live[0]?.ts ?? 0) || null;
  useReportLive(p.setLive, true, lastTs, geoRefreshMs(period));
  useHeaderExtra(
    p.setHeaderExtra,
    variant === 'live-list' && d ? <span className="num text-xs text-fg-3">{f.count(totals.total)}</span> : null,
    [variant, d, totals.total],
  );

  if (geo.error && !d) return <SourceErrorBlock availability={{ state: 'error', reason: geo.error.message }} onRetry={interactive ? geo.reload : undefined} />;
  if (!d) return <WidgetSkeleton shape={variant === 'count-stat' ? 'value' : variant === 'live-list' ? 'list' : 'chart'} />;
  // limited state: the frame draws the LimitedNote footer (WidgetFrame); not repeated in the content
  const limited = null;

  if (variant === 'count-stat') {
    const parts = [
      kinds.has('http') ? `HTTP ${f.count(totals.http)}` : null,
      kinds.has('tunnel') ? t('Origin hidden {n}', { n: f.count(totals.tunnel) }) : null,
      kinds.has('direct') ? t('Direct {n}', { n: f.count(totals.direct) }) : null,
    ];
    return (
      <Content interactive={interactive}>
        <StatLayout value={<BigValue value={totals.total} quantity="count" />} sub={<SubLine parts={parts} />} />
        {limited}
      </Content>
    );
  }

  if (variant === 'timeline-bars-by-kind') {
    return (
      <Content interactive={interactive} className="gap-1.5">
        <div className="min-h-0 flex-1">
          {timeline && timeline.series.length ? (
            <BucketBars buckets={timeline.keys} bucketMs={timeline.bucket} series={timeline.series} interactive={interactive} ariaLabel={t('Access per time interval')} />
          ) : (
            <EmptyNone title={t('No entries match this filter')} />
          )}
        </div>
        {kinds.has('direct') && size.h >= 4 && <InfoNote>{t('Direct inbound connections are not included in the timeline, only proxy requests.')}</InfoNote>}
        {limited}
      </Content>
    );
  }

  // Live list
  return (
    <Content interactive={interactive} className="gap-1">
      <div className="min-h-0 flex-1">
        {merged.length === 0 ? (
          <EmptyNone title={t('Waiting for new access …')} condition={t('in the selected time range')} />
        ) : (
          <FitRows
            items={merged}
            max={rows}
            row={(r) => (
              <ListRow
                key={rowKey(r)}
                lead={<KindMark kind={r.kind === 'tunnel' ? 'tunnel' : r.kind === 'direct' ? 'direct' : r.acc === 2 ? 'approx' : 'http'} />}
                name={
                  r.kind === 'tunnel' ? (
                    <Pill tone="na" tip={interactive ? t('These requests arrive through the tunnel. The real source is not in the proxy logs and is not estimated.') : undefined}>
                      {t('Origin hidden')}
                    </Pill>
                  ) : (
                    place(r.city, r.country, r.cc, r.acc)
                  )
                }
                meta={<span className="@max-[20rem]:hidden">{r.kind === 'direct' ? (r.port ? `:${r.port}` : r.ip) : r.host ? `→ ${r.host}` : r.ip}</span>}
                value={<span className="text-xs text-fg-3">{f.time(r.ts)}</span>}
                onClick={go ? () => go(`/geo?ip=${encodeURIComponent(r.ip)}`) : undefined}
                title={r.ip}
              />
            )}
          />
        )}
      </div>
      {limited}
    </Content>
  );
}

export const geoIncoming: WidgetType = {
  type: 'geo.incoming',
  category: 'geo-security',
  name: 'Incoming Connections',
  description: 'The latest inbound accesses.',
  icon: ArrowDownToLine,
  size: { w: 4, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: VARIANTS,
  settings: SETTINGS,
  ranges: GEO_RANGES,
  sources: ['geo', 'access.npm'],
  sourceLabel: 'proxy access log and connections',
  defaultLink: '/geo',
  keywords: ['access', 'inbound', 'requests', 'proxy', 'tunnel', 'live'],
  Component: IncomingWidget,
};
