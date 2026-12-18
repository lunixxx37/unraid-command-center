// Interfaces grouped (DESIGN §7.4): physical · Docker · VMs · containers (veth collapsed) · other.
import { Fragment, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Bar, Copyable, DataTable, EmptyState, Panel, SearchInput, Sparkline, Tip, type Column } from '@/components/ui';
import { useDebounced, useMedia } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { Iface, NetData } from '@/shell/types';
import { linkLabel, type Listen } from './types';
import { t, useLocale } from '@/i18n';

type Group = 'phys' | 'docker' | 'vm' | 'veth' | 'other';
// Labels are English source text; translated at render time.
const GROUPS: { id: Group; label: string }[] = [
  { id: 'phys', label: 'Physical' },
  { id: 'docker', label: 'Docker' },
  { id: 'vm', label: 'VMs' },
  { id: 'veth', label: 'Container' },
  { id: 'other', label: 'Other' },
];
function groupOf(i: Iface): Group {
  if (i.kind === 'physical' || i.kind === 'bond' || (i.kind === 'bridge' && i.name !== 'virbr0')) return 'phys';
  if (i.kind === 'docker-bridge') return 'docker';
  if (i.kind === 'vm') return 'vm';
  if (i.kind === 'container') return 'veth';
  return 'other';
}
const KIND_WORD: Record<string, string> = { physical: 'Network adapter', bond: 'Bond', bridge: 'Bridge', 'docker-bridge': 'Docker network', vm: 'VM', container: 'Container', shim: 'Shim (macvlan)', tunnel: 'Tunnel', loopback: 'Loopback', other: 'Other' };

/** Live buffer per interface (receive + send rate) for the sparklines. */
function useIfaceBuffers(net: NetData | undefined, ts: number | null) {
  const buf = useRef<Record<string, (number | null)[]>>({});
  const last = useRef<number | null>(null);
  if (net && ts !== null && ts !== last.current) {
    last.current = ts;
    const next: Record<string, (number | null)[]> = {};
    for (const i of net.ifaces) next[i.name] = [...(buf.current[i.name] ?? []), i.rx === null ? null : i.rx + (i.tx ?? 0)].slice(-60);
    buf.current = next;
  }
  return buf.current;
}

export function InterfacesPanel({ net, ts, veths, stale, staleTs, onVethOpen }: { net: NetData | undefined; ts: number | null; veths: Iface[] | undefined; stale: boolean; staleTs: number | null; onVethOpen: (open: boolean) => void }) {
  const tablet = useMedia('(max-width: 1023px)');
  const mobile = useMedia('(max-width: 639px)');
  useLocale();
  const [closed, setClosed] = useState<Set<Group>>(() => new Set<Group>(window.matchMedia('(max-width: 639px)').matches ? ['docker', 'vm', 'veth', 'other'] : ['veth', 'other']));
  const bufs = useIfaceBuffers(net, ts);
  const groups = useMemo(() => {
    const m = new Map<Group, Iface[]>();
    for (const i of net?.ifaces ?? []) {
      const g = groupOf(i);
      m.set(g, [...(m.get(g) ?? []), i]);
    }
    const order: Record<string, number> = { physical: 0, bond: 1, bridge: 2 };
    m.get('phys')?.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.name.localeCompare(b.name));
    m.get('vm')?.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return m;
  }, [net]);
  const toggle = (g: Group) => {
    const n = new Set(closed);
    n.has(g) ? n.delete(g) : n.add(g);
    setClosed(n);
    if (g === 'veth') onVethOpen(!n.has('veth'));
  };
  const showSpark = !tablet, showDrops = !tablet, showErr = !mobile, showLink = !mobile;
  const colCount = 5 + (showLink ? 1 : 0) + (showErr ? 1 : 0) + (showDrops ? 1 : 0) + (showSpark ? 1 : 0);

  const row = (i: Iface, sub = false) => {
    const errs = i.rxErrs + i.txErrs, drops = i.rxDrop + i.txDrop;
    const owner = i.vm ? t('VM {name}', { name: i.vm }) : i.kind === 'docker-bridge' ? (i.name === 'docker0' ? t('Docker (default network)') : t('Docker (custom network)')) : i.kind === 'container' ? t('Container') : i.name === net?.main ? t('Main interface') : KIND_WORD[i.kind] ? t(KIND_WORD[i.kind]) : i.kind;
    return (
      <tr key={i.name}>
        <td className={sub ? 'pl-8' : ''}>
          <span className="num text-fg-1">{i.name}</span>
        </td>
        <td title={owner}>{owner}</td>
        {showLink && <td>{linkLabel(i.speedMbit) ?? <span className="text-fg-3">{t('virtual')}</span>}</td>}
        <td className="r num">{f.rate(i.rx)}</td>
        <td className="r num">{f.rate(i.tx)}</td>
        <td>
          {i.speedMbit && i.util !== null ? (
            <span className="flex items-center gap-2">
              <Bar value={i.util} warn={70} crit={90} className="flex-1" />
              <span className="num w-12 text-right text-xs">{f.pct(i.util, true)}</span>
            </span>
          ) : (
            <Tip content={t('virtual, no link speed')}>
              <span className="text-fg-4">–</span>
            </Tip>
          )}
        </td>
        {showErr && <td className={`r num ${errs ? 'text-warn-fg' : ''}`}>{f.count(errs)}</td>}
        {showDrops && <td className="r num">{f.count(drops)}</td>}
        {showSpark && <td>{bufs[i.name] ? <Sparkline data={bufs[i.name]} color={1} height={1.5} ariaLabel={t('Rate {name}', { name: i.name })} /> : <span className="text-fg-4">–</span>}</td>}
      </tr>
    );
  };

  return (
    <Panel
      title="Interfaces"
      live
      stale={stale}
      staleTs={staleTs}
      meta={net ? `${f.count(net.ifaces.length)} + ${f.count(net.veth.count)} veth` : undefined}
      flush
      footer={<span>{t('Utilisation relative to link speed (higher direction). Errors and drops are counters since the interface came up. veth interfaces are not mapped to containers by the server.')}</span>}
    >
      <div className="overflow-x-auto">
        <table className="cc-table" style={{ tableLayout: 'fixed', minWidth: mobile ? '34rem' : tablet ? '48rem' : '62rem' }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '9rem' }}>{t('Name')}</th>
              <th scope="col" style={{ minWidth: '9rem' }}>{t('Belongs to')}</th>
              {showLink && <th scope="col" style={{ width: '6rem' }}>Link</th>}
              <th scope="col" className="r" style={{ width: '7rem' }}>{t('↓ Receive')}</th>
              <th scope="col" className="r" style={{ width: '7rem' }}>{t('↑ Send')}</th>
              <th scope="col" style={{ width: '9rem' }}>{t('Utilisation')}</th>
              {showErr && <th scope="col" className="r" style={{ width: '5rem' }}>{t('Errors')}</th>}
              {showDrops && <th scope="col" className="r" style={{ width: '5.5rem' }}>Drops</th>}
              {showSpark && <th scope="col" style={{ width: '8rem' }}>{t('History')}</th>}
            </tr>
          </thead>
          <tbody>
            {GROUPS.map((g) => {
              const list = groups.get(g.id) ?? [];
              if (g.id !== 'veth' && !list.length) return null;
              const open = !closed.has(g.id);
              const chain = g.id === 'phys' ? list.map((i) => i.name).join(' → ') : null;
              return (
                <Fragment key={g.id}>
                  <tr data-clickable="1" onClick={() => toggle(g.id)}>
                    <td colSpan={g.id === 'veth' && net ? 3 : colCount} style={{ maxWidth: 'none' }} className="bg-bg-2">
                      <span className="flex items-center gap-2">
                        {open ? <ChevronDown className="size-3.5 text-fg-3" /> : <ChevronRight className="size-3.5 text-fg-3" />}
                        <span className="label-micro text-fg-2">{t(g.label)}</span>
                        <span className="num text-xs text-fg-3">{g.id === 'veth' ? `${f.count(net?.veth.count ?? 0)} veth` : f.count(list.length)}</span>
                        {chain && <span className="num truncate text-xs text-fg-3">{chain}</span>}
                      </span>
                    </td>
                    {g.id === 'veth' && net && (
                      <>
                        <td className="r num bg-bg-2">{f.rate(net.veth.rx)}</td>
                        <td className="r num bg-bg-2">{f.rate(net.veth.tx)}</td>
                        <td className="bg-bg-2" colSpan={colCount - 5} style={{ maxWidth: 'none' }}>
                          <span className="text-xs text-fg-3">{t('Total of all container interfaces')}</span>
                        </td>
                      </>
                    )}
                  </tr>
                  {open && g.id !== 'veth' && list.map((i) => row(i))}
                  {open && g.id === 'veth' && (veths ? [...veths].sort((a, b) => (b.rx ?? 0) + (b.tx ?? 0) - ((a.rx ?? 0) + (a.tx ?? 0))).map((i) => row(i, true)) : (
                    <tr>
                      <td colSpan={colCount} className="text-fg-3" style={{ maxWidth: 'none' }}>
                        {t('Loading …')}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function ListeningPanel({ list }: { list: Listen[] | undefined }) {
  const [q, setQ] = useState('');
  const qd = useDebounced(q, 200);
  useLocale();
  const rows = useMemo(() => {
    const ql = qd.trim().toLowerCase();
    return (list ?? []).filter((l) => !ql || `${l.port} ${l.proto} ${l.addr} ${l.owner} ${l.service ?? ''}`.toLowerCase().includes(ql));
  }, [list, qd]);
  const cols: Column<Listen>[] = [
    { key: 'port', header: 'Port', width: '5rem', align: 'right', cell: (l) => <Copyable value={String(l.port)} />, sort: (l) => l.port, mobile: 'primary' },
    { key: 'proto', header: 'Proto', width: '4rem', cell: (l) => <span className="num">{l.proto.toUpperCase()}</span>, sort: (l) => l.proto },
    { key: 'addr', header: t('Address'), width: '10rem', cell: (l) => <Copyable value={l.addr} />, sort: (l) => l.addr, title: (l) => l.addr },
    { key: 'owner', header: t('Owner'), cell: (l) => <span className="text-fg-1">{l.owner}</span>, sort: (l) => l.owner, title: (l) => l.owner, mobile: 'primary' },
    { key: 'svc', header: t('Service'), width: '9rem', cell: (l) => l.service ?? <span className="text-fg-4">–</span>, sort: (l) => l.service },
  ];
  return (
    <Panel
      title={t('Listening ports')}
      live
      meta={
        <span className="num">
          {t('{shown} of {total}', { shown: f.count(rows.length), total: f.count(list?.length ?? 0) })}
        </span>
      }
      actions={<SearchInput value={q} onChange={setQ} placeholder={t('Port, owner …')} className="w-44" />}
      flush
    >
      <DataTable rows={rows} columns={cols} rowKey={(l) => `${l.proto}/${l.port}/${l.addr}/${l.owner}`} initialSort={{ key: 'port', dir: 'asc' }} maxHeight="26rem" dense empty={<EmptyState title={t('No entries match this filter')} onReset={q ? () => setQ('') : undefined} />} />
    </Panel>
  );
}
