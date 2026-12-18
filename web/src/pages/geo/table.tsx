// Access table (inbound grouped by source and target, outbound per container/target/port) and IP drawer.
import { useMemo } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Copyable, DataTable, Drawer, EmptyState, ErrorState, Pill, Skeleton, type Column } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { GeoLive } from '@/shell/types';
import type { GeoDir, GeoResp, IpAccess } from './types';
import { KindMark, accWord, ago, isActive, place, type MarkKind } from './marks';
import { t, useLocale } from '@/i18n';

export interface AccRow {
  key: string;
  dir: 'in' | 'out';
  kind: MarkKind;
  last: number;
  first: number | null;
  ip: string;
  city: string | null;
  country: string | null;
  cc: string | null;
  acc: number | null;
  target: string;
  who: string | null;
  status: number | null;
  count: number;
  vpn: boolean;
  fresh?: boolean;
}

export interface RowFilter { dir: GeoDir; owner: string | null; cc: string | null; city: string | null; span: [number, number] | null; q: string; hide: Set<string> }

// English source text; translated where it is rendered.
const VOL_REASON = 'Per-connection data volume cannot be measured. conntrack accounting is disabled on the server; Command Center does not change server settings.';

export function buildRows(d: GeoResp | undefined, live: GeoLive[], hostNet: string[]): AccRow[] {
  const rows: AccRow[] = [];
  if (!d) return rows;
  // inbound: proxy requests grouped by source and target
  const grp = new Map<string, AccRow>();
  const addIn = (ts: number, ip: string, kind: 'http' | 'tunnel', host: string | null, status: number | null, city: string | null, country: string | null, cc: string | null, acc: number | null, fresh = false) => {
    const k = `in|${ip}|${host ?? ''}`;
    const x = grp.get(k);
    if (x) {
      x.count++;
      if (ts > x.last) {
        x.last = ts;
        x.status = status;
        x.fresh ||= fresh;
      }
      return;
    }
    grp.set(k, { key: k, dir: 'in', kind: kind === 'tunnel' ? 'tunnel' : acc === 2 ? 'approx' : 'http', last: ts, first: null, ip, city, country, cc, acc, target: host ?? '–', who: null, status, count: 1, vpn: false, fresh });
  };
  if (d.dir !== 'out') {
    const seen = new Set((d.recent ?? []).map((r) => `${r.ts}|${r.ip}|${r.host}`));
    for (const e of live) if ((e.type === 'http' || e.type === 'tunnel') && !seen.has(`${e.ts}|${e.ip}|${e.host}`)) addIn(e.ts, e.ip, e.type, e.host ?? null, e.status ?? null, e.city, e.country, e.cc, e.acc === 'city' ? 1 : e.acc === 'country' ? 2 : null, true);
    for (const r of d.recent ?? []) addIn(r.ts, r.ip, r.kind, r.host, r.status, r.city, r.country, r.cc, r.acc);
    rows.push(...grp.values());
  }
  if (d.dir !== 'in') {
    const keys = new Set<string>();
    for (const g of d.outTargets ?? []) {
      const k = `out|${g.owner}|${g.ip}|${g.port}`;
      keys.add(k);
      rows.push({ key: k, dir: 'out', kind: g.acc === 2 ? 'outApprox' : 'out', last: g.last, first: g.first, ip: g.ip, city: g.city, country: g.country, cc: g.cc, acc: g.acc, target: `:${g.port}`, who: hostNet.includes(g.owner) ? `Host (${g.owner})` : g.owner, status: null, count: g.sightings, vpn: !!g.vpn });
    }
    for (const e of live) {
      if (e.type !== 'outbound' || !e.owner) continue;
      const k = `out|${e.owner}|${e.ip}|${e.port}`;
      if (keys.has(k)) continue;
      keys.add(k);
      rows.push({ key: k, dir: 'out', kind: e.acc === 'country' ? 'outApprox' : 'out', last: e.ts, first: e.ts, ip: e.ip, city: e.city, country: e.country, cc: e.cc, acc: e.acc === 'city' ? 1 : e.acc === 'country' ? 2 : null, target: `:${e.port ?? ''}`, who: e.owner, status: null, count: 1, vpn: !!e.vpn, fresh: true });
    }
  }
  return rows.sort((a, b) => b.last - a.last);
}

export function filterRows(rows: AccRow[], fl: RowFilter): AccRow[] {
  const q = fl.q.trim().toLowerCase();
  return rows.filter((r) => {
    if (fl.owner && r.dir === 'out' && !(r.who === fl.owner || r.who === `Host (${fl.owner})`)) return false;
    if (fl.owner && r.dir === 'in') return false;
    if (fl.cc && r.cc !== fl.cc) return false;
    if (fl.city && r.city !== fl.city) return false;
    if (fl.span && (r.last < fl.span[0] || (r.first ?? r.last) >= fl.span[1])) return false;
    if (fl.hide.has('approx') && (r.kind === 'approx' || r.kind === 'outApprox')) return false;
    if (fl.hide.has('http') && r.kind === 'http') return false;
    if (fl.hide.has('out') && r.dir === 'out') return false;
    if (q && !`${r.ip} ${r.target} ${r.who ?? ''} ${r.city ?? ''} ${r.country ?? ''} ${r.cc ?? ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function DirCell({ dir }: { dir: 'in' | 'out' }) {
  return dir === 'in' ? (
    <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--cc-series-1)' }}>
      <ArrowLeft className="size-3.5" />
      <span className="text-fg-2">{t('in')}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--cc-series-2)' }}>
      <ArrowRight className="size-3.5" />
      <span className="text-fg-2">{t('out')}</span>
    </span>
  );
}
const kindWord = (k: MarkKind) => (k === 'tunnel' ? 'HTTP' : k === 'http' ? 'HTTP' : k === 'approx' ? 'HTTP ≈' : k === 'out' ? 'TCP' : k === 'outApprox' ? 'TCP ≈' : k);

export function AccessTable({ rows, dir, onIp, maxHeight }: { rows: AccRow[]; dir: GeoDir; onIp: (ip: string) => void; maxHeight?: string }) {
  const locale = useLocale();
  const cols = useMemo<Column<AccRow>[]>(() => {
    const lastCol: Column<AccRow> = { key: 'last', header: t('Last seen'), width: '6.5rem', cell: (r) => <span className="num">{ago(r.last)}</span>, sort: (r) => r.last, mobile: 'secondary' };
    const kindCol: Column<AccRow> = { key: 'kind', header: t('Type'), width: '6rem', cell: (r) => <span className="inline-flex items-center gap-1.5"><KindMark kind={r.kind} />{kindWord(r.kind)}</span>, sort: (r) => r.kind };
    const placeCol: Column<AccRow> = {
      key: 'place', header: t('Location'), width: '12rem', sort: (r) => `${r.cc} ${r.city}`,
      cell: (r) =>
        r.kind === 'tunnel' ? (
          <Pill tone="na" tip={t('These requests arrive through the tunnel. The real source is not in the proxy logs and is not estimated.')}>{t('Origin hidden')}</Pill>
        ) : (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span className="truncate">{place(r.city, r.country, r.cc, r.acc)}</span>
            {r.vpn && <Pill tone="na" tip={t('The target is the VPN endpoint. Where the traffic goes after that is not visible.')}>{t('VPN endpoint')}</Pill>}
          </span>
        ),
      title: (r) => (r.kind === 'tunnel' ? undefined : place(r.city, r.country, r.cc, r.acc)),
    };
    const accCol: Column<AccRow> = { key: 'acc', header: t('Accuracy'), width: '8rem', cell: (r) => <span className="text-fg-3">{r.kind === 'tunnel' ? '–' : accWord(r.acc)}</span>, mobile: 'hide' };
    const ipCol = (h: string): Column<AccRow> => ({ key: 'ip', header: h, width: '9.5rem', cell: (r) => (
      <button className="num max-w-full truncate text-left text-fg-1 hover:text-accent-fg" onClick={(e) => { e.stopPropagation(); onIp(r.ip); }} title={t('All access from this address')}>
        {r.ip}
      </button>
    ), sort: (r) => r.ip, mobile: 'primary' });
    const vol: Column<AccRow> = { key: 'vol', header: t('Volume'), cell: () => null, unavailable: t(VOL_REASON) };
    if (dir === 'in')
      return [
        lastCol, kindCol, ipCol(t('Source')), placeCol, accCol,
        { key: 'target', header: t('Target'), cell: (r) => <span className="num">{r.target}</span>, sort: (r) => r.target, title: (r) => r.target },
        { key: 'status', header: t('Status'), width: '4.5rem', align: 'right', cell: (r) => (r.status === null ? <span className="text-fg-4">–</span> : r.status), sort: (r) => r.status },
        { key: 'count', header: t('Count'), width: '5rem', align: 'right', cell: (r) => f.count(r.count), sort: (r) => r.count, mobile: 'primary' },
      ];
    if (dir === 'out')
      return [
        lastCol,
        { key: 'who', header: t('Container'), width: '10rem', cell: (r) => <span className="text-fg-1">{r.who}</span>, sort: (r) => r.who, title: (r) => r.who ?? undefined, mobile: 'primary' },
        ipCol(t('Target IP')), placeCol, accCol,
        { key: 'target', header: 'Port', width: '4.5rem', align: 'right', cell: (r) => r.target.replace(':', ''), sort: (r) => Number(r.target.slice(1)) },
        { key: 'first', header: t('First seen'), width: '6.5rem', cell: (r) => <span className="num">{ago(r.first)}</span>, sort: (r) => r.first, mobile: 'hide' },
        { key: 'count', header: t('Sightings'), width: '6rem', align: 'right', cell: (r) => f.count(r.count), sort: (r) => r.count },
        { key: 'state', header: t('Status'), width: '6rem', cell: (r) => (isActive(r.last) ? <Pill tone="ok">{t('active')}</Pill> : <Pill tone="off">{t('ended')}</Pill>), sort: (r) => (isActive(r.last) ? 1 : 0) },
        vol,
      ];
    return [
      { key: 'dir', header: t('Direction'), width: '5.5rem', cell: (r) => <DirCell dir={r.dir} />, sort: (r) => r.dir },
      lastCol, kindCol, ipCol(t('Source/target')), placeCol, accCol,
      { key: 'target', header: t('Target/port'), cell: (r) => <span className="num">{r.target}</span>, sort: (r) => r.target, title: (r) => r.target },
      { key: 'who', header: t('Container'), width: '9rem', cell: (r) => r.who ?? <span className="text-fg-4">–</span>, sort: (r) => r.who, title: (r) => r.who ?? undefined },
      { key: 'count', header: t('Count'), width: '5.5rem', align: 'right', cell: (r) => f.count(r.count), sort: (r) => r.count },
      vol,
    ];
  }, [dir, onIp, locale]);
  return (
    <DataTable
      rows={rows}
      columns={cols}
      rowKey={(r) => r.key}
      maxHeight={maxHeight}
      rowClassName={(r) => (r.fresh ? 'cc-enter' : undefined)}
      empty={<EmptyState title={t('No entries match this filter')} condition={t('Change the time range, direction or selection')} />}
    />
  );
}

/** Drawer with all access from one IP (GET /api/geo/ip/:ip) and its outbound sightings. */
export function IpDrawer({ ip, onClose, d }: { ip: string | null; onClose: () => void; d: GeoResp | undefined }) {
  const r = useApi<{ ip: string; accesses: IpAccess[] }>(ip ? `/geo/ip/${encodeURIComponent(ip)}` : null);
  const outs = (d?.outTargets ?? []).filter((x) => x.ip === ip);
  const acc = r.data?.ip === ip ? r.data.accesses.map((a, i) => ({ ...a, i })) : undefined;
  const first = acc?.find((a) => a.country || a.city);
  const tunnel = acc?.some((a) => a.kind === 'tunnel');
  const cols: Column<IpAccess & { i: number }>[] = [
    { key: 'ts', header: t('Time'), width: '8rem', cell: (a) => <span className="num">{f.dateTime(a.ts)}</span>, sort: (a) => a.ts, mobile: 'primary' },
    { key: 'host', header: t('Target'), cell: (a) => <span className="num">{`${a.method && a.method !== '-' ? `${a.method} ` : ''}${a.host ?? ''}${a.path && a.path !== '-' ? a.path : ''}`}</span>, title: (a) => `${a.host ?? ''}${a.path ?? ''}`, mobile: 'primary' },
    { key: 'status', header: t('Status'), width: '4.5rem', align: 'right', cell: (a) => a.status ?? <span className="text-fg-4">–</span>, sort: (a) => a.status },
  ];
  return (
    <Drawer
      open={!!ip}
      onClose={onClose}
      title={ip ? <Copyable value={ip} /> : ''}
      status={tunnel ? <Pill tone="na">{t('Origin hidden')}</Pill> : outs.some((o) => o.vpn) ? <Pill tone="na">{t('VPN endpoint')}</Pill> : undefined}
    >
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-[var(--cc-radius-md)] bg-bg-2 px-3 py-2.5 text-xs">
        <dt className="text-fg-3">{t('Location')}</dt>
        <dd className="text-fg-1">{tunnel ? t('Tunnel exit, real source unknown') : first ? place(first.city, first.country, first.cc, first.city ? 1 : 2) : outs[0] ? place(outs[0].city, outs[0].country, outs[0].cc, outs[0].acc) : '–'}</dd>
        <dt className="text-fg-3">{t('Proxy requests')}</dt>
        <dd className="num text-fg-1">{acc ? (acc.length >= 500 ? t('{n} (the latest 500)', { n: f.count(acc.length) }) : f.count(acc.length)) : '–'}</dd>
        <dt className="text-fg-3">{t('Seen outbound')}</dt>
        <dd className="num text-fg-1">{outs.length ? t('{n} sightings', { n: f.count(outs.reduce((a, o) => a + o.sightings, 0)) }) : '–'}</dd>
        <dt className="text-fg-3">{t('Operator')}</dt>
        <dd>
          <Pill tone="na" tip={t('The GeoIP database (DB-IP City Lite) contains no operator and no ASN.')}>{t('unknown')}</Pill>
        </dd>
      </dl>
      {outs.length > 0 && (
        <section className="mb-4">
          <h3 className="label-micro mb-1.5">{t('Outbound connections')}</h3>
          {outs.map((o) => (
            <div key={`${o.owner}:${o.port}`} className="grid grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-2 border-b border-line-1 py-1.5 text-xs last:border-0">
              <KindMark kind={o.acc === 2 ? 'outApprox' : 'out'} />
              <span className="truncate text-fg-1">
                {o.owner} <span className="num text-fg-3">→ :{o.port}</span>
              </span>
              <span className="num text-fg-2">
                {f.time(o.first)} – {f.time(o.last)} · {f.count(o.sightings)}×
              </span>
            </div>
          ))}
          <p className="mt-1.5 text-2xs text-fg-3">{t('Times are first and last seen. Sampled every 5 s; volume cannot be measured.')}</p>
        </section>
      )}
      <h3 className="label-micro mb-1.5">{t('Proxy requests')}</h3>
      {r.error ? <ErrorState reason={r.error.message} onRetry={r.reload} /> : !acc ? <Skeleton lines={6} /> : <DataTable rows={acc} columns={cols} rowKey={(a) => String(a.i)} dense empty={<EmptyState title={t('No proxy requests')} condition={t('stored for this address')} />} />}
    </Drawer>
  );
}
