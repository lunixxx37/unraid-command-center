// List widgets: storage, containers, VMs, active alerts, events, services (DESIGN §6.10–6.14, §6.19, §8.2).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Info, Lock } from 'lucide-react';
import { Count, Dot, EmptyState, ErrorState, Panel, Pill, Skeleton, SourceState, Tip, Unavailable } from '@/components/ui';
import { AlertCard, DiskRow, EventLine, UptimeBar } from '@/components/domain';
import { api } from '@/lib/api';
import { useApi, useMedia } from '@/lib/hooks';
import { getLatest, useIsStale, useNowCoarse, useStream, useTopic } from '@/lib/live';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import { t, tn, useLocale } from '@/i18n';
import type { Alert, Container, EventItem, LogRow, ServiceState, StorageData, Vm } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { settingValue, Sep, tj, useFit, useGo, type Opt, type SettingDef, type WidgetProps } from '../kit';
import { containerStateWord, containerTone, eventSource, isCrashed, logToEvent, plainText } from '../data';

// ---------- Storage ----------
const ROLE_ORDER: Record<string, number> = { Parity: 0, Data: 1, Cache: 2, Flash: 3 };

export function StorageDisks({ editing, rows }: WidgetProps) {
  const { data: st, ts } = useTopic<StorageData>('storage');
  const stale = useIsStale(ts, 3000);
  const go = useGo(editing);
  const [ref, fit] = useFit(2.125, rows !== null);
  if (!st) return <Panel title={t('Storage')} className="h-full"><Skeleton lines={5} /></Panel>;
  const disks = [...st.disks].sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9));
  const smartBad = st.disks.filter((d) => d.smart && (d.smart.health === 'warn' || d.smart.health === 'crit'));
  const p = st.parity;
  const parityBlock = p.running ? (
    <div className="mt-2 flex-none rounded-[var(--cc-radius-md)] bg-info-bg px-3 py-2.5 text-xs text-fg-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-info-line)' }}>
      <div className="mb-1.5 flex items-center gap-2">
        <Info className="size-3.5 text-info-fg" />
        <b className="font-medium text-fg-1">{t('Parity check running')}</b>
        <span className="truncate">{p.correcting ? t('with correction') : t('check only')} · {tj(p.errors === 1 ? '{n} error' : '{n} errors', { n: <span className="num">{f.count(p.errors)}</span> })}</span>
        <span className="num ml-auto text-fg-1">{f.pct(p.progressPct, true)}</span>
      </div>
      <div className="cc-bar"><i style={{ transform: `scaleX(${(p.progressPct ?? 0) / 100})`, background: 'var(--cc-info)' }} /></div>
      <div className="mt-1.5 flex flex-wrap gap-x-2">
        <span className="num">{f.io(p.rate)}</span>
        <span>· {tj('started {time}', { time: <span className="num">{f.timeShort(p.lastStart)}</span> })}</span>
        {p.etaSec !== null && <span className="num ml-auto">{t('Remaining ≈ {d}', { d: f.duration(p.etaSec) })}</span>}
      </div>
    </div>
  ) : null;
  const shown = rows === null ? disks : disks.slice(0, Math.max(0, fit));
  return (
    <Panel
      title={t('Storage')}
      live
      stale={stale}
      staleTs={ts}
      meta={`${st.array.state === 'STARTED' ? t('Array started') : t('Array {state}', { state: (st.array.state ?? '–').toLowerCase() })} · ${tn(st.disks.length, '{n} device', '{n} devices')}`}
      to={editing ? undefined : '/storage'}
      className="h-full"
      bodyClassName="flex min-h-0 flex-col !pt-1.5"
      actions={smartBad.length ? <Pill tone={smartBad.some((d) => d.smart?.health === 'crit') ? 'crit' : 'warn'}>SMART {smartBad.length}</Pill> : <Pill tone="ok">SMART ok</Pill>}
      footer={
        !p.running && p.lastEnd ? (
          <span className="truncate">
            {tj('Last parity check {date}', { date: <span className="num">{f.date(p.lastEnd)}</span> })}
            {p.lastExit !== null && p.lastExit !== 0 ? ` · ${t('aborted')}` : ''}
            <Sep />
            {tj(p.errors === 1 ? '{n} error' : '{n} errors', { n: <span className="num">{f.count(p.errors)}</span> })}
          </span>
        ) : undefined
      }
    >
      <div ref={ref} className="min-h-0 flex-1 overflow-hidden">
        {shown.map((d) => <DiskRow key={d.name} d={d} onClick={editing ? undefined : () => go(`/storage?disk=${encodeURIComponent(d.name)}`)} />)}
      </div>
      {parityBlock}
    </Panel>
  );
}

// ---------- Container ----------
export const DOCKER_SORT: SettingDef = { key: 'sort', label: 'Sort by', kind: 'select', def: 'cpu', options: [{ value: 'cpu', label: 'CPU' }, { value: 'mem', label: 'RAM' }, { value: 'net', label: 'Network' }] };
export const DOCKER_COUNT: SettingDef = { key: 'count', label: 'Count', kind: 'select', def: '8', options: [{ value: '5', label: '5' }, { value: '8', label: '8' }, { value: '12', label: '12' }, { value: '99', label: 'All running' }] };

const COLS = 'grid grid-cols-[4rem_3.75rem_3.75rem] items-center gap-2.5 @max-[20rem]/w:grid-cols-[3.75rem_3.75rem] @max-[16rem]/w:grid-cols-[3.75rem]';

export function DockerTop({ s, editing }: WidgetProps) {
  const { data, ts } = useTopic<{ containers: Container[]; q: SourceQ }>('docker');
  const stale = useIsStale(ts, 2000);
  const go = useGo(editing);
  const now = useNowCoarse();
  const sort = settingValue<string>(s, DOCKER_SORT);
  const count = Number(settingValue<string>(s, DOCKER_COUNT)) || 8;
  if (!data) return <Panel title={t('Containers')} className="h-full"><Skeleton lines={6} /></Panel>;
  if (data.q?.state === 'error' || data.q?.state === 'unavailable')
    return <Panel title={t('Containers')} className="h-full"><SourceState q={data.q} title={t('Docker not reachable')} /></Panel>;
  const val = (c: Container) => (sort === 'mem' ? c.mem ?? 0 : sort === 'net' ? (c.netRx ?? 0) + (c.netTx ?? 0) : c.cpu ?? 0);
  const fmt = (c: Container) => (sort === 'mem' ? f.ram(c.mem) : sort === 'net' ? f.rate(c.netShared ? null : (c.netRx ?? 0) + (c.netTx ?? 0)) : f.pct(c.cpu, true));
  const running = data.containers.filter((c) => c.state === 'running');
  const top = [...running].sort((a, b) => val(b) - val(a)).slice(0, count);
  const max = Math.max(1e-9, ...top.map(val));
  const odd = data.containers.filter((c) => containerTone(c) === 'crit' || containerTone(c) === 'warn');
  const stopped = data.containers.filter((c) => containerTone(c) === 'off');
  const label = { cpu: 'CPU', mem: 'RAM', net: t('Network') }[sort] ?? 'CPU';
  const row = (c: Container, extra: React.ReactNode) => (
    <div key={c.id} className={`grid h-[1.875rem] grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-line-1 text-sm last:border-0 ${editing ? '' : 'cursor-pointer hover:bg-surface-2'}`} onClick={() => go(`/docker?c=${encodeURIComponent(c.name)}`)}>
      <Dot tone={containerTone(c)} label={containerStateWord(c)} />
      <span className={`truncate ${containerTone(c) === 'off' ? 'text-fg-3' : 'text-fg-1'}`}>{c.name}</span>
      {extra}
    </div>
  );
  return (
    <Panel title={t('Containers')} live stale={stale} staleTs={ts} meta={t('Top {metric}', { metric: label })} to={editing ? undefined : '/docker'} className="h-full" bodyClassName="flex min-h-0 flex-col !pt-1 !pb-1" footer={<><span>{tj('{n} running', { n: <span className="num">{running.length}</span> })}{sort === 'cpu' ? ` · ${t('100 % = one thread')}` : ''}</span></>}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-[1] grid h-[1.375rem] grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-line-2 bg-surface-1 label-micro">
          <span />
          <span>{t('Name')}</span>
          <span className={COLS}>
            <span className="@max-[20rem]/w:hidden" />
            <span className="text-right">{label}</span>
            <span className="text-right @max-[16rem]/w:hidden">{sort === 'mem' ? 'CPU' : 'RAM'}</span>
          </span>
        </div>
        {top.map((c) =>
          row(
            c,
            <span className={COLS}>
              <span className="cc-bar @max-[20rem]/w:hidden"><i style={{ transform: `scaleX(${val(c) / max})` }} /></span>
              <span className="num text-right text-xs text-fg-1">{fmt(c)}</span>
              <span className="num text-right text-xs text-fg-3 @max-[16rem]/w:hidden">{sort === 'mem' ? f.pct(c.cpu, true) : f.ram(c.mem)}</span>
            </span>,
          ),
        )}
        {(odd.length > 0 || stopped.length > 0) && <div className="label-micro mt-2 pb-0.5">{t('Needs attention')}</div>}
        {odd.map((c) =>
          row(
            c,
            <Pill tone={containerTone(c) === 'crit' ? 'crit' : 'warn'} className="justify-self-end">
              {isCrashed(c) ? `Exit ${c.oomKilled ? 'OOM' : c.exitCode} · ${f.relative(c.finishedAt, now)}` : containerStateWord(c)}
            </Pill>,
          ),
        )}
        {stopped.map((c) => row(c, <Pill tone="off" icon={false} className="justify-self-end">{t('stopped')}{c.exitCode !== null ? ` · Exit ${c.exitCode}` : ''}</Pill>))}
      </div>
    </Panel>
  );
}

// ---------- VMs ----------
export function VmsList({ editing, rows }: WidgetProps) {
  const { data, ts } = useTopic<{ vms: Vm[]; q: SourceQ }>('vms');
  const stale = useIsStale(ts, 10000);
  const go = useGo(editing);
  const [ref, fit] = useFit(2.875, rows !== null);
  if (!data) return <Panel title={t('VMs')} className="h-full"><Skeleton lines={4} /></Panel>;
  if (data.q?.state === 'error' || data.q?.state === 'unavailable') return <Panel title={t('VMs')} className="h-full"><SourceState q={data.q} title={t('libvirt not reachable')} /></Panel>;
  const vms = [...data.vms].sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name));
  const run = vms.filter((v) => v.running).length;
  const shown = rows === null ? vms : vms.slice(0, fit);
  return (
    <Panel title={t('VMs')} live stale={stale} staleTs={ts} meta={t('{run} of {total} running', { run, total: vms.length })} to={editing ? undefined : '/vms'} className="h-full" bodyClassName="flex min-h-0 flex-col !pt-0.5 !pb-1" footer={<span>{t('Read-only. Manage VMs in the Unraid web UI.')}</span>}>
      <div ref={ref} className="min-h-0 flex-1 overflow-hidden">
        {shown.map((v) => (
          <div key={v.name} className={`grid h-[2.875rem] grid-cols-[0.5rem_minmax(0,1fr)_auto] content-center items-center gap-x-2.5 border-b border-line-1 text-sm last:border-0 ${editing ? '' : 'cursor-pointer hover:bg-surface-2'}`} onClick={() => go(`/vms?vm=${encodeURIComponent(v.name)}`)}>
            <Dot tone={v.running ? 'ok' : 'off'} label={v.running ? t('running') : v.state} />
            <span className={`truncate ${v.running ? 'text-fg-1' : 'text-fg-3'}`}>{v.name}</span>
            <Tip content={v.running ? t('CPU utilisation relative to the assigned vCPUs') : undefined}>
              <span className="num text-right text-fg-1">{v.running ? f.pct(v.cpuOfVcpus) : <span className="text-fg-4">{t('off')}</span>}</span>
            </Tip>
            <span className="col-start-2 col-end-4 flex items-center gap-1 truncate text-2xs text-fg-3">
              <span className="num">{v.vcpus}</span> vCPU
              <Sep />
              <span className="num">{f.ram(v.memory)}</span>
              {v.running && <Lock className="size-2.5" aria-label={t('dedicated')} />}
              {v.hostdevs.filter((h) => !/audio/i.test(h.name)).map((h) => <span key={h.addr}> · {h.name.replace(/^NVIDIA /, '')}</span>)}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ---------- Active alerts ----------
const LEVEL_RANK = { info: 0, warn: 1, crit: 2 } as const;
export const ALERT_MIN: SettingDef = { key: 'min', label: 'Minimum level', kind: 'select', def: 'info', options: [{ value: 'info', label: 'Info' }, { value: 'warn', label: 'Warning' }, { value: 'crit', label: 'Critical' }] };

export function AlertsActive({ s, editing }: WidgetProps) {
  const { data, ts } = useTopic<Alert[]>('alerts');
  const initial = useApi<{ active: Alert[] }>(data ? null : '/alerts');
  const go = useGo(editing);
  const min = settingValue<keyof typeof LEVEL_RANK>(s, ALERT_MIN);
  const list = data ?? initial.data?.active;
  if (!list) return <Panel title={t('Active alerts')} className="h-full">{initial.error ? <ErrorState reason={initial.error.message} onRetry={initial.reload} /> : <Skeleton lines={4} />}</Panel>;
  const active = list.filter((a) => !a.ended && LEVEL_RANK[a.level] >= LEVEL_RANK[min]).sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.started - a.started);
  const n = { crit: active.filter((a) => a.level === 'crit').length, warn: active.filter((a) => a.level === 'warn').length, info: active.filter((a) => a.level === 'info').length };
  const top = n.crit ? 'crit' : n.warn ? 'warn' : n.info ? 'info' : null;
  void ts;
  return (
    <Panel
      title={t('Active alerts')}
      live
      meta={top ? <Count n={active.length} tone={top} /> : undefined}
      to={editing ? undefined : '/alerts'}
      glow={n.crit ? 'crit' : undefined}
      className="h-full"
      bodyClassName="flex min-h-0 flex-col !pt-2"
      footer={<span className="num">{t('{n} critical', { n: n.crit })} · {tn(n.warn, '{n} warning', '{n} warnings')} · {tn(n.info, '{n} info', '{n} infos')}</span>}
    >
      {active.length === 0 ? (
        <EmptyState ok title={t('No active alerts')} className="flex-1 !py-2" />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto" aria-live="polite">
          {active.map((a) => (
            <div key={a.id} className={editing ? '' : 'cursor-pointer'} onClick={() => go(`/alerts`)}>
              <AlertCard a={a} compact />
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

// ---------- Events ----------
type Ev = EventItem & { id: string; count: number; isNew?: boolean };
export const EVENT_MIN: SettingDef = {
  key: 'min',
  label: 'Minimum level',
  kind: 'select',
  def: 'auto',
  options: [
    { value: 'auto', label: 'WARNING + selected INFO' },
    { value: 'info', label: 'All (INFO and above)' },
    { value: 'warn', label: 'WARNING and above' },
    { value: 'crit', label: 'ERROR/CRITICAL only' },
  ],
};
const EVENT_KINDS: Opt[] = [
  { value: 'log', label: 'Logs' },
  { value: 'docker', label: 'Docker' },
  { value: 'security', label: 'Security' },
  { value: 'alert', label: 'Alerts' },
  { value: 'anomaly', label: 'Anomalies' },
];
export const EVENT_CATS: SettingDef = { key: 'kinds', label: 'Categories', kind: 'multi', def: EVENT_KINDS.map((k) => k.value), options: EVENT_KINDS };

function passes(e: EventItem, min: string, kinds: string[]): boolean {
  const kind = e.kind === 'alert-resolved' ? 'alert' : e.kind;
  if (!kinds.includes(kind)) return false;
  if (min === 'info') return true;
  if (min === 'crit') return e.level === 'crit';
  if (min === 'warn') return e.level !== 'info';
  // auto: WARNING and above + selected INFO (all-clears, container state changes)
  return e.level !== 'info' || e.kind === 'alert-resolved' || e.kind === 'docker';
}

function eventTarget(e: EventItem): string {
  if (e.logId) return `/logs?id=${e.logId}`;
  if (e.kind === 'alert' || e.kind === 'alert-resolved') return '/alerts';
  if (e.kind === 'security') return '/security';
  if (e.kind === 'docker' && e.container) return `/docker?c=${encodeURIComponent(e.container)}`;
  if (e.kind === 'anomaly') return `/logs?anomaly=1${e.category ? `&cat=${e.category}` : ''}`;
  return '/logs';
}

export function EventsStream({ s, editing }: WidgetProps) {
  const go = useGo(editing);
  const min = settingValue<string>(s, EVENT_MIN);
  const kinds = settingValue<string[]>(s, EVENT_CATS);
  const [items, setItems] = useState<Ev[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const recent = useRef<number[]>([]);
  // Reload on a language change so the plain-language titles are rebuilt in the new language
  const locale = useLocale();
  useEffect(() => {
    let alive = true;
    setErr(null);
    api
      .get<{ rows: LogRow[] }>('/logs?minSev=2&limit=30')
      .then((r) => {
        if (!alive) return;
        const evs = r.rows.map(logToEvent);
        setItems((cur) => {
          const live = (cur ?? []).filter((x) => !x.id.startsWith('log:'));
          return mergeEvents([...live, ...evs]);
        });
      })
      .catch((e) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [tick, locale]);
  useStream<EventItem>('events', (raw) => {
    const e = raw.kind === 'log' || raw.kind === 'security' ? { ...raw, title: plainText(raw.title) } : raw;
    const now = Date.now();
    recent.current = [...recent.current.filter((t) => now - t < 1000), now];
    const animate = recent.current.length <= 5 && !reducedMotion();
    setItems((cur) => {
      const list = cur ?? [];
      const dup = list.find((x) => x.title === e.title && eventSource(x) === eventSource(e) && x.level === e.level);
      if (dup) return mergeEvents(list.map((x) => (x === dup ? { ...x, ts: Math.max(x.ts, e.ts), count: x.count + 1, isNew: animate } : x)));
      const id = `ev:${e.ts}:${Math.random().toString(36).slice(2, 7)}`;
      return mergeEvents([{ ...e, id, count: 1, isNew: animate }, ...list]);
    });
  });
  const shown = (items ?? []).filter((e) => passes(e, min, kinds));
  return (
    <Panel title={t('Events')} live meta={t('Warnings and errors')} to={editing ? undefined : '/logs?sev=WARNING,ERROR,CRITICAL'} className="h-full" bodyClassName="flex min-h-0 flex-col !pt-0.5 !pb-0" footer={<a href="/logs" onClick={(e) => { e.preventDefault(); go('/logs'); }} className="ml-auto">Log Center ›</a>}>
      {err && !items ? (
        <ErrorState title={t('Events could not be loaded')} reason={err} onRetry={() => setTick((t) => t + 1)} />
      ) : !items ? (
        <Skeleton lines={6} className="py-2" />
      ) : shown.length === 0 ? (
        <EmptyState title={t('No events')} condition={t('Waiting for new entries …')} className="flex-1 !py-2" />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {shown.map((e) => <EventLine key={e.id} e={{ ...e, container: eventSource(e) }} count={e.count} isNew={e.isNew} onClick={editing ? undefined : () => go(eventTarget(e))} />)}
        </div>
      )}
    </Panel>
  );
}

function mergeEvents(list: Ev[]): Ev[] {
  return [...list].sort((a, b) => b.ts - a.ts).slice(0, 100);
}

// ---------- Services ----------
export const SERVICES_PICK: SettingDef = {
  key: 'services',
  label: 'Services',
  kind: 'multi',
  def: [],
  options: () => (getLatest<{ services: ServiceState[] }>('services')?.services ?? []).map((x) => ({ value: x.id, label: x.name })),
};
export const SERVICES_RANGE: SettingDef = { key: 'range', label: 'Time range', kind: 'select', def: '24h', options: [{ value: '24h', label: '24 h' }, { value: '7d', label: '7 d' }, { value: '30d', label: '30 d' }] };

interface ServicesResp { services: ServiceState[]; uptime: { from: number; segMs: number; segments: number; bars: Record<string, { s: number; n: number; ok: number; ms: number | null }[]>; availability: Record<string, number | null> }; q: { checks: SourceQ } }

export function ServicesUptime({ s, editing, rows }: WidgetProps) {
  const range = settingValue<string>(s, SERVICES_RANGE);
  const pick = settingValue<string[]>(s, SERVICES_PICK);
  const r = useApi<ServicesResp>(`/services?range=${range}`, { refreshMs: 60000 });
  const { data: live, ts } = useTopic<{ services: ServiceState[] }>('services');
  const stale = useIsStale(ts, 30000);
  const go = useGo(editing);
  const narrow = useMedia('(max-width: 639px)');
  const [ref, fit] = useFit(2.5, rows !== null);
  const services = live?.services ?? r.data?.services;
  const list = useMemo(() => {
    const all = services ?? [];
    const base = pick.length ? all.filter((x) => pick.includes(x.id)) : all;
    // Failing services first, then by name
    return [...base].sort((a, b) => Number(a.ok !== false) - Number(b.ok !== false) || a.name.localeCompare(b.name));
  }, [services, pick]);
  const down = list.filter((x) => x.ok === false).length;
  if (!r.data && !services) return <Panel title={t('Services')} className="h-full">{r.error ? <ErrorState reason={r.error.message} onRetry={r.reload} /> : <Skeleton lines={4} />}</Panel>;
  const up = r.data?.uptime;
  const shown = rows === null ? list : list.slice(0, fit);
  const segs = narrow ? 30 : up?.segments ?? 90;
  return (
    <Panel
      title={t('Services')}
      live
      stale={stale}
      staleTs={ts}
      meta={t('Availability {range}', { range: t(range === '24h' ? '24 h' : range === '7d' ? '7 d' : '30 d') })}
      to={editing ? undefined : '/services'}
      actions={down ? <Pill tone="crit">{t('{n} unreachable', { n: down })}</Pill> : list.length ? <Pill tone="ok">{t('all reachable')}</Pill> : undefined}
      className="h-full"
      bodyClassName="flex min-h-0 flex-col !py-1"
      footer={list.length > shown.length ? <span>{tj('{n} more · choose in the widget settings', { n: <span className="num">{list.length - shown.length}</span> })}</span> : undefined}
    >
      <div ref={ref} className="min-h-0 flex-1 overflow-hidden">
        {shown.map((x) => {
          const bars = up?.bars[x.id] ?? [];
          const merged = segs === (up?.segments ?? 90) ? bars : compress(bars, up?.segments ?? 90, segs);
          return (
            <div key={x.id} className={editing ? '' : 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2'} onClick={() => go(`/services?s=${encodeURIComponent(x.id)}`)}>
              <UptimeBar segments={segs} bars={merged} segMs={((up?.segMs ?? 0) * (up?.segments ?? 90)) / segs} from={up?.from ?? Date.now()} name={x.name} lead={<Dot tone={x.ok === null ? 'off' : x.ok ? 'ok' : 'crit'} label={x.ok === null ? t('not checked') : x.ok ? t('reachable') : x.error ?? t('unreachable')} />} availability={up?.availability[x.id] ?? null} ms={x.ms} />
            </div>
          );
        })}
        {!list.length && <Unavailable compact title={t('No services')} reason={t('No service checks are configured.')} />}
      </div>
    </Panel>
  );
}

/** 90 segments → fewer (phone): merge them. */
function compress(bars: { s: number; n: number; ok: number; ms: number | null }[], from: number, to: number) {
  const k = from / to;
  const m = new Map<number, { s: number; n: number; ok: number; ms: number | null; msN: number }>();
  for (const b of bars) {
    const s = Math.floor(b.s / k);
    const e = m.get(s) ?? { s, n: 0, ok: 0, ms: null, msN: 0 };
    e.n += b.n;
    e.ok += b.ok;
    if (b.ms !== null) {
      e.ms = ((e.ms ?? 0) * e.msN + b.ms) / (e.msN + 1);
      e.msN++;
    }
    m.set(s, e);
  }
  return [...m.values()].map(({ msN: _x, ...r }) => r);
}
