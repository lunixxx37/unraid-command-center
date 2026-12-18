// Status widgets: RAM budget, CPU threads, iGPU, DNS, security status, upcoming tasks, external access.
import { useMemo, useState } from 'react';
import { CircleCheck, CircleSlash, OctagonAlert, TriangleAlert } from 'lucide-react';
import { Bar, ErrorState, NaValue, Panel, Pill, Skeleton, SourcePill, SourceState, Sparkline, Tip, Unavailable, Value } from '@/components/ui';
import { RamBudget, ThreadHeatmap } from '@/components/domain';
import { useApi } from '@/lib/hooks';
import { getLatest, useIsStale, useNowCoarse, useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import { intlLocale, t, useLocale } from '@/i18n';
import type { CpuData, GpuData, MemBudget, MemData, StorageData } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { Sep, settingValue, tj, useFit, useGo, type SettingDef, type WidgetProps } from '../kit';
import { cronNext, weeklyNext } from '../data';

// ---------- RAM budget ----------
export function RamBudgetWidget({ editing, rows }: WidgetProps) {
  const { data: b, ts } = useTopic<MemBudget>('membudget');
  const { data: mem } = useTopic<MemData>('mem');
  const stale = useIsStale(ts, 2000);
  if (!b) return <Panel title={t('RAM budget')} className="h-full"><Skeleton lines={6} /></Panel>;
  const usedPct = b.usedPct ?? ((b.total - b.available) / b.total) * 100;
  const reserve = b.total * (b.thresholds.warn / 100) - b.used;
  const compact = rows !== null && rows < 6;
  return (
    <Panel title={t('RAM budget')} live stale={stale} staleTs={ts} to={editing ? undefined : '/hardware?tab=ram'} className="h-full" bodyClassName="@container flex min-h-0 flex-col gap-3 overflow-hidden">
      <div className="flex flex-none items-end gap-5">
        <div>
          <Value size="2xl" parts={f.ramParts(b.used)} raw={b.used} fmt={(n) => f.ramParts(n)} flash minCh={5} />
          <div className="text-xs text-fg-3">{tj('used of {total} · {pct}', { total: <span className="num">{f.ram(b.total)}</span>, pct: <span className="num">{f.pct(usedPct)}</span> })}</div>
        </div>
        <div className="@max-[22rem]:hidden">
          <Value size="xl" parts={f.ramParts(b.available)} />
          <div className="text-xs text-fg-3">{t('available (incl. cache)')}</div>
        </div>
        <div className="ml-auto text-right @max-[34rem]:hidden">
          <div className="num text-lg text-fg-1">{reserve > 0 ? f.ram(reserve) : '–'}</div>
          <div className="text-xs text-fg-3">{t('Headroom to warning threshold {pct}', { pct: f.pct(b.thresholds.warn) })}</div>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <RamBudget budget={b} mem={mem} compact={compact} />
      </div>
    </Panel>
  );
}

// ---------- CPU threads ----------
export function CpuThreads({ editing }: WidgetProps) {
  const { data: cpu, ts } = useTopic<CpuData>('cpu');
  const stale = useIsStale(ts, 2000);
  const [hover, setHover] = useState<number | null>(null);
  const go = useGo(editing);
  return (
    <Panel title={t('CPU threads')} live stale={stale} staleTs={ts} meta={cpu ? t('{n} threads · by owner', { n: cpu.threads }) : undefined} to={editing ? undefined : '/hardware'} className="h-full" bodyClassName="flex min-h-0 flex-col justify-center overflow-hidden">
      {!cpu ? (
        <Skeleton className="h-24" />
      ) : (
        <div className={editing ? '' : 'cursor-pointer'} onClick={() => hover !== null && go(`/hardware?thread=${hover}`)}>
          <ThreadHeatmap cpu={cpu} hover={hover} onHover={setHover} />
        </div>
      )}
    </Panel>
  );
}

// ---------- iGPU ----------
export function GpuIgpu({ editing, rows }: WidgetProps) {
  const { data: g, ts } = useTopic<GpuData>('gpu');
  const stale = useIsStale(ts, 3000);
  if (!g) return <Panel title="iGPU" className="h-full"><Skeleton lines={4} /></Panel>;
  const i = g.igpu;
  const engines = Object.entries(i?.engines ?? {});
  const showDgpu = rows === null || rows >= 4;
  return (
    <Panel
      title={i?.name ? `iGPU · ${i.name}` : 'iGPU'}
      live
      stale={stale}
      staleTs={ts}
      to={editing ? undefined : '/hardware?tab=gpu'}
      actions={<SourcePill q={g.igpuQ} />}
      className="h-full"
      bodyClassName="@container flex min-h-0 flex-col gap-2.5 overflow-hidden"
    >
      {g.igpuQ.state === 'unavailable' || g.igpuQ.state === 'error' || !i ? (
        <SourceState q={g.igpuQ} title={t('iGPU not measurable')} />
      ) : (
        <>
          <div className="flex flex-none items-end gap-5">
            <div>
              <Value size="2xl" parts={f.pctParts(i.busy)} raw={i.busy} fmt={(n) => f.pctParts(n)} flash minCh={4} />
              <div className="text-xs text-fg-3">{t('busy')}</div>
            </div>
            <div>
              <Value size="lg" parts={f.ghzParts(i.freq.act)} />
              <div className="text-xs text-fg-3">{tj('Clock (max. {max})', { max: <span className="num">{f.ghz(i.freq.max)}</span> })}</div>
            </div>
            <div className="ml-auto text-right @max-[20rem]:hidden">
              <div className="num text-sm text-fg-1">{f.temp(g.igpuTemp.value)} <Pill tone="off" icon={false} tip={t('No dedicated sensor. Shows the CPU package temperature.')}>{t('= CPU package')}</Pill></div>
              <div className="mt-1"><NaValue size="sm" label={t('Power not measurable')} reason={g.igpuPower.reason} /></div>
            </div>
          </div>
          {engines.length > 0 && (
            <div className="grid flex-none grid-cols-[auto_minmax(2rem,1fr)_auto] items-center gap-x-2.5 gap-y-1 text-xs">
              {engines.map(([k, v]) => (
                <div key={k} className="contents">
                  <span className="truncate text-fg-2">{k}</span>
                  <Bar value={v} />
                  <span className="num w-10 text-right text-fg-1">{f.pct(v)}</span>
                </div>
              ))}
            </div>
          )}
          {i.enginesState.state !== 'ok' && <p className="text-xs text-fg-3">{t('Engines: {reason}', { reason: i.enginesState.reason ?? t('unavailable') })}</p>}
        </>
      )}
      {showDgpu && g.dgpu.state === 'unavailable' && (
        <Unavailable compact className="mt-auto flex-none" title={t('{gpu} · passed through to VM {vm}', { gpu: g.dgpu.name, vm: g.dgpu.vm })} reason={<span className="line-clamp-2">{g.dgpu.reason}</span>} />
      )}
    </Panel>
  );
}

// ---------- DNS ----------
interface DnsInst { id: string; label: string; q: SourceQ; total: number | null; blocked: number | null; blockedPct: number | null; avgMs: number | null; series: { bucket: number; rows: { b: number; total: number; blocked: number }[] }; topBlocked: { name: string; n: number }[]; since: number | null; logSince: number | null; note?: string }
export const DNS_INSTANCE: SettingDef = {
  key: 'instance',
  label: 'Instance',
  kind: 'select',
  def: '',
  options: () => [{ value: '', label: t('First instance') }, ...(getLatest<{ instances: DnsInst[] }>('dns')?.instances ?? []).map((x) => ({ value: x.id, label: x.label }))],
};

export function DnsAdguard({ s, editing, rows }: WidgetProps) {
  const { data, ts } = useTopic<{ instances: DnsInst[] }>('dns');
  const stale = useIsStale(ts, 5000);
  const want = settingValue<string>(s, DNS_INSTANCE);
  const [ref, fit] = useFit(1.5, rows !== null);
  const inst = data ? data.instances.find((x) => x.id === want) ?? data.instances[0] : undefined;
  const spark = useMemo(() => (inst?.series.rows ?? []).slice(-60).map((r) => r.total), [inst?.series.rows]);
  if (!data) return <Panel title={t('DNS')} className="h-full"><Skeleton lines={4} /></Panel>;
  if (!inst) return <Panel title={t('DNS')} className="h-full"><Unavailable title={t('No DNS instance')} reason={t('No AdGuard instance is configured in the settings.')} /></Panel>;
  const bad = inst.q.state === 'unavailable' || inst.q.state === 'error';
  return (
    <Panel
      title={`DNS · ${inst.label}`}
      live
      stale={stale}
      staleTs={ts}
      meta="24 h"
      actions={<SourcePill q={inst.q} />}
      to={editing ? undefined : '/services'}
      className="h-full"
      bodyClassName="@container flex min-h-0 flex-col gap-2.5 overflow-hidden"
      footer={inst.logSince ? <span className="truncate">{tj('Statistics since {time} (start of analysis)', { time: <span className="num">{f.dateTime(inst.logSince)}</span> })}</span> : undefined}
    >
      {bad ? (
        <SourceState q={inst.q} title={t('AdGuard query log not readable')} />
      ) : (
        <>
          <div className="grid flex-none grid-cols-[auto_auto_minmax(0,1fr)] items-end gap-x-5">
            <div>
              <Value size="xl" parts={{ value: f.count(inst.total), unit: '' }} />
              <div className="text-xs text-fg-3">{t('Queries')}</div>
            </div>
            <div>
              <Value size="xl" parts={f.pctParts(inst.blockedPct)} />
              <div className="text-xs text-fg-3">{tj('blocked · {n}', { n: <span className="num">{f.count(inst.blocked)}</span> })}</div>
            </div>
            <div className="min-w-0 @max-[18rem]:hidden">
              <Sparkline data={spark} color={1} live={false} height={2.25} ariaLabel={t('Queries per 15 min, recent hours')} />
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="label-micro mb-1 flex-none">{t('Top blocked')}</div>
            <div ref={ref} className="min-h-0 flex-1 overflow-hidden">
              {inst.topBlocked.slice(0, Math.min(3, rows === null ? 3 : fit)).map((d) => (
                <div key={d.name} className="flex h-6 items-center gap-2 text-sm">
                  <span className="num min-w-0 flex-1 truncate text-xs text-fg-2">{d.name}</span>
                  <span className="num text-xs text-fg-1">{f.count(d.n)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="num flex-none text-2xs text-fg-3">{t('Avg. response time {ms}', { ms: f.ms(inst.avgMs) })}</div>
        </>
      )}
    </Panel>
  );
}

// ---------- Security status ----------
interface SecCheck { id: string; label: string; value: number | null; level: 'ok' | 'watch' | 'act' | 'unavailable'; hint: string }
/** Words are English source strings; translate with t() when rendering. */
const SEC_STATE = { calm: { tone: 'ok', word: 'All clear' }, watch: { tone: 'warn', word: 'Watch' }, act: { tone: 'crit', word: 'Act' } } as const;
const CHECK_RANK = { act: 0, watch: 1, ok: 2, unavailable: 3 } as const;

export function SecurityState({ editing }: WidgetProps) {
  const r = useApi<{ state: keyof typeof SEC_STATE; checks: SecCheck[]; note: string }>('/security', { refreshMs: 60000 });
  const go = useGo(editing);
  if (!r.data) return <Panel title={t('Security status')} className="h-full">{r.error ? <ErrorState reason={r.error.message} onRetry={r.reload} /> : <Skeleton lines={4} />}</Panel>;
  const st = SEC_STATE[r.data.state] ?? SEC_STATE.watch;
  const checks = [...r.data.checks].sort((a, b) => CHECK_RANK[a.level] - CHECK_RANK[b.level]).filter((c) => c.level !== 'unavailable').slice(0, 3);
  const na = r.data.checks.filter((c) => c.level === 'unavailable');
  return (
    <Panel title={t('Security status')} meta={t('As of {time}', { time: f.time(r.ts) })} to={editing ? undefined : '/security'} className="h-full" bodyClassName="flex min-h-0 flex-col gap-2 overflow-hidden" footer={<span className="truncate">{r.data.note}</span>}>
      <div className="flex flex-none items-center gap-3">
        <Pill tone={st.tone}>{t(st.word)}</Pill>
      </div>
      <ul className="flex min-h-0 flex-col">
        {checks.map((c) => {
          const I = c.level === 'act' ? OctagonAlert : c.level === 'watch' ? TriangleAlert : CircleCheck;
          const col = c.level === 'act' ? 'var(--cc-crit-text)' : c.level === 'watch' ? 'var(--cc-warn-text)' : 'var(--cc-ok-text)';
          return (
            <Tip key={c.id} content={c.hint}>
              <li className={`flex h-7 items-center gap-2 border-b border-line-1 text-sm last:border-0 ${editing ? '' : 'cursor-pointer hover:bg-surface-2'}`} onClick={() => go('/security')}>
                <I className="size-3.5 flex-none" style={{ color: col }} />
                <span className="min-w-0 flex-1 truncate text-fg-2">{c.label}</span>
                <span className="num text-fg-1">{f.count(c.value)}</span>
              </li>
            </Tip>
          );
        })}
        {na.slice(0, 1).map((c) => (
          <Tip key={c.id} content={c.hint}>
            <li className="hatch mt-1 flex h-7 items-center gap-2 rounded-[var(--cc-radius-sm)] px-1.5 text-sm">
              <CircleSlash className="size-3.5 flex-none text-fg-3" />
              <span className="min-w-0 flex-1 truncate text-fg-3">{t('{label}: not monitored', { label: c.label })}</span>
            </li>
          </Tip>
        ))}
      </ul>
    </Panel>
  );
}

// ---------- Upcoming tasks ----------
interface Cron { file: string; schedule: string; command: string }

/** Short weekday name (0 = Sunday) in the active UI locale. */
function weekdayName(dow: number): string {
  // 2024-01-07 was a Sunday
  return new Intl.DateTimeFormat(intlLocale(), { weekday: 'short' }).format(new Date(2024, 0, 7 + (dow % 7)));
}

/** Readable description of simple cron expressions; anything else is shown as-is. */
function cronText(expr: string): string {
  const p = expr.trim().split(/\s+/);
  if (p.length < 5) return expr;
  const [mi, ho, dom, mon, dow] = p;
  const time = /^\d+$/.test(mi) && /^\d+$/.test(ho) ? `${ho.padStart(2, '0')}:${mi.padStart(2, '0')}` : null;
  if (!time) return expr;
  if (dom === '*' && mon === '*' && dow === '*') return t('daily {time}', { time });
  if (dom === '*' && mon === '*' && /^\d$/.test(dow)) return t('{weekday} {time}', { weekday: weekdayName(Number(dow)), time });
  if (/^\d+$/.test(dom) && mon === '*' && dow === '*') return t('monthly on day {day} · {time}', { day: dom, time });
  return expr;
}

/** Description of a "first <weekday> of the period" schedule (cron day-of-week plus a day-of-month limit in the command). */
function firstWeekdayText(expr: string): string {
  const p = expr.trim().split(/\s+/);
  if (p.length < 5 || !/^\d$/.test(p[4])) return cronText(expr);
  const weekday = weekdayName(Number(p[4]));
  const mon = p[3];
  const months = mon.split(',').map(Number);
  const quarterly = mon === '*/3' || (months.length === 4 && months.every((m, i) => Number.isInteger(m) && (i === 0 || m - months[i - 1] === 3)));
  if (mon === '*') return t('first {weekday} of the month', { weekday });
  if (quarterly) return t('first {weekday} of the quarter', { weekday });
  return t('first {weekday} in months {months}', { weekday, months: mon });
}

export function TasksNext({ editing, rows }: WidgetProps) {
  const sched = useApi<{ ok: boolean; entries: Cron[]; error?: string }>('/schedules', { refreshMs: 600000 });
  const backup = useApi<{ schedule: string | null }>('/backup', { refreshMs: 600000 });
  const { data: st } = useTopic<StorageData>('storage');
  const now = useNowCoarse();
  const go = useGo(editing);
  const [ref, fit] = useFit(2.25, rows !== null);
  const locale = useLocale();
  const tasks = useMemo(() => {
    const out: { id: string; name: string; when: string; next: number | null; running?: string }[] = [];
    for (const e of sched.data?.entries ?? []) {
      const domMax = /date \+%e\)?\s*-le\s*(\d+)/.exec(e.command)?.[1];
      if (/^mover\.cron$/.test(e.file)) out.push({ id: 'mover', name: 'Mover', when: cronText(e.schedule), next: cronNext(e.schedule, now), running: st?.array.moverActive ? t('running') : undefined });
      else if (/^parity-check\.cron$/.test(e.file))
        out.push({ id: 'parity', name: t('Parity check'), when: domMax ? firstWeekdayText(e.schedule) : cronText(e.schedule), next: cronNext(e.schedule, now, domMax ? Number(domMax) : undefined), running: st?.parity.running ? t('running · {pct}', { pct: f.pct(st.parity.progressPct) }) : undefined });
      else {
        const m = /^scrub_(.+)\.cron$/.exec(e.file);
        if (m) out.push({ id: `scrub:${m[1]}`, name: t('ZFS scrub {pool}', { pool: m[1] }), when: cronText(e.schedule), next: cronNext(e.schedule, now) });
      }
    }
    if (backup.data?.schedule) out.push({ id: 'backup', name: t('Backup'), when: backup.data.schedule.replace(/\s*\(.*\)\s*$/, ''), next: weeklyNext(backup.data.schedule, now) });
    return out.sort((a, b) => (a.running ? -1 : 0) - (b.running ? -1 : 0) || (a.next ?? Infinity) - (b.next ?? Infinity));
    // Minute precision is enough
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sched.data, backup.data, st?.array.moverActive, st?.parity.running, st?.parity.progressPct, Math.floor(now / 60000), locale]);
  if (!sched.data) return <Panel title={t('Upcoming tasks')} className="h-full">{sched.error ? <ErrorState reason={sched.error.message} onRetry={sched.reload} /> : <Skeleton lines={3} />}</Panel>;
  const shown = rows === null ? tasks : tasks.slice(0, fit);
  return (
    <Panel title={t('Upcoming tasks')} to={editing ? undefined : '/services'} className="h-full" bodyClassName="flex min-h-0 flex-col !py-1">
      {!sched.data.ok && <ErrorState title={t('Schedules not readable')} reason={sched.data.error} onRetry={sched.reload} />}
      <div ref={ref} className="min-h-0 flex-1 overflow-hidden" onClick={() => go('/services')}>
        {shown.map((task) => (
          <div key={task.id} className="grid h-9 grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 border-b border-line-1 last:border-0">
            <span className="truncate text-sm text-fg-1">{task.name}</span>
            <span className="num text-right text-sm text-fg-1">{task.running ? <Pill tone="info">{task.running}</Pill> : task.next ? t('in {d}', { d: f.duration((task.next - now) / 1000) }) : '–'}</span>
            <span className="truncate text-2xs text-fg-3">{task.when}</span>
            <span className="num text-right text-2xs text-fg-3">{task.next ? f.dateTime(task.next) : ''}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ---------- External access ----------
interface GeoPt { cc: string | null; acc: number | null; n: number }
interface GeoResp {
  range: string;
  geo: { loaded: boolean; error: string | null; attribution: { text: string; url: string } };
  http?: GeoPt[]; direct?: GeoPt[]; tunnel?: number; httpTotal?: number; unlocated?: number; lan?: number;
  topCountries?: { cc: string; country: string; http: number; direct: number }[];
  topIps?: { ip: string; kind: string }[];
  outbound?: GeoPt[];
}
export const GEO_RANGE: SettingDef = { key: 'range', label: 'Time range', kind: 'select', def: '24h', options: [{ value: '24h', label: '24 h' }, { value: '7d', label: '7 d' }, { value: '30d', label: '30 d' }] };

function Marker({ kind }: { kind: 'tunnel' | 'http' | 'direct' | 'approx' | 'none' }) {
  const base = 'inline-block size-2.5 flex-none';
  if (kind === 'tunnel') return <span className={`${base} hatch-strong rounded-[2px]`} style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-3)' }} />;
  if (kind === 'http') return <span className={`${base} rounded-full`} style={{ background: 'var(--cc-series-1)' }} />;
  if (kind === 'direct') return <span className={`${base} rotate-45 scale-[.8]`} style={{ background: 'var(--cc-series-2)' }} />;
  if (kind === 'approx') return <span className={`${base} rounded-full`} style={{ boxShadow: 'inset 0 0 0 1.5px var(--cc-map-approx)' }} />;
  return <span className={`${base} rounded-full`} style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-3)' }} />;
}

export function GeoSummary({ s, editing, rows }: WidgetProps) {
  const range = settingValue<string>(s, GEO_RANGE);
  const r = useApi<GeoResp>(`/geo?range=${range}&dir=both`, { refreshMs: 60000 });
  const go = useGo(editing);
  if (!r.data) return <Panel title={t('External access')} className="h-full">{r.error ? <ErrorState reason={r.error.message} onRetry={r.reload} /> : <Skeleton lines={5} />}</Panel>;
  const d = r.data;
  const sum = (a: GeoPt[] | undefined, acc: number) => (a ?? []).filter((x) => x.acc === acc).reduce((t, x) => t + x.n, 0);
  const httpCity = sum(d.http, 1), directCity = sum(d.direct, 1);
  const approx = sum(d.http, 2) + sum(d.direct, 2);
  const unloc = d.unlocated ?? 0;
  const tunnel = d.tunnel ?? 0;
  const total = tunnel + httpCity + directCity + approx + unloc;
  const tunnelIp = d.topIps?.find((x) => x.kind === 'tunnel')?.ip;
  const outTargets = (d.outbound ?? []).reduce((t, x) => t + x.n, 0);
  const outCountries = new Set((d.outbound ?? []).map((x) => x.cc).filter(Boolean)).size;
  const label = t(range === '24h' ? '24 h' : range === '7d' ? '7 d' : '30 d');
  const rowsDef = [
    { k: 'tunnel' as const, label: t('Origin hidden (tunnel)'), n: tunnel, hatch: true, color: '' },
    { k: 'http' as const, label: t('HTTP via proxy, located'), n: httpCity, color: 'var(--cc-series-1)' },
    { k: 'direct' as const, label: t('Direct connection, located'), n: directCity, color: 'var(--cc-series-2)' },
    { k: 'approx' as const, label: t('Approximate location (country only)'), n: approx, color: 'var(--cc-map-approx)' },
    ...(unloc ? [{ k: 'none' as const, label: t('not located'), n: unloc, color: 'var(--cc-line-3)' }] : []),
  ];
  const tall = rows === null || rows >= 5;
  const tunnelPct = total ? (tunnel / total) * 100 : null;
  const tunnelText = tunnelIp
    ? t('These requests arrive through the tunnel {ip}. The real source is not in the proxy logs and is not estimated.', { ip: tunnelIp })
    : t('These requests arrive through the tunnel. The real source is not in the proxy logs and is not estimated.');
  return (
    <Panel
      title={t('External access')}
      meta={<>{label} · <span className="num">{f.count(total)}</span></>}
      to={editing ? undefined : `/geo?range=${range}`}
      className="h-full"
      bodyClassName="@container flex min-h-0 flex-col gap-2 overflow-hidden"
      footer={
        <>
          <a href={d.geo.attribution.url} target="_blank" rel="noreferrer noopener" className="!text-fg-3 hover:!text-fg-2" onClick={(e) => e.stopPropagation()}>{d.geo.attribution.text}</a>
          <a href={`/geo?range=${range}`} className="ml-auto" onClick={(e) => { e.preventDefault(); go(`/geo?range=${range}`); }}>{t('Geo Map')} ›</a>
        </>
      }
    >
      {!d.geo.loaded && <Unavailable compact className="flex-none" title={t('No GeoIP database loaded')} reason={t('Without a database, addresses cannot be mapped to a location. Counters keep working.')} />}
      <div className="grid flex-none grid-cols-[auto_minmax(2rem,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm">
        {rowsDef.map((x) => (
          <div key={x.k} className={`contents ${editing ? '' : 'cursor-pointer'}`} onClick={() => go(`/geo?range=${range}`)}>
            <Tip content={x.k === 'tunnel' ? tunnelText : undefined}>
              <span className="flex min-w-0 items-center gap-2 text-fg-2">
                <Marker kind={x.k} />
                <span className="truncate">{x.label}</span>
                {x.k === 'tunnel' && !tall && tunnelPct !== null && <span className="num flex-none text-xs text-fg-3">{f.pct(tunnelPct)}</span>}
              </span>
            </Tip>
            <span className="cc-bar !h-2 !rounded-[2px]">
              <i className={x.hatch ? 'hatch-strong' : ''} style={{ transform: `scaleX(${total ? x.n / total : 0})`, background: x.hatch ? undefined : x.color, borderRadius: 2, boxShadow: x.hatch ? 'inset 0 0 0 1px var(--cc-line-3)' : undefined }} />
            </span>
            <span className="num text-right text-fg-1">{f.count(x.n)}</span>
          </div>
        ))}
      </div>
      {tall && total > 0 && tunnel > 0 && (
        <p className="flex-none text-xs text-fg-3 @max-[20rem]:hidden">
          {tunnelIp
            ? tj('{pct} arrive through the tunnel {ip}. Their origin is not in the logs and is not estimated.', { pct: <span className="num text-fg-2">{f.pct(tunnelPct)}</span>, ip: <span className="num">{tunnelIp}</span> })
            : tj('{pct} arrive through the tunnel. Their origin is not in the logs and is not estimated.', { pct: <span className="num text-fg-2">{f.pct(tunnelPct)}</span> })}
        </p>
      )}
      <div className="mt-auto flex flex-none flex-wrap gap-1.5 overflow-hidden" style={{ maxHeight: '3.5rem' }}>
        {(d.topCountries ?? []).slice(0, 4).map((c) => (
          <Tip key={c.cc} content={c.country}>
            <span className="cc-chip !h-6"><b className="font-medium text-fg-1">{c.cc}</b><span className="num cc-chip-n">{f.count(c.http + c.direct)}</span></span>
          </Tip>
        ))}
        {(d.lan ?? 0) > 0 && <span className="cc-chip !h-6">{t('LAN, not mapped')}<span className="num cc-chip-n">{f.count(d.lan)}</span></span>}
      </div>
      {d.outbound && (
        <div className={`flex flex-none items-center gap-2 border-t border-line-1 pt-1.5 text-xs text-fg-3 ${editing ? '' : 'cursor-pointer'}`} onClick={() => go(`/geo?range=${range}&dir=out`)}>
          <svg viewBox="0 0 10 10" className="size-2.5 flex-none" aria-hidden><path d="M5 1 L9 9 L1 9 Z" fill="var(--cc-series-5)" /></svg>
          {t('Outbound')}
          <Sep />
          <span>{tj(outTargets === 1 ? '{n} destination' : '{n} destinations', { n: <span className="num text-fg-2">{f.count(outTargets)}</span> })}</span>
          <Sep />
          <span>{tj(outCountries === 1 ? '{n} country' : '{n} countries', { n: <span className="num text-fg-2">{f.count(outCountries)}</span> })}</span>
        </div>
      )}
    </Panel>
  );
}
