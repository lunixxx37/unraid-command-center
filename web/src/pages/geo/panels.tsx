// Side panels of the Geo Map (DESIGN §7.6, §7.6.1 items 4 and 5).
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, CircleSlash } from 'lucide-react';
import { Dot, EmptyState, Panel, Pill, Segmented, SplitBar, Tip, hatchPattern, useEChart } from '@/components/ui';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import type { GeoDir, GeoOutTarget, GeoResp, GeoTopIp } from './types';
import { KindMark, ago, isActive, place } from './marks';
import { intlLocale, t, tn, useLocale } from '@/i18n';

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Key figures per type, derived from the API response (inbound and outbound separately). */
export function useCounts(d: GeoResp | undefined) {
  return useMemo(() => {
    const http = d?.http ?? [], direct = d?.direct ?? [], out = d?.outbound ?? [];
    const loc = <T extends { acc: number | null; lat: number | null }>(rows: T[]) => rows.filter((r) => r.acc === 1 && r.lat !== null);
    const httpLoc = loc(http), directLoc = loc(direct);
    const cities = (rows: { city: string | null; cc: string | null }[]) => new Set(rows.map((r) => `${r.cc}|${r.city}`)).size;
    const countries = (rows: { cc: string | null }[]) => new Set(rows.map((r) => r.cc)).size;
    const outLoc = out.filter((r) => r.acc === 1 && r.lat !== null);
    return {
      tunnel: d?.tunnel ?? 0,
      httpTotal: d?.httpTotal ?? 0,
      http: sum(httpLoc.map((r) => r.n)),
      httpCities: cities(httpLoc),
      httpCountries: countries(httpLoc),
      direct: sum(directLoc.map((r) => r.n)),
      directCities: cities(directLoc),
      directCountries: countries(directLoc),
      approx: sum(http.filter((r) => r.acc === 2).map((r) => r.n)) + sum(direct.filter((r) => r.acc === 2).map((r) => r.n)),
      directAll: sum(direct.map((r) => r.n)),
      lan: d?.lan ?? 0,
      unlocated: d?.unlocated ?? 0,
      outLoc: sum(outLoc.map((r) => r.ips)),
      outCities: cities(outLoc),
      outCountries: countries(outLoc),
      outApprox: sum(out.filter((r) => r.acc === 2).map((r) => r.ips)),
      outTargets: sum(out.map((r) => r.ips)),
      vpn: new Set((d?.outTargets ?? []).filter((x) => x.vpn).map((x) => x.ip)).size,
      tunnelIp: d?.topIps?.find((x) => x.kind === 'tunnel')?.ip ?? d?.recent?.find((r) => r.kind === 'tunnel')?.ip ?? null,
    };
  }, [d]);
}
export type Counts = ReturnType<typeof useCounts>;

function Tile({ label, mark, value, unit, sub, wide, hatch, na }: { label: ReactNode; mark?: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode; wide?: boolean; hatch?: boolean; na?: string }) {
  return (
    <div className={`cc-panel-inset px-3 py-2.5 ${wide ? 'col-span-2' : ''} ${hatch ? 'hatch' : ''}`}>
      <span className="label-micro flex items-center gap-1.5 whitespace-nowrap">
        {mark}
        {label}
      </span>
      {na ? (
        <div className="mt-1 flex items-center gap-2">
          <span className="val text-2xl text-fg-4">–</span>
          <Pill tone="na" tip={na}>
            {t('not recorded')}
          </Pill>
        </div>
      ) : (
        <div className="val mt-1 text-2xl leading-7 tracking-tight text-fg-1">
          {value}
          {unit && <span className="cc-unit">{unit}</span>}
        </div>
      )}
      {sub && <p className="mt-0.5 text-2xs leading-4 text-fg-3">{sub}</p>}
    </div>
  );
}

/** Header tile: "Origin" (in), "Targets" (out) or both rows (both). */
export function OriginPanel({ dir, c, rangeLabel, containers, onDir }: { dir: GeoDir; c: Counts; rangeLabel: string; containers: { withConns: number; total: number | null }; onDir: (d: GeoDir) => void }) {
  const tunnelPct = c.tunnel + c.httpTotal > 0 ? (c.tunnel / (c.tunnel + c.httpTotal)) * 100 : null;
  const tunnelTile = (
    <Tile wide hatch mark={<CircleSlash className="size-3" />} label={t('Origin hidden')} value={f.count(c.tunnel)} unit={tunnelPct !== null ? t('{pct} of requests', { pct: f.pct(tunnelPct, true) }) : t('requests')} sub={<>{t('Tunnel')} <span className="num">{c.tunnelIp ?? '–'}</span> · {t('not on the map')}</>} />
  );
  if (dir === 'in')
    return (
      <Panel title={t('Origin')} meta={rangeLabel}>
        <div className="grid grid-cols-2 gap-2">
          {tunnelTile}
          <Tile mark={<KindMark kind="http" />} label={t('HTTP, located')} value={f.count(c.http)} sub={t('{cities} cities · {countries} countries', { cities: f.count(c.httpCities), countries: f.count(c.httpCountries) })} />
          <Tile mark={<KindMark kind="direct" />} label={t('Direct, located')} value={f.count(c.direct)} sub={t('{cities} cities · {countries} countries', { cities: f.count(c.directCities), countries: f.count(c.directCountries) })} />
          <Tile mark={<KindMark kind="approx" />} label={t('Approximate')} value={f.count(c.approx)} sub={t('country only')} />
          <Tile mark={<KindMark kind="lan" />} label="LAN" value={f.count(c.lan)} sub={t('private IPs, never geolocated')} />
          {c.unlocated > 0 && <Tile wide label={t('Not located')} value={f.count(c.unlocated)} sub={t('address not in the GeoIP database')} />}
        </div>
      </Panel>
    );
  if (dir === 'out')
    return (
      <Panel title={t('Targets')} meta={rangeLabel}>
        <div className="grid grid-cols-2 gap-2">
          <Tile mark={<KindMark kind="out" />} label={t('Targets located')} value={f.count(c.outLoc)} sub={t('{cities} cities · {countries} countries', { cities: f.count(c.outCities), countries: f.count(c.outCountries) })} />
          <Tile mark={<KindMark kind="outApprox" />} label={t('Approximate')} value={f.count(c.outApprox)} sub={t('country only')} />
          <Tile hatch mark={<CircleSlash className="size-3" />} label={t('VPN endpoint')} value={f.count(c.vpn)} sub={t('final target not visible')} />
          <Tile mark={<KindMark kind="lan" />} label={t('LAN (not mapped)')} value={null} na={t('The server does not report a count of outbound LAN connections to the Geo Map. Private addresses are never geolocated.')} />
          <Tile wide label={t('Containers with connections')} value={<>{f.count(containers.withConns)}<span className="cc-unit">/ {f.count(containers.total)}</span></>} sub={t('outbound to the internet, mapped via the network namespace')} />
        </div>
      </Panel>
    );
  const inTotal = c.tunnel + c.http + c.directAll + c.approx;
  return (
    <Panel title={t('Origin and targets')} meta={rangeLabel}>
      <div className="grid grid-cols-2 gap-2">
        {tunnelTile}
        <button className="col-span-2 rounded-[var(--cc-radius-md)] px-1 py-1.5 text-left hover:bg-surface-2" onClick={() => onDir('in')}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="text-fg-2">← {t('Inbound')}</span>
            <span className="num text-fg-1">
              {f.count(inTotal)} <span className="text-xs text-fg-3">{t('requests/connections')}</span>
            </span>
          </div>
          <div className="mt-1.5">
            <SplitBar
              total={inTotal}
              parts={[
                { value: c.tunnel, color: '', hatch: true, label: t('Origin hidden {n}', { n: f.count(c.tunnel) }) },
                { value: c.http, color: 'var(--cc-map-http)', label: `HTTP ${f.count(c.http)}` },
                { value: c.direct, color: 'var(--cc-map-direct)', label: t('Direct {n}', { n: f.count(c.direct) }) },
                { value: c.approx, color: 'var(--cc-map-approx)', label: t('Approximate {n}', { n: f.count(c.approx) }) },
              ]}
            />
          </div>
        </button>
        <button className="col-span-2 rounded-[var(--cc-radius-md)] px-1 py-1.5 text-left hover:bg-surface-2" onClick={() => onDir('out')}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="text-fg-2">→ {t('Outbound')}</span>
            <span className="num text-fg-1">
              {f.count(c.outTargets)} <span className="text-xs text-fg-3">{t('targets')}</span>
            </span>
          </div>
          <div className="mt-1.5">
            <SplitBar
              total={c.outTargets}
              parts={[
                { value: c.outLoc, color: 'var(--cc-map-outbound)', label: t('located {n}', { n: f.count(c.outLoc) }) },
                { value: c.outApprox, color: 'var(--cc-map-approx)', label: t('country only {n}', { n: f.count(c.outApprox) }) },
              ]}
            />
          </div>
        </button>
      </div>
    </Panel>
  );
}

/** Top countries: split bar by type; in "Both" mode two bars and two columns. */
export function TopCountries({ d, dir, onPick }: { d: GeoResp | undefined; dir: GeoDir; onPick: (cc: string) => void }) {
  const [sortBy, setSortBy] = useState<'in' | 'out'>('in');
  const rows = useMemo(() => {
    const m = new Map<string, { cc: string; country: string; http: number; direct: number; out: number }>();
    for (const r of d?.topCountries ?? []) m.set(r.cc, { cc: r.cc, country: r.country, http: r.http, direct: r.direct, out: 0 });
    for (const r of d?.outTopCountries ?? []) {
      const x = m.get(r.cc) ?? { cc: r.cc, country: r.country, http: 0, direct: 0, out: 0 };
      x.out = r.n;
      m.set(r.cc, x);
    }
    const list = [...m.values()].filter((x) => (dir === 'in' ? x.http + x.direct > 0 : dir === 'out' ? x.out > 0 : true));
    const key = dir === 'out' || (dir === 'both' && sortBy === 'out') ? (x: typeof list[0]) => x.out : (x: typeof list[0]) => x.http + x.direct;
    return list.sort((a, b) => key(b) - key(a)).slice(0, 8);
  }, [d, dir, sortBy]);
  const maxIn = Math.max(1, ...rows.map((r) => r.http + r.direct));
  const maxOut = Math.max(1, ...rows.map((r) => r.out));
  return (
    <Panel
      title={t('Top countries')}
      meta={dir === 'out' ? t('targets per country') : dir === 'in' ? t('located access') : undefined}
      actions={
        dir === 'both' ? (
          <Segmented size="sm" label={t('Sort order')} value={sortBy} onChange={setSortBy} options={[{ value: 'in', label: '←', title: t('Sort by inbound') }, { value: 'out', label: '→', title: t('Sort by outbound') }]} />
        ) : undefined
      }
      bodyClassName="!pt-1"
    >
      {rows.length === 0 ? (
        <EmptyState title={t('No located countries')} condition={t('in the selected time range')} />
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.cc}>
              <button className={`grid w-full grid-cols-[1.75rem_minmax(0,1fr)_minmax(3rem,38%)_auto] items-center gap-x-2.5 border-b border-line-1 text-left text-sm last:border-0 hover:bg-surface-2 ${dir === 'both' ? 'py-1.5' : 'h-7'}`} onClick={() => onPick(r.cc)}>
                <span className="num text-2xs text-fg-3">{r.cc}</span>
                <span className="truncate text-fg-1">{r.country}</span>
                <span className="flex flex-col gap-1">
                  {dir !== 'out' && (
                    <span className="block" style={{ width: `${((r.http + r.direct) / maxIn) * 100}%`, minWidth: r.http + r.direct ? '2px' : 0 }}>
                      <SplitBar parts={[{ value: r.http, color: 'var(--cc-map-http)', label: `HTTP ${f.count(r.http)}` }, { value: r.direct, color: 'var(--cc-map-direct)', label: t('Direct {n}', { n: f.count(r.direct) }) }]} />
                    </span>
                  )}
                  {dir !== 'in' && (
                    <span className="block" style={{ width: `${(r.out / maxOut) * 100}%`, minWidth: r.out ? '2px' : 0 }}>
                      <SplitBar parts={[{ value: r.out, color: 'var(--cc-map-outbound)', label: t('Targets {n}', { n: f.count(r.out) }) }]} />
                    </span>
                  )}
                </span>
                <span className="num text-right text-xs text-fg-1">
                  {dir === 'in' ? f.count(r.http + r.direct) : dir === 'out' ? f.count(r.out) : `${f.count(r.http + r.direct)} · ${f.count(r.out)}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

interface TargetAgg { ip: string; sightings: number; owners: string[]; ports: number[]; city: string | null; country: string | null; cc: string | null; acc: number | null; vpn: boolean; last: number }
export function aggTargets(list: GeoOutTarget[]): TargetAgg[] {
  const m = new Map<string, TargetAgg>();
  for (const g of list) {
    const x = m.get(g.ip) ?? { ip: g.ip, sightings: 0, owners: [], ports: [], city: g.city, country: g.country, cc: g.cc, acc: g.acc, vpn: false, last: 0 };
    x.sightings += g.sightings;
    if (!x.owners.includes(g.owner)) x.owners.push(g.owner);
    if (!x.ports.includes(g.port)) x.ports.push(g.port);
    x.vpn ||= !!g.vpn;
    x.last = Math.max(x.last, g.last);
    m.set(g.ip, x);
  }
  return [...m.values()].sort((a, b) => b.sightings - a.sightings);
}

function SourcesList({ ips, onIp }: { ips: GeoTopIp[]; onIp: (ip: string) => void }) {
  if (!ips.length) return <EmptyState title={t('No external sources')} condition={t('in the selected time range')} />;
  return (
    <ul>
      {ips.slice(0, 8).map((r) => (
        <li key={r.ip}>
          <button className={`grid w-full grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-2.5 border-b border-line-1 py-1.5 text-left last:border-0 hover:bg-surface-2 ${r.kind === 'tunnel' ? 'hatch' : ''}`} onClick={() => onIp(r.ip)}>
            <KindMark kind={r.kind === 'tunnel' ? 'tunnel' : r.acc === 2 ? 'approx' : 'http'} />
            <span className="num truncate text-xs text-fg-1">{r.ip}</span>
            <span className="num row-span-2 text-right text-xs text-fg-1">{f.count(r.n)}</span>
            <span className="col-start-2 truncate text-2xs text-fg-3">{r.kind === 'tunnel' ? t('Tunnel · origin hidden') : `${place(r.city, r.country, r.cc, r.acc)}${r.top_host ? ` · ${r.top_host}` : ''}`}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
function TargetsList({ list, onIp, hostNet }: { list: TargetAgg[]; onIp: (ip: string) => void; hostNet: string[] }) {
  if (!list.length) return <EmptyState title={t('No outbound targets')} condition={t('in the selected time range')} />;
  return (
    <ul>
      {list.slice(0, 8).map((r) => (
        <li key={r.ip}>
          <button className="grid w-full grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-2.5 border-b border-line-1 py-1.5 text-left last:border-0 hover:bg-surface-2" onClick={() => onIp(r.ip)}>
            <KindMark kind={r.acc === 2 ? 'outApprox' : 'out'} />
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="num truncate text-xs text-fg-1">{r.ip}</span>
              {r.vpn && <Pill tone="na" tip={t('The target is the VPN endpoint. Where the traffic goes after that is not visible.')}>{t('VPN endpoint')}</Pill>}
            </span>
            <span className="num row-span-2 text-right text-xs text-fg-1" title={t('Sightings')}>
              {f.count(r.sightings)}
            </span>
            <span className="col-start-2 truncate text-2xs text-fg-3">
              {place(r.city, r.country, r.cc, r.acc)} · {r.owners.map((o) => (hostNet.includes(o) ? `Host (${o})` : o)).join(', ')} · {r.ports.slice(0, 3).join(', ')}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function TopIps({ d, dir, onIp, hostNet, targets }: { d: GeoResp | undefined; dir: GeoDir; onIp: (ip: string) => void; hostNet: string[]; targets: TargetAgg[] }) {
  const [tab, setTab] = useState<'src' | 'dst'>('src');
  const view = dir === 'both' ? tab : dir === 'in' ? 'src' : 'dst';
  return (
    <Panel
      title={dir === 'out' ? t('Top targets') : t('Top IPs')}
      meta={view === 'src' ? t('by count') : t('by sightings')}
      actions={dir === 'both' ? <Segmented size="sm" label={t('Sources or targets')} value={tab} onChange={setTab} options={[{ value: 'src', label: t('Sources') }, { value: 'dst', label: t('Targets') }]} /> : undefined}
      bodyClassName="!pt-1"
    >
      {view === 'src' ? <SourcesList ips={d?.topIps ?? []} onIp={onIp} /> : <TargetsList list={targets} onIp={onIp} hostNet={hostNet} />}
    </Panel>
  );
}

/** Targets by container (§7.6.1 item 5). */
export function ContainerTargets({ d, dir, onDir, hostNet, highlight, onHighlight, owner, onOwner, containersTotal }: { d: GeoResp | undefined; dir: GeoDir; onDir: (d: GeoDir) => void; hostNet: string[]; highlight: string | null; onHighlight: (o: string | null) => void; owner: string | null; onOwner: (o: string | null) => void; containersTotal: number | null }) {
  const [sort, setSort] = useState<'targets' | 'active' | 'name'>('targets');
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => {
    const tg = d?.outTargets ?? [];
    const list = (d?.byContainer ?? []).map((r) => ({ ...r, active: tg.filter((x) => x.owner === r.owner && isActive(x.last)).length }));
    const key = sort === 'name' ? null : sort === 'active' ? (r: (typeof list)[0]) => r.active : (r: (typeof list)[0]) => r.targets;
    return key ? list.sort((a, b) => key(b) - key(a)) : list.sort((a, b) => a.owner.localeCompare(b.owner, intlLocale()));
  }, [d, sort]);
  if (dir === 'in')
    return (
      <Panel
        title={t('Targets by container')}
        actions={
          <button className="cc-btn" data-size="sm" onClick={() => onDir('both')}>
            {t('Show outbound')}
          </button>
        }
      >
        <p className="text-sm text-fg-3">{t('Visible in "Outbound" and "Both" modes.')}</p>
      </Panel>
    );
  const max = Math.max(1, ...rows.map((r) => r.targets));
  const shown = rows.slice(0, 8);
  const rest = rows.length - shown.length;
  const containers = rows.filter((r) => r.owner !== 'Host').length;
  return (
    <Panel
      title={t('Targets by container')}
      actions={<Segmented size="sm" label={t('Sort order')} value={sort} onChange={setSort} options={[{ value: 'targets', label: t('Targets') }, { value: 'active', label: t('Active') }, { value: 'name', label: t('Name') }]} />}
      footer={
        <span>
          {containersTotal !== null
            ? t('{n} of {total} containers with outbound connections · mapped via the network namespace. Volume cannot be measured.', { n: f.count(containers), total: f.count(containersTotal) })
            : tn(containers, '{count} container with outbound connections · mapped via the network namespace. Volume cannot be measured.', '{count} containers with outbound connections · mapped via the network namespace. Volume cannot be measured.', { count: f.count(containers) })}
        </span>
      }
      bodyClassName="!pt-1"
    >
      {rows.length === 0 && <EmptyState title={t('No outbound connections')} condition={t('in the selected time range')} />}
      <ul onMouseLeave={() => onHighlight(null)}>
        {shown.map((r) => {
          const isHost = r.owner === 'Host';
          const isOpen = open === r.owner;
          const top = (d?.outTargets ?? []).filter((x) => x.owner === r.owner).sort((a, b) => b.sightings - a.sightings);
          const label = isHost ? t('Host (Unraid)') : hostNet.includes(r.owner) ? `${r.owner} → Host` : r.owner;
          return (
            <li key={r.owner} className={`border-b border-line-1 last:border-0 ${highlight === r.owner || owner === r.owner ? 'bg-surface-2' : ''}`} onMouseEnter={() => onHighlight(r.owner)}>
              <div className="grid h-[1.875rem] grid-cols-[1rem_minmax(0,1fr)_minmax(2.5rem,28%)_auto] items-center gap-x-2 text-sm">
                <button className="text-fg-3 hover:text-fg-1" aria-label={isOpen ? t('Collapse') : t('Expand')} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.owner)}>
                  {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                </button>
                <Tip content={isHost ? (hostNet.length ? t('includes containers on the host network ({names})', { names: hostNet.join(', ') }) : t('includes containers on the host network')) : hostNet.includes(r.owner) ? t('Host network, container cannot be separated') : t('Click to filter the map, lists and table to {name}', { name: r.owner })}>
                  <button className="flex min-w-0 items-center gap-1.5 text-left text-fg-1 hover:text-accent-fg" onClick={() => onOwner(owner === r.owner ? null : r.owner)}>
                    <Dot tone={isActive(r.last) ? 'ok' : 'off'} label={isActive(r.last) ? t('active') : t('last seen {time}', { time: ago(r.last) })} />
                    <span className="truncate">{label}</span>
                    {r.vpn ? <Pill tone="na" tip={t('The target is the VPN endpoint. Where the traffic goes after that is not visible.')}>VPN</Pill> : null}
                  </button>
                </Tip>
                <span className="cc-bar">
                  <i style={{ transform: `scaleX(${r.targets / max})`, background: 'var(--cc-map-outbound)' }} />
                </span>
                <span className="num whitespace-nowrap text-right text-xs text-fg-1">
                  {f.count(r.targets)} <span className="text-fg-3">· {r.countries === 1 ? top[0]?.cc ?? t('1 country') : t('{n} countries', { n: f.count(r.countries) })}</span>
                </span>
              </div>
              {isOpen && (
                <div className="pb-2 pl-6">
                  {top.slice(0, 5).map((x) => (
                    <div key={`${x.ip}:${x.port}`} className="grid grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-2 py-0.5 text-xs">
                      <KindMark kind={x.acc === 2 ? 'outApprox' : 'out'} />
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="num truncate text-fg-1">{x.ip}</span>
                        <span className="truncate text-fg-3">{place(x.city, x.country, x.cc, x.acc)}</span>
                        {x.vpn ? <Pill tone="na">{t('VPN endpoint')}</Pill> : null}
                      </span>
                      <span className="num text-fg-2">{x.port}</span>
                    </div>
                  ))}
                  <button className="cc-link mt-1 text-xs" onClick={() => onOwner(r.owner)}>
                    {t('All {n} in the table', { n: f.count(r.targets) })}
                  </button>
                </div>
              )}
            </li>
          );
        })}
        {rest > 0 && <li className="py-1.5 text-xs text-fg-3">{t('Others ({n})', { n: f.count(rest) })}</li>}
        <li className="hatch mt-1 rounded-[var(--cc-radius-sm)] px-2 py-1.5 text-xs text-fg-2">
          <span className="flex items-center gap-1.5">
            <CircleSlash className="size-3 text-fg-3" />
            {t('VMs: connections from inside a VM are not visible from the host')}
          </span>
        </li>
      </ul>
    </Panel>
  );
}

/** Timeline: bars per interval, stacked by type; mirrored in "Both" mode. Clicking selects an interval. */
export function Timeline({ d, dir, sel, onSel, rangeLabel }: { d: GeoResp | undefined; dir: GeoDir; sel: [number, number] | null; onSel: (r: [number, number] | null) => void; rangeLabel: string }) {
  const th = useChartTheme();
  const locale = useLocale();
  const model = useMemo(() => {
    if (!d) return null;
    const range = d.range;
    const bucket = d.timeline?.bucket ?? (range === '30d' ? 86400e3 : range === '7d' ? 6 * 3600e3 : range === '24h' ? 3600e3 : 300000);
    const start = Math.floor(d.from / bucket) * bucket;
    const now = Date.now();
    const keys: number[] = [];
    for (let b = start; b <= now; b += bucket) keys.push(b);
    const idx = (ts: number) => Math.floor((Math.floor(ts / bucket) * bucket - start) / bucket);
    const tunnel = keys.map(() => 0), http = keys.map(() => 0), out = keys.map(() => 0);
    for (const r of d.timeline?.rows ?? []) {
      const i = idx(r.b);
      if (i < 0 || i >= keys.length) continue;
      (r.kind === 'tunnel' ? tunnel : http)[i] += r.n;
    }
    // outbound: targets whose time span (first … last seen) touches the interval
    for (const tg of d.outTargets ?? []) {
      const a = Math.max(0, idx(tg.first)), b = Math.min(keys.length - 1, idx(tg.last));
      for (let i = a; i <= b; i++) out[i]++;
    }
    return { bucket, keys, tunnel, http, out };
  }, [d]);
  const fmtB = (ts: number, bucket: number) => (bucket >= 86400e3 ? f.dateShort(ts) : bucket >= 6 * 3600e3 ? `${f.dateShort(ts)} ${f.timeShort(ts)}` : f.timeShort(ts));
  const option = useMemo(() => {
    if (!model) return null;
    const pattern = hatchPattern(th.naHatch);
    const showIn = dir !== 'out', showOut = dir !== 'in';
    const mir = dir === 'both';
    const selIdx = sel ? model.keys.indexOf(sel[0]) : -1;
    const op = (i: number) => (selIdx < 0 || selIdx === i ? 1 : 0.35);
    const series: any[] = [];
    if (showIn) {
      series.push({ id: 'tunnel', name: t('Origin hidden'), type: 'bar', stack: 'in', barCategoryGap: '18%', itemStyle: { color: { image: pattern, repeat: 'repeat' }, borderColor: th.line3, borderWidth: 1 }, data: model.tunnel.map((v, i) => ({ value: v, itemStyle: { opacity: op(i) } })) });
      series.push({ id: 'http', name: 'HTTP', type: 'bar', stack: 'in', itemStyle: { color: th.mapHttp }, data: model.http.map((v, i) => ({ value: v, itemStyle: { opacity: op(i) } })) });
    }
    if (showOut) series.push({ id: 'out', name: t('Outbound (active targets)'), type: 'bar', stack: 'out', barGap: mir ? '-100%' : undefined, itemStyle: { color: th.mapOutbound }, data: model.out.map((v, i) => ({ value: mir ? -v : v, itemStyle: { opacity: op(i) } })) });
    return {
      animation: !reducedMotion(),
      // All axis labels inside the box, also the ends: containLabel only reserved their height, so the last date,
      // centred under the last bar, ran past the right edge ("Sat 19/1"). top 2 + the top label's half height = the
      // former plot top of 8 px.
      grid: { left: 4, right: 8, top: 2, bottom: 4, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
      tooltip: {
        trigger: 'axis', transitionDuration: 0, backgroundColor: th.surface3, borderWidth: 0, padding: [8, 10], extraCssText: `border-radius:7px;box-shadow:0 12px 32px -8px rgb(0 0 0 / .7), 0 0 0 1px ${th.line2};`,
        axisPointer: { type: 'shadow', shadowStyle: { color: th.line1 } },
        formatter: (ps: any[]) => {
          const i = ps[0]?.dataIndex ?? 0;
          const a = model.keys[i];
          const rows = ps.map((p) => `<div class="cc-ctip-r"><i style="background:${p.seriesId === 'tunnel' ? th.text3 : p.color}"></i><span>${p.seriesName}</span><b>${f.count(Math.abs(p.value))}</b></div>`).join('');
          return `<div class="cc-ctip"><div class="cc-ctip-h">${fmtB(a, model.bucket)} – ${f.timeShort(a + model.bucket)}</div>${rows}<div style="color:var(--cc-text-3);margin-top:0.25rem">${t('Click to select the interval')}</div></div>`;
        },
      },
      xAxis: { type: 'category', data: model.keys, axisLine: { lineStyle: { color: th.line2 } }, axisTick: { show: false }, axisLabel: { color: th.text3, fontFamily: th.fontMono, fontSize: 11, hideOverlap: true, formatter: (v: string) => fmtB(Number(v), model.bucket) } },
      yAxis: { type: 'value', splitNumber: 3, axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { color: th.grid } }, axisLabel: { color: th.text3, fontFamily: th.fontMono, fontSize: 11, formatter: (v: number) => f.count(Math.abs(v)) } },
      series,
    };
  }, [model, th, dir, sel, locale]);
  const pick = useRef<(k: number) => void>(() => {});
  pick.current = (k: number) => {
    if (!model) return;
    onSel(sel && sel[0] === k ? null : [k, k + model.bucket]);
  };
  const { ref } = useEChart(option, [option], {
    notMerge: true,
    onInit: (c) =>
      c.on('click', (p: any) => {
        const k = Number(p.name);
        if (Number.isFinite(k)) pick.current(k);
      }),
  });
  const legend = (
    <div className="flex items-center gap-3 text-xs text-fg-2">
      {dir !== 'out' && (
        <>
          <span className="inline-flex items-center gap-1.5">
            <KindMark kind="tunnel" size={0.5} />
            {t('hidden')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-0.5 w-2.5 rounded-[1px]" style={{ background: 'var(--cc-map-http)' }} />
            HTTP
          </span>
        </>
      )}
      {dir !== 'in' && (
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-0.5 w-2.5 rounded-[1px]" style={{ background: 'var(--cc-map-outbound)' }} />
          {t('active targets')}
        </span>
      )}
    </div>
  );
  return (
    <Panel
      title={t('Timeline')}
      meta={model ? `${(() => { const bucket = model.bucket >= 86400e3 ? t('day') : model.bucket >= 3600e3 ? `${model.bucket / 3600e3} h` : `${model.bucket / 60000} min`; return dir === 'out' ? t('Targets per {bucket}', { bucket }) : t('Requests per {bucket}', { bucket }); })()} · ${rangeLabel}${sel ? ` · ${t('Selection {from} – {to}', { from: f.timeShort(sel[0]), to: f.timeShort(sel[1]) })}` : ''}` : rangeLabel}
      actions={legend}
      footer={dir !== 'in' ? <span>{t('Outbound: targets seen open at least once in the interval (sampled every 5 s). Direct inbound connections are not included in the timeline.')}</span> : <span>{t('Direct inbound connections are not included in the timeline, only proxy requests.')}</span>}
    >
      <div ref={ref} role="img" aria-label={t('Access per time interval')} style={{ height: '7rem' }} />
    </Panel>
  );
}

