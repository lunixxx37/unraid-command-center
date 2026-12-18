// Security (DESIGN §7.10): three-level status with checklist, failed logins, suspicious IPs, access, ports, events.
// No numeric score, no blocking action.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { CircleCheck, TriangleAlert, OctagonAlert, CircleSlash, ChevronDown, ChevronRight, ShieldCheck, ShieldAlert, ShieldX, Check, X } from 'lucide-react';
import { Panel, PageGrid, PageHeader, Pill, Skeleton, ErrorState, EmptyState, Unavailable, DataTable, Copyable, Chip, Segmented, Tip, IconButton, type Column } from '@/components/ui';
import { EventLine } from '@/components/domain';
import { useApi, useMedia } from '@/lib/hooks';
import { useStream, useNowCoarse } from '@/lib/live';
import * as f from '@/lib/format';
import type { EventItem } from '@/shell/types';
import { StackedBars, bucketRange } from './services/StackedBars';
import { RespPanel } from './services/RespPanel';
import { kindLabel, groupEvents, dayMonth, scannerPath, isFailedLogin, type SecEvent } from './security/events';
import { t, tn, useLocale } from '@/i18n';

type CheckLevel = 'ok' | 'watch' | 'act' | 'unavailable';
interface SecCheck { id: string; label: string; value: number | null; level: CheckLevel; hint: string }
interface SecData {
  state: 'calm' | 'watch' | 'act';
  checks: SecCheck[];
  suspicious: { ip: string; n: number; scanner: number; failed: number; denied: number; last: number; country: string | null; cc: string | null; city: string | null; lan: boolean }[];
  frequent: { ip: string; kind: string; n: number; paths: number; last: number }[];
  timeline: { b: number; kind: string; n: number }[];
  recent: SecEvent[];
  sshLogins: { ts: number; ip: string | null; detail: string; level: 'info' | 'warn' | 'crit' }[];
  ports: { proto: string; port: number; owner: string | null; first: number; last: number; isNew: boolean; open: boolean }[];
  note: string;
}

function stateInfo(s: SecData['state']) {
  switch (s) {
    case 'calm': return { tone: 'ok' as const, label: t('Normal'), Icon: ShieldCheck, text: t('No check reports a deviation.') };
    case 'watch': return { tone: 'warn' as const, label: t('Watch'), Icon: ShieldAlert, text: t('At least one check deviates. No immediate action appears necessary.') };
    case 'act': return { tone: 'crit' as const, label: t('Action needed'), Icon: ShieldX, text: t('At least one check requires a response.') };
  }
}

/** Target of a check: anchor on this page or another section. */
const CHECK_TARGET: Record<string, string> = {
  failed_logins: '#sec-logins',
  public_login: '#sec-ssh',
  scanners: '#sec-scanner',
  http_4xx: '#sec-scanner',
  new_ports: '#sec-ports',
  unexpected_in: '/network',
  firewall: '#sec-firewall',
};

const tunnelText = () => t('These requests arrive through the tunnel. The real source is not in the proxy logs and is not estimated.');

export default function Security() {
  const nav = useNavigate();
  useLocale();
  const { data, error, initial, reload } = useApi<SecData>('/security', { refreshMs: 30000 });
  const settings = useApi<{ server: { tunnelIps: string[] } }>('/settings');
  const tunnelIps = useMemo(() => new Set(settings.data?.server.tunnelIps ?? []), [settings.data]);
  const [liveEvents, setLiveEvents] = useState<SecEvent[]>([]);
  useStream<SecEvent>('security.event', (e) => setLiveEvents((l) => [e, ...l].slice(0, 200)));
  const mobile = useMedia('(max-width: 639px)');

  const go = (target: string) => {
    if (target.startsWith('#')) document.getElementById(target.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else nav(target);
  };

  if (error && !data)
    return (
      <>
        <PageHeader title="Security" sub={t('Monitoring of logins, access and ports')} />
        <Panel title="Security">
          <ErrorState reason={t('The security analysis could not be loaded.')} detail={error.message} onRetry={reload} />
        </Panel>
      </>
    );

  const st = data ? stateInfo(data.state) : null;
  return (
    <>
      <PageHeader title="Security" sub={t('Monitoring of logins, access and ports. Command Center does not block anything.')}>
        {st && (
          <Pill tone={st.tone}>
            {t('Status: {state}', { state: st.label })}
          </Pill>
        )}
      </PageHeader>
      <PageGrid>
        {/* Status */}
        <Panel title={t('Overall status')} meta={t('Level = highest level of all checks')} className="col-span-4 sm:col-span-8 md:col-span-5 xl:col-span-5 2xl:col-span-8">
          {initial || !data || !st ? (
            <Skeleton lines={7} />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <st.Icon className="size-7 flex-none" style={{ color: `var(--cc-${st.tone}-text)` }} aria-hidden />
                <div className="min-w-0">
                  <div className="text-xl font-medium tracking-tight text-fg-1">{st.label}</div>
                  <div className="text-sm text-fg-3">{st.text}</div>
                </div>
              </div>
              <ul className="flex flex-col">
                {data.checks.map((c) => (
                  <CheckRow key={c.id} c={c} onClick={CHECK_TARGET[c.id] ? () => go(CHECK_TARGET[c.id]) : undefined} />
                ))}
              </ul>
            </div>
          )}
        </Panel>

        {/* Failed logins */}
        <LoginPanel data={data} initial={initial} />

        {/* Suspicious IPs */}
        <Collapsible mobile={mobile} id="sec-ips" title={t('Suspicious IPs')} meta={t('7 d')} className="col-span-4 max-sm:order-3 sm:col-span-4 md:col-span-6 xl:col-span-4 2xl:col-span-6" footer={<span>{data?.note ?? t('Observation only. Command Center does not block anything.')}</span>} flush>
          {initial || !data ? (
            <div className="p-4"><Skeleton lines={5} /></div>
          ) : data.suspicious.length === 0 ? (
            <EmptyState ok title={t('No suspicious addresses')} condition={t('No events with an address in the last 7 days')} />
          ) : (
            <ul className="flex flex-col">
              {data.suspicious.map((s) => {
                const tunnel = tunnelIps.has(s.ip);
                const other = s.n - s.scanner - s.failed - s.denied;
                return (
                  <li key={s.ip} className="flex flex-col gap-1 border-b border-line-1 px-4 py-2 last:border-0">
                    <div className="flex items-center gap-2 text-sm">
                      {tunnel ? <span className="truncate text-fg-1">{t('via tunnel (source unknown)')}</span> : <span className="min-w-0 truncate text-fg-1"><Copyable value={s.ip} /></span>}
                      <span className="num ml-auto text-fg-1">{f.times(s.n)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-3">
                      {tunnel ? (
                        <Pill tone="na" tip={tunnelText()}>{t('Origin hidden')}</Pill>
                      ) : s.lan ? (
                        <Pill tone="off" icon={false} tip={t('Private addresses are never geolocated.')}>LAN</Pill>
                      ) : s.country ? (
                        <span className="text-fg-2">{[s.city, s.country].filter(Boolean).join(', ')}</span>
                      ) : (
                        <Pill tone="na" tip={t('The geo database has no location for this address.')}>{t('Location unknown')}</Pill>
                      )}
                      {tunnel && <span className="num">{s.ip}</span>}
                      {s.scanner > 0 && <Pill tone="warn" icon={false}>{t('Scanner {n}', { n: s.scanner })}</Pill>}
                      {s.failed > 0 && <Pill tone="warn" icon={false}>{t('Failed logins {n}', { n: s.failed })}</Pill>}
                      {s.denied > 0 && <Pill tone="off" icon={false}>401/403 {s.denied}</Pill>}
                      {other > 0 && <Pill tone="off" icon={false}>{t('Logins {n}', { n: other })}</Pill>}
                      <span className="num ml-auto">{f.relative(s.last)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Collapsible>

        {/* Scanners / frequent access */}
        <ScannerPanel data={data} initial={initial} mobile={mobile} tunnelIps={tunnelIps} />

        {/* SSH / WebGUI access */}
        <SshPanel data={data} initial={initial} mobile={mobile} />

        {/* Listening ports */}
        <PortsPanel data={data} initial={initial} mobile={mobile} />

        {/* Suspicious events */}
        <EventsPanel data={data} initial={initial} live={liveEvents} />

        {/* Firewall */}
        <div id="sec-firewall" className="col-span-4 max-sm:order-4 sm:col-span-8 md:col-span-4 xl:col-span-4 2xl:col-span-6">
          <Panel title="Firewall" actions={<Pill tone="na" tip={t('Unraid does not log packet filter events.')}>{t('Source not available')}</Pill>} className="h-full">
            <Unavailable
              title={t('No firewall logs')}
              reason={t('Unraid does not log packet filter events. The category stays visible to make clear that nothing is monitored here.')}
              instead={t('Failed logins and scanners are shown on this page')}
            />
          </Panel>
        </div>
      </PageGrid>
    </>
  );
}

function CheckRow({ c, onClick }: { c: SecCheck; onClick?: () => void }) {
  const na = c.level === 'unavailable';
  const I = c.level === 'act' ? OctagonAlert : c.level === 'watch' ? TriangleAlert : na ? CircleSlash : CircleCheck;
  const tone = c.level === 'act' ? 'crit' : c.level === 'watch' ? 'warn' : na ? null : 'ok';
  const word = c.level === 'act' ? t('Action needed') : c.level === 'watch' ? t('Watch') : na ? t('not monitored') : t('no issues');
  return (
    <li className={na ? 'hatch my-1 rounded-[var(--cc-radius-md)]' : 'border-b border-line-1 last:border-0'}>
      <Tip content={c.hint}>
        <button type="button" className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 px-1.5 py-2 text-left text-sm ${onClick ? 'hover:bg-surface-2' : 'cursor-default'}`} onClick={onClick} disabled={!onClick}>
          <I className="size-4" style={{ color: tone ? `var(--cc-${tone}-text)` : 'var(--cc-text-3)' }} aria-hidden />
          <span className="min-w-0">
            <span className="block truncate text-fg-1">{c.label}</span>
            <span className="sr-only">{word}</span>
          </span>
          <span className="flex items-center gap-1.5">
            {na ? <Pill tone="na">{t('not monitored')}</Pill> : <span className={`num ${tone === 'ok' ? 'text-fg-2' : 'text-fg-1'}`}>{f.count(c.value)}</span>}
            {onClick && !na && <ChevronRight className="size-3.5 text-fg-3" aria-hidden />}
          </span>
        </button>
      </Tip>
    </li>
  );
}

/** Panel that can be collapsed and expanded on smartphones (§7.10). */
function Collapsible({ mobile, id, title, meta, className, footer, flush, actions, children }: { mobile: boolean; id: string; title: string; meta?: string; className: string; footer?: React.ReactNode; flush?: boolean; actions?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const shown = !mobile || open;
  return (
    <div id={id} className={className} style={{ scrollMarginTop: '4rem' }}>
      <Panel
        title={title}
        meta={meta}
        className="h-full"
        flush={flush && shown}
        bodyClassName={shown ? '' : 'hidden'}
        footer={shown ? footer : undefined}
        actions={
          <>
            {shown && !mobile && actions}
            {mobile && (
              <IconButton label={open ? t('Collapse') : t('Expand')} onClick={() => setOpen((o) => !o)} tip={false}>
                {open ? <ChevronDown /> : <ChevronRight />}
              </IconButton>
            )}
          </>
        }
      >
        {shown && mobile && actions ? <div className={`flex flex-wrap items-center gap-1.5 ${flush ? 'px-3 pb-1 pt-3' : 'mb-3'}`}>{actions}</div> : null}
        {shown ? children : null}
      </Panel>
    </div>
  );
}

function LoginPanel({ data, initial }: { data: SecData | undefined; initial: boolean }) {
  const [range, setRange] = useState<'24h' | '7d'>('7d');
  const now = useNowCoarse();
  const locale = useLocale();
  const chart = useMemo(() => {
    if (!data) return null;
    const span = range === '24h' ? 86400e3 : 7 * 86400e3;
    const bucketMs = range === '24h' ? 3600e3 : 6 * 3600e3;
    const buckets = bucketRange(now - span, now, bucketMs);
    const idx = new Map(buckets.map((b, i) => [b, i]));
    const mk = () => buckets.map(() => 0);
    const failed = mk(), denied = mk();
    for (const x of data.timeline) {
      const b = Math.floor(x.b / bucketMs) * bucketMs;
      const i = idx.get(b);
      if (i === undefined) continue;
      if (x.kind === 'login_failed') failed[i] += x.n;
      if (x.kind === 'auth_4xx') denied[i] += x.n;
    }
    return { buckets, bucketMs, series: [
      { key: 'failed', name: t('Failed logins (SSH/WebGUI)'), color: 'var(--cc-warn)', data: failed },
      { key: 'denied', name: t('Proxy 401/403'), color: 6, data: denied },
    ] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, range, Math.floor(now / 60000), locale]);
  const failed24 = data?.checks.find((c) => c.id === 'failed_logins')?.value ?? null;
  const failed7 = data ? data.timeline.filter((x) => x.kind === 'login_failed').reduce((a, x) => a + x.n, 0) : null;
  const lastFailed = data?.recent.find((e) => e.kind === 'login_failed') ?? null;
  return (
    <div id="sec-logins" className="col-span-4 max-sm:order-2 sm:col-span-8 md:col-span-7 xl:col-span-7 2xl:col-span-10" style={{ scrollMarginTop: '4rem' }}>
      <Panel
        title={t('Failed logins')}
        className="h-full"
        actions={<Segmented size="sm" label={t('Time range')} value={range} onChange={setRange} options={[{ value: '24h', label: t('24 h') }, { value: '7d', label: t('7 d') }]} />}
        footer={<span>{t('Failed logins from the syslog, rejected proxy requests from the proxy logs')}</span>}
      >
        {initial || !data || !chart ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Kpi label={t('24 h')} value={f.count(failed24)} />
              <Kpi label={t('7 d')} value={f.count(failed7)} />
              <Kpi label={t('Most recent')} value={lastFailed ? f.relative(lastFailed.ts, now) : '–'} sub={lastFailed?.ip ?? undefined} />
            </div>
            <StackedBars buckets={chart.buckets} bucketMs={chart.bucketMs} series={chart.series} ariaLabel={t('Failed logins and rejected requests, {range}: {failed} failed logins, {denied} rejected requests', { range: range === '24h' ? t('24 hours') : t('7 days'), failed: f.count(chart.series[0].data.reduce((a, b) => a + b, 0)), denied: f.count(chart.series[1].data.reduce((a, b) => a + b, 0)) })} />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-3">
              {chart.series.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2 rounded-[2px]" style={{ background: typeof s.color === 'number' ? `var(--cc-series-${s.color})` : s.color }} />
                  {s.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="label-micro">{label}</div>
      <div className="val text-xl tracking-tight text-fg-1">{value}</div>
      {sub && <div className="num truncate text-xs text-fg-3">{sub}</div>}
    </div>
  );
}

function ScannerPanel({ data, initial, mobile, tunnelIps }: { data: SecData | undefined; initial: boolean; mobile: boolean; tunnelIps: Set<string> }) {
  const scans = useMemo(() => {
    const m = new Map<string, { path: string; n: number; last: number }>();
    for (const e of data?.recent ?? []) {
      if (e.kind !== 'scanner') continue;
      const p = scannerPath(e.detail) ?? e.detail;
      const cur = m.get(p) ?? { path: p, n: 0, last: 0 };
      cur.n++;
      cur.last = Math.max(cur.last, e.ts);
      m.set(p, cur);
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  }, [data]);
  const kindName = (k: string) => (k === 'tunnel' ? t('Tunnel') : k === 'direct' ? t('direct') : k === 'http' ? t('Proxy') : k);
  return (
    <Collapsible mobile={mobile} id="sec-scanner" title={t('Scanners and frequent access')} meta={t('24 h')} className="col-span-4 max-sm:order-3 sm:col-span-4 md:col-span-6 xl:col-span-5 2xl:col-span-8" footer={<span>{t('At most one scanner event per address every 10 min')}</span>}>
      {initial || !data ? (
        <Skeleton lines={6} />
      ) : (
        <div className="flex flex-col gap-4">
          <div>
            <div className="label-micro mb-1">{t('Scanner paths (events)')}</div>
            {scans.length === 0 ? (
              <p className="text-sm text-fg-3">{t('No scanner patterns detected')}</p>
            ) : (
              <ul className="flex flex-col">
                {scans.map((s) => (
                  <li key={s.path} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-line-1 py-1.5 text-sm last:border-0">
                    <span className="num truncate text-fg-1" title={s.path}>{s.path}</span>
                    <span className="num text-xs text-fg-3">{f.relative(s.last)}</span>
                    <span className="num text-fg-1">{f.times(s.n)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="label-micro mb-1">{t('Most frequent external sources')}</div>
            {data.frequent.length === 0 ? (
              <p className="text-sm text-fg-3">{t('No external access in 24 h')}</p>
            ) : (
              <ul className="flex flex-col">
                {data.frequent.slice(0, 6).map((q) => {
                  const tunnel = q.kind === 'tunnel' || tunnelIps.has(q.ip);
                  return (
                    <li key={q.ip + q.kind} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-line-1 py-1.5 text-sm last:border-0">
                      <span className="min-w-0 truncate text-fg-1">
                        {tunnel ? (
                          <Tip content={tunnelText()}>
                            <span>{t('via tunnel (source unknown)')} <span className="num text-xs text-fg-3">{q.ip}</span></span>
                          </Tip>
                        ) : (
                          <Copyable value={q.ip} />
                        )}
                      </span>
                      <span className="text-xs text-fg-3">
                        {kindName(q.kind)} · {tn(q.paths, '{n} path', '{n} paths', { n: f.count(q.paths) })}
                      </span>
                      <span className="num text-fg-1">{f.count(q.n)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </Collapsible>
  );
}

function SshPanel({ data, initial, mobile }: { data: SecData | undefined; initial: boolean; mobile: boolean }) {
  type Row = SecData['sshLogins'][number] & { k: string };
  const rows: Row[] = (data?.sshLogins ?? []).map((r, i) => ({ ...r, k: `${r.ts}-${i}` }));
  const failed = (r: Row) => isFailedLogin(r.detail);
  const cols: Column<Row>[] = [
    { key: 'ts', header: t('Time'), width: '4.75rem', sort: (r) => r.ts, mobile: 'primary', title: (r) => f.dateTime(r.ts), cell: (r) => <span className="num">{Date.now() - r.ts < 86400e3 ? f.timeShort(r.ts) : dayMonth(r.ts)}</span> },
    {
      key: 'res', header: t('Result'), width: '7.5rem', mobile: 'primary',
      cell: (r) => {
        const svc = /\bSSH\b/.test(r.detail) ? 'SSH' : /WebGUI/.test(r.detail) ? 'WebGUI' : 'Login';
        return failed(r) ? <span className="inline-flex items-center gap-1 text-crit-fg"><X className="size-3.5" aria-hidden /><span className="sr-only">{t('failed')}</span>{svc}</span> : <span className="inline-flex items-center gap-1 text-fg-2"><Check className="size-3.5 text-ok-fg" aria-hidden /><span className="sr-only">{t('successful')}</span>{svc}</span>;
      },
    },
    { key: 'ip', header: t('Source'), cell: (r) => (r.ip ? <Copyable value={r.ip} /> : <span className="text-fg-4">–</span>) },
    { key: 'user', header: t('User'), cell: () => null, unavailable: t('The syslog analysis does not provide a user name.') },
    { key: 'method', header: t('Method'), cell: () => null, unavailable: t('Whether a key or a password was used is not analysed.') },
  ];
  return (
    <Collapsible mobile={mobile} id="sec-ssh" title={t('SSH and WebGUI access')} meta={data ? t('{n} most recent', { n: rows.length }) : undefined} className="col-span-4 max-sm:order-3 sm:col-span-8 md:col-span-6 xl:col-span-6 2xl:col-span-9" flush>
      {initial || !data ? (
        <div className="p-4"><Skeleton lines={6} /></div>
      ) : (
        <DataTable rows={rows} columns={cols} rowKey={(r) => r.k} maxHeight="20rem" dense empty={<EmptyState title={t('No logins recorded')} />} rowClassName={(r) => (failed(r) ? 'bg-crit-bg' : undefined)} />
      )}
    </Collapsible>
  );
}

function PortsPanel({ data, initial, mobile }: { data: SecData | undefined; initial: boolean; mobile: boolean }) {
  const [onlyNew, setOnlyNew] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(true);
  type Row = SecData['ports'][number];
  const all = data?.ports ?? [];
  const rows = all.filter((p) => (!onlyNew || p.isNew) && (!onlyOpen || p.open));
  const nNew = all.filter((p) => p.isNew && (!onlyOpen || p.open)).length;
  const cols: Column<Row>[] = [
    { key: 'port', header: 'Port', align: 'right', width: '4.5rem', sort: (r) => r.port, cell: (r) => <span className="text-fg-1">{r.port}</span>, mobile: 'primary' },
    { key: 'proto', header: 'Proto', width: '3.75rem', cell: (r) => <span className="num uppercase">{r.proto}</span> },
    { key: 'owner', header: t('Service'), sort: (r) => r.owner ?? '', cell: (r) => <span className="text-fg-1">{r.owner ?? '–'}</span>, title: (r) => r.owner ?? undefined, mobile: 'primary' },
    { key: 'reach', header: t('Reachable'), cell: () => null, unavailable: t('The backend does not report whether a port is reachable only from the LAN or from anywhere.') },
    {
      key: 'state', header: t('Port state'), width: '7.5rem', sort: (r) => r.first,
      cell: (r) => (
        <span className="inline-flex items-center gap-1.5">
          {r.isNew && <Pill tone="info" icon={false} tip={t('first seen {time}', { time: f.dateTime(r.first) })}>{t('NEW')}</Pill>}
          {!r.open ? <Pill tone="off" icon={false} tip={t('last seen {time}', { time: f.dateTime(r.last) })}>{t('closed')}</Pill> : !r.isNew ? <span className="num text-xs text-fg-3" title={f.dateTime(r.first)}>{t('since {date}', { date: dayMonth(r.first) })}</span> : null}
        </span>
      ),
    },
  ];
  return (
    <Collapsible
      mobile={mobile}
      id="sec-ports"
      title={t('Listening ports')}
      meta={data ? t('{n} of {total}', { n: rows.length, total: all.length }) : undefined}
      className="col-span-4 max-sm:order-3 sm:col-span-8 md:col-span-6 xl:col-span-5 2xl:col-span-7"
      flush
      footer={<span>{t('Only ports in the host namespace. NEW: first listening within the last 24 h.')}</span>}
      actions={
        <>
          <Chip active={onlyOpen} onClick={() => setOnlyOpen((v) => !v)}>{t('open')}</Chip>
          <Chip active={onlyNew} onClick={() => setOnlyNew((v) => !v)} count={nNew}>{t('new')}</Chip>
        </>
      }
    >
      {initial || !data ? (
        <div className="p-4"><Skeleton lines={6} /></div>
      ) : (
        <DataTable rows={rows} columns={cols} rowKey={(r) => `${r.proto}/${r.port}`} maxHeight="20rem" dense initialSort={{ key: 'port', dir: 'asc' }} empty={<EmptyState title={t('No entries match this filter')} onReset={() => { setOnlyNew(false); setOnlyOpen(false); }} />} />
      )}
    </Collapsible>
  );
}

function EventsPanel({ data, initial, live }: { data: SecData | undefined; initial: boolean; live: SecEvent[] }) {
  const nav = useNavigate();
  const locale = useLocale();
  const [lvl, setLvl] = useState<'all' | 'warn'>('all');
  const merged = useMemo(() => {
    const base = data?.recent ?? [];
    const newest = base[0]?.ts ?? 0;
    const fresh = live.filter((e) => e.ts > newest);
    return { list: [...fresh, ...base], freshCount: fresh.length };
  }, [data, live]);
  const filtered = merged.list.filter((e) => lvl === 'all' || e.level !== 'info');
  const groups = useMemo(() => groupEvents(filtered), [filtered, locale]);
  const counts = { all: merged.list.length, warn: merged.list.filter((e) => e.level !== 'info').length };
  return (
    <RespPanel
      live
      title={t('Suspicious events')}
      meta={t('Timeline')}
      className="col-span-4 max-sm:order-1 sm:col-span-8 md:col-span-8 xl:col-span-12 2xl:col-span-18"
      actions={
        <>
          <Chip active={lvl === 'all'} onClick={() => setLvl('all')} count={counts.all}>{t('all')}</Chip>
          <Chip active={lvl === 'warn'} onClick={() => setLvl('warn')} count={counts.warn}>{t('warning and above')}</Chip>
        </>
      }
      footer={<span>{t('Click to open the Log Center with a matching filter')}</span>}
    >
      {initial || !data ? (
        <Skeleton lines={8} />
      ) : groups.length === 0 ? (
        <EmptyState title={t('No entries match this filter')} onReset={lvl !== 'all' ? () => setLvl('all') : undefined} />
      ) : (
        <div className="max-h-[22rem] overflow-y-auto pr-1">
          {groups.slice(0, 150).map((g, i) => {
            const e: EventItem = { ts: g.ts, kind: 'security', level: g.level, title: g.title.replace(/\//g, '/\u200b'), container: kindLabel(g.kind), ip: g.ip };
            return <EventLine key={`${g.ts}-${g.kind}-${i}`} e={e} count={g.count} isNew={i < merged.freshCount} onClick={() => nav(`/logs?q=${encodeURIComponent(g.ip ?? g.query)}`)} />;
          })}
        </div>
      )}
    </RespPanel>
  );
}
