// Services (DESIGN §7.12): availability, reverse proxy hosts, DNS, backup, scheduled tasks, Unraid notifications.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { Panel, PageGrid, PageHeader, Segmented, Pill, Dot, Skeleton, ErrorState, EmptyState, Unavailable, SourcePill, DataTable, Tip, Copyable, type Column } from '@/components/ui';
import { UptimeBar } from '@/components/domain';
import { useApi, useMedia } from '@/lib/hooks';
import { useTopic, useIsStale, useNowCoarse } from '@/lib/live';
import * as f from '@/lib/format';
import type { ServiceState, Container, StatusBar } from '@/shell/types';
import type { SourceQ } from '@/components/ui';
import { DnsPanel } from './services/DnsPanel';
import { RespPanel } from './services/RespPanel';
import { parseCron, describeCron, cronName, nextRuns, runsBetween, isFrequent } from './services/cron';
import { t, tn, useLocale, intlLocale } from '@/i18n';

type Range = '24h' | '7d' | '30d';
interface ProxyHost { file: string; domains: string[]; scheme: string; host: string; port: number; container: string | null; ok: boolean | null; error: string | null }
interface UBar { s: number; n: number; ok: number; ms: number | null }
interface ServicesResp {
  services: ServiceState[];
  proxyHosts: ProxyHost[];
  uptime: { from: number; segMs: number; segments: number; bars: Record<string, UBar[]>; availability: Record<string, number | null> };
  q: { checks: SourceQ; proxy: SourceQ };
}
interface Notif { file: string; ts: number; event: string; subject: string; description: string; importance: string; unread: boolean }
interface BackupResp { lastNotification: Notif | null; notifications: Notif[]; logs: { ts: number; severity: number; message: string; app: string | null }[]; target: SourceQ; schedule: string | null }
interface CronResp { ok: boolean; entries: { file: string; schedule: string; command: string }[]; error?: string }

// Group names come from the server (localised there); both languages are listed so the order stays stable.
const GROUP_ORDER = ['Container', 'Containers', 'Unraid', 'Proxy targets', 'Proxy-Ziele', 'Custom', 'Eigene'];
const RANGE_VALUES: Range[] = ['24h', '7d', '30d'];
const ranges = (): { value: Range; label: string }[] => [
  { value: '24h', label: t('24 h') },
  { value: '7d', label: t('7 d') },
  { value: '30d', label: t('30 d') },
];

export default function Services() {
  const [sp, setSp] = useSearchParams();
  useLocale();
  const range = (RANGE_VALUES.includes(sp.get('range') as Range) ? sp.get('range') : '24h') as Range;
  const highlight = sp.get('s');
  const rest = useApi<ServicesResp>(`/services?range=${range}`, { refreshMs: 60000 });
  const live = useTopic<{ services: ServiceState[]; proxyHosts: ProxyHost[] }>('services');
  const docker = useTopic<{ containers: Container[] }>('docker');
  const status = useTopic<StatusBar>('status');
  const services = live.data?.services ?? rest.data?.services;
  const proxyHosts = live.data?.proxyHosts ?? rest.data?.proxyHosts;
  const stale = useIsStale(live.ts, 30000);

  return (
    <>
      <PageHeader title="Services" sub={t('Availability, reverse proxy, DNS, backup and schedules')}>
        <Segmented
          label={t('Time range')}
          value={range}
          options={ranges()}
          onChange={(v) =>
            setSp((p) => {
              const n = new URLSearchParams(p);
              v === '24h' ? n.delete('range') : n.set('range', v);
              return n;
            }, { replace: true })
          }
        />
      </PageHeader>
      <PageGrid>
        <Availability
          className="col-span-4 sm:col-span-8 md:col-span-12 lg:col-span-7 xl:col-span-10 2xl:col-span-15"
          services={services}
          uptime={rest.data?.uptime}
          q={rest.data?.q.checks}
          error={rest.error && !rest.data ? rest.error.message : null}
          reload={rest.reload}
          highlight={highlight}
          liveTs={live.ts}
          stale={stale}
          range={range}
        />
        <ProxyPanel
          className="col-span-4 sm:col-span-8 md:col-span-12 lg:col-span-5 xl:col-span-6 2xl:col-span-9"
          hosts={proxyHosts}
          services={services}
          containers={docker.data?.containers}
          serverIp={status.data?.ip ?? null}
          q={rest.data?.q.proxy}
          liveTs={live.ts}
          stale={stale}
        />
        <DnsPanel range={range} className="col-span-4 sm:col-span-8 md:col-span-12 lg:col-span-12 xl:col-span-8 2xl:col-span-12" />
        <BackupPanel className="col-span-4 sm:col-span-4 md:col-span-6 lg:col-span-6 xl:col-span-4 2xl:col-span-6" />
        <SchedulePanel className="col-span-4 sm:col-span-4 md:col-span-6 lg:col-span-6 xl:col-span-4 2xl:col-span-6" />
        <NotificationsPanel className="col-span-4 sm:col-span-8 md:col-span-12 xl:col-span-16 2xl:col-span-24" />
      </PageGrid>
    </>
  );
}

/** Merge 90 segments by a factor (smartphone: 30). */
function regroup(bars: UBar[], factor: number): UBar[] {
  if (factor === 1) return bars;
  const m = new Map<number, { n: number; ok: number; msSum: number; msN: number }>();
  for (const b of bars) {
    const s = Math.floor(b.s / factor);
    const x = m.get(s) ?? { n: 0, ok: 0, msSum: 0, msN: 0 };
    x.n += b.n;
    x.ok += b.ok;
    if (b.ms !== null) {
      x.msSum += b.ms * b.ok;
      x.msN += b.ok;
    }
    m.set(s, x);
  }
  return [...m.entries()].map(([s, x]) => ({ s, n: x.n, ok: x.ok, ms: x.msN ? x.msSum / x.msN : null }));
}

function Availability({ className, services, uptime, q, error, reload, highlight, liveTs, stale, range }: { className: string; services: ServiceState[] | undefined; uptime: ServicesResp['uptime'] | undefined; q: SourceQ | undefined; error: string | null; reload: () => void; highlight: string | null; liveTs: number | null; stale: boolean; range: Range }) {
  const mobile = useMedia('(max-width: 639px)');
  const factor = mobile ? 3 : 1;
  const locale = useLocale();
  const groups = useMemo(() => {
    const m = new Map<string, ServiceState[]>();
    for (const s of services ?? []) m.set(s.group, [...(m.get(s.group) ?? []), s]);
    const names = [...m.keys()].sort((a, b) => (GROUP_ORDER.indexOf(a) + 99) % 99 - (GROUP_ORDER.indexOf(b) + 99) % 99 || a.localeCompare(b));
    return names.map((g) => ({ g, list: m.get(g)!.sort((a, b) => Number(a.ok !== false) - Number(b.ok !== false) || a.name.localeCompare(b.name, intlLocale())) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, locale]);
  useEffect(() => {
    if (!highlight || !services || !uptime) return;
    const timer = setTimeout(() => document.getElementById(`svc-${highlight}`)?.scrollIntoView({ block: 'center' }), 400);
    return () => clearTimeout(timer);
  }, [highlight, !!services, !!uptime]);
  const down = services?.filter((s) => s.ok === false).length ?? 0;
  return (
    <Panel
      live
      stale={stale}
      staleTs={liveTs}
      title={t('Availability')}
      meta={services ? t('{n} of {total} reachable', { n: services.length - down, total: services.length }) : undefined}
      className={className}
      actions={<SourcePill q={q} />}
      footer={<span>{t('{duration} per segment · green all checks ok, yellow partial, red down, hollow no check', { duration: uptime ? f.duration((uptime.segMs * factor) / 1000) : '–' })}</span>}
    >
      {error && !services ? (
        <ErrorState reason={t('The service checks could not be loaded.')} detail={error} onRetry={reload} />
      ) : !services || !uptime ? (
        <Skeleton lines={10} />
      ) : services.length === 0 ? (
        <EmptyState title={t('No services checked')} condition={t('Services are built from containers, proxy hosts and custom checks')} />
      ) : (
        <div className="flex flex-col gap-3" key={range}>
          {groups.map(({ g, list }) => (
            <section key={g} aria-label={g}>
              <div className="mb-0.5 flex items-center gap-2">
                <span className="label-micro">{g}</span>
                <span className="num text-2xs text-fg-3">
                  {list.filter((s) => s.ok).length}/{list.length}
                </span>
              </div>
              {list.map((s) => {
                const tone = s.ok === null ? 'off' : s.ok ? 'ok' : 'crit';
                const hl = highlight === s.id;
                return (
                  <div
                    key={s.id}
                    id={`svc-${s.id}`}
                    className="rounded-[var(--cc-radius-sm)] px-1"
                    style={{ background: hl ? 'var(--cc-accent-bg)' : undefined, boxShadow: hl ? 'inset 2px 0 0 var(--cc-accent)' : undefined, scrollMarginTop: '5rem' }}
                  >
                    {mobile ? (
                      <UptimeRowNarrow
                        segments={uptime.segments / factor}
                        segMs={uptime.segMs * factor}
                        from={uptime.from}
                        bars={regroup(uptime.bars[s.id] ?? [], factor)}
                        availability={uptime.availability[s.id] ?? null}
                        s={s}
                        tone={tone}
                      />
                    ) : (
                    <UptimeBar
                      segments={uptime.segments / factor}
                      segMs={uptime.segMs * factor}
                      from={uptime.from}
                      bars={regroup(uptime.bars[s.id] ?? [], factor)}
                      availability={uptime.availability[s.id] ?? null}
                      ms={s.ms}
                      lead={<Dot tone={tone} label={dotLabel(s)} />}
                      name={
                        <Tip content={`${s.target}${s.error ? ` · ${s.error}` : ''}${s.lastOk ? ` · ${t('last ok {time}', { time: f.dateTime(s.lastOk) })}` : s.ok === false ? ` · ${t('not reachable for 7 d')}` : ''}`}>
                          <span className={s.ok === false ? 'text-crit-fg' : undefined}>{s.name}</span>
                        </Tip>
                      }
                    />
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </Panel>
  );
}

const dotLabel = (s: ServiceState) => (s.ok === null ? t('not checked yet') : s.ok ? t('reachable') : t('not reachable · {error}', { error: s.error ?? '' }));

/** Smartphone: name, availability and response time on top, full-width segments below (§6.19, 30 segments). */
function UptimeRowNarrow({ segments, segMs, from, bars, availability, s, tone }: { segments: number; segMs: number; from: number; bars: UBar[]; availability: number | null; s: ServiceState; tone: 'ok' | 'crit' | 'off' }) {
  const map = new Map(bars.map((b) => [b.s, b]));
  return (
    <div className="flex flex-col gap-1 py-1.5">
      <div className="flex items-center gap-2 text-sm">
        <Dot tone={tone} label={dotLabel(s)} />
        <span className={`min-w-0 flex-1 truncate ${s.ok === false ? 'text-crit-fg' : 'text-fg-1'}`}>{s.name}</span>
        <span className="num text-fg-1">{availability === null ? '–' : `${f.dec(availability, availability >= 99.95 ? 0 : 1)} %`}</span>
        <span className="num w-14 text-right text-xs text-fg-3">{f.ms(s.ms)}</span>
      </div>
      <div className="flex h-5 gap-px" role="img" aria-label={t('Availability {name}: {value}', { name: s.name, value: availability === null ? t('no check') : `${f.dec(availability, 1)} %` })}>
        {Array.from({ length: segments }, (_, i) => {
          const b = map.get(i);
          const tone = !b ? null : b.ok === b.n ? 'ok' : b.ok === 0 ? 'crit' : 'warn';
          return (
            <Tip key={i} content={`${f.dateTime(from + i * segMs)}–${f.timeShort(from + (i + 1) * segMs)} · ${b ? `${b.ok}/${b.n} ok` : t('no check')}`}>
              <span className="flex-1 rounded-[1.5px]" style={{ background: tone ? `var(--cc-${tone})` : 'transparent', boxShadow: tone ? undefined : 'inset 0 0 0 1px var(--cc-line-2)', opacity: tone === 'ok' ? 0.75 : 1 }} />
            </Tip>
          );
        })}
      </div>
    </div>
  );
}

type Reason = { text: string; tip: string };
function deadReason(p: ProxyHost, containers: Container[] | undefined, serverIp: string | null): Reason {
  if (serverIp && p.host !== serverIp) return { text: t('Other device not reachable'), tip: `${t('The target {host} is not this server.', { host: p.host })} ${p.error ?? ''}` };
  const c = p.container ? containers?.find((x) => x.name === p.container) : undefined;
  if (c && c.state !== 'running') return { text: t('Container stopped'), tip: t('Port {port} belongs to {name} ({state}).', { port: p.port, name: c.name, state: c.state }) };
  // The server reports a refused connection as a localised text.
  if (p.error === 'Verbindung abgelehnt' || p.error === 'Connection refused') return { text: t('Target does not exist'), tip: t('Nothing listens on port {port} and no running container publishes it.', { port: p.port }) };
  return { text: p.error ?? t('not reachable'), tip: t('{target} does not respond.', { target: `${p.host}:${p.port}` }) };
}

function ProxyPanel({ className, hosts, services, containers, serverIp, q, liveTs, stale }: { className: string; hosts: ProxyHost[] | undefined; services: ServiceState[] | undefined; containers: Container[] | undefined; serverIp: string | null; q: SourceQ | undefined; liveTs: number | null; stale: boolean }) {
  const ms = useMemo(() => new Map((services ?? []).map((s) => [s.id, s])), [services]);
  const sorted = useMemo(() => [...(hosts ?? [])].sort((a, b) => Number(a.ok !== false) - Number(b.ok !== false) || a.domains[0].localeCompare(b.domains[0])), [hosts]);
  const dead = sorted.filter((h) => h.ok === false).length;
  return (
    <RespPanel
      live
      stale={stale}
      staleTs={liveTs}
      title={t('Reverse proxy hosts')}
      meta={hosts ? tn(hosts.length, '{n} host', '{n} hosts') : undefined}
      className={className}
      flush
      actions={
        <>
          <SourcePill q={q} />
          {dead > 0 && <Pill tone="crit">{tn(dead, '{n} target not reachable', '{n} targets not reachable')}</Pill>}
        </>
      }
      footer={<span>{t('From the Nginx Proxy Manager configuration. Checked via TCP to the target.')}</span>}
    >
      {!hosts ? (
        <div className="p-4"><Skeleton lines={8} /></div>
      ) : q?.state === 'unavailable' ? (
        <div className="p-4"><Unavailable title={t('Proxy configuration not mounted')} reason={q.reason} detail={q.detail} /></div>
      ) : hosts.length === 0 ? (
        <EmptyState title={t('No proxy hosts found')} />
      ) : (
        <ul className="flex max-h-[40rem] flex-col overflow-y-auto">
          {sorted.map((p) => {
            const st = ms.get(`proxy:${p.file}`);
            const r = p.ok === false ? deadReason(p, containers, serverIp) : null;
            return (
              <li key={p.file} className="flex flex-col gap-1 border-b border-line-1 px-4 py-2 last:border-0" style={r ? { boxShadow: 'inset 2px 0 0 var(--cc-crit)' } : undefined}>
                <div className="flex items-center gap-2 text-sm">
                  <Dot tone={p.ok === null ? 'off' : p.ok ? 'ok' : 'crit'} label={p.ok === null ? t('not checked yet') : p.ok ? t('reachable') : t('not reachable')} />
                  <span className="min-w-0 truncate text-fg-1" title={p.domains.join(', ')}>{p.domains[0]}</span>
                  {p.domains.length > 1 && <span className="num text-xs text-fg-3">+{p.domains.length - 1}</span>}
                  <span className="num ml-auto text-xs text-fg-3">{p.ok ? f.ms(st?.ms) : ''}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-4 text-xs text-fg-3">
                  <ArrowRight className="size-3" aria-hidden />
                  <Copyable value={`${p.host}:${p.port}`} />
                  {p.container && <span>· {p.container}</span>}
                  {r && (
                    <Pill tone="crit" className="ml-auto" tip={r.tip}>
                      {r.text}
                    </Pill>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </RespPanel>
  );
}

function BackupPanel({ className }: { className: string }) {
  const { data, error, reload } = useApi<BackupResp>('/backup', { refreshMs: 300000 });
  const now = useNowCoarse();
  const next = useMemo(() => {
    // The server describes the schedule as "<weekday> HH:MM …" (German or English weekday abbreviation).
    const m = /^(Mo|Di|Mi|Do|Fr|Sa|So|Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+(\d{1,2}):(\d{2})/.exec(data?.schedule ?? '');
    if (!m) return null;
    const de = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].indexOf(m[1]);
    const dow = de >= 0 ? de : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(m[1]);
    const p = parseCron(`${Number(m[3])} ${Number(m[2])} * * ${dow}`);
    return p ? nextRuns(p, now)[0] ?? null : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.schedule, Math.floor(now / 60000)]);
  const last = data?.lastNotification;
  const lastTone = last ? (last.importance === 'alert' ? 'crit' : last.importance === 'warning' ? 'warn' : 'ok') : null;
  return (
    <Panel title="Backup" meta="Appdata" className={className}>
      {error && !data ? (
        <ErrorState reason={t('The backup status could not be loaded.')} detail={error.message} onRetry={reload} />
      ) : !data ? (
        <Skeleton lines={6} />
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <div>
            <div className="label-micro">{t('Last run')}</div>
            {last ? (
              <div className="mt-0.5 flex flex-col gap-1">
                <span className="text-fg-1">{f.dateShort(last.ts)} · {f.timeShort(last.ts)}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Pill tone={lastTone!}>{lastTone === 'ok' ? t('successful') : lastTone === 'warn' ? t('with warning') : t('failed')}</Pill>
                  <span className="truncate text-xs text-fg-3" title={last.subject}>{last.subject}</span>
                </span>
              </div>
            ) : (
              <p className="mt-0.5 text-fg-3">{t('No backup run found in the Unraid notifications and logs.')}</p>
            )}
          </div>
          <div>
            <div className="label-micro">{t('Next run')}</div>
            <div className="mt-0.5 text-fg-1">{next ? `${f.dateShort(next)} · ${f.timeShort(next)}` : '–'}</div>
            <div className="text-xs text-fg-3">{data.schedule}</div>
          </div>
          <div>
            <div className="label-micro mb-1">{t('Target folder')}</div>
            {data.target.state === 'unavailable' ? (
              <Unavailable compact title={t('Target folder is not checked')} reason={data.target.reason ?? t('The backup target cannot be checked from the server.')} instead={t('Result of the last run from the log')} />
            ) : (
              <SourcePill q={data.target} />
            )}
          </div>
          {data.logs.length > 0 && (
            <div>
              <div className="label-micro mb-1">{t('Log')}</div>
              <ul className="flex flex-col gap-0.5">
                {data.logs.slice(0, 5).map((l, i) => (
                  <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 text-xs">
                    <span className="num text-fg-3">{f.dateTime(l.ts)}</span>
                    <span className="truncate text-fg-2" title={l.message}>{l.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

function SchedulePanel({ className }: { className: string }) {
  const { data, error, reload } = useApi<CronResp>('/schedules', { refreshMs: 600000 });
  const now = useNowCoarse();
  const minute = Math.floor(now / 60000);
  const locale = useLocale();
  const rows = useMemo(() => {
    return (data?.entries ?? [])
      .map((e, i) => {
        const p = parseCron(e.schedule, e.command);
        const next = p ? nextRuns(p, now)[0] ?? null : null;
        return { i, e, p, name: cronName(e.file, e.command), desc: p ? describeCron(p) : e.schedule, next, frequent: p ? isFrequent(p) : false, runs24: p && !isFrequent(p) ? runsBetween(p, now, now + 86400e3, 10) : [] };
      })
      .sort((a, b) => Number(a.frequent) - Number(b.frequent) || (a.next ?? Infinity) - (b.next ?? Infinity));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, minute, locale]);
  const marks = rows.flatMap((r) => r.runs24.map((t) => ({ t, name: r.name })));
  return (
    <Panel title={t('Scheduled tasks')} meta="Cron" className={className} footer={<span>{t('From the Unraid cron files. Times in server time.')}</span>}>
      {error && !data ? (
        <ErrorState reason={t('The schedules could not be loaded.')} detail={error.message} onRetry={reload} />
      ) : !data ? (
        <Skeleton lines={8} />
      ) : !data.ok ? (
        <ErrorState reason={t('The cron files could not be read.')} detail={data.error} onRetry={reload} />
      ) : (
        <div className="flex flex-col gap-3">
          <div>
            <div className="label-micro mb-1">{t('Next 24 h')}</div>
            <div className="relative h-7 rounded-[var(--cc-radius-sm)] bg-bg-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-1)' }} role="img" aria-label={tn(marks.length, '{n} scheduled run in the next 24 hours', '{n} scheduled runs in the next 24 hours')}>
              {[6, 12, 18].map((h) => (
                <span key={h} className="absolute bottom-0 top-0 w-px" style={{ left: `${(h / 24) * 100}%`, background: 'var(--cc-line-1)' }} />
              ))}
              {marks.map((m, i) => (
                <Tip key={i} content={`${f.timeShort(m.t)} · ${m.name}`}>
                  <span className="absolute top-1 bottom-1 w-[3px] -translate-x-1/2 rounded-[1px]" style={{ left: `${((m.t - now) / 86400e3) * 100}%`, background: 'var(--cc-accent)' }} />
                </Tip>
              ))}
            </div>
            <div className="num mt-0.5 flex justify-between text-2xs text-fg-3">
              <span>{t('now')}</span>
              <span>+6 h</span>
              <span>+12 h</span>
              <span>+18 h</span>
              <span>+24 h</span>
            </div>
          </div>
          <ul className="flex flex-col">
            {rows.map((r) => (
              <li key={r.i} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-line-1 py-1.5 last:border-0">
                <Tip content={<span className="num">{r.e.schedule} · {r.e.command}</span>}>
                  <span className="truncate text-sm text-fg-1">{r.name}</span>
                </Tip>
                <span className="num text-right text-xs text-fg-2">{r.frequent ? t('continuous') : r.next ? (r.next - now < 86400e3 ? t('in {duration}', { duration: f.duration((r.next - now) / 1000) }) : f.dateShort(r.next)) : '–'}</span>
                <span className="truncate text-xs text-fg-3">{r.desc}</span>
                <span className="num text-right text-2xs text-fg-3">{r.next && !r.frequent ? `${f.dateShort(r.next)} ${f.timeShort(r.next)}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function NotificationsPanel({ className }: { className: string }) {
  const rest = useApi<Notif[]>('/notifications', { refreshMs: 120000 });
  const live = useTopic<Notif[]>('notifications');
  // The topic delivers only the newest 50; REST up to 200 → merge
  const list = useMemo(() => {
    const m = new Map<string, Notif>();
    for (const n of [...(rest.data ?? []), ...(live.data ?? [])]) m.set(`${n.file}|${n.unread}`, n);
    return [...m.values()].sort((a, b) => b.ts - a.ts);
  }, [rest.data, live.data]);
  const [view, setView] = useState<'unread' | 'archive' | 'all'>('unread');
  const rows = list.filter((n) => view === 'all' || (view === 'unread' ? n.unread : !n.unread));
  const tone = (i: string) => (i === 'alert' ? 'crit' : i === 'warning' ? 'warn' : 'info') as 'crit' | 'warn' | 'info';
  useLocale();
  const word = (i: string) => (i === 'alert' ? t('Alert') : i === 'warning' ? t('Warning') : t('Notice'));
  const cols: Column<Notif>[] = [
    { key: 'lvl', header: t('Level'), width: '7rem', sort: (n) => ({ alert: 0, warning: 1 } as Record<string, number>)[n.importance] ?? 2, cell: (n) => <Pill tone={tone(n.importance)}>{word(n.importance)}</Pill>, mobile: 'primary' },
    { key: 'ts', header: t('Time'), width: '9rem', sort: (n) => n.ts, cell: (n) => <span className="num">{f.dateTime(n.ts)}</span>, mobile: 'primary' },
    { key: 'ev', header: t('Event'), width: '12rem', cell: (n) => n.event, title: (n) => n.event },
    { key: 'sub', header: t('Subject'), cell: (n) => <span className="text-fg-1">{n.subject}</span>, title: (n) => n.subject },
    { key: 'desc', header: t('Text'), cell: (n) => n.description || <span className="text-fg-4">–</span>, title: (n) => n.description },
    { key: 'st', header: t('Status'), width: '6rem', cell: (n) => (n.unread ? t('unread') : t('archived')) },
  ];
  return (
    <RespPanel
      live
      title={t('Unraid notifications')}
      meta={t('{n} unread', { n: list.filter((n) => n.unread).length })}
      className={className}
      flush
      actions={<Segmented size="sm" label={t('View')} value={view} onChange={setView} options={[{ value: 'unread', label: t('unread') }, { value: 'archive', label: t('Archive') }, { value: 'all', label: t('all') }]} />}
      footer={<span>{t('Display only. Mark as read and archive in the Unraid WebGUI.')}</span>}
    >
      {rest.error && !list.length ? (
        <div className="p-4"><ErrorState reason={t('The notifications could not be loaded.')} detail={rest.error.message} onRetry={rest.reload} /></div>
      ) : !rest.data && !live.data ? (
        <div className="p-4"><Skeleton lines={4} /></div>
      ) : (
        <DataTable rows={rows} columns={cols} rowKey={(n) => `${n.file}|${n.unread}`} initialSort={{ key: 'ts', dir: 'desc' }} maxHeight="20rem" empty={<EmptyState title={view === 'unread' ? t('No unread notifications') : t('No entries match this filter')} onReset={view !== 'all' ? () => setView('all') : undefined} />} />
      )}
    </RespPanel>
  );
}
