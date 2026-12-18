// KPI tiles of the Overview (DESIGN §6.2, §8.2): CPU, memory, network, storage, containers · VMs, temperatures, power, clock.
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Bar, NaValue, Pill, Skeleton, Sparkline, StatusMatrix, Tip, Value } from '@/components/ui';
import { getLatest, useIsStale, useNowCoarse, useTopic } from '@/lib/live';
import { useHistory } from '@/lib/series';
import { tempStatus } from '@/lib/chartTheme';
import * as f from '@/lib/format';
import { intlLocale, t, tn } from '@/i18n';
import type { ConnSummary, Container, CpuData, MemBudget, MemData, NetData, Sensor, StatusBar, StorageData, Vm } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { KpiTile, Sep, settingValue, tj, toneFor, useGo, useRuleThresholds, useSpark, type SettingDef, type WidgetProps } from '../kit';
import { containerTone, storageGroups } from '../data';

const toneWord = (tone: 'ok' | 'warn' | 'crit') => ({ ok: t('Normal'), warn: t('High'), crit: t('Critical') })[tone];

function Loading({ label, stack }: { label: string; stack: boolean }) {
  return <KpiTile live={false} stack={stack} label={label} value={<Skeleton className="h-8 w-28" />} sub={<Skeleton className="mt-1 h-3 w-40" />} />;
}

// ---------- CPU ----------
export function KpiCpu({ editing, rows }: WidgetProps) {
  const { data: cpu, ts } = useTopic<CpuData>('cpu');
  const stale = useIsStale(ts, 2000);
  const th = useRuleThresholds('cpu.total');
  const spark = useSpark('cpu.total', 'cpu', (d: CpuData) => d.total);
  const go = useGo(editing);
  const stack = rows === null;
  if (!cpu) return <Loading label="CPU" stack={stack} />;
  const tone = toneFor(cpu.total, th);
  const model = /i\d-\w+/.exec(cpu.model)?.[0] ?? cpu.model;
  return (
    <KpiTile
      stack={stack}
      label={`CPU · ${model}`}
      stale={stale}
      staleTs={ts}
      onClick={() => go('/hardware')}
      pill={tone && <Pill tone={tone}>{toneWord(tone)}</Pill>}
      value={<Value size="2xl" parts={f.pctParts(cpu.total)} raw={cpu.total} fmt={(n) => f.pctParts(n)} flash minCh={4} />}
      spark={<Sparkline data={spark} percent color={1} ariaLabel={t('CPU utilisation, last 2 minutes')} />}
      sub={
        <span className="num">
          {f.temp(cpu.temp.package)}
          <Sep />
          {cpu.powerQ?.state === 'unavailable' ? <span className="text-fg-4">– W</span> : f.watt(cpu.power?.pkgW)}
          <Sep />
          <span className="font-sans">{t('Load')}</span> {cpu.load ? f.dec(cpu.load[0], 2) : '–'}
        </span>
      }
    />
  );
}

// ---------- Memory ----------
export function KpiRam({ editing, rows }: WidgetProps) {
  const { data: mem, ts } = useTopic<MemData>('mem');
  const { data: budget } = useTopic<MemBudget>('membudget');
  const stale = useIsStale(ts, 2000);
  const rule = useRuleThresholds('mem.usedPct');
  const th = budget?.thresholds ?? rule;
  const go = useGo(editing);
  const stack = rows === null;
  if (!mem) return <Loading label={t('Memory')} stack={stack} />;
  const tone = toneFor(mem.usedPct, th);
  return (
    <KpiTile
      stack={stack}
      label={t('Memory')}
      stale={stale}
      staleTs={ts}
      onClick={() => go('/hardware?tab=ram')}
      pill={tone && <Pill tone={tone}>{f.pct(mem.usedPct)}</Pill>}
      value={
        <span className="flex min-w-0 items-baseline gap-2">
          <Value size="2xl" parts={f.ramParts(mem.used)} raw={mem.used} fmt={(n) => f.ramParts(n)} flash minCh={5} />
          <span className="truncate text-sm text-fg-3">{t('of {total}', { total: f.ram(mem.total) })}</span>
        </span>
      }
      sub={
        <>
          <Bar value={mem.usedPct} warn={th.warn} crit={th.crit} className="mb-1.5 mt-0.5" />
          <span>
            {tj('{size} available', { size: <span className="num text-fg-2">{f.ram(mem.available)}</span> })}
            <Sep />
            {mem.swapTotal > 0 ? tj('Swap {used} / {total}', { used: <span className="num">{f.ram(mem.swapUsed)}</span>, total: <span className="num">{f.ram(mem.swapTotal)}</span> }) : t('no swap')}
          </span>
        </>
      }
    />
  );
}

// ---------- Network ----------
export const NET_IFACE: SettingDef = {
  key: 'iface',
  label: 'Interface',
  kind: 'select',
  def: '',
  options: () => {
    const n = getLatest<NetData>('net');
    return [{ value: '', label: t('Main interface (automatic)') }, ...(n?.ifaces ?? []).filter((i) => i.kind !== 'loopback' && i.kind !== 'veth' && i.kind !== 'tunnel').map((i) => ({ value: i.name, label: `${i.name} · ${i.kind}` }))];
  },
};

export function KpiNet({ editing, rows, s }: WidgetProps) {
  const { data: net, ts } = useTopic<NetData>('net');
  const { data: cs } = useTopic<ConnSummary>('conns.summary');
  const stale = useIsStale(ts, 2000);
  const want = settingValue<string>(s, NET_IFACE) || net?.main || null;
  const spark = useSpark(want ? `net.${want}.rx` : null, 'net', (d: NetData) => d.ifaces.find((i) => i.name === want)?.rx);
  const go = useGo(editing);
  const stack = rows === null;
  if (!net) return <Loading label={t('Network')} stack={stack} />;
  const ifc = net.ifaces.find((i) => i.name === want);
  const speed = ifc?.speedMbit ? (ifc.speedMbit >= 1000 ? `${f.dec(ifc.speedMbit / 1000, ifc.speedMbit % 1000 ? 1 : 0)} GbE` : `${ifc.speedMbit} Mbit/s`) : null;
  const errs = ifc ? ifc.rxErrs + ifc.txErrs : null;
  return (
    <KpiTile
      stack={stack}
      wideValue
      label={`${t('Network')} · ${want ?? '–'}`}
      stale={stale}
      staleTs={ts}
      onClick={() => go('/network')}
      pill={!ifc ? <Pill tone="off" icon={false}>{t('no interface')}</Pill> : speed ? <Pill tone="ok">{t('Link {speed}', { speed })}</Pill> : <Pill tone="off" icon={false}>{t('Link {speed}', { speed: '–' })}</Pill>}
      value={
        <span className="flex min-w-0 items-end gap-5 @max-[16rem]:gap-3">
          <span className="flex items-center gap-1">
            <ArrowDown className="size-4" style={{ color: 'var(--cc-series-1)' }} aria-label={t('Receive')} />
            <Value size="xl" parts={f.rateParts(ifc?.rx)} raw={ifc?.rx} fmt={(n) => f.rateParts(n)} minCh={4} />
          </span>
          <span className="flex items-center gap-1">
            <ArrowUp className="size-4" style={{ color: 'var(--cc-series-2)' }} aria-label={t('Send')} />
            <Value size="xl" parts={f.rateParts(ifc?.tx)} raw={ifc?.tx} fmt={(n) => f.rateParts(n)} minCh={4} />
          </span>
        </span>
      }
      spark={<Sparkline data={spark} color={1} ariaLabel={t('Receive rate, last 2 minutes')} />}
      sub={
        <span>
          {tj('Utilisation {pct}', { pct: <span className="num text-fg-2">{f.pct(ifc?.util)}</span> })}
          <Sep />
          {tj(errs === 1 ? '{n} error' : '{n} errors', { n: <span className="num text-fg-2">{f.count(errs)}</span> })}
          <Sep />
          {tj(cs?.total === 1 ? '{n} connection' : '{n} connections', { n: <span className="num text-fg-2">{f.count(cs?.total)}</span> })}
        </span>
      }
    />
  );
}

// ---------- Storage ----------
export function KpiStorage({ editing, rows }: WidgetProps) {
  const { data: st, ts } = useTopic<StorageData>('storage');
  const stale = useIsStale(ts, 3000);
  const go = useGo(editing);
  const stack = rows === null;
  if (!st) return <Loading label="Storage" stack={stack} />;
  const groups = storageGroups(st);
  const bad = st.disks.filter((d) => d.status !== 'DISK_OK' || d.smart?.health === 'crit');
  const pill = st.parity.running ? (
    <Pill tone="info">{t('Parity check {pct}', { pct: f.pct(st.parity.progressPct) })}</Pill>
  ) : bad.length ? (
    <Pill tone="crit">{tn(bad.length, '{n} disk faulty', '{n} disks faulty')}</Pill>
  ) : st.array.state && st.array.state !== 'STARTED' ? (
    <Pill tone="warn">{t('Array {state}', { state: st.array.state.toLowerCase() })}</Pill>
  ) : st.array.moverActive ? (
    <Pill tone="info">{t('Mover running')}</Pill>
  ) : (
    <Pill tone="ok">{t('Array started')}</Pill>
  );
  return (
    <KpiTile
      stack={stack}
      label="Storage"
      stale={stale}
      staleTs={ts}
      onClick={() => go('/storage')}
      pill={pill}
      value={
        <div className="grid w-full grid-cols-[auto_minmax(2rem,1fr)_auto] items-center gap-x-2.5 gap-y-1 text-xs">
          {groups.slice(0, 3).map((g) => (
            <div key={g.name} className="contents">
              <span className="truncate text-fg-2">{g.name}</span>
              <Bar value={g.pct} warn={80} crit={90} />
              <span className="num w-9 text-right text-fg-1">{f.pct(g.pct)}</span>
            </div>
          ))}
        </div>
      }
    />
  );
}

// ---------- Container · VMs ----------
export function KpiWorkloads({ editing, rows }: WidgetProps) {
  const { data: dk, ts } = useTopic<{ containers: Container[]; q: SourceQ }>('docker');
  const { data: vm } = useTopic<{ vms: Vm[]; q: SourceQ }>('vms');
  const stale = useIsStale(ts, 2000);
  const go = useGo(editing);
  const stack = rows === null;
  if (!dk) return <Loading label={t('Containers · VMs')} stack={stack} />;
  const cs = dk.containers;
  const tones = cs.map((c) => ({ name: c.name, tone: containerTone(c) }));
  const running = cs.filter((c) => c.state === 'running').length;
  const crashed = tones.filter((t) => t.tone === 'crit').length;
  const unhealthy = tones.filter((t) => t.tone === 'warn').length;
  const stopped = tones.filter((t) => t.tone === 'off').length;
  const vms = vm?.vms ?? null;
  const vmRun = vms?.filter((v) => v.running).length ?? null;
  return (
    <KpiTile
      stack={stack}
      label={t('Containers · VMs')}
      stale={stale}
      staleTs={ts}
      onClick={() => go('/docker')}
      pill={crashed ? <Pill tone="crit">{t('{n} crashed', { n: crashed })}</Pill> : unhealthy ? <Pill tone="warn">{t('{n} unhealthy', { n: unhealthy })}</Pill> : <Pill tone="ok">{t('Normal')}</Pill>}
      value={
        <span className="flex min-w-0 items-end gap-5">
          <span className="text-xl val tracking-tight whitespace-nowrap">
            {running}
            <span className="text-sm text-fg-3">/{cs.length}</span>
          </span>
          <span className="text-xl val tracking-tight whitespace-nowrap">
            {vmRun ?? '–'}
            <span className="text-sm text-fg-3">{t('/{n} VMs', { n: vms?.length ?? '–' })}</span>
          </span>
        </span>
      }
      aside={<div className="mb-1 ml-auto max-w-[7.5rem]"><StatusMatrix items={tones} /></div>}
      sub={
        <span>
          {tj('{n} running', { n: <span className="num text-fg-2">{running}</span> })}
          <Sep />
          {tj('{n} stopped', { n: <span className="num text-fg-2">{stopped}</span> })}
          {crashed > 0 && (
            <>
              <Sep />
              {tj('{n} crashed', { n: <span className="num text-crit-fg">{crashed}</span> })}
            </>
          )}
        </span>
      }
    />
  );
}

// ---------- Temperatures ----------
export const TEMP_SENSORS: SettingDef = {
  key: 'sensors',
  label: 'Sensors (up to 3)',
  kind: 'multi',
  max: 3,
  def: ['cpu', 'disk.max', 'board.max'],
  options: () => {
    const s = getLatest<{ sensors: Sensor[] }>('sensors')?.sensors ?? [];
    return [
      { value: 'cpu', label: t('CPU package') },
      { value: 'disk.max', label: t('Hottest disk') },
      { value: 'board.max', label: t('Motherboard max.') },
      ...s.filter((x) => x.kind !== 'cpu').map((x) => ({ value: x.id, label: `${x.label}${x.device ? ` · ${x.device}` : ''}` })),
    ];
  },
};

export function KpiTemps({ editing, rows, s }: WidgetProps) {
  const { data: cpu, ts } = useTopic<CpuData>('cpu');
  const { data: sens } = useTopic<{ sensors: Sensor[] }>('sensors');
  const { data: st } = useTopic<StorageData>('storage');
  const stale = useIsStale(ts, 2000);
  const go = useGo(editing);
  const stack = rows === null;
  const pick = settingValue<string[]>(s, TEMP_SENSORS).slice(0, 3);
  if (!cpu) return <Loading label={t('Temperatures')} stack={stack} />;
  const rowsOut = pick.map((k) => {
    if (k === 'cpu') return { k, label: t('CPU package'), v: cpu.temp.package, kind: 'cpu' };
    if (k === 'disk.max') {
      const d = (st?.disks ?? []).filter((x) => x.temp !== null).sort((a, b) => (b.temp ?? 0) - (a.temp ?? 0))[0];
      return { k, label: d ? `${d.name} (${d.kind === 'nvme' ? 'NVMe' : d.kind === 'hdd' ? 'HDD' : 'SSD'})` : t('Hottest disk'), v: d?.temp ?? null, kind: d?.kind === 'nvme' ? 'nvme' : d?.kind === 'hdd' ? 'hdd' : 'ssd' };
    }
    if (k === 'board.max') {
      const b = (sens?.sensors ?? []).filter((x) => x.kind === 'board' && x.value !== null);
      return { k, label: t('Motherboard max.'), v: b.length ? Math.max(...b.map((x) => x.value as number)) : null, kind: 'board' };
    }
    const x = sens?.sensors.find((y) => y.id === k);
    return { k, label: x?.label ?? k, v: x?.value ?? null, kind: x?.kind === 'nvme' ? 'nvme' : x?.kind === 'board' ? 'board' : 'cpu' };
  });
  const levels = rowsOut.map((r) => tempStatus(r.v, r.kind)).filter(Boolean);
  const worst = levels.includes('crit') ? 'crit' : levels.includes('warn') ? 'warn' : levels.length ? 'ok' : null;
  return (
    <KpiTile
      stack={stack}
      label={t('Temperatures')}
      stale={stale}
      staleTs={ts}
      onClick={() => go('/hardware?tab=sensors')}
      pill={worst && <Pill tone={worst}>{toneWord(worst)}</Pill>}
      value={
        <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 text-xs">
          {rowsOut.map((r) => {
            const t = tempStatus(r.v, r.kind);
            return (
              <div key={r.k} className="contents">
                <span className="truncate text-fg-2" style={{ boxShadow: t ? `inset 2px 0 0 var(--cc-${t})` : undefined, paddingLeft: '0.375rem' }}>{r.label}</span>
                <span className="num text-right text-fg-1" style={{ color: r.v === null ? 'var(--cc-text-4)' : undefined }}>{f.temp(r.v)}</span>
              </div>
            );
          })}
        </div>
      }
    />
  );
}

// ---------- CPU power ----------
export function KpiPower({ editing, rows }: WidgetProps) {
  const { data: pw, ts } = useTopic<{ pkgW: number | null; coreW: number | null; q?: SourceQ }>('power');
  const stale = useIsStale(ts, 3000);
  const spark = useSpark('power.pkg', 'power', (d) => d.pkgW);
  const day = useHistory(['power.pkg'], '24h');
  const go = useGo(editing);
  const stack = rows === null;
  if (!pw) return <Loading label={t('CPU power')} stack={stack} />;
  if (pw.q?.state === 'unavailable')
    return <KpiTile stack={stack} live={false} label={t('CPU power')} onClick={() => go('/hardware')} value={<NaValue size="2xl" reason={pw.q.reason} />} />;
  // Daily energy: integral of the averages since 00:00 (local time)
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const pts = (day.data['power.pkg'] ?? []).filter((p) => p[0] >= midnight.getTime() && p[1] !== null);
  const step = day.step;
  const wh = pts.reduce((a, p) => a + ((p[1] as number) * step) / 3600e3, 0);
  const covered = pts.length * step;
  const elapsed = Date.now() - midnight.getTime();
  const partial = covered < elapsed * 0.95;
  return (
    <KpiTile
      stack={stack}
      label={`${t('CPU power')} · RAPL`}
      stale={stale}
      staleTs={ts}
      onClick={() => go('/hardware')}
      value={<Value size="2xl" parts={f.wattParts(pw.pkgW)} raw={pw.pkgW} fmt={(n) => f.wattParts(n)} flash minCh={3} />}
      spark={<Sparkline data={spark} color={1} intervalMs={3000} ariaLabel={t('CPU power, last 3 minutes')} />}
      sub={
        <Tip content={partial ? t('The history since 00:00 has gaps; the value is a lower bound.') : t('Sum of the measured package power since 00:00')}>
          <span>
            {tj('today {kwh}', { kwh: <span className="num text-fg-2">{day.loading && !pts.length ? '–' : `${partial ? '≈ ' : ''}${f.dec(wh / 1000, 2)} kWh`}</span> })}
            <Sep />
            {tj('cores {w}', { w: <span className="num text-fg-2">{f.watt(pw.coreW)}</span> })}
          </span>
        </Tip>
      }
    />
  );
}

// ---------- Clock ----------
export const CLOCK_SECONDS: SettingDef = { key: 'seconds', label: 'Show seconds', kind: 'toggle', def: true };
const DATE_LONG_OPTS: Intl.DateTimeFormatOptions = { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' };
const dateLongCache = new Map<string, Intl.DateTimeFormat>();
/** Long date in the active UI locale (formatter cached per locale). */
function dateLong(ts: number): string {
  const loc = intlLocale();
  let fmt = dateLongCache.get(loc);
  if (!fmt) dateLongCache.set(loc, (fmt = new Intl.DateTimeFormat(loc, DATE_LONG_OPTS)));
  return fmt.format(ts);
}

export function KpiClock({ rows, s }: WidgetProps) {
  const now = useNowCoarse();
  const { data: sb } = useTopic<StatusBar>('status');
  const sec = settingValue<boolean>(s, CLOCK_SECONDS);
  return (
    <KpiTile
      stack={rows === null}
      live={false}
      label={sb?.name ? `${t('Clock')} · ${sb.name}` : t('Clock')}
      value={<span className="text-2xl val tracking-tight">{sec ? f.time(now) : f.timeShort(now)}</span>}
      sub={
        <span>
          {dateLong(now)}
          <Sep />
          {tj('Uptime {d}', { d: <span className="num text-fg-2">{f.duration(sb?.uptime)}</span> })}
        </span>
      }
    />
  );
}

