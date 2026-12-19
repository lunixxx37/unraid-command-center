// Traffic (DESIGN §7.5): mirrored history, key figures, top consumers, shares over time, per interface.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Info } from 'lucide-react';
import { EmptyState, ErrorState, Legend, PageGrid, PageHeader, Panel, Pill, Segmented, Skeleton, TimeSeries, Tip, Value, niceMax, useHidden, type TsSeries } from '@/components/ui';
import { useApi, useMedia } from '@/lib/hooks';
import { useIsStale, useTopic } from '@/lib/live';
import { RANGE_MS, RANGE_OPTIONS, useHistory, type Range } from '@/lib/series';
import * as f from '@/lib/format';
import type { NetData, Vm } from '@/shell/types';
import { integrate, pairs, rebucket, stats, type HistSeries, type TrafficResp } from './traffic/util';
import { t, tn, useLocale } from '@/i18n';

const RANGES: Range[] = ['1h', '6h', '24h', '7d', '30d'];
const STACK_COLORS = [4, 1, 2, 6, 8, 9, 7];
// English source text; translated where it is rendered.
const EST = 'For 1 h, calculated in the browser from the rate history (approximation).';
// The API reports range totals for this interface only; other interfaces use their per-interface volume.
const TOTALS_IF = 'eth0';

interface Consumer { name: string; rx: number | null; tx: number | null; est?: boolean }

function Kpi({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 border-line-1 px-4 py-3 [&:not(:first-child)]:border-l max-sm:[&:nth-child(odd)]:border-l-0 max-sm:border-t max-sm:[&:nth-child(-n+2)]:border-t-0">
      <div className="label-micro truncate">{label}</div>
      <div className="mt-1">{children}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-fg-3">{sub}</div>}
    </div>
  );
}

function VolValue({ v, est }: { v: number | null; est?: boolean }) {
  const p = f.sizeParts(v);
  return <Value size="xl" parts={est && v !== null ? { value: `≈ ${p.value}`, unit: p.unit } : p} />;
}

/** Top list with a split ↓/↑ bar, volume and share. */
function ConsumerList({ items, hostNet, est }: { items: Consumer[]; hostNet?: string[]; est: boolean }) {
  const list = items.filter((c) => (c.rx ?? 0) + (c.tx ?? 0) > 0).sort((a, b) => (b.rx ?? 0) + (b.tx ?? 0) - ((a.rx ?? 0) + (a.tx ?? 0)));
  const top = list.slice(0, 8);
  const rest = list.slice(8);
  const total = list.reduce((a, c) => a + (c.rx ?? 0) + (c.tx ?? 0), 0);
  const max = Math.max(1, ...top.map((c) => (c.rx ?? 0) + (c.tx ?? 0)));
  if (!list.length && !hostNet?.length) return <EmptyState title={t('No data in this time range')} condition={t('No history is available for this time range yet')} />;
  const row = (key: string, name: React.ReactNode, rx: number, tx: number, lead: React.ReactNode) => (
    <li key={key} className="grid h-[1.875rem] grid-cols-[1rem_minmax(0,1fr)_minmax(3rem,32%)_auto_3rem] items-center gap-x-2.5 text-sm">
      <span className="num text-right text-xs text-fg-3">{lead}</span>
      <span className="truncate text-fg-1">{name}</span>
      <span className="flex h-1.5 overflow-hidden rounded-[2px] bg-bg-2" style={{ width: `${((rx + tx) / max) * 100}%`, minWidth: '2px' }}>
        <Tip content={`↓ ${f.size(rx)}`}>
          <span style={{ width: `${(rx / (rx + tx || 1)) * 100}%`, background: 'var(--cc-series-1)' }} />
        </Tip>
        <Tip content={`↑ ${f.size(tx)}`}>
          <span style={{ width: `${(tx / (rx + tx || 1)) * 100}%`, background: 'var(--cc-series-2)' }} />
        </Tip>
      </span>
      <span className="num text-right text-xs text-fg-1">
        {est ? '≈ ' : ''}
        {f.size(rx + tx)}
      </span>
      <span className="num text-right text-xs text-fg-3">{f.pct(total ? ((rx + tx) / total) * 100 : null)}</span>
    </li>
  );
  return (
    <ul>
      {top.map((c, i) => row(c.name, c.name, c.rx ?? 0, c.tx ?? 0, i + 1))}
      {rest.length > 0 && row('__rest', t('Others ({n})', { n: f.count(rest.length) }), rest.reduce((a, c) => a + (c.rx ?? 0), 0), rest.reduce((a, c) => a + (c.tx ?? 0), 0), '·')}
      {hostNet?.map((n) => (
        <li key={n} className="hatch mt-1 grid h-[1.875rem] grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-[var(--cc-radius-sm)] px-0 text-sm">
          <Info className="ml-0.5 size-3.5 text-info-fg" aria-label={t('Note')} />
          <span className="truncate text-fg-2">{t('{name} (host network)', { name: n })}</span>
          <Pill tone="na" tip={t('{name} uses the host network. Its traffic cannot be separated from the host and is counted under "Host".', { name: n })}>
            {t('Network not separable')}
          </Pill>
        </li>
      ))}
    </ul>
  );
}

export default function Traffic() {
  const [sp, setSp] = useSearchParams();
  const raw = sp.get('range') as Range | null;
  const range: Range = raw && RANGES.includes(raw) ? raw : '24h';
  const setParam = (k: string, v: string | null) =>
    setSp(
      (p) => {
        const n = new URLSearchParams(p);
        v ? n.set(k, v) : n.delete(k);
        return n;
      },
      { replace: true },
    );
  const tr = useApi<TrafficResp>(`/traffic?range=${range}`, { refreshMs: range === '1h' ? 30000 : 120000 });
  const ctr = useApi<{ range: string; series: Record<string, HistSeries> }>(`/traffic/containers?range=${range}`, { refreshMs: range === '1h' ? 30000 : 120000 });
  const net = useTopic<NetData>('net');
  const stale = useIsStale(net.ts, 2000);
  const est = range === '1h';
  const ifaces = useMemo(() => (tr.data?.perIface ?? []).map((i) => i.name), [tr.data]);
  const mainIf = net.data?.main ?? TOTALS_IF;
  const iface = sp.get('if') ?? mainIf;

  // History (live for 1 h)
  const keys = [`net.${iface}.rx`, `net.${iface}.tx`];
  const hist = useHistory(keys, range, 'net', (d: NetData) => {
    const i = d.ifaces.find((x) => x.name === iface);
    return { [keys[0]]: i?.rx, [keys[1]]: i?.tx };
  });
  const { hidden, toggle, isolate } = useHidden();
  const ser: TsSeries[] = [
    { key: 'rx', name: 'Download', data: hist.data[keys[0]] ?? [], color: 1, main: true, area: true, hidden: hidden.has('rx') },
    { key: 'tx', name: 'Upload', data: hist.data[keys[1]] ?? [], color: 2, negative: true, area: true, hidden: hidden.has('tx') },
  ];

  // Key figures
  const rxS = tr.data?.series[keys[0]], txS = tr.data?.series[keys[1]];
  const rxSt = useMemo(() => stats(rxS), [rxS]);
  const txSt = useMemo(() => stats(txS), [txS]);
  const per = tr.data?.perIface.find((p) => p.name === iface);
  const totRx = est ? integrate(hist.data[keys[0]], hist.step) : iface === TOTALS_IF ? tr.data?.totals.rx ?? per?.rx ?? null : per?.rx ?? null;
  const totTx = est ? integrate(hist.data[keys[1]], hist.step) : iface === TOTALS_IF ? tr.data?.totals.tx ?? per?.tx ?? null : per?.tx ?? null;
  const peakSub = (ts: number | null) => (ts ? (range === '1h' || range === '6h' || range === '24h' ? f.time(ts) : f.dateTime(ts)) : undefined);
  const since = tr.data?.since ?? hist.since;
  const partial = since && since > Date.now() - RANGE_MS[range] ? t('Data available only since {since}', { since: range === '1h' || range === '6h' || range === '24h' ? f.time(since) : f.date(since) }) : null;

  // Top consumers
  const [tab, setTab] = useState<'container' | 'vm' | 'iface'>('container');
  const vms = useApi<{ vms: Vm[] }>(est ? '/vms' : null);
  const vmKeys = useMemo(() => (est ? (vms.data?.vms ?? []).flatMap((v) => [`vm.${v.name}.rx`, `vm.${v.name}.tx`]) : []), [est, vms.data]);
  const vmHist = useHistory(vmKeys, '1h');
  const consumers = useMemo(() => {
    const hostNet = tr.data?.hostNetContainers ?? [];
    if (!est) {
      const c = tr.data?.consumers ?? [];
      return {
        container: c.filter((x) => x.kind === 'container'),
        vm: c.filter((x) => x.kind === 'vm'),
        iface: (tr.data?.perIface ?? []).filter((x) => x.name !== 'tunl0'),
        hostNet,
      };
    }
    const cs = ctr.data?.series ?? {};
    const names = [...new Set(Object.keys(cs).map((k) => k.replace(/^ctr\./, '').replace(/\.(rx|tx)$/, '')))];
    const ts = tr.data?.series ?? {};
    return {
      container: names.map((n) => ({ name: n, rx: integrate(pairs(cs[`ctr.${n}.rx`]), cs[`ctr.${n}.rx`]?.step ?? 2000), tx: integrate(pairs(cs[`ctr.${n}.tx`]), cs[`ctr.${n}.tx`]?.step ?? 2000) })),
      vm: (vms.data?.vms ?? []).map((v) => ({ name: v.name, rx: integrate(vmHist.data[`vm.${v.name}.rx`], vmHist.step), tx: integrate(vmHist.data[`vm.${v.name}.tx`], vmHist.step) })),
      iface: ifaces.filter((n) => n !== 'tunl0').map((n) => ({ name: n, rx: integrate(pairs(ts[`net.${n}.rx`]), ts[`net.${n}.rx`]?.step ?? 2000), tx: integrate(pairs(ts[`net.${n}.tx`]), ts[`net.${n}.tx`]?.step ?? 2000) })),
      hostNet,
    };
  }, [est, tr.data, ctr.data, vms.data, vmHist, ifaces]);

  // Shares over time (top 7 containers + others)
  const [shareDir, setShareDir] = useState<'rx' | 'tx'>('rx');
  const locale = useLocale();
  const shareSeries = useMemo<TsSeries[]>(() => {
    const cs = ctr.data?.series ?? {};
    const to = Date.now(), from = to - RANGE_MS[range];
    const names = [...new Set(Object.keys(cs).map((k) => k.replace(/^ctr\./, '').replace(/\.(rx|tx)$/, '')))];
    const vol = (n: string) => integrate(pairs(cs[`ctr.${n}.${shareDir}`]), cs[`ctr.${n}.${shareDir}`]?.step ?? 2000) ?? 0;
    const ranked = names.map((n) => ({ n, v: vol(n) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    const top = ranked.slice(0, 7), rest = ranked.slice(7);
    const nb = Math.min(180, Math.round(RANGE_MS[range] / 60000));
    const bk = (n: string) => rebucket(pairs(cs[`ctr.${n}.${shareDir}`]), from, to, nb);
    const out: TsSeries[] = top.map((x, i) => ({ key: x.n, name: x.n, data: bk(x.n), color: STACK_COLORS[i], stack: 's', area: true, main: i === 0 }));
    if (rest.length) {
      const parts = rest.map((r) => bk(r.n));
      const data = parts[0].map(([ts], i) => {
        const vals = parts.map((p) => p[i][1]).filter((v): v is number => v !== null);
        return [ts, vals.length ? vals.reduce((a, b) => a + b, 0) : null] as [number, number | null];
      });
      out.push({ key: '__rest', name: t('Others ({n})', { n: rest.length }), data, color: 10, stack: 's', area: true });
    }
    return out;
  }, [ctr.data, shareDir, range, locale]);

  // Per interface: shared Y scale
  const small = useMemo(() => {
    const ts = tr.data?.series ?? {};
    const order = (n: string) => (n === 'br0' ? 0 : n === 'eth0' ? 1 : n === 'docker0' ? 2 : n.startsWith('vnet') ? 3 : 9);
    const names = ifaces.filter((n) => order(n) < 9).sort((a, b) => order(a) - order(b) || a.localeCompare(b, undefined, { numeric: true }));
    const max = Math.max(0, ...names.flatMap((n) => [...pairs(ts[`net.${n}.rx`]), ...pairs(ts[`net.${n}.tx`])].map((p) => p[1] ?? 0)));
    return { names, yMax: niceMax(max * 1.08) };
  }, [tr.data, ifaces]);

  const wide = !useMedia('(max-width: 1023px)');
  const winMs = RANGE_MS[range];
  const now = Date.now();
  const rangeLabel = RANGE_OPTIONS.find((o) => o.value === range)?.label ?? range;

  if (tr.error && !tr.data)
    return (
      <>
        <PageHeader title="Traffic" sub={t('Data volume and top consumers')} />
        <Panel title="Traffic">
          <ErrorState reason={tr.error.message} detail={`GET /api/traffic · ${tr.error.status || t('no response')}`} onRetry={tr.reload} />
        </Panel>
      </>
    );

  const topPanel = (
    <Panel
      title={t('Top consumers')}
      meta={rangeLabel}
      actions={<Segmented size="sm" label={t('Type')} value={tab} onChange={setTab} options={[{ value: 'container', label: 'Container' }, { value: 'vm', label: 'VMs' }, { value: 'iface', label: 'Interfaces' }]} />}
      className="col-span-full md:col-span-5 xl:col-span-6 2xl:col-span-9"
      footer={tab === 'container' ? <span>{consumers.hostNet.length ? tn(consumers.hostNet.length, '{names} uses the host network. Its traffic cannot be separated from the host and is counted under "Host".', '{names} use the host network. Their traffic cannot be separated from the host and is counted under "Host".', { names: consumers.hostNet.join(', ') }) : t('Containers on the host network cannot be separated from the host.')}</span> : est ? <span>{t(EST)}</span> : undefined}
    >
      {tr.initial ? <Skeleton lines={6} /> : <ConsumerList items={consumers[tab]} hostNet={tab === 'container' ? consumers.hostNet : undefined} est={est} />}
    </Panel>
  );
  const sharePanel = (
    <Panel
      title={t('Shares over time')}
      meta={t('Top 7 containers · {range}', { range: rangeLabel })}
      className="col-span-full md:col-span-7 xl:col-span-10 2xl:col-span-15"
      actions={<Segmented size="sm" label={t('Direction')} value={shareDir} onChange={setShareDir} options={[{ value: 'rx', label: 'Download' }, { value: 'tx', label: 'Upload' }]} />}
      footer={<span>{t('Stacked. Containers on the host network ({names}) are not included because their traffic cannot be separated.', { names: (tr.data?.hostNetContainers ?? []).join(', ') || '–' })}</span>}
    >
      <div style={{ height: '17rem' }}>
        {ctr.error ? (
          <ErrorState reason={ctr.error.message} onRetry={ctr.reload} />
        ) : ctr.initial ? (
          <Skeleton className="h-full" />
        ) : shareSeries.length === 0 ? (
          <EmptyState title={t('No container data in this time range')} condition={partial ?? t('No history stored yet')} />
        ) : (
          <TimeSeries series={shareSeries} xMin={now - winMs} xMax={now} format={f.rate} stepMs={RANGE_MS[range] / Math.min(180, Math.round(RANGE_MS[range] / 60000))} group="traffic" ariaLabel={t('Container shares of traffic over time')} />
        )}
      </div>
    </Panel>
  );

  return (
    <>
      <PageHeader title="Traffic" sub={partial ? `${t('Data volume and top consumers')} · ${partial}` : t('Data volume and top consumers')}>
        <select className="cc-input h-8 w-auto text-sm" aria-label="Interface" value={iface} onChange={(e) => setParam('if', e.target.value === mainIf ? null : e.target.value)}>
          {(ifaces.length ? ifaces : [iface]).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <Segmented label={t('Time range')} value={range} onChange={(v) => setParam('range', v)} options={RANGE_OPTIONS} />
      </PageHeader>
      <PageGrid>
        <Panel headless flush live={est} stale={est && stale} staleTs={net.ts} className="col-span-full">
          {tr.initial ? (
            <Skeleton className="m-4 h-12" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
              <Kpi label={t('Total ↓ · {iface}', { iface })} sub={est ? t('calculated in the browser') : rangeLabel}>
                <VolValue v={totRx} est={est} />
              </Kpi>
              <Kpi label={t('Total ↑ · {iface}', { iface })} sub={est ? t('calculated in the browser') : rangeLabel}>
                <VolValue v={totTx} est={est} />
              </Kpi>
              <Kpi label={t('Peak ↓')} sub={peakSub(rxSt.peakTs)}>
                <Value size="xl" parts={f.rateParts(rxSt.peak)} />
              </Kpi>
              <Kpi label={t('Peak ↑')} sub={peakSub(txSt.peakTs)}>
                <Value size="xl" parts={f.rateParts(txSt.peak)} />
              </Kpi>
              <Kpi label="Ø ↓" sub={t('time-weighted over available data')}>
                <Value size="xl" parts={f.rateParts(rxSt.avg)} />
              </Kpi>
              <Kpi label="Ø ↑" sub={t('time-weighted over available data')}>
                <Value size="xl" parts={f.rateParts(txSt.avg)} />
              </Kpi>
            </div>
          )}
        </Panel>

        <Panel
          title={t('History')}
          live={est}
          stale={est && stale}
          staleTs={net.ts}
          meta={`${iface} · ${rangeLabel}${partial ? ` · ${partial}` : ''}`}
          actions={wide ? <Legend items={[{ key: 'rx', name: 'Download', color: 1 }, { key: 'tx', name: 'Upload', color: 2 }]} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, ['rx', 'tx'])} /> : undefined}
          className="col-span-full"
          footer={est ? <span>{t(EST)} {t('Volume and averages refer to {iface}.', { iface })}</span> : <span>{t('Resolution {res} · averages per interval, peaks from the maxima.', { res: range === '6h' || range === '24h' ? '1 min' : range === '7d' ? '15 min' : '1 h' })}</span>}
        >
          <div style={{ height: '20rem' }}>
            {hist.error ? (
              <ErrorState reason={hist.error} />
            ) : hist.loading && !(hist.data[keys[0]]?.length ?? 0) ? (
              <Skeleton className="h-full" />
            ) : (
              <TimeSeries
                series={ser}
                mirrored
                live={est}
                intervalMs={2000}
                windowMs={winMs}
                xMin={est ? undefined : now - winMs}
                xMax={est ? undefined : now}
                stepMs={Math.max(hist.step, 60000)}
                zoomStrip={!est}
                format={f.rate}
                group="traffic"
                ariaLabel={t('Traffic {iface} {range}: peak download {rx}, peak upload {tx}', { iface, range: rangeLabel, rx: f.rate(rxSt.peak), tx: f.rate(txSt.peak) })}
              />
            )}
          </div>
        </Panel>

        {topPanel}
        {sharePanel}

        <Panel title={t('Per interface')} meta={t('shared Y scale · {range}', { range: rangeLabel })} className="col-span-full" footer={est ? <span>{t(EST)}</span> : undefined}>
          {tr.initial ? (
            <Skeleton className="h-32" />
          ) : (
            <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
              {small.names.map((n) => {
                const s = tr.data!.series;
                const p = tr.data!.perIface.find((x) => x.name === n);
                const vr = est ? integrate(pairs(s[`net.${n}.rx`]), s[`net.${n}.rx`]?.step ?? 2000) : p?.rx ?? null;
                const vt = est ? integrate(pairs(s[`net.${n}.tx`]), s[`net.${n}.tx`]?.step ?? 2000) : p?.tx ?? null;
                return (
                  <div key={n} className="cc-panel-inset min-w-[15rem] flex-1 px-3 py-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="num text-sm text-fg-1">{n}</span>
                      <span className="num truncate text-xs text-fg-3">
                        ↓ {est && vr !== null ? '≈ ' : ''}
                        {f.size(vr)} · ↑ {est && vt !== null ? '≈ ' : ''}
                        {f.size(vt)}
                      </span>
                    </div>
                    <div style={{ height: '7rem' }}>
                      <TimeSeries
                        series={[
                          { key: 'rx', name: 'Download', data: pairs(s[`net.${n}.rx`]), color: 1, main: true, area: true },
                          { key: 'tx', name: 'Upload', data: pairs(s[`net.${n}.tx`]), color: 2, negative: true, area: true },
                        ]}
                        mirrored
                        xMin={now - winMs}
                        xMax={now}
                        yMax={small.yMax}
                        format={f.rate}
                        group={wide ? 'traffic' : undefined}
                        ariaLabel={`Traffic ${n}`}
                      />
                    </div>
                  </div>
                );
              })}
              {!small.names.length && <EmptyState title={t('No interfaces with history')} />}
            </div>
          )}
        </Panel>
      </PageGrid>
    </>
  );
}
