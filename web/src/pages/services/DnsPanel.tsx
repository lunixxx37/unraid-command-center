// DNS statistics per configured DNS instance (AdGuard Home query log, DESIGN §7.12): queries, blocked, trend, top lists, recent queries, start time.
import { useMemo, useState } from 'react';
import { Panel, Segmented, Tabs, TimeSeries, TopList, DataTable, Pill, Skeleton, ErrorState, EmptyState, SourcePill, Copyable, Legend, useHidden, type Column, type SourceQ } from '@/components/ui';
import { useApi, useMedia } from '@/lib/hooks';
import { RespPanel } from './RespPanel';
import { useTopic, useIsStale } from '@/lib/live';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';

interface DnsRecent { s: number; t: number; h: string; q: string; c: string; b: 0 | 1; r?: string; e: number | null; k: 0 | 1 }
interface DnsInst {
  id: string; label: string; q: SourceQ; total: number; blocked: number; blockedPct: number | null; avgMs: number | null;
  series: { bucket: number; rows: { b: number; total: number; blocked: number }[] };
  topDomains: { name: string; n: number }[]; topBlocked: { name: string; n: number }[]; topClients: { name: string; n: number }[];
  recent: DnsRecent[]; since: number | null; logSince: number | null; note: string;
}
export interface DnsResp { range: string; instances: DnsInst[] }

const SPAN: Record<string, number> = { '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };

export function DnsPanel({ range, className }: { range: '24h' | '7d' | '30d'; className: string }) {
  const rest = useApi<DnsResp>(`/dns?range=${range}`, { refreshMs: range === '24h' ? undefined : 120000 });
  const live = useTopic<DnsResp>('dns');
  const useLive = range === '24h' && live.data?.range === '24h';
  const data = useLive ? live.data : rest.data;
  const stale = useIsStale(useLive ? live.ts : null, 5000);
  const [inst, setInst] = useState<string | null>(null);
  const [topTab, setTopTab] = useState<'domains' | 'blocked' | 'clients'>('domains');
  const mobile = useMedia('(max-width: 639px)');
  const { hidden, toggle } = useHidden();
  useLocale();
  const cur = data?.instances.find((i) => i.id === inst) ?? data?.instances[0];

  // The server does not always group minute values into buckets; merge them reliably here.
  const series = useMemo(() => {
    if (!cur) return null;
    const bucket = cur.series.bucket;
    const m = new Map<number, { total: number; blocked: number }>();
    for (const r of cur.series.rows) {
      const b = Math.floor(r.b / bucket) * bucket;
      const x = m.get(b) ?? { total: 0, blocked: 0 };
      x.total += r.total;
      x.blocked += r.blocked;
      m.set(b, x);
    }
    const pts = [...m.entries()].sort((a, b) => a[0] - b[0]);
    return { bucket, total: pts.map(([b, v]) => [b, v.total] as [number, number]), blocked: pts.map(([b, v]) => [b, v.blocked] as [number, number]) };
  }, [cur]);

  const now = Date.now();
  const cols: Column<DnsRecent>[] = [
    { key: 't', header: t('Time'), width: '5.5rem', cell: (r) => <span className="num">{f.time(r.t)}</span>, mobile: 'secondary' },
    { key: 'c', header: t('Client'), width: '9rem', cell: (r) => <Copyable value={r.c} /> },
    { key: 'h', header: t('Domain'), cell: (r) => <span className="num text-fg-1">{r.h}</span>, title: (r) => r.h, mobile: 'primary' },
    { key: 'q', header: t('Type'), width: '4.5rem', cell: (r) => <span className="num">{r.q}</span> },
    { key: 'b', header: t('Result'), width: '6rem', mobile: 'primary', cell: (r) => (r.b ? <Pill tone="warn" icon={false}>{t('blocked')}</Pill> : <span className="text-fg-3">{r.k ? t('Cache') : t('allowed')}</span>) },
    { key: 'e', header: t('Response'), width: '5rem', align: 'right', cell: (r) => f.ms(r.e) },
  ];

  const tops = cur
    ? { domains: { title: t('Top domains'), items: cur.topDomains }, blocked: { title: t('Top blocked'), items: cur.topBlocked }, clients: { title: t('Top clients'), items: cur.topClients } }
    : null;

  return (
    <RespPanel
      live={useLive}
      stale={stale}
      staleTs={live.ts}
      title={cur && data && data.instances.length === 1 ? `DNS · ${cur.label}` : 'DNS'}
      meta={range === '24h' ? t('24 h') : range === '7d' ? t('7 d') : t('30 d')}
      className={className}
      actions={
        <>
          {cur && <SourcePill q={cur.q} />}
          {data && data.instances.length > 1 && <Segmented size="sm" label={t('Instance')} value={cur?.id ?? ''} onChange={setInst} options={data.instances.map((i) => ({ value: i.id, label: i.label }))} />}
        </>
      }
      footer={
        cur ? (
          <span>
            {t('Statistics since {time} (start of analysis). Older queries are not imported.', { time: cur.since ? f.dateTime(cur.since) : '–' })} {cur.note}
          </span>
        ) : undefined
      }
    >
      {rest.error && !data ? (
        <ErrorState reason={t('The DNS statistics could not be loaded.')} detail={rest.error.message} onRetry={rest.reload} />
      ) : !data || !cur || !series || !tops ? (
        <Skeleton lines={8} />
      ) : cur.q.state === 'error' ? (
        <ErrorState title={t('{name} query log not readable', { name: cur.label })} reason={t('The file could not be opened. The other sections are not affected.')} detail={[cur.q.detail ?? cur.q.reason, cur.q.ts ? t('last ok {time}', { time: f.time(cur.q.ts) }) : null].filter(Boolean).join(' · ')} onRetry={rest.reload} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-x-8 gap-y-2">
            <Big label={t('Queries')} value={f.count(cur.total)} />
            <Big label={t('Blocked')} value={f.count(cur.blocked)} sub={cur.blockedPct !== null ? f.pct(cur.blockedPct) : undefined} />
            <Big label={t('Avg. response')} value={f.ms(cur.avgMs)} />
            <Big label={t('Query log tracked since')} value={cur.logSince ? f.dateShort(cur.logSince) : '–'} sub={cur.logSince ? f.timeShort(cur.logSince) : undefined} small />
          </div>
          {cur.total === 0 && !series.total.length ? (
            <EmptyState title={t('No queries in this time range')} condition={cur.since ? t('Analysis since {time}', { time: f.dateTime(cur.since) }) : t('No queries analysed yet')} />
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="label-micro">{t('Trend per {duration}', { duration: f.duration(series.bucket / 1000) })}</span>
                <Legend items={[{ key: 'total', name: t('Queries'), color: 1 }, { key: 'blocked', name: t('blocked'), color: 9 }]} hidden={hidden} onToggle={toggle} />
              </div>
              <div className="h-40">
                <TimeSeries
                  series={[
                    { key: 'total', name: t('Queries'), data: series.total, color: 1, main: true, hidden: hidden.has('total') },
                    { key: 'blocked', name: t('blocked'), data: series.blocked, color: 9, area: true, hidden: hidden.has('blocked') },
                  ]}
                  xMin={now - SPAN[range]}
                  xMax={now}
                  stepMs={series.bucket}
                  format={(v) => (v === null ? '–' : f.count(v))}
                  ariaLabel={t('DNS queries {name}: {total} total, {blocked} of them blocked', { name: cur.label, total: f.count(cur.total), blocked: f.count(cur.blocked) })}
                />
              </div>
            </div>
          )}
          {mobile ? (
            <div>
              <Tabs value={topTab} onChange={setTopTab} tabs={(Object.keys(tops) as (keyof typeof tops)[]).map((k) => ({ value: k, label: tops[k].title }))} className="mb-2 overflow-y-hidden" />
              <Top items={tops[topTab].items} />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {(Object.keys(tops) as (keyof typeof tops)[]).map((k) => (
                <div key={k} className="min-w-0">
                  <div className="label-micro mb-1">{tops[k].title}</div>
                  <Top items={tops[k].items} />
                </div>
              ))}
            </div>
          )}
          <div>
            <div className="label-micro mb-1">{t('Recent queries')}</div>
            <div className="-mx-4">
              <DataTable rows={cur.recent} columns={cols} rowKey={(r) => String(r.s)} maxHeight="16rem" dense empty={<EmptyState title={t('No queries recorded')} />} />
            </div>
          </div>
        </div>
      )}
    </RespPanel>
  );
}

function Top({ items }: { items: { name: string; n: number }[] }) {
  if (!items.length) return <p className="text-sm text-fg-3">{t('No entries in this time range')}</p>;
  return <TopList items={items} name={(i) => <span className="num" title={i.name}>{i.name}</span>} value={(i) => i.n} display={(i) => f.count(i.n)} />;
}

function Big({ label, value, sub, small }: { label: string; value: string; sub?: string; small?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="label-micro">{label}</div>
      <div className="flex items-baseline gap-2">
        <span className={`val tracking-tight text-fg-1 ${small ? 'text-lg' : 'text-xl'}`}>{value}</span>
        {sub && <span className="num text-sm text-fg-3">{sub}</span>}
      </div>
    </div>
  );
}
