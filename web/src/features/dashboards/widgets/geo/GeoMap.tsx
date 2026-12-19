// Global Traffic Map `geo.map` (spec §7.7): where connections come from and go to. Reuses the offline world map of
// the Geo page (pages/geo/WorldMap) with its rules (DS §7.6): tunnel accesses never on the map, approximate locations
// as rings, live light dots. Map style Dark / Light puts data-theme on the map element (§6.2) and a nested chart theme
// provider so the canvas follows it. The DB-IP attribution is always visible.
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { Database, Globe } from 'lucide-react';
import { Button, Pill, Unavailable } from '@/components/ui';
import { ChartThemeProvider, useChartTheme } from '@/lib/chartTheme';
import { useStream } from '@/lib/live';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { GeoLive } from '@/shell/types';
import type { GeoResp } from '@/pages/geo/types';
import { WorldMap, type MapFlight, type MapPoint } from '@/pages/geo/WorldMap';
import { KindMark, dbStand, kindLabel, place } from '@/pages/geo/marks';
import { useCounts } from '@/pages/geo/panels';
import { readBool, readEnum, SourceErrorBlock, WidgetSkeleton } from '../common';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { Content, directionSetting, effectivePeriod, GEO_RANGES, geoRefreshMs, periodSetting, readChoice, readDirection, useGeo, useGo, useHeaderExtra, useReportLive, type Direction } from './shared';

type Marker = 'http' | 'direct' | 'approx' | 'outbound';
const MARKERS: readonly Marker[] = ['http', 'direct', 'approx', 'outbound'];
type MapStyle = 'theme' | 'dark' | 'light';

const VARIANTS: Option[] = [
  { value: 'compact', label: 'Compact' },
  { value: 'full', label: 'Full' },
];

const SETTINGS: SettingDef[] = [
  periodSetting(GEO_RANGES),
  directionSetting('inbound'),
  {
    key: 'mapStyle',
    tab: 'viz',
    section: 'Map',
    label: 'Map style',
    control: {
      kind: 'segmented',
      options: [
        { value: 'theme', label: 'Follow theme' },
        { value: 'dark', label: 'Dark' },
        { value: 'light', label: 'Light' },
      ],
    },
    default: 'theme',
  },
  // WorldMap labels its largest clusters (a city or "n locations"), not countries (R12)
  { key: 'labels', tab: 'viz', section: 'Map', label: 'Location labels', control: { kind: 'toggle' }, default: true },
  {
    key: 'markers',
    tab: 'viz',
    section: 'Map',
    label: 'Markers shown',
    control: {
      kind: 'multi',
      options: [
        { value: 'http', label: 'HTTP' },
        { value: 'direct', label: 'Direct' },
        { value: 'approx', label: 'Approximate' },
        { value: 'outbound', label: 'Outbound' },
      ],
    },
    default: [...MARKERS],
  },
  { key: 'lights', tab: 'viz', section: 'Map', label: 'Light points', help: 'Moving dots along the lines: looping for the most frequent sources, once per new access in the Live period.', control: { kind: 'toggle' }, default: true },
];


/** Alias tokens re-declared on a map with its own theme so legend marks and markers use the same colours (§6.2). */
const FORCED_VARS = { '--cc-map-http': 'var(--cc-series-1)', '--cc-map-direct': 'var(--cc-series-2)', '--cc-map-outbound': 'var(--cc-series-5)' } as CSSProperties;

/** Map points from the API response, filtered by direction and the markers shown (as the Geo page builds them). */
export function mapPoints(d: GeoResp | undefined, dir: Direction, markers: ReadonlySet<Marker>): MapPoint[] {
  const pts: MapPoint[] = [];
  if (!d?.geo.loaded) return pts;
  const ok = (acc: number | null) => acc !== 2 || markers.has('approx');
  if (dir !== 'outbound') {
    if (markers.has('http'))
      for (const r of d.http ?? []) if (r.lat !== null && r.lon !== null && ok(r.acc)) pts.push({ id: `h|${r.lat}|${r.lon}|${r.cc}|${r.city}`, kind: 'http', approx: r.acc === 2, lat: r.lat, lon: r.lon, n: r.n, city: r.city, country: r.country, cc: r.cc, last: r.last, ips: r.ips });
    if (markers.has('direct'))
      for (const r of d.direct ?? []) if (r.lat !== null && r.lon !== null && ok(r.acc)) pts.push({ id: `d|${r.lat}|${r.lon}|${r.cc}|${r.city}`, kind: 'direct', approx: r.acc === 2, lat: r.lat, lon: r.lon, n: r.n, city: r.city, country: r.country, cc: r.cc, last: r.last, ips: r.ips, sightings: r.sightings, owners: r.owners?.split(',') ?? [] });
  }
  if (dir !== 'inbound' && markers.has('outbound'))
    for (const r of d.outbound ?? []) {
      if (r.lat === null || r.lon === null || !ok(r.acc)) continue;
      pts.push({ id: `o|${r.lat}|${r.lon}|${r.cc}|${r.city}`, kind: 'outbound', approx: r.acc === 2, lat: r.lat, lon: r.lon, n: r.ips, city: r.city, country: r.country, cc: r.cc, last: r.last, first: r.first, ips: r.ips, sightings: r.sightings, owners: r.owners?.split(',') ?? [], vpn: !!r.vpn });
    }
  return pts;
}

const liveMatches = (e: GeoLive, dir: Direction) => dir === 'both' || (dir === 'inbound' ? e.dir !== 'out' : e.dir === 'out');
const liveMark = (e: GeoLive) => (e.type === 'tunnel' ? 'tunnel' : e.type === 'outbound' ? 'out' : e.type === 'direct' ? 'direct' : e.acc === 'country' ? 'approx' : 'http');

function GeoMapWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, size } = p;
  const period = effectivePeriod(settings, p.range, GEO_RANGES);
  const dir = readDirection(settings.direction);
  const full = p.variant === 'full';
  const style = readEnum<MapStyle>(settings.mapStyle, ['theme', 'dark', 'light'], 'theme');
  const labels = readBool(settings.labels, true);
  const lights = readBool(settings.lights, true);
  const markerKey = readChoice(settings.markers, MARKERS).join(',');
  const markers = useMemo(() => new Set(markerKey.split(',').filter(Boolean) as Marker[]), [markerKey]);
  const go = useGo(navigable);

  const geo = useGeo(period, dir);
  const d = geo.data;
  const counts = useCounts(d);
  const points = useMemo(() => mapPoints(d, dir, markers), [d, dir, markers]);
  const server = d?.server && d.server.lat !== null && d.server.lon !== null ? { lat: d.server.lat, lon: d.server.lon, label: d.server.label } : null;

  // Live stream: ticker (full variant) and one-shot light dots in the Live period.
  const [lastEv, setLastEv] = useState<GeoLive | null>(null);
  const [flights, setFlights] = useState<MapFlight[]>([]);
  const st = useRef({ dir, period, lights, seq: 0 });
  st.current.dir = dir;
  st.current.period = period;
  st.current.lights = lights;
  useStream<GeoLive>('geo.live', (e) => {
    const s = st.current;
    if (!liveMatches(e, s.dir)) return;
    setLastEv(e);
    if (s.period !== 'live' || !s.lights || e.type === 'tunnel' || e.lat === null || e.lon === null || e.acc !== 'city' || reducedMotion()) return;
    const kind = e.type === 'outbound' ? 'outbound' : e.type === 'direct' ? 'direct' : 'http';
    setFlights((fl) => [...fl, { id: `${++s.seq}`, kind, lat: e.lat!, lon: e.lon! } as MapFlight].slice(-24));
  });

  const lastTs = Math.max(geo.ts ?? 0, lastEv?.ts ?? 0) || null;
  useReportLive(p.setLive, period === 'live', lastTs, geoRefreshMs(period));

  // Header: counters per kind (compact variant; the full variant has its legend on the map).
  const inbound = dir !== 'outbound';
  const outbound = dir !== 'inbound';
  useHeaderExtra(
    p.setHeaderExtra,
    !full && d ? (
      <span className="flex items-center gap-2.5 text-xs text-fg-2">
        {inbound && (
          <>
            <span className="inline-flex items-center gap-1">
              <KindMark kind="http" /> HTTP <span className="num text-fg-1">{f.count(counts.http)}</span>
            </span>
            <span className="inline-flex items-center gap-1 @max-[22rem]:hidden">
              <KindMark kind="direct" /> {t('Direct')} <span className="num text-fg-1">{f.count(counts.direct)}</span>
            </span>
          </>
        )}
        {outbound && (
          <span className="inline-flex items-center gap-1">
            <KindMark kind="out" /> {t('Outbound')} <span className="num text-fg-1">{f.count(counts.outLoc)}</span>
          </span>
        )}
      </span>
    ) : null,
    [full, d, counts, inbound, outbound],
  );

  const forced = style !== 'theme';
  const hostRef = useRef<HTMLDivElement>(null);
  const outer = useChartTheme();

  if (geo.error && !d) return <SourceErrorBlock availability={{ state: 'error', reason: geo.error.message }} onRetry={interactive ? geo.reload : undefined} />;
  if (!d) return <WidgetSkeleton shape="block" />;

  const attributionText = d.geo.attribution?.text || 'IP Geolocation by DB-IP';
  const attribution = (
    <span className="min-w-0 truncate text-2xs text-fg-3">
      {navigable ? (
        <a className="cc-link" href={d.geo.attribution?.url || 'https://db-ip.com'} target="_blank" rel="noopener noreferrer">
          {attributionText}
        </a>
      ) : (
        attributionText
      )}
      <span className="@max-[26rem]:hidden"> · {t('Version {v} · city locations are approximate', { v: dbStand(d.geo.buildEpoch, d.geo.version) })}</span>
    </span>
  );

  const noDb = !d.geo.loaded;
  const tunnel = inbound ? { count: counts.tunnel, ip: counts.tunnelIp } : null;
  const ticker = full && lastEv;
  const wideEnough = size.w >= 6 && size.h >= 5;

  const map = (
    <WorldMap
      points={points}
      server={server}
      tunnel={tunnel}
      tunnelTile={full && wideEnough}
      loops={lights && period !== 'live'}
      flights={lights ? flights : undefined}
      labels={labels}
      maxLinesIn={dir === 'both' ? 20 : 40}
      maxLinesOut={dir === 'both' ? 20 : 25}
      onPointClick={go ? (pt) => go(`/geo?range=${period}&dir=${dir === 'outbound' ? 'out' : dir === 'both' ? 'both' : 'in'}${pt.cc ? `&cc=${encodeURIComponent(pt.cc)}` : ''}${!pt.approx && pt.city ? `&city=${encodeURIComponent(pt.city)}` : ''}`) : undefined}
      className={interactive ? '' : '[&>.cc-float.right-3]:hidden'}
      ariaLabel={t('World map: {inbound} located inbound accesses, {out} outbound targets, {tunnel} requests with hidden origin', { inbound: f.count(counts.http + counts.direct), out: f.count(counts.outLoc), tunnel: f.count(counts.tunnel) })}
    >
      {full && (
        <>
          <div className="cc-float absolute left-2 top-2 flex max-w-[calc(100%-1rem)] items-center gap-2 rounded-[var(--cc-radius-md)] px-2.5 py-1.5 text-xs @max-[28rem]:hidden" style={{ boxShadow: '0 0 0 1px var(--cc-line-1)' }}>
            {period === 'live' && <span className="cc-live" aria-hidden />}
            <span className="text-fg-3">{t('Latest')}</span>
            {ticker ? (
              <>
                <span className="num text-fg-1">{f.time(ticker.ts)}</span>
                <span className="flex min-w-0 items-center gap-1.5 truncate text-fg-2">
                  <KindMark kind={liveMark(ticker)} />
                  {ticker.type === 'outbound' ? `${ticker.owner ?? ''} → ` : ''}
                  {ticker.type === 'tunnel' ? t('Origin hidden') : place(ticker.city, ticker.country, ticker.cc, ticker.acc === 'city' ? 1 : 2)}
                </span>
              </>
            ) : (
              <span className="text-fg-3">{t('Waiting for new access …')}</span>
            )}
          </div>
          <div className={`cc-float absolute bottom-8 left-2 flex-col gap-0.5 rounded-[var(--cc-radius-md)] px-2.5 py-2 text-xs @max-[30rem]:hidden ${size.h >= 5 ? 'flex' : 'hidden'}`} style={{ boxShadow: '0 0 0 1px var(--cc-line-1)' }}>
            {inbound && (
              <>
                {markers.has('http') && <LegendRow kind="http" label={kindLabel('http')} n={counts.http} />}
                {markers.has('direct') && <LegendRow kind="direct" label={kindLabel('direct')} n={counts.direct} />}
                {markers.has('approx') && <LegendRow kind="approx" label={kindLabel('approx')} n={counts.approx} />}
                <LegendRow kind="tunnel" label={kindLabel('tunnel')} n={counts.tunnel} />
              </>
            )}
            {outbound && markers.has('outbound') && <LegendRow kind="out" label={t('Outbound targets, located')} n={counts.outLoc} />}
          </div>
          <div className="absolute bottom-2 left-2.5 right-24 flex">{attribution}</div>
        </>
      )}
      {noDb && (
        <div className="absolute inset-x-0 top-1/2 mx-auto w-[min(30rem,calc(100%-1.5rem))] -translate-y-1/2">
          <Unavailable
            compact={size.h < 5}
            className="bg-surface-1"
            icon={<Database className="size-[1.125rem]" />}
            title={t('No Geo-IP database loaded.')}
            reason={size.h >= 5 ? t('Without a database, addresses cannot be mapped to a location. Counters and the table keep working.') : undefined}
            action={
              go ? (
                <Button size="sm" onClick={() => go('/settings?tab=geo')}>
                  {t('Load database')}
                </Button>
              ) : undefined
            }
          />
        </div>
      )}
    </WorldMap>
  );

  return (
    <Content interactive={interactive} className="gap-1.5">
      <div
        ref={hostRef}
        data-theme={forced ? style : undefined}
        style={forced ? FORCED_VARS : undefined}
        className="relative min-h-0 flex-1 overflow-hidden rounded-[var(--cc-radius-md)]"
      >
        {forced ? (
          <ChartThemeProvider hostRef={hostRef} revisionKey={`${style}|${outer.text1}|${outer.mapHttp}|${outer.surface1}`}>
            {map}
          </ChartThemeProvider>
        ) : (
          map
        )}
      </div>
      {!full && (
        <div className="flex min-w-0 flex-none items-center gap-2 text-xs">
          {inbound && (
            <Pill tone="na" tip={interactive ? t('These requests arrive through the tunnel. The real source is not in the proxy logs and is not estimated.') : undefined}>
              <span className="@max-[20rem]:hidden">{t('Origin hidden · tunnel')} · </span>
              <span className="num">{f.count(counts.tunnel)}</span>
            </Pill>
          )}
          {inbound && (
            <span className="num truncate text-fg-3 @max-[30rem]:hidden">
              HTTP {f.count(counts.http)} · {t('Direct')} {f.count(counts.direct)}
            </span>
          )}
          <span className="grow" />
          {attribution}
        </div>
      )}
      {/* limited state: the frame draws the LimitedNote footer (WidgetFrame) */}
    </Content>
  );
}

function LegendRow({ kind, label, n }: { kind: Parameters<typeof KindMark>[0]['kind']; label: string; n: number }) {
  return (
    <div className="flex items-center gap-2 text-fg-2">
      <KindMark kind={kind} />
      <span className="truncate">{label}</span>
      <b className="num ml-auto pl-4 font-normal text-fg-1">{f.count(n)}</b>
    </div>
  );
}

export const geoMap: WidgetType = {
  type: 'geo.map',
  category: 'geo-security',
  name: 'Global Traffic Map',
  description: 'Where connections come from and go to.',
  icon: Globe,
  size: { w: 8, h: 6, minW: 5, minH: 4 },
  mobileH: 5,
  variants: VARIANTS,
  settings: SETTINGS,
  ranges: GEO_RANGES,
  sources: ['geo', 'access.npm'],
  sourceLabel: 'Geo-IP database and proxy access log',
  defaultLink: '/geo',
  keywords: ['map', 'world', 'geo', 'country', 'origin', 'access', 'location'],
  Component: GeoMapWidget,
};
