// Network Traffic Distribution (net.distribution), spec §7.6: who causes the traffic.
// By containers (topic docker) · VMs (topic vms) · interfaces (topic net); measure "current rate" (live) or
// "volume in range" (/api/traffic, 6 h or more: the widget resolves its own range and shows the range pill, because
// the rate measure has no range). Entries beyond the setting are summed up as "Others". Containers on the host
// network cannot be separated and are counted under "Host" (footer sentence).
import { useMemo } from 'react';
import { PieChart as PieIcon } from 'lucide-react';
import { Pill } from '@/components/ui';
import { echarts, useEChart } from '@/components/ui/charts';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import { t, tn } from '@/i18n';
import * as f from '@/lib/format';
import type { Container, NetData, Vm } from '@/shell/types';
import { historyRange, rangeLabel, rangePillTip, resolveRange, useThrottledTopic } from '../../data';
import type { Availability, AvailabilityInput, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { colorSettings, colorSlots, decimalsSetting, EmptyNone, formatterFor, intervalSetting, rangeSetting, readDecimals, readNumber, readSeriesColor, resolveColor, topN, unitSetting, useFitRows, WidgetSkeleton } from '../common';
import { Body, FootNote, MaybeTip, selectableIfaces, Split, useHeaderExtra, useReportLive, useSeriesColors } from './kit';
import { useTraffic, VOLUME_RANGES } from './traffic';

type By = 'containers' | 'vms' | 'interfaces';
type Measure = 'rate' | 'volume';
const isVolume = (s: Record<string, unknown>) => s.measure === 'volume';
const SLOTS = 8;

const SETTINGS: SettingDef[] = [
  {
    key: 'by',
    tab: 'data',
    section: 'Source',
    label: 'By',
    control: {
      kind: 'segmented',
      options: [
        { value: 'containers', label: 'Containers' },
        { value: 'vms', label: 'VMs' },
        { value: 'interfaces', label: 'Interfaces' },
      ],
    },
    default: 'containers',
  },
  {
    key: 'measure',
    tab: 'data',
    section: 'Source',
    label: 'Measure',
    help: 'Volume needs a range of 6 h or more.',
    control: {
      kind: 'segmented',
      options: [
        { value: 'rate', label: 'Current rate' },
        { value: 'volume', label: 'Volume in range' },
      ],
    },
    default: 'rate',
  },
  { ...rangeSetting(VOLUME_RANGES), when: (s) => isVolume(s) },
  { key: 'entries', tab: 'data', section: 'Content', label: 'Entries', help: 'Further entries are summed up as "Others".', control: { kind: 'stepper', min: 3, max: 20, step: 1 }, default: 8 },
  { ...unitSetting('rate'), when: (s) => !isVolume(s) },
  decimalsSetting(),
  { ...intervalSetting(2000), when: (s) => !isVolume(s) },
  ...colorSettings(
    [
      { key: 'rx', label: 'Download', default: 'role:primary' },
      { key: 'tx', label: 'Upload', default: 'role:secondary' },
    ],
    ['top-list'],
  ),
  ...colorSettings(colorSlots(SLOTS), ['stacked-bar', 'donut']),
];

interface Entry {
  key: string;
  name: string;
  rx: number;
  tx: number;
  others?: number;
}
const total = (e: Entry) => e.rx + e.tx;

/** The topic of the chosen "by" must be usable; interfaces are covered by the generic check of net.ifaces. */
function availability(input: AvailabilityInput): Availability | undefined {
  const id = input.settings.by === 'vms' ? 'vms' : input.settings.by === 'interfaces' ? null : 'docker.api';
  if (!id) return undefined;
  const s = input.sources?.find((x) => x.id === id);
  if (!s) return undefined;
  if (s.state === 'pending') return { state: 'checking' };
  if (s.state === 'unavailable') return { state: 'unavailable', reason: s.reason ?? 'The data source is not available on this server.' };
  if (s.state === 'error') return { state: 'error', reason: s.reason };
  return undefined;
}

function Donut({ entries, colors, fmt, interactive, animate, ariaLabel }: { entries: Entry[]; colors: string[]; fmt: (v: number) => string; interactive: boolean; animate: boolean; ariaLabel: string }) {
  const theme = useChartTheme();
  const option = useMemo(
    () => ({
      animation: animate,
      animationDurationUpdate: animate ? 300 : 0,
      tooltip: {
        show: interactive,
        trigger: 'item',
        transitionDuration: 0,
        backgroundColor: theme.surface3,
        borderWidth: 0,
        padding: [8, 10],
        textStyle: { color: theme.text1 },
        // DOM node with textContent: entry names (containers, VMs) are never parsed as HTML
        formatter: (p: { name: string; value: number; percent: number; color: string }) => {
          const root = document.createElement('div');
          root.className = 'cc-ctip';
          const r = document.createElement('div');
          r.className = 'cc-ctip-r';
          const i = document.createElement('i');
          i.style.background = p.color;
          const s = document.createElement('span');
          s.textContent = p.name;
          const b = document.createElement('b');
          b.textContent = `${fmt(p.value)} · ${f.pct(p.percent)}`;
          r.append(i, s, b);
          root.appendChild(r);
          return root;
        },
      },
      series: [
        {
          type: 'pie',
          radius: ['58%', '88%'],
          center: ['50%', '50%'],
          silent: !interactive,
          avoidLabelOverlap: false,
          label: { show: false },
          labelLine: { show: false },
          itemStyle: { borderColor: theme.surface1, borderWidth: 1.5 },
          emphasis: { scale: interactive, scaleSize: 3 },
          data: entries.map((e, i) => ({ name: e.name, value: total(e), itemStyle: { color: colors[i] } })),
        },
      ],
    }),
    [entries, colors, theme, interactive, animate, fmt],
  );
  const { ref } = useEChart(option as echarts.EChartsCoreOption, [option]);
  return <div ref={ref} role="img" aria-label={ariaLabel} className="h-full min-h-16 w-full" />;
}

function Distribution({ settings, variant, range, interactive, setLive, setHeaderExtra }: WidgetRenderProps) {
  const by: By = settings.by === 'vms' || settings.by === 'interfaces' ? settings.by : 'containers';
  const measure: Measure = isVolume(settings) ? 'volume' : 'rate';
  const res = resolveRange(VOLUME_RANGES, historyRange(range), settings.range);
  const volRange = measure === 'volume' ? res.range : null;
  const tr = useTraffic(volRange);
  const docker = useThrottledTopic<{ containers: Container[] }>(by === 'containers' ? 'docker' : '__none', settings.interval);
  const vms = useThrottledTopic<{ vms: Vm[] }>(by === 'vms' && measure === 'rate' ? 'vms' : '__none', settings.interval);
  const net = useThrottledTopic<NetData>(by === 'interfaces' && measure === 'rate' ? 'net' : '__none', settings.interval);
  const theme = useChartTheme();
  const [rxCol, txCol] = useSeriesColors(settings, [
    { key: 'rx', def: 'role:primary' },
    { key: 'tx', def: 'role:secondary' },
  ]);
  const entriesMax = readNumber(settings.entries, 8, 3, 20);
  const [fitRef, fits] = useFitRows(1.875, variant === 'top-list' || !variant);
  const liveTs = measure === 'rate' ? (by === 'containers' ? docker.ts : by === 'vms' ? vms.ts : net.ts) : null;
  useReportLive(setLive, measure === 'rate', measure === 'rate' ? liveTs : tr.ts, measure === 'rate' ? (by === 'vms' ? 10_000 : 2000) : undefined);

  // Range pill only where a range applies (volume) and it differs from the dashboard range.
  const pillSig = measure === 'volume' && res.adjusted ? `${res.range}|${res.cause}|${range}` : '';
  useHeaderExtra(
    setHeaderExtra,
    pillSig ? (
      <MaybeTip interactive={interactive} content={rangePillTip(res, historyRange(range))}>
        <span>
          <Pill tone="off" icon={false}>
            {rangeLabel(res.range)}
          </Pill>
        </span>
      </MaybeTip>
    ) : null,
    pillSig,
  );

  const hostNet = useMemo(() => {
    if (by !== 'containers') return [];
    if (measure === 'volume') return tr.data?.hostNetContainers ?? [];
    return (docker.data?.containers ?? []).filter((c) => c.netShared && c.state === 'running').map((c) => c.name);
  }, [by, measure, tr.data, docker.data]);

  const all = useMemo<Entry[] | undefined>(() => {
    let list: Entry[] | undefined;
    if (measure === 'volume') {
      if (!tr.data) return undefined;
      if (by === 'interfaces') list = tr.data.perIface.filter((p) => p.name !== 'tunl0').map((p) => ({ key: p.name, name: p.name, rx: p.rx ?? 0, tx: p.tx ?? 0 }));
      else list = tr.data.consumers.filter((c) => c.kind === (by === 'vms' ? 'vm' : 'container')).map((c) => ({ key: c.name, name: c.name, rx: c.rx ?? 0, tx: c.tx ?? 0 }));
    } else if (by === 'containers') {
      if (!docker.data) return undefined;
      list = docker.data.containers.filter((c) => c.state === 'running' && !c.netShared).map((c) => ({ key: c.name, name: c.name, rx: c.netRx ?? 0, tx: c.netTx ?? 0 }));
    } else if (by === 'vms') {
      if (!vms.data) return undefined;
      list = vms.data.vms.filter((v) => v.running).map((v) => ({ key: v.name, name: v.name, rx: v.netRx ?? 0, tx: v.netTx ?? 0 }));
    } else {
      if (!net.data) return undefined;
      list = selectableIfaces(net.data).map((i) => ({ key: i.name, name: i.name, rx: i.rx ?? 0, tx: i.tx ?? 0 }));
    }
    return list.filter((e) => total(e) > 0).sort((a, b) => total(b) - total(a));
  }, [measure, by, tr.data, docker.data, vms.data, net.data]);

  const isList = variant === 'top-list' || !variant;
  const cap = isList ? Math.max(1, Math.min(entriesMax, fits || entriesMax)) : entriesMax;
  const { shown } = useMemo(
    () =>
      topN(all ?? [], cap, (rest) => ({
        key: '__others',
        name: t('Others ({n})', { n: f.count(rest.length) }),
        rx: rest.reduce((a, e) => a + e.rx, 0),
        tx: rest.reduce((a, e) => a + e.tx, 0),
        others: rest.length,
      })),
    [all, cap],
  );
  const slotColors = useMemo(() => shown.map((e, i) => (e.others ? theme.text4 : resolveColor(readSeriesColor(settings, String(i + 1), i), theme, i))), [shown, settings, theme]);

  const decimals = readDecimals(settings.decimals);
  const unit = settings.unit;
  const fmt = useMemo(() => {
    const rate = formatterFor('rate', { unit, decimals }).text;
    return (v: number) => (measure === 'volume' ? f.join(volParts(v, decimals)) : rate(v));
  }, [measure, decimals, unit]);
  const sum = (all ?? []).reduce((a, e) => a + total(e), 0);

  const footer =
    by === 'containers' && hostNet.length ? (
      <FootNote>
        {tn(hostNet.length, '{names} uses the host network. Its traffic cannot be separated from the host and is counted under "Host".', '{names} use the host network. Their traffic cannot be separated from the host and is counted under "Host".', { names: hostNet.join(', ') })}
      </FootNote>
    ) : null;

  if (!all) return <WidgetSkeleton shape={isList ? 'list' : 'chart'} />;
  if (!all.length)
    return (
      <Body>
        <EmptyNone title={measure === 'volume' ? t('No data in this time range') : t('No traffic at the moment')} />
        {footer}
      </Body>
    );

  if (variant === 'stacked-bar' || variant === 'donut') {
    const legend = (
      <ul className="flex min-h-0 flex-col overflow-hidden">
        {shown.map((e, i) => (
          <li key={e.key} className="grid h-[1.625rem] grid-cols-[0.625rem_minmax(0,1fr)_auto_2.75rem] items-center gap-x-2 text-xs">
            <span className="size-2.5 rounded-[2px]" style={{ background: slotColors[i] }} />
            <span className={`truncate ${e.others ? 'text-fg-3' : 'text-fg-1'}`}>{e.name}</span>
            <span className="num text-right text-fg-1">{fmt(total(e))}</span>
            <span className="num text-right text-fg-3">{f.pct(sum ? (total(e) / sum) * 100 : null)}</span>
          </li>
        ))}
      </ul>
    );
    if (variant === 'donut') {
      return (
        <Body>
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-3 @max-[22rem]:grid-cols-1 @max-[22rem]:grid-rows-[minmax(0,1fr)_auto]">
            <div className="relative h-full min-h-0">
              <Donut entries={shown} colors={slotColors} fmt={fmt} interactive={interactive} animate={settings.animate !== false && !reducedMotion()} ariaLabel={t('Traffic distribution, total {total}', { total: fmt(sum) })} />
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="num text-sm text-fg-1">{fmt(sum)}</span>
              </div>
            </div>
            <div className="min-h-0 overflow-hidden @max-[22rem]:max-h-[6.5rem]">{legend}</div>
          </div>
          {footer}
        </Body>
      );
    }
    return (
      <Body>
        <div className="flex flex-none items-baseline justify-between gap-2">
          <span className="label-micro">{t('Total')}</span>
          <span className="num text-sm text-fg-1">{fmt(sum)}</span>
        </div>
        <Split interactive={interactive} height="0.75rem" className="mt-1.5 flex-none" parts={shown.map((e, i) => ({ value: total(e), color: slotColors[i], label: `${e.name} · ${fmt(total(e))}` }))} />
        <div className="mt-2 min-h-0 flex-1 overflow-hidden">{legend}</div>
        {footer}
      </Body>
    );
  }

  // Top list with ↓ / ↑ split bar
  const top = Math.max(1e-9, ...shown.filter((e) => !e.others).map(total));
  return (
    <Body>
      <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
        <ul>
          {shown.map((e, i) => {
            const v = total(e);
            return (
              <li key={e.key} className="grid h-[1.875rem] grid-cols-[1rem_minmax(0,1fr)_minmax(3rem,32%)_auto_2.75rem] items-center gap-x-2.5 text-sm @max-[20rem]:grid-cols-[1rem_minmax(0,1fr)_minmax(2.5rem,28%)_auto]">
                <span className="num text-right text-xs text-fg-3">{e.others ? '·' : i + 1}</span>
                <span className={`truncate ${e.others ? 'text-fg-3' : 'text-fg-1'}`}>{e.name}</span>
                <span className="min-w-0" style={{ width: `${Math.max(4, Math.min(100, (v / top) * 100))}%` }}>
                  <Split
                    interactive={interactive}
                    parts={[
                      { value: e.rx, color: rxCol, label: `↓ ${fmt(e.rx)}` },
                      { value: e.tx, color: txCol, label: `↑ ${fmt(e.tx)}` },
                    ]}
                  />
                </span>
                <span className="num text-right text-xs text-fg-1">{fmt(v)}</span>
                <span className="num text-right text-xs text-fg-3 @max-[20rem]:hidden">{f.pct(sum ? (v / sum) * 100 : null)}</span>
              </li>
            );
          })}
        </ul>
      </div>
      {footer}
    </Body>
  );
}

/** Volume parts with the Decimals setting (bytes, base 1000). */
function volParts(v: number, d: 0 | 1 | 2 | 'auto'): f.Parts {
  if (d === 'auto') return f.sizeParts(v);
  const units = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let x = Math.abs(v);
  let i = 0;
  while (x >= 1000 && i < units.length - 1) {
    x /= 1000;
    i++;
  }
  return { value: d === 0 ? f.int(x) : f.dec(x, d), unit: units[i] };
}

export const netDistribution: WidgetType = {
  type: 'net.distribution',
  category: 'network',
  name: 'Network Traffic Distribution',
  description: 'Who causes the traffic: containers, VMs or interfaces.',
  icon: PieIcon,
  size: { w: 5, h: 4, minW: 4, minH: 3 },
  mobileH: 4,
  variants: [
    { value: 'top-list', label: 'Top list with ↓ / ↑ split bar' },
    { value: 'stacked-bar', label: 'Stacked bar' },
    { value: 'donut', label: 'Donut' },
  ],
  settings: SETTINGS,
  sources: ['net.ifaces'],
  sourceLabel: 'network traffic',
  intervalMs: 2000,
  availability,
  defaultLink: '/traffic',
  keywords: ['distribution', 'top', 'consumers', 'containers', 'vms', 'traffic', 'volume', 'donut'],
  Component: Distribution,
};
