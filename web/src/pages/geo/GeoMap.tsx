// Geo Map (DESIGN §7.6 + §7.6.1): origin of external access and outbound targets, offline map, live light dots.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Database, Pause, Play } from 'lucide-react';
import { Button, Chip, ErrorState, PageHeader, Panel, SearchInput, Segmented, Skeleton, Unavailable } from '@/components/ui';
import { useApi, useDebounced, useMedia } from '@/lib/hooks';
import { useStream } from '@/lib/live';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import type { Container, GeoLive } from '@/shell/types';
import type { GeoDir, GeoRange, GeoResp } from './types';
import { WorldMap, type MapFlight, type MapPoint } from './WorldMap';
import { KindMark, dbStand, kindLabel, place } from './marks';
import { ContainerTargets, OriginPanel, Timeline, TopCountries, TopIps, aggTargets, useCounts } from './panels';
import { AccessTable, IpDrawer, buildRows, filterRows } from './table';
import { t, useLocale } from '@/i18n';

// Labels are English source text; translated at render time.
const RANGES: { value: GeoRange; label: string }[] = [
  { value: 'live', label: 'Live' },
  { value: '1h', label: '1 h' },
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 d' },
  { value: '30d', label: '30 d' },
];
const RANGE_LABEL: Record<GeoRange, string> = { live: 'Live · last hour', '1h': '1 h', '24h': '24 h', '7d': '7 d', '30d': '30 d' };
const REFRESH: Record<GeoRange, number> = { live: 30000, '1h': 30000, '24h': 60000, '7d': 300000, '30d': 300000 };
const DIR_KEY = 'cc.geo.dir';

export default function GeoMap() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  useLocale();
  const rawRange = sp.get('range') as GeoRange | null;
  const range: GeoRange = rawRange && RANGE_LABEL[rawRange] ? rawRange : '24h';
  const rawDir = (sp.get('dir') ?? localStorage.getItem(DIR_KEY)) as GeoDir | null;
  const dir: GeoDir = rawDir === 'out' || rawDir === 'both' ? rawDir : 'in';
  const hideStr = sp.get('hide') ?? '';
  const hide = useMemo(() => new Set(hideStr.split(',').filter(Boolean)), [hideStr]);
  const owner = sp.get('c');
  const cc = sp.get('cc');
  const city = sp.get('city');
  const ip = sp.get('ip');
  const set = useCallback(
    (patch: Record<string, string | null>) =>
      setSp(
        (prev) => {
          const n = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) v === null || v === '' ? n.delete(k) : n.set(k, v);
          return n;
        },
        { replace: true },
      ),
    [setSp],
  );
  const setDir = useCallback(
    (d: GeoDir) => {
      localStorage.setItem(DIR_KEY, d);
      set({ dir: d });
    },
    [set],
  );
  const toggleHide = (k: string) => {
    const n = new Set(hide);
    n.has(k) ? n.delete(k) : n.add(k);
    set({ hide: [...n].join(',') || null });
  };

  const [paused, setPaused] = useState(false);
  const geo = useApi<GeoResp>(`/geo?range=${range}&dir=${dir}`, { refreshMs: paused ? undefined : REFRESH[range] });
  const d = geo.data?.dir === dir ? geo.data : undefined;
  const docker = useApi<{ containers: Container[] }>('/docker/containers', { refreshMs: 60000 });
  const hostNet = useMemo(() => (docker.data?.containers ?? []).filter((c) => c.netShared).map((c) => c.name), [docker.data]);
  const counts = useCounts(d);

  // ---------- Live stream ----------
  const [live, setLive] = useState<GeoLive[]>([]);
  const [flights, setFlights] = useState<MapFlight[]>([]);
  const [lastEv, setLastEv] = useState<GeoLive | null>(null);
  const [buffered, setBuffered] = useState(0);
  const [extraOut, setExtraOut] = useState(0);
  const st = useRef({ paused, dir, range, outWin: { start: 0, n: 0 }, pairs: new Map<string, number>(), seq: 0 });
  st.current.paused = paused;
  st.current.dir = dir;
  st.current.range = range;
  useEffect(() => {
    setLive([]);
    setFlights([]);
    setExtraOut(0);
  }, [dir, range]);
  useStream<GeoLive>('geo.live', (e) => {
    const s = st.current;
    const out = e.dir === 'out';
    if ((s.dir === 'in' && out) || (s.dir === 'out' && !out)) return;
    if (s.paused) {
      setBuffered((b) => b + 1);
      return;
    }
    if (out) {
      // The same pair within 60 s does not count as new
      const k = `${e.owner}|${e.ip}|${e.port}`;
      const prev = s.pairs.get(k);
      s.pairs.set(k, e.ts);
      if (s.pairs.size > 5000) s.pairs.clear();
      if (prev && e.ts - prev < 60000) return;
    }
    setLastEv(e);
    setLive((l) => [e, ...l].slice(0, 200));
    if (s.range !== 'live' || e.type === 'tunnel' || e.lat === null || e.lon === null || e.acc !== 'city' || reducedMotion()) return;
    if (out) {
      const now = Date.now();
      if (now - s.outWin.start > 5000) s.outWin = { start: now, n: 0 };
      if (s.outWin.n >= 6) {
        setExtraOut((x) => x + 1);
        return;
      }
      s.outWin.n++;
    }
    const kind = e.type === 'outbound' ? 'outbound' : e.type === 'direct' ? 'direct' : 'http';
    setFlights((fl) => [...fl, { id: `${++s.seq}`, kind, lat: e.lat!, lon: e.lon! } as MapFlight].slice(-24));
  });
  useEffect(() => {
    if (!extraOut) return;
    const tm = setTimeout(() => setExtraOut(0), 8000);
    return () => clearTimeout(tm);
  }, [extraOut]);

  // ---------- Keys I / O / B ----------
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const k = e.key.toLowerCase();
      if (k === 'i') setDir('in');
      else if (k === 'o') setDir('out');
      else if (k === 'b') setDir('both');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [setDir]);

  // ---------- Map points ----------
  const points = useMemo(() => {
    const pts: MapPoint[] = [];
    if (!d?.geo.loaded) return pts;
    const ok = (acc: number | null) => acc !== 2 || !hide.has('approx');
    if (dir !== 'out') {
      if (!hide.has('http'))
        for (const r of d.http ?? []) if (r.lat !== null && r.lon !== null && ok(r.acc)) pts.push({ id: `h|${r.lat}|${r.lon}|${r.cc}|${r.city}`, kind: 'http', approx: r.acc === 2, lat: r.lat, lon: r.lon, n: r.n, city: r.city, country: r.country, cc: r.cc, last: r.last, ips: r.ips });
      if (!hide.has('direct'))
        for (const r of d.direct ?? []) if (r.lat !== null && r.lon !== null && ok(r.acc)) pts.push({ id: `d|${r.lat}|${r.lon}|${r.cc}|${r.city}`, kind: 'direct', approx: r.acc === 2, lat: r.lat, lon: r.lon, n: r.n, city: r.city, country: r.country, cc: r.cc, last: r.last, ips: r.ips, sightings: r.sightings, owners: r.owners?.split(',') ?? [] });
    }
    if (dir !== 'in' && !(dir === 'both' && hide.has('out')))
      for (const r of d.outbound ?? []) {
        if (r.lat === null || r.lon === null || !ok(r.acc)) continue;
        const owners = r.owners?.split(',') ?? [];
        if (owner && !owners.includes(owner)) continue;
        pts.push({ id: `o|${r.lat}|${r.lon}|${r.cc}|${r.city}`, kind: 'outbound', approx: r.acc === 2, lat: r.lat, lon: r.lon, n: r.ips, city: r.city, country: r.country, cc: r.cc, last: r.last, first: r.first, ips: r.ips, sightings: r.sightings, owners, vpn: !!r.vpn });
      }
    return pts;
  }, [d, dir, hide, owner]);
  const server = d?.server && d.server.lat !== null && d.server.lon !== null ? { lat: d.server.lat, lon: d.server.lon, label: d.server.label } : null;

  // ---------- Lists and table ----------
  const [q, setQ] = useState('');
  const qd = useDebounced(q, 200);
  const [span, setSpan] = useState<[number, number] | null>(null);
  const [hl, setHl] = useState<string | null>(null);
  useEffect(() => setSpan(null), [range, dir]);
  const allRows = useMemo(() => buildRows(d, live, hostNet), [d, live, hostNet]);
  const rows = useMemo(() => filterRows(allRows, { dir, owner, cc, city, span, q: qd, hide }), [allRows, dir, owner, cc, city, span, qd, hide]);
  const targets = useMemo(() => aggTargets((d?.outTargets ?? []).filter((x) => (!owner || x.owner === owner) && (!cc || x.cc === cc) && (!city || x.city === city))), [d, owner, cc, city]);
  const withConns = (d?.byContainer ?? []).filter((r) => r.owner !== 'Host').length;

  const xl = useMedia('(min-width: 1920px)');
  const mobile = useMedia('(max-width: 639px)');
  const tablet = useMedia('(max-width: 1023px)');
  const [legendOpen, setLegendOpen] = useState(false);
  const serverCountry = d?.server.label.split(' · ')[1];
  const noDb = d && !d.geo.loaded;

  const openIp = useCallback((x: string) => set({ ip: x }), [set]);
  const ticker = lastEv ?? null;

  // ---------- Map overlays ----------
  const legendRows = (
    <>
      <span className="label-micro mb-0.5">{t('Access type · {range}', { range: t(RANGE_LABEL[range]) })}</span>
      {dir !== 'out' && (
        <>
          <LegendRow kind="http" label={kindLabel('http')} n={counts.http} />
          <LegendRow kind="direct" label={kindLabel('direct')} n={counts.direct} />
          <LegendRow kind="approx" label={kindLabel('approx')} n={counts.approx} />
          <LegendRow kind="tunnel" label={kindLabel('tunnel')} n={counts.tunnel} />
          <LegendRow kind="lan" label={kindLabel('lan')} n={counts.lan} />
        </>
      )}
      {dir !== 'in' ? (
        <>
          <LegendRow kind="out" label={t('Outbound targets, located')} n={counts.outLoc} />
          <LegendRow kind="outApprox" label={kindLabel('outApprox')} n={counts.outApprox} />
        </>
      ) : (
        <button className="flex items-center gap-2 text-left text-fg-3 hover:text-fg-2" onClick={() => setDir('both')}>
          <KindMark kind="out" />
          {t('Outbound connections · hidden')}
        </button>
      )}
    </>
  );
  const mapBlock = (
    <Panel live={!paused && !noDb} headless flush>
      <div className="relative w-full" style={{ aspectRatio: mobile ? '4 / 3' : '1400 / 757', minHeight: '15rem' }}>
        {geo.initial ? (
          <Skeleton className="absolute inset-0" />
        ) : (
          <WorldMap
            points={points}
            server={server}
            tunnel={dir !== 'out' && d ? { count: counts.tunnel, ip: counts.tunnelIp } : null}
            tunnelTile={!mobile}
            loops={range !== 'live' && !paused}
            flights={flights}
            highlightOwner={hl ?? owner}
            hostNet={hostNet}
            maxLinesIn={dir === 'both' ? 20 : 40}
            maxLinesOut={dir === 'both' ? 20 : 25}
            onPointClick={(p) => set({ cc: p.cc, city: p.approx ? null : p.city })}
            ariaLabel={t('World map: {inbound} located inbound accesses, {out} outbound targets, {tunnel} requests with hidden origin', { inbound: f.count(counts.http + counts.direct), out: f.count(counts.outLoc), tunnel: f.count(counts.tunnel) })}
          >
            {!mobile && (
              <div className="cc-float absolute right-3 top-3 flex max-w-[calc(100%-1.5rem)] items-center gap-2.5 rounded-[var(--cc-radius-md)] px-3 py-2 text-xs" style={{ boxShadow: '0 0 0 1px var(--cc-line-1)' }}>
                {!paused && <span className="cc-live" aria-hidden />}
                <span className="text-fg-3">{paused ? t('Paused') : t('Latest')}</span>
                {ticker ? (
                  <>
                    <span className="num text-fg-1">{f.time(ticker.ts)}</span>
                    <span className="flex min-w-0 items-center gap-1.5 truncate text-fg-2">
                      <KindMark kind={ticker.type === 'tunnel' ? 'tunnel' : ticker.type === 'outbound' ? 'out' : ticker.type === 'direct' ? 'direct' : ticker.acc === 'country' ? 'approx' : 'http'} />
                      {ticker.type === 'outbound' ? `${ticker.owner ?? ''} → ` : ''}
                      {ticker.type === 'tunnel' ? t('Origin hidden') : place(ticker.city, ticker.country, ticker.cc, ticker.acc === 'city' ? 1 : 2)}
                    </span>
                    <span className="num truncate text-fg-3">{ticker.type === 'outbound' || ticker.type === 'direct' ? `:${ticker.port ?? ''}` : ticker.host ? `→ ${ticker.host}` : ''}</span>
                  </>
                ) : (
                  <span className="text-fg-3">{t('Waiting for new access …')}</span>
                )}
                {extraOut > 0 && <span className="text-fg-3">{t('+ {n} more outbound connections', { n: f.count(extraOut) })}</span>}
                {paused && buffered > 0 && <span className="text-fg-3">{t('{n} new', { n: f.count(buffered) })}</span>}
              </div>
            )}
            {!mobile && (!tablet || legendOpen) && (
              <div className="cc-float absolute bottom-9 left-3 flex flex-col gap-1 rounded-[var(--cc-radius-md)] px-3 py-2.5 text-xs" style={{ boxShadow: '0 0 0 1px var(--cc-line-1)' }}>
                {legendRows}
              </div>
            )}
            {!mobile && tablet && (
              <button className="cc-btn absolute left-3 top-3" data-size="sm" onClick={() => setLegendOpen((o) => !o)} aria-expanded={legendOpen}>
                {t('Legend')}
              </button>
            )}
            <div className="absolute bottom-2.5 left-3 right-24 truncate text-2xs text-fg-3">
              <a className="cc-link" href={d?.geo.attribution.url ?? 'https://db-ip.com'} target="_blank" rel="noopener noreferrer">
                {d?.geo.attribution.text ?? 'IP Geolocation by DB-IP'}
              </a>{' '}
              · {t('Version {v} · city locations are approximate', { v: dbStand(d?.geo.buildEpoch, d?.geo.version) })}
            </div>
            {noDb && (
              <div className="absolute inset-x-0 top-1/2 mx-auto w-[min(34rem,calc(100%-2rem))] -translate-y-1/2">
                <Unavailable
                  className="bg-surface-1"
                  icon={<Database className="size-[1.125rem]" />}
                  title={t('No GeoIP database loaded')}
                  reason={t('Without a database, addresses cannot be mapped to a location. Counters and the table keep working.')}
                  detail={d?.geo.error ?? undefined}
                  action={
                    <Button size="sm" onClick={() => nav('/settings?tab=geo')}>
                      {t('Load database')}
                    </Button>
                  }
                />
              </div>
            )}
          </WorldMap>
        )}
      </div>
      {mobile && dir !== 'out' && d && (
        <div className="hatch flex items-center gap-2 border-t border-line-1 px-3 py-2 text-xs text-fg-2">
          <KindMark kind="tunnel" />
          {t('Origin hidden · tunnel')} <span className="num text-fg-1">{f.count(counts.tunnel)}</span> {t('requests via')} <span className="num">{counts.tunnelIp ?? '–'}</span>
        </div>
      )}
    </Panel>
  );

  if (geo.error && !geo.data)
    return (
      <>
        <PageHeader title="Geo Map" sub={t('Origin of external access')} />
        <Panel title={t('Map')}>
          <ErrorState reason={geo.error.message} detail={`GET /api/geo · ${geo.error.status || t('no response')}`} onRetry={geo.reload} />
        </Panel>
      </>
    );

  const origin = <OriginPanel dir={dir} c={counts} rangeLabel={t(RANGE_LABEL[range])} containers={{ withConns, total: docker.data?.containers.length ?? null }} onDir={setDir} />;
  const countries = <TopCountries d={d} dir={dir} onPick={(x) => set({ cc: x, city: null })} />;
  const ips = <TopIps d={d} dir={dir} onIp={openIp} hostNet={hostNet} targets={targets} />;
  const ctr = <ContainerTargets d={d} dir={dir} onDir={setDir} hostNet={hostNet} highlight={hl} onHighlight={setHl} owner={owner} onOwner={(o) => set({ c: o })} containersTotal={docker.data?.containers.length ?? null} />;
  const side = (dir === 'in' ? [origin, countries, ips] : [origin, countries, ips, ctr]).map((el, i) => <Fragment key={i}>{el}</Fragment>);
  const timeline = <Timeline d={d} dir={dir} sel={span} onSel={setSpan} rangeLabel={t(RANGE_LABEL[range])} />;
  const table = (
    <Panel
      title={dir === 'in' ? t('Access') : dir === 'out' ? t('Targets') : t('Access and targets')}
      live={range === 'live' && !paused}
      meta={dir !== 'out' ? t('{shown} of {total} · grouped by source and target', { shown: f.count(rows.length), total: f.count(allRows.length) }) : t('{shown} of {total}', { shown: f.count(rows.length), total: f.count(allRows.length) })}
      actions={<SearchInput value={q} onChange={setQ} placeholder={t('IP, target, location …')} pageSearch className="w-52 max-sm:w-36" />}
      flush
      footer={<span>{t('Per-connection data volume cannot be measured (conntrack accounting is off). Requests and connections are counted.')}{dir !== 'out' ? ` ${t('The server reports direct inbound connections only per location; they appear on the map, not in the table.')}` : ''}</span>}
    >
      {geo.initial ? <Skeleton lines={8} className="p-4" /> : <AccessTable rows={rows} dir={dir} onIp={openIp} maxHeight="30rem" />}
    </Panel>
  );

  const filterChips = (
    <>
      {owner && <Chip active onRemove={() => set({ c: null })}>{t('Container: {name}', { name: owner })}</Chip>}
      {cc && <Chip active onRemove={() => set({ cc: null, city: null })}>{t('Location: {place}', { place: city ? `${city}, ${cc}` : cc })}</Chip>}
      {span && <Chip active onRemove={() => setSpan(null)}>{`${f.timeShort(span[0])} – ${f.timeShort(span[1])}`}</Chip>}
    </>
  );

  return (
    <>
      <PageHeader title="Geo Map" sub={serverCountry ? t('Origin of external access · server location {place}', { place: serverCountry }) : t('Origin of external access')}>
        {filterChips}
        <Segmented label={t('Direction')} value={dir} onChange={setDir} options={[{ value: 'in', label: t('Inbound'), title: t('Key {k}', { k: 'I' }) }, { value: 'out', label: t('Outbound'), title: t('Key {k}', { k: 'O' }) }, { value: 'both', label: t('Both'), title: t('Key {k}', { k: 'B' }) }]} />
        <span className="flex items-center gap-1.5">
          <KindChip kind="http" label="HTTP" on={dir !== 'out' && !hide.has('http')} disabled={dir === 'out'} onClick={() => toggleHide('http')} />
          <KindChip kind="direct" label={t('Direct')} on={dir !== 'out' && !hide.has('direct')} disabled={dir === 'out'} onClick={() => toggleHide('direct')} />
          <KindChip kind="approx" label={t('Approximate')} on={!hide.has('approx')} onClick={() => toggleHide('approx')} />
          <KindChip kind="out" label={t('Outbound')} on={dir === 'out' || (dir === 'both' && !hide.has('out'))} disabled={dir !== 'both'} onClick={() => toggleHide('out')} />
        </span>
        <Segmented label={t('Time range')} value={range} onChange={(v) => set({ range: v })} options={RANGES.map((r) => ({ ...r, label: t(r.label) }))} />
        <Button
          icon={paused ? <Play /> : <Pause />}
          onClick={() => {
            setPaused((p) => !p);
            setBuffered(0);
          }}
        >
          {paused ? t('Resume') : t('Pause')}
        </Button>
      </PageHeader>

      {xl ? (
        <div className="cc-page-enter grid grid-cols-[minmax(0,1fr)_minmax(22rem,25%)] items-start gap-[var(--cc-gap)]">
          <div className="flex min-w-0 flex-col gap-[var(--cc-gap)]">
            {mapBlock}
            {timeline}
            {table}
          </div>
          <div className="flex min-w-0 flex-col gap-[var(--cc-gap)]">{side}</div>
        </div>
      ) : (
        <div className="cc-page-enter flex flex-col gap-[var(--cc-gap)]">
          {mobile && origin}
          {mapBlock}
          <div className={`grid items-start gap-[var(--cc-gap)] ${mobile ? 'grid-cols-1' : side.length === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2 md:grid-cols-3'}`}>{mobile ? side.slice(1) : side}</div>
          {timeline}
          {table}
        </div>
      )}
      <IpDrawer ip={ip} onClose={() => set({ ip: null })} d={d} />
    </>
  );
}

function LegendRow({ kind, label, n }: { kind: Parameters<typeof KindMark>[0]['kind']; label: string; n: number }) {
  return (
    <div className="flex items-center gap-2 text-fg-2">
      <KindMark kind={kind} />
      <span>{label}</span>
      <b className="num ml-auto pl-5 font-normal text-fg-1">{f.count(n)}</b>
    </div>
  );
}

function KindChip({ kind, label, on, disabled, onClick }: { kind: 'http' | 'direct' | 'approx' | 'out'; label: string; on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <span style={disabled ? { opacity: 0.45, pointerEvents: 'none' } : undefined} title={disabled ? (kind === 'out' ? t('Can only be toggled in "Both" mode') : t('Not available in "Outbound" mode')) : undefined}>
      <Chip active={on} onClick={onClick}>
        <KindMark kind={kind} />
        {label}
      </Chip>
    </span>
  );
}
