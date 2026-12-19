// Network Interfaces (net.ifaces), spec §7.6: state and rates of the interfaces.
// Variants: table · cards · compact list. Kinds: physical (adapters, bonds), bridge, Docker, VM. Container
// interfaces (veth) exist only in the /api/network snapshot: with the option on, they are polled every 10 s and
// marked "10 s" instead of the live mark. Virtual interfaces have no link speed and show "–" for utilisation.
import { useMemo, useRef } from 'react';
import { Network } from 'lucide-react';
import { Bar, Sparkline } from '@/components/ui';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import type { Iface, NetData } from '@/shell/types';
import type { NetResp } from '@/pages/network/types';
import { useSharedApi, useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { EmptyNone, formatterFor, intervalSetting, ListRow, MoreLine, readStrings, unitSetting, useFitRows, WidgetSkeleton } from '../common';
import { Body, ifaceOwner, linkLabel, MaybeTip, useElementSize, useReportLive } from './kit';

type Kind = 'physical' | 'bridge' | 'docker' | 'vm';
type Col = 'link' | 'rx' | 'tx' | 'util' | 'errors' | 'drops' | 'spark';

const KINDS: Kind[] = ['physical', 'bridge', 'docker', 'vm'];
const COLS: Col[] = ['link', 'rx', 'tx', 'util', 'errors', 'drops', 'spark'];
const VETH_MS = 10_000;

const SETTINGS: SettingDef[] = [
  {
    key: 'kinds',
    tab: 'data',
    section: 'Source',
    label: 'Kinds',
    control: {
      kind: 'multi',
      options: [
        { value: 'physical', label: 'Physical' },
        { value: 'bridge', label: 'Bridge' },
        { value: 'docker', label: 'Docker' },
        { value: 'vm', label: 'VM' },
      ],
    },
    default: [...KINDS],
  },
  { key: 'veth', tab: 'data', section: 'Source', label: 'Include container interfaces', help: 'Container interfaces (veth) are polled every 10 s and marked "10 s".', control: { kind: 'toggle' }, default: false },
  {
    key: 'columns',
    tab: 'data',
    section: 'Columns',
    label: 'Columns',
    help: 'Columns that do not fit the width are left out, the last ones first.',
    control: {
      kind: 'multi',
      options: [
        { value: 'link', label: 'Link' },
        { value: 'rx', label: '↓ Receive' },
        { value: 'tx', label: '↑ Send' },
        { value: 'util', label: 'Utilisation' },
        { value: 'errors', label: 'Errors' },
        { value: 'drops', label: 'Drops' },
        { value: 'spark', label: 'History' },
      ],
    },
    default: ['link', 'rx', 'tx', 'util'],
    when: (_s, v) => v === 'table' || !v,
  },
  unitSetting('rate'),
  intervalSetting(2000),
];

function kindOf(i: Iface): Kind | 'veth' | null {
  if (i.kind === 'physical' || i.kind === 'bond') return 'physical';
  if (i.kind === 'bridge') return 'bridge';
  if (i.kind === 'docker-bridge') return 'docker';
  if (i.kind === 'vm') return 'vm';
  if (i.kind === 'container') return 'veth';
  return null;
}
const ORDER: Record<string, number> = { physical: 0, bridge: 1, docker: 2, vm: 3, veth: 4 };

/** Column widths in rem; columns are dropped from the end of the priority list until the row fits. */
const WIDTH: Record<Col | 'name' | 'owner', number> = { name: 7, owner: 8, link: 5, rx: 6, tx: 6, util: 7.5, errors: 4.5, drops: 4.5, spark: 6 };
const PRIORITY: (Col | 'owner')[] = ['rx', 'tx', 'util', 'owner', 'link', 'errors', 'drops', 'spark'];

/** Live buffer of receive + send per interface for the history column. */
function useBuffers(net: NetData | undefined, ts: number | null, enabled: boolean): Record<string, (number | null)[]> {
  const buf = useRef<{ ts: number | null; data: Record<string, (number | null)[]> }>({ ts: null, data: {} });
  if (enabled && net && ts !== null && ts !== buf.current.ts) {
    const next: Record<string, (number | null)[]> = {};
    for (const i of net.ifaces) next[i.name] = [...(buf.current.data[i.name] ?? []), i.rx === null ? null : i.rx + (i.tx ?? 0)].slice(-60);
    buf.current = { ts, data: next };
  }
  return buf.current.data;
}

interface Row {
  i: Iface;
  veth: boolean;
}

function Ifaces({ settings, variant, interactive, setLive }: WidgetRenderProps) {
  const { data: net, ts } = useThrottledTopic<NetData>('net', settings.interval);
  const withVeth = settings.veth === true;
  const rest = useSharedApi<NetResp>(withVeth ? '/network' : null, VETH_MS);
  const kinds = useMemo(() => {
    const k = readStrings(settings.kinds).filter((x): x is Kind => (KINDS as string[]).includes(x));
    return new Set<Kind>(k.length ? k : KINDS);
  }, [settings.kinds]);
  const cols = useMemo(() => {
    const c = readStrings(settings.columns).filter((x): x is Col => (COLS as string[]).includes(x));
    return c.length || Array.isArray(settings.columns) ? c : (['link', 'rx', 'tx', 'util'] as Col[]);
  }, [settings.columns]);
  const isTable = variant === 'table' || !variant;
  const bufs = useBuffers(net, ts, isTable && cols.includes('spark'));
  const fmt = formatterFor('rate', settings);
  const [sizeRef, box] = useElementSize();
  const [fitRef, fits] = useFitRows();
  useReportLive(setLive, true, ts, 2000);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = (net?.ifaces ?? [])
      .filter((i) => {
        const k = kindOf(i);
        return k !== null && k !== 'veth' && kinds.has(k);
      })
      .map((i) => ({ i, veth: false }));
    out.sort((a, b) => (ORDER[kindOf(a.i) ?? ''] ?? 9) - (ORDER[kindOf(b.i) ?? ''] ?? 9) || (a.i.name === net?.main ? -1 : b.i.name === net?.main ? 1 : a.i.name.localeCompare(b.i.name, undefined, { numeric: true })));
    if (withVeth) {
      const veths = (rest.data?.ifaces ?? []).filter((i) => i.kind === 'container').sort((a, b) => (b.rx ?? 0) + (b.tx ?? 0) - ((a.rx ?? 0) + (a.tx ?? 0)));
      out.push(...veths.map((i) => ({ i, veth: true })));
    }
    return out;
  }, [net, kinds, withVeth, rest.data]);

  if (!net) return <WidgetSkeleton shape="list" rows={5} />;
  if (!rows.length) return <EmptyNone title={t('No interfaces of the chosen kinds')} />;

  const tenS = (
    <MaybeTip interactive={interactive} content={t('Container interfaces are polled every 10 s.')}>
      <span className="num flex-none rounded-full border border-line-2 px-1.5 text-2xs leading-4 text-fg-3">10 s</span>
    </MaybeTip>
  );
  const util = (i: Iface) =>
    i.speedMbit && i.util !== null ? (
      <span className="flex min-w-0 items-center gap-2">
        <Bar value={i.util} warn={70} crit={90} className="min-w-6 flex-1" />
        <span className="num w-11 flex-none text-right text-xs text-fg-1">{f.pct(i.util, true)}</span>
      </span>
    ) : (
      <MaybeTip interactive={interactive} content={t('virtual, no link speed')}>
        <span className="text-fg-4">{f.DASH}</span>
      </MaybeTip>
    );

  if (variant === 'compact-list') {
    const room = fits;
    const n = rows.length > room ? Math.max(0, room - 1) : room;
    return (
      <div ref={fitRef} className="flex h-full min-h-0 flex-col overflow-hidden">
        <ul>
          {rows.slice(0, n).map(({ i, veth }) => (
            <ListRow key={i.name} name={<span className="num">{i.name}</span>} meta={veth ? undefined : ifaceOwner(i, net.main)} value={<span className="text-xs">{`↓ ${fmt.text(i.rx)} · ↑ ${fmt.text(i.tx)}`}</span>} aside={veth ? tenS : undefined} />
          ))}
        </ul>
        <MoreLine n={rows.length - n} />
      </div>
    );
  }

  if (variant === 'cards') {
    const perRow = Math.max(1, Math.floor((box.w + 0.5) / 11.5));
    const lines = Math.max(1, Math.floor((box.h + 0.5) / 5));
    const cap = perRow * lines;
    const shown = rows.length > cap ? rows.slice(0, Math.max(1, cap - 1)) : rows;
    return (
      <div ref={sizeRef} className="h-full min-h-0 overflow-hidden">
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}>
          {shown.map(({ i, veth }) => (
            <div key={i.name} className="cc-panel-inset flex h-[4.5rem] min-w-0 flex-col justify-between px-2.5 py-2">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="num truncate text-sm text-fg-1">{i.name}</span>
                <span className="truncate text-2xs text-fg-3">{veth ? t('Container') : ifaceOwner(i, net.main)}</span>
                <span className="ml-auto flex-none">{veth ? tenS : <span className="num text-2xs text-fg-3">{linkLabel(i.speedMbit) ?? t('virtual')}</span>}</span>
              </div>
              <div className="num flex gap-3 text-xs text-fg-2">
                <span>↓ {fmt.text(i.rx)}</span>
                <span>↑ {fmt.text(i.tx)}</span>
              </div>
              <div className="text-xs">{util(i)}</div>
            </div>
          ))}
          {shown.length < rows.length && <div className="flex h-[4.5rem] items-center justify-center text-xs text-fg-3">{t('{n} more', { n: rows.length - shown.length })}</div>}
        </div>
      </div>
    );
  }

  // Table: columns by priority until the width is used up
  let used = WIDTH.name;
  const visible = new Set<Col | 'owner'>();
  for (const c of PRIORITY) {
    if (c !== 'owner' && !cols.includes(c)) continue;
    if (box.w && used + WIDTH[c] > box.w) continue;
    used += WIDTH[c];
    visible.add(c);
  }
  const order: (Col | 'owner')[] = ['owner', 'link', 'rx', 'tx', 'util', 'errors', 'drops', 'spark'];
  const shownCols = order.filter((c) => visible.has(c));
  const template = [`minmax(${WIDTH.name}rem,1fr)`, ...shownCols.map((c) => (c === 'owner' ? `minmax(0,1.2fr)` : `${WIDTH[c]}rem`))].join(' ');
  const head: Record<Col | 'owner', string> = { owner: t('Belongs to'), link: 'Link', rx: t('↓ Receive'), tx: t('↑ Send'), util: t('Utilisation'), errors: t('Errors'), drops: 'Drops', spark: t('History') };
  const right = new Set<string>(['rx', 'tx', 'errors', 'drops']);
  const room = Math.max(0, fits);
  const n = rows.length > room ? Math.max(0, room - 1) : room;
  const cell = (c: Col | 'owner', { i, veth }: Row) => {
    switch (c) {
      case 'owner':
        return <span className="truncate text-fg-2">{veth ? t('Container') : ifaceOwner(i, net.main)}</span>;
      case 'link':
        return <span className="truncate text-fg-2">{linkLabel(i.speedMbit) ?? <span className="text-fg-3">{t('virtual')}</span>}</span>;
      case 'rx':
        return <span className="num truncate text-fg-1">{fmt.text(i.rx)}</span>;
      case 'tx':
        return <span className="num truncate text-fg-1">{fmt.text(i.tx)}</span>;
      case 'util':
        return util(i);
      case 'errors': {
        const e = i.rxErrs + i.txErrs;
        return <span className={`num ${e ? 'text-warn-fg' : 'text-fg-2'}`}>{f.count(e)}</span>;
      }
      case 'drops':
        return <span className="num text-fg-2">{f.count(i.rxDrop + i.txDrop)}</span>;
      case 'spark':
        return veth || !bufs[i.name] ? <span className="text-fg-4">{f.DASH}</span> : <Sparkline data={bufs[i.name]} color={1} height={1.25} ariaLabel={t('Rate {name}', { name: i.name })} />;
    }
  };
  return (
    <Body>
      <div ref={sizeRef} className="flex h-full min-h-0 flex-col">
        <div className="grid h-[1.875rem] flex-none items-center gap-x-3 border-b border-line-2 text-2xs font-medium tracking-wide text-fg-3 uppercase" style={{ gridTemplateColumns: template }}>
          <span className="truncate">{t('Name')}</span>
          {shownCols.map((c) => (
            <span key={c} className={`truncate ${right.has(c) ? 'text-right' : ''}`}>
              {head[c]}
            </span>
          ))}
        </div>
        <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
          {rows.slice(0, n).map((r) => (
            <div key={r.i.name} className={`grid h-[1.875rem] items-center gap-x-3 border-b border-line-1 text-sm ${interactive ? 'hover:bg-surface-2' : ''}`} style={{ gridTemplateColumns: template }}>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className={`num truncate text-fg-1 ${r.veth ? 'pl-2' : ''}`}>{r.i.name}</span>
                {r.veth && tenS}
              </span>
              {shownCols.map((c) => (
                <span key={c} className={`flex min-w-0 ${right.has(c) ? 'justify-end' : ''}`}>
                  {cell(c, r)}
                </span>
              ))}
            </div>
          ))}
          <MoreLine n={rows.length - n} />
        </div>
      </div>
    </Body>
  );
}

export const netIfaces: WidgetType = {
  type: 'net.ifaces',
  category: 'network',
  name: 'Network Interfaces',
  description: 'State and rates of the interfaces.',
  icon: Network,
  size: { w: 6, h: 4, minW: 4, minH: 3 },
  mobileH: 4,
  variants: [
    { value: 'table', label: 'Table' },
    { value: 'cards', label: 'Cards' },
    { value: 'compact-list', label: 'Compact list' },
  ],
  settings: SETTINGS,
  sources: ['net.ifaces'],
  sourceLabel: 'network interfaces',
  intervalMs: 2000,
  defaultLink: '/network',
  keywords: ['interfaces', 'nic', 'bridge', 'docker', 'vm', 'veth', 'link', 'utilisation'],
  Component: Ifaces,
};
