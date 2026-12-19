// Top IP Addresses `geo.ips` (spec §7.7): most frequent sources. Basis "proxy accesses" (/api/geo topIps, period) or
// "conspicuous addresses 7 d" (/api/security suspicious). A tunnel address, if present, is the first row, hatched,
// labelled "via tunnel (source unknown)".
import { useMemo } from 'react';
import { Fingerprint } from 'lucide-react';
import type { Range } from '@/lib/series';
import { DataTable, Pill, type Column } from '@/components/ui';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import { KindMark, place } from '@/pages/geo/marks';
import { rangeLabel, rangePillTip, resolveRange } from '../../data/range';
import { AVAILABLE } from '../availability';
import { EmptyNone, EmptyOk, FitRows, readBool, readEnum, SourceErrorBlock, WidgetSkeleton } from '../common';
import type { AvailabilityInput, Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { Content, countSetting, GEO_RANGES, geoRefreshMs, periodSetting, readCount, useGeo, useGo, useHeaderExtra, useReportLive, useSecurity, useTunnelIps } from './shared';

type Basis = 'proxy' | 'conspicuous';

const VARIANTS: Option[] = [
  { value: 'list', label: 'List' },
  { value: 'table', label: 'Table' },
];

const SETTINGS: SettingDef[] = [
  {
    key: 'basis',
    tab: 'data',
    section: 'Source',
    label: 'Basis',
    control: {
      kind: 'segmented',
      options: [
        { value: 'proxy', label: 'Proxy accesses' },
        { value: 'conspicuous', label: 'Conspicuous addresses (7 d)' },
      ],
    },
    default: 'proxy',
  },
  periodSetting(GEO_RANGES, (s) => s.basis !== 'conspicuous' && s.basis !== 'security'),
  countSetting('entries', 'Entries', 8, 3, 20),
  { key: 'showLocation', tab: 'data', section: 'Source', label: 'Show location', control: { kind: 'toggle' }, default: true },
];

/** 'security' is an accepted alias of 'conspicuous' (widgets/availability.ts reads both). */
const readBasis = (v: unknown): Basis => (v === 'security' ? 'conspicuous' : readEnum<Basis>(v, ['proxy', 'conspicuous'], 'proxy'));

export interface IpRow {
  ip: string;
  tunnel: boolean;
  n: number;
  last: number | null;
  location: string | null;
  /** 1 = city, 2 = country only */
  acc: number | null;
  lan: boolean;
  /** proxy basis: top host; conspicuous: kinds of events */
  detail: string | null;
}

function IpsWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant, size } = p;
  const basis = readBasis(settings.basis);
  // The type declares no `ranges`, so the frame passes the dashboard range unchanged and draws no range pill: the
  // widget resolves its period and draws the pill itself, because basis "conspicuous" always covers 7 d (G-j).
  const dash: Range = p.range === 'live' ? '1h' : p.range;
  const res = basis === 'proxy' ? resolveRange(GEO_RANGES, dash, settings.period) : ({ range: '7d', adjusted: dash !== '7d', cause: 'fixed' } as const);
  const period = res.range;
  const pillSig = res.adjusted ? `${basis}|${res.range}|${res.cause}|${dash}|${interactive}` : '';
  useHeaderExtra(
    p.setHeaderExtra,
    pillSig ? (
      <Pill tone="off" icon={false} tip={interactive ? (basis === 'proxy' ? rangePillTip(res, dash) : t('Conspicuous addresses always cover the last 7 days.')) : undefined}>
        {rangeLabel(res.range)}
      </Pill>
    ) : null,
    [pillSig],
  );
  const entries = readCount(settings.entries, 8, 3, 20);
  const showLocation = readBool(settings.showLocation, true);
  const go = useGo(navigable);
  const proxy = basis === 'proxy';
  // Only the request of the chosen basis is made (the other hook gets a null path).
  const geo = useGeo(period, 'inbound', proxy);
  const sec = useSecurity(!proxy);
  const tunnelIps = useTunnelIps(!proxy);
  const src = proxy ? geo : sec;

  const rows = useMemo<IpRow[]>(() => {
    if (proxy) {
      return (geo.data?.topIps ?? [])
        .map((r) => ({ ip: r.ip, tunnel: r.kind === 'tunnel', n: r.n, last: r.last, location: r.kind === 'tunnel' ? null : place(r.city, r.country, r.cc, r.acc), acc: r.acc, lan: false, detail: r.top_host }))
        .sort((a, b) => Number(b.tunnel) - Number(a.tunnel) || b.n - a.n);
    }
    return (sec.data?.suspicious ?? [])
      .map((s) => {
        const tunnel = tunnelIps.has(s.ip);
        const kinds = [s.scanner ? t('Scanner {n}', { n: s.scanner }) : null, s.failed ? t('Failed logins {n}', { n: s.failed }) : null, s.denied ? `401/403 ${s.denied}` : null].filter(Boolean).join(' · ');
        return { ip: s.ip, tunnel, n: s.n, last: s.last, location: tunnel || s.lan ? null : s.country ? [s.city, s.country].filter(Boolean).join(', ') : null, acc: s.city ? 1 : s.country ? 2 : null, lan: s.lan, detail: kinds || null };
      })
      .sort((a, b) => Number(b.tunnel) - Number(a.tunnel) || b.n - a.n);
  }, [proxy, geo.data, sec.data, tunnelIps]);

  useReportLive(p.setLive, false, src.ts, proxy ? geoRefreshMs(period) : 30_000);

  if (src.error && !src.data) return <SourceErrorBlock availability={{ state: 'error', reason: src.error.message }} onRetry={interactive ? src.reload : undefined} />;
  if (!src.data) return <WidgetSkeleton shape="list" />;
  const open = go ? (r: IpRow) => go(proxy ? `/geo?ip=${encodeURIComponent(r.ip)}` : `/logs?q=${encodeURIComponent(r.ip)}`) : undefined;
  // limited state: the frame draws the LimitedNote footer (WidgetFrame); not repeated in the content
  const limited = null;
  if (!rows.length)
    return (
      <Content interactive={interactive}>
        {proxy ? <EmptyNone title={t('No external sources')} condition={t('in the selected time range')} /> : <EmptyOk title={t('No suspicious addresses')} condition={t('No events with an address in the last 7 days')} />}
      </Content>
    );

  const tunnelTip = interactive ? t('These requests arrive through the tunnel. The real source is not in the proxy logs and is not estimated.') : undefined;
  const locationOf = (r: IpRow) =>
    r.tunnel ? (
      <Pill tone="na" tip={tunnelTip}>
        {t('Origin hidden')}
      </Pill>
    ) : r.lan ? (
      <Pill tone="off" icon={false}>
        LAN
      </Pill>
    ) : (
      <span className="truncate">{r.location ?? t('Location unknown')}</span>
    );

  if (variant === 'table') {
    const cols: Column<IpRow>[] = [
      { key: 'ip', header: t('Address'), mobile: 'primary', sort: interactive ? (r) => r.ip : undefined, cell: (r) => (r.tunnel ? <span className="text-fg-1">{t('via tunnel (source unknown)')}</span> : <span className="num text-fg-1">{r.ip}</span>), title: (r) => r.ip },
      { key: 'n', header: proxy ? t('Requests') : t('Events'), align: 'right', mobile: 'primary', sort: interactive ? (r) => r.n : undefined, cell: (r) => f.count(r.n) },
    ];
    if (showLocation) cols.push({ key: 'loc', header: t('Location'), cell: (r) => locationOf(r) });
    cols.push({ key: 'last', header: t('Last seen'), align: 'right', sort: interactive ? (r) => r.last : undefined, cell: (r) => <span className="text-fg-3">{f.relative(r.last)}</span>, mobile: 'hide' });
    return (
      <Content interactive={interactive} className="-mx-1">
        <DataTable rows={rows.slice(0, entries)} columns={cols} rowKey={(r) => r.ip} onRowClick={open} dense maxHeight="100%" rowClassName={(r) => (r.tunnel ? 'hatch' : undefined)} />
        {limited}
      </Content>
    );
  }

  return (
    <Content interactive={interactive}>
      <div className="min-h-0 flex-1">
        <FitRows
          items={rows}
          max={entries}
          rowRem={showLocation ? 2.5 : 1.875}
          row={(r) => (
            <li
              key={r.ip}
              className={`grid grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-[var(--cc-radius-sm)] px-1 ${showLocation ? 'h-10' : 'h-[1.875rem]'} ${r.tunnel ? 'hatch' : ''} ${open ? 'cursor-pointer hover:bg-surface-2' : ''}`}
              onClick={open ? () => open(r) : undefined}
            >
              <KindMark kind={r.tunnel ? 'tunnel' : r.lan ? 'lan' : r.acc === 2 ? 'approx' : 'http'} />
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-baseline gap-2 text-sm">
                  {r.tunnel ? <span className="truncate text-fg-1">{t('via tunnel (source unknown)')}</span> : <span className="num truncate text-fg-1">{r.ip}</span>}
                  {r.tunnel && <span className="num truncate text-2xs text-fg-3 @max-[18rem]:hidden">{r.ip}</span>}
                </span>
                {showLocation && (
                  <span className="flex min-w-0 items-center gap-1.5 text-2xs text-fg-3">
                    {locationOf(r)}
                    {r.detail && <span className="truncate @max-[20rem]:hidden">· {r.detail}</span>}
                  </span>
                )}
              </span>
              <span className="num text-right text-xs text-fg-1">{proxy ? f.count(r.n) : f.times(r.n)}</span>
            </li>
          )}
        />
      </div>
      {!proxy && size.h >= 4 && <p className="flex-none truncate pt-1 text-2xs text-fg-3">{t('Conspicuous addresses of the last 7 days. Observation only.')}</p>}
      {limited}
    </Content>
  );
}

/** Basis "conspicuous addresses" depends on the security analysis only (proxy basis: built-in geo rule, §6.5). */
function availability(input: AvailabilityInput) {
  if (readBasis(input.settings.basis) !== 'conspicuous' || !input.sources) return undefined;
  const s = input.sources.find((x) => x.id === 'security');
  if (!s) return { state: 'unavailable' as const, reason: 'This data source does not exist on this server.' };
  if (s.state === 'pending') return { state: 'checking' as const };
  if (s.state === 'error') return { state: 'error' as const, reason: s.reason };
  if (s.state === 'unavailable') return { state: 'unavailable' as const, reason: s.reason ?? 'The data source is not available on this server.' };
  return AVAILABLE;
}

export const geoIps: WidgetType = {
  type: 'geo.ips',
  category: 'geo-security',
  name: 'Top IP Addresses',
  description: 'Most frequent sources.',
  icon: Fingerprint,
  size: { w: 4, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: VARIANTS,
  settings: SETTINGS,
  // no `ranges`: the widget resolves its period and draws its own range pill (basis "conspicuous" is fixed at 7 d)
  sources: ['geo', 'access.npm'],
  sourceLabel: 'proxy access log and security analysis',
  availability,
  defaultLink: '/geo',
  keywords: ['ip', 'address', 'source', 'suspicious', 'conspicuous', 'scanner'],
  Component: IpsWidget,
};
