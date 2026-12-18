// Network (DESIGN §7.4): key figures, live throughput (mirrored), latency/loss, interfaces, connections, listening ports.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorState, Legend, PageGrid, PageHeader, Panel, Skeleton, SourcePill, TimeSeries, Value, useHidden, type TsSeries } from '@/components/ui';
import { useApi, useMedia } from '@/lib/hooks';
import { useIsStale, useTopic } from '@/lib/live';
import { useHistory } from '@/lib/series';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { ConnSummary, Iface, NetData, PingState } from '@/shell/types';
import { linkLabel, type NetResp } from './network/types';
import { ConnectionsPanel } from './network/conns';
import { InterfacesPanel, ListeningPanel } from './network/ifaces';
import { LatencyPanel } from './network/latency';

function Kpi({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 border-line-1 px-4 py-3 [&:not(:first-child)]:border-l max-sm:[&:nth-child(odd)]:border-l-0 max-sm:border-t max-sm:[&:nth-child(-n+2)]:border-t-0">
      <div className="label-micro truncate">{label}</div>
      <div className="mt-1">{children}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-fg-3">{sub}</div>}
    </div>
  );
}

export default function Network() {
  const [sp, setSp] = useSearchParams();
  const [vethOpen, setVethOpen] = useState(false);
  const rest = useApi<NetResp>('/network', { refreshMs: vethOpen ? 4000 : undefined });
  const net = useTopic<NetData>('net');
  const sum = useTopic<ConnSummary>('conns.summary');
  const pingT = useTopic<Record<string, PingState>>('ping');
  const netStale = useIsStale(net.ts, 2000);
  const pingStale = useIsStale(pingT.ts, 10000);

  // Until the live topic arrives, fall back to the REST data and mirror the server's choice of main interface.
  const nd: NetData | undefined = net.data ?? (rest.data ? { main: rest.data.ifaces.find((i) => i.name === 'eth0')?.name ?? rest.data.ifaces.find((i) => i.kind === 'physical')?.name ?? null, ifaces: rest.data.ifaces.filter((i) => i.kind !== 'container'), veth: { count: rest.data.ifaces.filter((i) => i.kind === 'container').length, rx: null, tx: null }, serverIp: null } : undefined);
  const summary = sum.data ?? rest.data?.summary ?? undefined;
  const ping = pingT.data ?? rest.data?.ping;
  const main = nd?.ifaces.find((i) => i.name === nd.main);
  const veths = useMemo(() => rest.data?.ifaces.filter((i) => i.kind === 'container'), [rest.data]);

  // Throughput: interface picker in the panel header, defaults to the main interface
  const selectable = useMemo(() => (nd?.ifaces ?? []).filter((i) => i.kind !== 'loopback'), [nd]);
  const iface = sp.get('if') ?? nd?.main ?? selectable[0]?.name ?? 'eth0';
  const keys = [`net.${iface}.rx`, `net.${iface}.tx`];
  const hist = useHistory(keys, '1h', 'net', (d: NetData) => {
    const i = d.ifaces.find((x) => x.name === iface);
    return { [keys[0]]: i?.rx, [keys[1]]: i?.tx };
  });
  const { hidden, toggle, isolate } = useHidden();
  const cur = nd?.ifaces.find((i) => i.name === iface);
  const series: TsSeries[] = [
    { key: 'rx', name: 'Download', data: hist.data[keys[0]] ?? [], color: 1, main: true, area: true, hidden: hidden.has('rx') },
    { key: 'tx', name: 'Upload', data: hist.data[keys[1]] ?? [], color: 2, negative: true, area: true, hidden: hidden.has('tx') },
  ];

  // ?tab=conns → jump to the connections table
  const connRef = useRef<HTMLDivElement>(null);
  const tab = sp.get('tab');
  useEffect(() => {
    if (tab === 'conns') setTimeout(() => connRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  }, [tab]);

  const inet = ping?.inet ?? (ping ? Object.values(ping)[Object.keys(ping).length - 1] : undefined);
  const tablet = useMedia('(max-width: 1023px)');

  if (rest.error && !nd)
    return (
      <>
        <PageHeader title="Network" sub={t('Interfaces, latency and connections')} />
        <Panel title={t('Network')}>
          <ErrorState reason={rest.error.message} detail={`GET /api/network · ${rest.error.status || t('no response')}`} onRetry={rest.reload} />
        </Panel>
      </>
    );

  return (
    <>
      <PageHeader title="Network" sub={main ? t('Interfaces, latency and connections · main interface {name}', { name: main.speedMbit ? `${main.name} (${linkLabel(main.speedMbit)})` : main.name }) : t('Interfaces, latency and connections')}>
        <SourcePill q={rest.data?.q?.ifaces} />
        <SourcePill q={rest.data?.q?.conns} />
      </PageHeader>
      <PageGrid>
        <Panel live headless stale={netStale} staleTs={net.ts} flush className="col-span-full">
          {!nd ? (
            <Skeleton className="m-4 h-12" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
              <Kpi label={`↓ Download · ${main?.name ?? '–'}`}>
                <Value size="xl" parts={f.rateParts(main?.rx)} raw={main?.rx} fmt={f.rateParts} minCh={9} />
              </Kpi>
              <Kpi label={`↑ Upload · ${main?.name ?? '–'}`}>
                <Value size="xl" parts={f.rateParts(main?.tx)} raw={main?.tx} fmt={f.rateParts} minCh={9} />
              </Kpi>
              <Kpi label={t('Link · utilisation')} sub={t('higher direction relative to link speed')}>
                <span className="text-xl val tracking-tight text-fg-1">{linkLabel(main?.speedMbit) ?? '–'}</span>
                <span className="num ml-2 text-sm text-fg-3">{f.pct(main?.util, true)}</span>
              </Kpi>
              <Kpi label={t('Connections')} sub={summary ? t('{in} in · {out} out · {ext} external', { in: f.count(summary.inbound), out: f.count(summary.outbound), ext: f.count(summary.public) }) : undefined}>
                <Value size="xl" parts={{ value: f.count(summary?.total), unit: '' }} />
              </Kpi>
              <Kpi label={t('Latency {target}', { target: inet?.label.replace(/\s*\(.*\)$/, '') ?? t('Internet') })} sub={inet?.host}>
                <Value size="xl" parts={f.msParts(inet?.rtt)} />
              </Kpi>
              <Kpi label={t('Loss')} sub={t('last probe, 3 packets')}>
                <Value size="xl" parts={f.pctParts(inet?.loss, true)} tone={(inet?.loss ?? 0) >= 50 ? 'crit' : (inet?.loss ?? 0) > 0 ? 'warn' : undefined} />
              </Kpi>
            </div>
          )}
        </Panel>

        <Panel
          title={t('Throughput')}
          live
          stale={netStale}
          staleTs={net.ts}
          meta={tablet ? '1 h' : cur ? `${cur.name} · ↓ ${f.rate(cur.rx)} · ↑ ${f.rate(cur.tx)}` : '1 h'}
          actions={
            <>
              {!tablet && <Legend items={[{ key: 'rx', name: 'Download', color: 1 }, { key: 'tx', name: 'Upload', color: 2 }]} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, ['rx', 'tx'])} />}
              <select
                className="cc-input h-[1.625rem] w-auto text-xs"
                aria-label="Interface"
                value={iface}
                onChange={(e) =>
                  setSp(
                    (p) => {
                      const n = new URLSearchParams(p);
                      e.target.value === nd?.main ? n.delete('if') : n.set('if', e.target.value);
                      return n;
                    },
                    { replace: true },
                  )
                }
              >
                {(selectable.length ? selectable : [{ name: iface } as Iface]).map((i) => (
                  <option key={i.name} value={i.name}>
                    {i.name}
                    {i.vm ? ` · ${i.vm}` : ''}
                  </option>
                ))}
              </select>
            </>
          }
          className="col-span-full md:col-span-12 lg:col-span-7 xl:col-span-10 2xl:col-span-15"
        >
          <div style={{ height: '16rem' }}>
            {hist.error ? (
              <ErrorState reason={hist.error} />
            ) : hist.loading && !(hist.data[keys[0]]?.length ?? 0) ? (
              <Skeleton className="h-full" />
            ) : (
              <TimeSeries series={series} mirrored live intervalMs={2000} windowMs={3600e3} stepMs={Math.max(hist.step, 60000)} format={f.rate} group="network" ariaLabel={t('Throughput {iface}, last hour: download {rx}, upload {tx}', { iface, rx: f.rate(cur?.rx), tx: f.rate(cur?.tx) })} />
            )}
          </div>
        </Panel>
        <div className="col-span-full md:col-span-12 lg:col-span-5 xl:col-span-6 2xl:col-span-9">
          <LatencyPanel ping={ping} stale={pingStale} staleTs={pingT.ts} />
        </div>

        <div className="col-span-full">
          <InterfacesPanel net={nd} ts={net.ts} veths={veths} stale={netStale} staleTs={net.ts} onVethOpen={setVethOpen} />
        </div>

        <div ref={connRef} className="col-span-full scroll-mt-16">
          <ConnectionsPanel summary={summary} />
        </div>

        <div className="col-span-full">
          <ListeningPanel list={rest.data?.listening} />
        </div>
      </PageGrid>
    </>
  );
}
