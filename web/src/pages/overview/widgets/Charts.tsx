// Chart widgets: system load, throughput, latency (DESIGN §6.5, §8.2).
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorState, Legend, Panel, Pill, Skeleton, Sparkline, TimeSeries, useHidden, type TsSeries } from '@/components/ui';
import { getLatest, useIsStale, useTopic } from '@/lib/live';
import { RANGE_MS, RANGE_OPTIONS, useHistory, type Range } from '@/lib/series';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { CpuData, NetData, PingState, Vm } from '@/shell/types';
import { settingValue, useRuleThresholds, useSpark, type Opt, type SettingDef, type WidgetProps } from '../kit';
import { NET_IFACE } from './Kpi';

const RANGE_LABEL: Record<string, string> = { '1h': 'last hour', '6h': 'last 6 h', '24h': 'last 24 h', '7d': 'last 7 days', '30d': 'last 30 days' };
const rangeLabel = (r: string) => (RANGE_LABEL[r] ? t(RANGE_LABEL[r]) : r);

export const RANGE_SETTING: SettingDef = { key: 'range', label: 'Time range', kind: 'select', def: '', options: [{ value: '', label: 'Same as page' }, ...RANGE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))] };

/** Time range: widget setting or page value (?range=). */
export function usePageRange(s: Record<string, unknown>): Range {
  const [sp] = useSearchParams();
  const own = settingValue<string>(s, RANGE_SETTING);
  const page = sp.get('range');
  const r = (own || page || '1h') as Range;
  return RANGE_MS[r] ? r : '1h';
}

function summary(name: string, range: Range, data: [number, number | null][], fmt: (v: number | null) => string): string {
  const vals = data.filter((d): d is [number, number] => d[1] !== null);
  if (!vals.length) return t('{name}, {range}: no data', { name, range: rangeLabel(range) });
  const last = vals[vals.length - 1][1];
  let mn = vals[0], mx = vals[0];
  for (const v of vals) {
    if (v[1] < mn[1]) mn = v;
    if (v[1] > mx[1]) mx = v;
  }
  return t('{name}, {range}: current {last}, minimum {min}, maximum {max} at {time}', { name, range: rangeLabel(range), last: fmt(last), min: fmt(mn[1]), max: fmt(mx[1]), time: f.timeShort(mx[0]) });
}

// ---------- System load ----------
export const LOAD_SERIES: SettingDef = { key: 'series', label: 'Series', kind: 'select', def: 'total', options: [{ value: 'total', label: 'Total CPU + VM share' }, { value: 'owners', label: 'Per owner' }] };
export const LOAD_THRESHOLD: SettingDef = { key: 'threshold', label: 'Threshold', kind: 'select', def: 'crit', options: [{ value: 'crit', label: 'Critical (from alert rule)' }, { value: 'warn', label: 'Warning (from alert rule)' }, { value: 'off', label: 'Off' }] };

function ownerColor(label: string, vmNames: string[], i: number): { color: number; dashed?: boolean } {
  if (/^host/i.test(label)) return { color: 10 };
  if (vmNames.some((v) => label.includes(v))) return { color: 3, dashed: i % 2 === 1 };
  return { color: 9 };
}

export function ChartLoad({ s, editing }: WidgetProps) {
  const range = usePageRange(s);
  const mode = settingValue<string>(s, LOAD_SERIES);
  const thMode = settingValue<string>(s, LOAD_THRESHOLD);
  const rule = useRuleThresholds('cpu.total');
  const { data: cpu, ts } = useTopic<CpuData>('cpu');
  const { data: vmData } = useTopic<{ vms: Vm[] }>('vms');
  const stale = useIsStale(ts, 2000);
  const owners = cpu?.owners ?? [];
  const ownerKey = owners.map((o) => o.label).join('|');
  const keys = useMemo(() => ['cpu.total', ...owners.map((o) => `cpu.owner.${o.label}`)], [ownerKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = useHistory(keys, range, 'cpu', (d: CpuData) => Object.fromEntries([['cpu.total', d.total], ...d.owners.map((o) => [`cpu.owner.${o.label}`, o.usage])]));
  const runningVms = (vmData?.vms ?? []).filter((v) => v.running).map((v) => v.name);
  const vmOwners = owners.filter((o) => !/^host/i.test(o.label) && runningVms.some((v) => o.label.includes(v)));
  const threads = cpu?.threads ?? 0;
  const { hidden, toggle, isolate } = useHidden();
  const locale = useLocale();

  const series: TsSeries[] = useMemo(() => {
    const total = h.data['cpu.total'] ?? [];
    if (mode === 'owners') {
      return owners.map((o, i) => {
        const c = ownerColor(o.label, runningVms, i);
        return { key: o.label, name: o.label, data: h.data[`cpu.owner.${o.label}`] ?? [], color: c.color, dashed: c.dashed, main: i === 0, area: false, hidden: hidden.has(o.label) };
      });
    }
    // VM share of the total load: Σ (utilisation of the VM threads × count) / all threads
    const maps = vmOwners.map((o) => ({ n: o.cpus.length, m: new Map((h.data[`cpu.owner.${o.label}`] ?? []).map((p) => [p[0], p[1]])) }));
    const vmShare: [number, number | null][] = maps.length && threads
      ? total.map(([t]) => {
          let sum = 0;
          for (const { n, m } of maps) {
            const v = m.get(t);
            if (v === undefined || v === null) return [t, null];
            sum += v * n;
          }
          return [t, sum / threads];
        })
      : [];
    return [
      { key: 'total', name: t('Total CPU'), data: total, color: 1, main: true, hidden: hidden.has('total') },
      ...(maps.length ? [{ key: 'vms', name: t('VM share'), data: vmShare, color: 3, area: false, hidden: hidden.has('vms') }] : []),
    ];
  }, [h.data, mode, ownerKey, hidden, runningVms.join('|'), threads, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  const thValue = thMode === 'crit' ? rule.crit : thMode === 'warn' ? rule.warn : undefined;
  const legend = [
    ...series.map((x) => ({ key: x.key, name: x.name, color: x.color ?? 1, dashed: x.dashed })),
  ];
  const isLive = range === '1h';
  return (
    <Panel
      title={t('System load')}
      live={isLive}
      stale={isLive && stale}
      staleTs={ts}
      meta={isLive ? t('updated every 2 s') : rangeLabel(range)}
      to={editing ? undefined : `/hardware?range=${range}`}
      className="h-full"
      bodyClassName="flex min-h-0 flex-col !pb-2"
      actions={
        <div className="hidden items-center gap-3 @[28rem]/w:flex">
          <Legend items={legend} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, legend.map((l) => l.key))} />
          {thValue !== undefined && (
            <span className="inline-flex items-center gap-1.5 text-xs text-fg-2">
              <span className="inline-block w-2.5 border-t border-dashed" style={{ borderColor: `var(--cc-${thMode === 'crit' ? 'crit' : 'warn'})` }} />
              {t('Threshold {pct}', { pct: f.pct(thValue) })}
            </span>
          )}
        </div>
      }
    >
      {h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : h.loading && !(h.data['cpu.total'] ?? []).length ? (
        <Skeleton className="min-h-0 flex-1" />
      ) : (
        <div className="min-h-0 flex-1">
          <TimeSeries
            series={series}
            windowMs={RANGE_MS[range]}
            live={isLive}
            intervalMs={2000}
            yMode="percent"
            stepMs={h.step}
            format={(v) => f.pct(v, true)}
            axisFormat={(v) => `${Math.round(v)}`}
            thresholds={thValue !== undefined ? [{ value: thValue, tone: thMode === 'crit' ? 'crit' : 'warn' }] : undefined}
            ariaLabel={summary(t('CPU utilisation'), range, h.data['cpu.total'] ?? [], (v) => f.pct(v))}
          />
        </div>
      )}
    </Panel>
  );
}

// ---------- Throughput ----------
export function ChartNet({ s, editing }: WidgetProps) {
  const range = usePageRange(s);
  const { data: net, ts } = useTopic<NetData>('net');
  const stale = useIsStale(ts, 2000);
  const iface = settingValue<string>(s, NET_IFACE) || net?.main || null;
  const keys = iface ? [`net.${iface}.rx`, `net.${iface}.tx`] : [];
  const h = useHistory(keys, range, 'net', (d: NetData) => {
    const i = d.ifaces.find((x) => x.name === iface);
    return { [`net.${iface}.rx`]: i?.rx, [`net.${iface}.tx`]: i?.tx };
  });
  const { hidden, toggle, isolate } = useHidden();
  const isLive = range === '1h';
  const rx = iface ? h.data[`net.${iface}.rx`] ?? [] : [];
  const tx = iface ? h.data[`net.${iface}.tx`] ?? [] : [];
  const series: TsSeries[] = [
    { key: 'rx', name: t('Download'), data: rx, color: 1, main: true, area: true, hidden: hidden.has('rx') },
    { key: 'tx', name: t('Upload'), data: tx, color: 2, area: true, negative: true, hidden: hidden.has('tx') },
  ];
  const legend = [{ key: 'rx', name: t('Download'), color: 1 }, { key: 'tx', name: t('Upload'), color: 2 }];
  const to = `/traffic?range=${range}${iface ? `&if=${encodeURIComponent(iface)}` : ''}`;
  return (
    <Panel
      title={t('Throughput')}
      live={isLive}
      stale={isLive && stale}
      staleTs={ts}
      meta={`${iface ?? '–'} · ${isLive ? t('live') : rangeLabel(range)}`}
      to={editing ? undefined : to}
      className="h-full"
      bodyClassName="flex min-h-0 flex-col !pb-2"
      actions={<div className="hidden @[24rem]/w:block"><Legend items={legend} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, ['rx', 'tx'])} /></div>}
    >
      {!iface && net ? (
        <ErrorState title={t('Interface not found')} reason={t('The selected interface does not report any values.')} />
      ) : h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : (h.loading && !rx.length) || !net ? (
        <Skeleton className="min-h-0 flex-1" />
      ) : (
        <div className="min-h-0 flex-1">
          <TimeSeries series={series} windowMs={RANGE_MS[range]} live={isLive} intervalMs={2000} mirrored stepMs={h.step} format={(v) => f.rate(v)} ariaLabel={summary(t('Download'), range, rx, (v) => f.rate(v))} />
        </div>
      )}
    </Panel>
  );
}

// ---------- Latency ----------
export const PING_TARGETS: SettingDef = {
  key: 'targets',
  label: 'Targets',
  kind: 'multi',
  max: 3,
  def: () => Object.keys(getLatest<Record<string, PingState>>('ping') ?? {}).slice(0, 3),
  options: (): Opt[] => Object.entries(getLatest<Record<string, PingState>>('ping') ?? {}).map(([id, p]) => ({ value: id, label: p.label })),
};

function LatencyRow({ id, p }: { id: string; p: PingState }) {
  const spark = useSpark(`ping.${id}.rtt`, 'ping', (d: Record<string, PingState>) => d[id]?.rtt);
  const lossTone = p.loss !== null && p.loss > 0 ? (p.loss >= 20 ? 'crit' : 'warn') : null;
  return (
    <div className="grid h-11 grid-cols-[minmax(0,1fr)_4.5rem_minmax(3rem,35%)_auto] items-center gap-3 border-b border-line-1 text-sm last:border-0 @max-[18rem]/w:grid-cols-[minmax(0,1fr)_4.5rem_auto]">
      <div className="min-w-0">
        <div className="truncate text-fg-1">{p.label}</div>
        <div className="num truncate text-2xs text-fg-3">{p.host}</div>
      </div>
      <span className="num text-right text-fg-1">{p.error && p.rtt === null ? <span className="text-crit-fg">–</span> : f.ms(p.rtt)}</span>
      <div className="@max-[18rem]/w:hidden">
        <Sparkline data={spark} color={id === 'gw' ? 6 : 1} height={1.5} intervalMs={10000} ariaLabel={t('Latency {name}', { name: p.label })} />
      </div>
      {lossTone ? <Pill tone={lossTone}>{t('Loss {pct}', { pct: f.pct(p.loss) })}</Pill> : p.error && p.rtt === null ? <Pill tone="crit" tip={p.error}>{t('no response')}</Pill> : <span className="num text-right text-xs text-fg-3">{f.pct(p.loss)}</span>}
    </div>
  );
}

export function NetLatency({ s, editing }: WidgetProps) {
  const { data, ts } = useTopic<Record<string, PingState>>('ping');
  const stale = useIsStale(ts, 10000);
  const ids = settingValue<string[]>(s, PING_TARGETS);
  const list = data ? (ids.length ? ids : Object.keys(data)).filter((id) => data[id]).map((id) => [id, data[id]] as const) : null;
  return (
    <Panel title={t('Latency')} live stale={stale} staleTs={ts} meta={t('Ping every 10 s')} to={editing ? undefined : '/network'} className="h-full" bodyClassName="flex min-h-0 flex-col overflow-hidden !py-1">
      {!list ? (
        <Skeleton lines={3} className="py-2" />
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden">
          {list.map(([id, p]) => <LatencyRow key={id} id={id} p={p} />)}
        </div>
      )}
    </Panel>
  );
}
