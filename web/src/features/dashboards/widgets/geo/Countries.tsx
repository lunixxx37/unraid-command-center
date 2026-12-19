// Top Countries `geo.countries` (spec §7.7): countries by number of accesses (inbound split HTTP / direct) and by
// outbound targets. Needs the Geo-IP database (§6.5 rule in widgets/availability.ts).
import { useMemo } from 'react';
import { Flag } from 'lucide-react';
import { DataTable, SplitBar, type Column } from '@/components/ui';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { GeoResp } from '@/pages/geo/types';
import { EmptyNone, FitRows, SourceErrorBlock, WidgetSkeleton } from '../common';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { Content, countSetting, directionSetting, effectivePeriod, GEO_RANGES, geoRefreshMs, periodSetting, readCount, readDirection, useGeo, useGo, useReportLive, type Direction } from './shared';

const VARIANTS: Option[] = [
  { value: 'bar-list-split-by-kind', label: 'Bar list split by kind' },
  { value: 'table', label: 'Table' },
  { value: 'top-3', label: 'Top 3' },
];

const SETTINGS: SettingDef[] = [directionSetting('inbound'), periodSetting(GEO_RANGES), countSetting('entries', 'Entries', 8, 3, 20, (_s, v) => v !== 'top-3')];

export interface CountryRow {
  cc: string;
  country: string;
  http: number;
  direct: number;
  out: number;
}

/** Inbound and outbound country rows merged and sorted by the direction's measure (as the Geo page). */
export function countryRows(d: GeoResp | undefined, dir: Direction): CountryRow[] {
  const m = new Map<string, CountryRow>();
  for (const r of d?.topCountries ?? []) m.set(r.cc, { cc: r.cc, country: r.country, http: r.http, direct: r.direct, out: 0 });
  for (const r of d?.outTopCountries ?? []) {
    const x = m.get(r.cc) ?? { cc: r.cc, country: r.country, http: 0, direct: 0, out: 0 };
    x.out = r.n;
    m.set(r.cc, x);
  }
  const inN = (x: CountryRow) => x.http + x.direct;
  const list = [...m.values()].filter((x) => (dir === 'inbound' ? inN(x) > 0 : dir === 'outbound' ? x.out > 0 : inN(x) + x.out > 0));
  const key = dir === 'outbound' ? (x: CountryRow) => x.out : dir === 'both' ? (x: CountryRow) => inN(x) + x.out : inN;
  return list.sort((a, b) => key(b) - key(a));
}

function CountriesWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant, size } = p;
  const period = effectivePeriod(settings, p.range, GEO_RANGES);
  const dir = readDirection(settings.direction);
  const entries = variant === 'top-3' ? 3 : readCount(settings.entries, 8, 3, 20);
  const go = useGo(navigable);
  const geo = useGeo(period, dir);
  const d = geo.data;
  const rows = useMemo(() => countryRows(d, dir), [d, dir]);
  useReportLive(p.setLive, false, geo.ts, geoRefreshMs(period));

  if (geo.error && !d) return <SourceErrorBlock availability={{ state: 'error', reason: geo.error.message }} onRetry={interactive ? geo.reload : undefined} />;
  if (!d) return <WidgetSkeleton shape="list" />;
  const open = go ? (r: CountryRow) => go(`/geo?range=${period}&dir=${dir === 'outbound' ? 'out' : dir === 'both' ? 'both' : 'in'}&cc=${encodeURIComponent(r.cc)}`) : undefined;
  const inN = (r: CountryRow) => r.http + r.direct;
  const value = (r: CountryRow) => (dir === 'inbound' ? f.count(inN(r)) : dir === 'outbound' ? f.count(r.out) : `${f.count(inN(r))} · ${f.count(r.out)}`);
  // limited state: the frame draws the LimitedNote footer (WidgetFrame); not repeated in the content
  const limited = null;
  if (!rows.length)
    return (
      <Content interactive={interactive}>
        <EmptyNone title={t('No located countries')} condition={t('in the selected time range')} />
      </Content>
    );

  if (variant === 'top-3') {
    const top = rows.slice(0, 3);
    const total = rows.reduce((a, r) => a + (dir === 'outbound' ? r.out : dir === 'both' ? inN(r) + r.out : inN(r)), 0) || 1;
    return (
      <Content interactive={interactive} className="justify-center gap-1.5">
        {top.map((r, i) => {
          const n = dir === 'outbound' ? r.out : dir === 'both' ? inN(r) + r.out : inN(r);
          return (
            <div key={r.cc} className={`grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-2 ${open ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`} onClick={open ? () => open(r) : undefined}>
              <span className="num text-xs text-fg-3">{i + 1}</span>
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-lg font-medium tracking-tight text-fg-1 @max-[16rem]:text-base">{r.country}</span>
                <span className="num text-2xs text-fg-3">{r.cc}</span>
              </span>
              <span className="flex items-baseline gap-2">
                <span className="val text-lg text-fg-1 @max-[16rem]:text-base">{f.count(n)}</span>
                <span className="num text-xs text-fg-3 @max-[18rem]:hidden">{f.pct((n / total) * 100)}</span>
              </span>
            </div>
          );
        })}
        {limited}
      </Content>
    );
  }

  if (variant === 'table') {
    const cols: Column<CountryRow>[] = [
      { key: 'cc', header: '', width: '2.25rem', cell: (r) => <span className="num text-2xs text-fg-3">{r.cc}</span> },
      { key: 'country', header: t('Country'), sort: interactive ? (r) => r.country : undefined, mobile: 'primary', cell: (r) => <span className="text-fg-1">{r.country}</span>, title: (r) => r.country },
    ];
    if (dir !== 'outbound')
      cols.push(
        { key: 'http', header: 'HTTP', align: 'right', sort: interactive ? (r) => r.http : undefined, cell: (r) => f.count(r.http) },
        { key: 'direct', header: t('Direct'), align: 'right', sort: interactive ? (r) => r.direct : undefined, cell: (r) => f.count(r.direct), mobile: 'secondary' },
      );
    if (dir !== 'inbound') cols.push({ key: 'out', header: t('Targets'), align: 'right', sort: interactive ? (r) => r.out : undefined, cell: (r) => f.count(r.out), mobile: 'primary' });
    return (
      <Content interactive={interactive} className="-mx-1">
        <DataTable rows={rows.slice(0, entries)} columns={cols} rowKey={(r) => r.cc} onRowClick={open} dense maxHeight="100%" />
        {limited}
      </Content>
    );
  }

  // Bar list split by kind
  const maxIn = Math.max(1, ...rows.map(inN));
  const maxOut = Math.max(1, ...rows.map((r) => r.out));
  const both = dir === 'both';
  return (
    <Content interactive={interactive}>
      <div className="min-h-0 flex-1">
        <FitRows
          items={rows}
          max={entries}
          rowRem={both ? 2.5 : 1.875}
          row={(r) => (
            <li
              key={r.cc}
              className={`grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(3rem,38%)_auto] items-center gap-x-2.5 text-sm @max-[18rem]:grid-cols-[1.5rem_minmax(0,1fr)_auto] ${both ? 'h-10' : 'h-[1.875rem]'} ${open ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`}
              onClick={open ? () => open(r) : undefined}
            >
              <span className="num text-2xs text-fg-3">{r.cc}</span>
              <span className="truncate text-fg-1">{r.country}</span>
              <span className="flex flex-col gap-1 @max-[18rem]:hidden">
                {dir !== 'outbound' && (
                  <span className="block" style={{ width: `${(inN(r) / maxIn) * 100}%`, minWidth: inN(r) ? '2px' : 0 }}>
                    <SplitBar
                      parts={[
                        { value: r.http, color: 'var(--cc-map-http)', label: `HTTP ${f.count(r.http)}` },
                        { value: r.direct, color: 'var(--cc-map-direct)', label: t('Direct {n}', { n: f.count(r.direct) }) },
                      ]}
                    />
                  </span>
                )}
                {dir !== 'inbound' && (
                  <span className="block" style={{ width: `${(r.out / maxOut) * 100}%`, minWidth: r.out ? '2px' : 0 }}>
                    <SplitBar parts={[{ value: r.out, color: 'var(--cc-map-outbound)', label: t('Targets {n}', { n: f.count(r.out) }) }]} />
                  </span>
                )}
              </span>
              <span className="num text-right text-xs text-fg-1">{value(r)}</span>
            </li>
          )}
        />
      </div>
      {limited}
    </Content>
  );
}

export const geoCountries: WidgetType = {
  type: 'geo.countries',
  category: 'geo-security',
  name: 'Top Countries',
  description: 'Countries by number of accesses.',
  icon: Flag,
  size: { w: 4, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: VARIANTS,
  settings: SETTINGS,
  ranges: GEO_RANGES,
  sources: ['geo', 'access.npm'],
  sourceLabel: 'Geo-IP database',
  defaultLink: '/geo',
  keywords: ['country', 'countries', 'geo', 'origin', 'top'],
  Component: CountriesWidget,
};
