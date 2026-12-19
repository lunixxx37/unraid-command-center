// Network Errors (net.errors), spec §7.6: receive / send errors and drops of interfaces.
// Limited source: the interfaces report cumulative counters only and no rate history is recorded; the footer
// says so. "Since this dashboard was opened" subtracts the counters seen when the widget mounted.
import { useMemo, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import type { Iface, NetData } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, EmptyNone, intervalSetting, ListRow, MoreLine, NotFoundBlock, SubLine, useFitRows, WidgetSkeleton } from '../common';
import { Body, FootNote, IFACES_SETTING, readSelection, useReportLive } from './kit';

const SETTINGS: SettingDef[] = [
  IFACES_SETTING,
  {
    key: 'count',
    tab: 'data',
    section: 'Counting',
    label: 'Count',
    control: {
      kind: 'segmented',
      options: [
        { value: 'boot', label: 'Since boot' },
        { value: 'opened', label: 'Since this dashboard was opened' },
      ],
    },
    default: 'boot',
  },
  intervalSetting(2000),
];

interface Counts {
  rxErrs: number;
  txErrs: number;
  rxDrop: number;
  txDrop: number;
}
const ZERO: Counts = { rxErrs: 0, txErrs: 0, rxDrop: 0, txDrop: 0 };
const AUTO_KINDS = new Set(['physical', 'bond', 'bridge', 'docker-bridge', 'vm']);

function Errors({ settings, variant, size, setLive }: WidgetRenderProps) {
  const { data: net, ts } = useThrottledTopic<NetData>('net', settings.interval);
  const sinceOpened = settings.count === 'opened';
  // Baselines per interface: the first counters seen after mounting (a counter reset counts from zero again).
  const base = useRef<Record<string, Counts>>({});
  const [openedAt] = useState(() => Date.now());
  useReportLive(setLive, true, ts, 2000);
  const [fitRef, fits] = useFitRows();

  const counts = (i: Iface): Counts => {
    const b = (base.current[i.name] ??= { rxErrs: i.rxErrs, txErrs: i.txErrs, rxDrop: i.rxDrop, txDrop: i.txDrop });
    if (!sinceOpened) return i;
    const d = (now: number, was: number) => (now >= was ? now - was : now);
    return { rxErrs: d(i.rxErrs, b.rxErrs), txErrs: d(i.txErrs, b.txErrs), rxDrop: d(i.rxDrop, b.rxDrop), txDrop: d(i.txDrop, b.txDrop) };
  };

  const selected = readSelection(settings.ifaces);
  const list = useMemo(() => {
    if (!net) return [];
    if (selected) return selected.map((n) => ({ name: n, iface: net.ifaces.find((i) => i.name === n) }));
    if (variant === 'list-per-interface') return net.ifaces.filter((i) => AUTO_KINDS.has(i.kind)).map((i) => ({ name: i.name, iface: i as Iface | undefined }));
    const main = net.main ?? net.ifaces.find((i) => i.kind === 'physical')?.name;
    return main ? [{ name: main, iface: net.ifaces.find((i) => i.name === main) }] : [];
  }, [net, selected?.join('|'), variant]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!net) return <WidgetSkeleton shape={variant === 'list-per-interface' ? 'list' : 'value'} />;
  const foot = <FootNote>{sinceOpened ? t('Counted since {time}. No rate history is recorded.', { time: f.timeShort(openedAt) }) : t('Counters since the interface came up. No rate history is recorded.')}</FootNote>;
  const showFoot = size.h >= 2 || size.w >= 3;

  if (variant === 'list-per-interface') {
    if (!list.length) return <EmptyNone title={t('No interfaces selected')} />;
    const room = fits;
    const n = list.length > room ? Math.max(0, room - 1) : room;
    return (
      <Body>
        <div className="grid h-6 flex-none grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-x-2.5 text-2xs font-medium tracking-wide text-fg-3 uppercase">
          <span>{t('Name')}</span>
          <span className="text-right">{t('Errors')}</span>
          <span className="text-right">Drops</span>
        </div>
        <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
          <ul>
            {list.slice(0, n).map(({ name, iface }) => {
              const c = iface ? counts(iface) : null;
              const e = c ? c.rxErrs + c.txErrs : null;
              const dr = c ? c.rxDrop + c.txDrop : null;
              return (
                <li key={name} className="grid h-[1.875rem] grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-x-2.5 text-sm">
                  <span className="num truncate text-fg-1">{iface ? name : t('{name} · missing', { name })}</span>
                  <span className={`num text-right ${e ? 'text-warn-fg' : 'text-fg-2'}`}>{f.count(e)}</span>
                  <span className="num text-right text-fg-2">{f.count(dr)}</span>
                </li>
              );
            })}
          </ul>
          <MoreLine n={list.length - n} />
        </div>
        {showFoot && foot}
      </Body>
    );
  }

  if (!list.length) return <EmptyNone title={t('No interfaces selected')} />;
  const present = list.filter((x) => x.iface);
  if (!present.length) return <NotFoundBlock name={list.map((x) => x.name).join(', ')} />;
  const sum = present.reduce<Counts>((a, x) => {
    const c = counts(x.iface!);
    return { rxErrs: a.rxErrs + c.rxErrs, txErrs: a.txErrs + c.txErrs, rxDrop: a.rxDrop + c.rxDrop, txDrop: a.txDrop + c.txDrop };
  }, ZERO);
  const errs = sum.rxErrs + sum.txErrs;
  const drops = sum.rxDrop + sum.txDrop;
  return (
    <Body>
      <div className="label-micro flex-none truncate">{present.map((x) => x.name).join(' · ')}</div>
      <div className="grid min-h-0 flex-1 grid-cols-2 items-end gap-x-4">
        <div className="min-w-0">
          <div className="text-xs text-fg-3">{t('Errors')}</div>
          <BigValue value={errs} quantity="count" tone={errs > 0 ? 'warn' : undefined} />
          <SubLine className="@max-[14rem]:hidden" parts={[`↓ ${f.count(sum.rxErrs)}`, `↑ ${f.count(sum.txErrs)}`]} />
        </div>
        <div className="min-w-0">
          <div className="text-xs text-fg-3">Drops</div>
          <BigValue value={drops} quantity="count" />
          <SubLine className="@max-[14rem]:hidden" parts={[`↓ ${f.count(sum.rxDrop)}`, `↑ ${f.count(sum.txDrop)}`]} />
        </div>
      </div>
      {showFoot && foot}
    </Body>
  );
}

export const netErrors: WidgetType = {
  type: 'net.errors',
  category: 'network',
  name: 'Network Errors',
  description: 'Errors and drops of interfaces.',
  icon: TriangleAlert,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: 'counters', label: 'Counters (errors · drops)' },
    { value: 'list-per-interface', label: 'List per interface' },
  ],
  settings: SETTINGS,
  sources: ['net.ifaces'],
  sourceLabel: 'network interfaces',
  intervalMs: 2000,
  defaultLink: '/network',
  keywords: ['errors', 'drops', 'packets', 'interface', 'network'],
  Component: Errors,
};
