// Active connections (DESIGN §7.4, §6.8): filters, full-text search, counters, hatched volume column, new rows light up.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowLeft, ArrowLeftRight, ArrowRight, Pause, Play } from 'lucide-react';
import { Chip, Copyable, DataTable, EmptyState, ErrorState, IconButton, Panel, SearchInput, Skeleton, type Column } from '@/components/ui';
import { useApi, useDebounced, useMedia } from '@/lib/hooks';
import { useIsStale, useNowCoarse, useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import type { ConnSummary } from '@/shell/types';
import { connKey, type Conn, type ConnsResp, type ConnsTopic } from './types';
import { intlLocale, t, useLocale } from '@/i18n';

// English source text; translated where it is rendered.
const VOL_FALLBACK = 'conntrack accounting is disabled on the server. Command Center does not change server settings.';

export function DirLabel({ dir }: { dir: Conn['dir'] }) {
  if (dir === 'in')
    return (
      <span className="inline-flex items-center gap-1.5">
        <ArrowLeft className="size-3.5" style={{ color: 'var(--cc-series-1)' }} />
        {t('in')}
      </span>
    );
  if (dir === 'out')
    return (
      <span className="inline-flex items-center gap-1.5">
        <ArrowRight className="size-3.5" style={{ color: 'var(--cc-series-2)' }} />
        {t('out')}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-fg-3">
      <ArrowLeftRight className="size-3.5" />
      {t('local')}
    </span>
  );
}

// English source labels; translated at render time.
const SCOPE: Record<Conn['scope'], string> = { public: 'external', lan: 'LAN', loopback: 'Loopback' };
const ep = (ip: string, port: number) => (ip.includes(':') ? `[${ip}]:${port}` : `${ip}:${port}`);

export function ConnectionsPanel({ summary }: { summary: ConnSummary | undefined }) {
  const [sp, setSp] = useSearchParams();
  const rest = useApi<ConnsResp>('/network/connections');
  const topic = useTopic<ConnsTopic>('conns');
  const stale = useIsStale(topic.ts, 5000);
  const now = useNowCoarse();
  const tablet = useMedia('(max-width: 1023px)');
  const mobile = useMedia('(max-width: 639px)');
  const locale = useLocale();

  // Live data, optionally paused
  const latest = topic.data?.conns ?? rest.data?.conns;
  const [frozen, setFrozen] = useState<Conn[] | null>(null);
  const shown = frozen ?? latest;
  const fresh = useRef<{ keys: Set<string>; prev: Set<string> | null }>({ keys: new Set(), prev: null });
  const lastTs = useRef<number | null>(null);
  if (!frozen && latest && topic.ts !== lastTs.current) {
    lastTs.current = topic.ts;
    const now = new Set(latest.map(connKey));
    const prev = fresh.current.prev;
    fresh.current = { keys: prev ? new Set([...now].filter((k) => !prev.has(k))) : new Set(), prev: now };
  }
  const newWhilePaused = useMemo(() => {
    if (!frozen || !latest) return 0;
    const k = new Set(frozen.map(connKey));
    return latest.filter((c) => !k.has(connKey(c))).length;
  }, [frozen, latest]);

  // Filters (kept in the URL)
  const fdir = sp.get('cdir');
  const fscope = sp.get('scope');
  const fproto = sp.get('proto');
  const fstate = sp.get('cstate');
  const fsvc = sp.get('svc');
  const [q, setQ] = useState(sp.get('q') ?? '');
  const qd = useDebounced(q, 200);
  const set = (k: string, v: string | null) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        v ? n.set(k, v) : n.delete(k);
        return n;
      },
      { replace: true },
    );
  useEffect(() => set('q', qd || null), [qd]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = shown ?? [];
  const states = useMemo(() => [...new Set(all.map((c) => c.state))].sort(), [all]);
  const services = useMemo(() => [...new Set(all.flatMap((c) => [c.service, c.owner]).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, intlLocale())), [all]);
  const rows = useMemo(() => {
    const ql = qd.trim().toLowerCase();
    return all.filter(
      (c) =>
        (!fdir || c.dir === fdir) &&
        (!fscope || c.scope === fscope) &&
        (!fproto || c.proto === fproto) &&
        (!fstate || c.state === fstate) &&
        (!fsvc || c.service === fsvc || c.owner === fsvc) &&
        (!ql || `${c.lip}:${c.lport} ${c.rip}:${c.rport} ${c.owner} ${c.service ?? ''} ${c.state} ${c.proto}`.toLowerCase().includes(ql)),
    );
  }, [all, fdir, fscope, fproto, fstate, fsvc, qd]);
  const anyFilter = !!(fdir || fscope || fproto || fstate || fsvc || qd);
  const reset = () => {
    setQ('');
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        for (const k of ['cdir', 'scope', 'proto', 'cstate', 'svc', 'q']) n.delete(k);
        return n;
      },
      { replace: true },
    );
  };

  const volReason = summary?.volume?.reason ?? rest.data?.volume?.reason ?? t(VOL_FALLBACK);
  const columns = useMemo<Column<Conn>[]>(() => {
    const src = (c: Conn) => (c.dir === 'in' ? ep(c.rip, c.rport) : ep(c.lip, c.lport));
    const dst = (c: Conn) => (c.dir === 'in' ? ep(c.lip, c.lport) : ep(c.rip, c.rport));
    const svcPort = (c: Conn) => (c.dir === 'in' ? c.lport : c.rport);
    const cols: Column<Conn>[] = [
      { key: 'dir', header: t('Direction'), width: '5.5rem', cell: (c) => <DirLabel dir={c.dir} />, sort: (c) => c.dir, mobile: 'secondary' },
      { key: 'proto', header: 'Proto', width: '4rem', cell: (c) => <span className="num">{c.proto.toUpperCase()}</span>, sort: (c) => c.proto },
      { key: 'src', header: t('Source'), cell: (c) => <Copyable value={src(c)} />, sort: (c) => src(c), title: src, mobile: 'hide' },
      { key: 'dst', header: t('Destination'), cell: (c) => <Copyable value={dst(c)} />, sort: (c) => dst(c), title: dst, mobile: 'hide' },
      { key: 'port', header: 'Port', width: '4.5rem', align: 'right', cell: (c) => <Copyable value={String(svcPort(c))} />, sort: svcPort },
      { key: 'state', header: t('State'), width: '7.5rem', cell: (c) => <span className="num text-xs">{c.state}</span>, sort: (c) => c.state },
      {
        key: 'svc', header: t('Service/container'), width: '12rem', sort: (c) => c.service ?? c.owner, mobile: 'primary',
        cell: (c) => (
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-fg-1">{c.service ?? c.owner}</span>
            {c.service && c.service !== c.owner && <span className="truncate text-xs text-fg-3">{c.owner}</span>}
          </span>
        ),
        title: (c) => [c.service, c.owner].filter(Boolean).join(' · '),
      },
    ];
    if (mobile) cols.splice(2, 0, { key: 'peer', header: t('Peer'), cell: (c) => <span className="num">{ep(c.rip, c.rport)}</span>, mobile: 'primary' });
    if (!tablet) cols.push({ key: 'age', header: t('Age'), width: '6rem', align: 'right', cell: (c) => f.duration((now - c.firstSeen) / 1000), sort: (c) => -c.firstSeen, title: () => t('since first seen (sampled every 5 s)') });
    cols.push({ key: 'vol', header: t('Volume'), cell: () => null, unavailable: t('Per-connection data volume cannot be measured. {reason}', { reason: volReason }) });
    return cols;
  }, [tablet, mobile, now, volReason, locale]);

  const chip = (k: string, v: string, label: string, cur: string | null) => (
    <Chip key={v} active={cur === v} onClick={() => set(k, cur === v ? null : v)} count={all.filter((c) => (c as any)[k === 'cdir' ? 'dir' : k] === v).length}>
      {label}
    </Chip>
  );

  return (
    <Panel
      title={t('Active connections')}
      live={!frozen}
      stale={stale && !frozen}
      staleTs={topic.ts}
      meta={
        <span className="num">
          {t('{shown} of {total}', { shown: f.count(rows.length), total: f.count(all.length) })}
        </span>
      }
      actions={
        <>
          {frozen && newWhilePaused > 0 && (
            <Chip active onClick={() => setFrozen(null)}>
              {t('Show {count} new', { count: f.count(newWhilePaused) })}
            </Chip>
          )}
          <IconButton label={frozen ? t('Resume') : t('Pause')} onClick={() => setFrozen(frozen ? null : latest ?? [])}>
            {frozen ? <Play /> : <Pause />}
          </IconButton>
        </>
      }
      flush
      footer={<span>{t('Per-connection data volume cannot be measured. {reason} Traffic per container and interface is available under Traffic.', { reason: volReason })}</span>}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-line-1 px-4 py-2.5">
        <SearchInput value={q} onChange={setQ} placeholder={t('IP, port, service …')} pageSearch className="w-56 max-sm:w-full" />
        <span className="flex flex-wrap items-center gap-1.5">
          {chip('cdir', 'in', `← ${t('in')}`, fdir)}
          {chip('cdir', 'out', `→ ${t('out')}`, fdir)}
          {chip('cdir', 'local', `↔ ${t('local')}`, fdir)}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {(['public', 'lan', 'loopback'] as const).map((s) => chip('scope', s, t(SCOPE[s]), fscope))}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {chip('proto', 'tcp', 'TCP', fproto)}
          {chip('proto', 'udp', 'UDP', fproto)}
        </span>
        <select className="cc-input h-[1.625rem] w-auto text-xs" aria-label={t('State')} value={fstate ?? ''} onChange={(e) => set('cstate', e.target.value || null)}>
          <option value="">{t('State: all')}</option>
          {states.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select className="cc-input h-[1.625rem] w-auto max-w-[14rem] text-xs" aria-label={t('Service or container')} value={fsvc ?? ''} onChange={(e) => set('svc', e.target.value || null)}>
          <option value="">{t('Service/container: all')}</option>
          {services.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {anyFilter && (
          <button className="cc-link text-xs" onClick={reset}>
            {t('Reset filters')}
          </button>
        )}
      </div>
      {rest.error && !latest ? (
        <div className="p-4">
          <ErrorState reason={rest.error.message} onRetry={rest.reload} />
        </div>
      ) : !shown ? (
        <Skeleton lines={10} className="p-4" />
      ) : (
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={connKey}
          maxHeight="34rem"
          initialSort={{ key: 'dir', dir: 'asc' }}
          rowClassName={(c) => (!frozen && fresh.current.keys.has(connKey(c)) ? 'cc-enter' : undefined)}
          empty={<EmptyState title={t('No entries match this filter')} condition={anyFilter ? t('Change the search or filters') : t('No connections reported')} onReset={anyFilter ? reset : undefined} />}
        />
      )}
    </Panel>
  );
}
