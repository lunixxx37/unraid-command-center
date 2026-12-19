// Information Card `gen.info` (spec §7.10, G6): one labelled value from a fixed, curated list (CPU, memory, CPU
// temperature, CPU power, disk temperature and fill per disk, container memory, receive / send rate, latency,
// packet loss) or a static text. Variants: Value · Value with sparkline (last hour) · Static text.
// A chosen subject (disk, container, interface, ping target) that does not exist shows "Not found: <name>".
import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { Sparkline } from '@/components/ui';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { Container, CpuData, Disk, MemData, NetData, PingState, StorageData } from '@/shell/types';
import { useSharedHistory } from '../../data/history';
import { intervalMs, useThrottledTopic } from '../../data/throttle';
import { NotFoundBlock, WidgetSkeleton } from '../common/blocks';
import { readDecimals, type Quantity } from '../common/format';
import { decimalsSetting, intervalSetting, readEnum, SECTION, thresholdSetting, unitSetting } from '../common/settings';
import { thresholdTone, useThresholds } from '../common/thresholds';
import { BigValue, StatLayout, SubLine } from '../common/values';
import type { Option, OptionsContext, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { cssColor, useLiveReport } from './runtime';
import { subjectAvailability } from './StatusIndicator';

export type MetricId = 'static' | 'cpu' | 'memory' | 'cpu-temp' | 'cpu-power' | 'disk-temp' | 'disk-fill' | 'container-mem' | 'rx' | 'tx' | 'latency' | 'loss';
type SubjectKey = 'disk' | 'container' | 'iface' | 'target';
const AUTO = 'auto';

interface Reading {
  value: number | null;
  /** subject actually shown (data name) */
  name?: string;
  /** alert rule metric for the default thresholds */
  rule?: string;
  /** own thresholds of the subject (disk warn / crit %) */
  own?: { warn?: number; crit?: number };
  /** automatic sub-line */
  sub?: string;
  /** reason when the value cannot be measured, e.g. "spun down" */
  na?: string;
  /** history key of the shown subject */
  key?: string | null;
}

interface MetricDef {
  id: MetricId;
  label: string;
  topic: string;
  /** source interval in ms */
  intervalMs: number;
  quantity: Quantity;
  /** /api/sources id */
  source?: string;
  subject?: SubjectKey;
  unitKey?: 'unit' | 'rateUnit';
  percent?: boolean;
  /** null payload = loading; 'missing' = the chosen subject does not exist */
  read: (payload: any, subject: string) => Reading | 'missing' | null;
}

const histKey = (k: string) => (/^[\w.:\- /]{1,120}$/.test(k) ? k : null);

const pickDisk = (st: StorageData | undefined, subject: string, score: (d: Disk) => number | null): Disk | 'missing' | null => {
  if (!st?.disks) return null;
  if (subject && subject !== AUTO) return st.disks.find((d) => d.name === subject) ?? 'missing';
  let best: Disk | null = null;
  let bs = -Infinity;
  for (const d of st.disks) {
    const s = score(d);
    if (s !== null && s > bs) {
      bs = s;
      best = d;
    }
  }
  return best ?? st.disks[0] ?? 'missing';
};
const fillPct = (d: Disk) => (d.fsSize && d.fsUsed !== null && d.fsSize > 0 ? (d.fsUsed / d.fsSize) * 100 : null);

const METRICS: MetricDef[] = [
  { id: 'static', label: 'Static text', topic: '__none', intervalMs: 0, quantity: 'number', read: () => ({ value: null }) },
  {
    id: 'cpu',
    label: 'CPU',
    topic: 'cpu',
    intervalMs: 2000,
    quantity: 'percent',
    source: 'cpu',
    percent: true,
    read: (c: CpuData | undefined) => (c ? { value: c.total, rule: 'cpu.total', key: 'cpu.total', sub: c.load ? t('Load {n}', { n: f.dec(c.load[0], 2) }) : undefined } : null),
  },
  {
    id: 'memory',
    label: 'Memory',
    topic: 'mem',
    intervalMs: 2000,
    quantity: 'percent',
    source: 'mem',
    percent: true,
    read: (m: MemData | undefined) => (m ? { value: m.usedPct, rule: 'mem.usedPct', key: 'mem.usedPct', sub: t('{used} of {total}', { used: f.ram(m.used), total: f.ram(m.total) }) } : null),
  },
  {
    id: 'cpu-temp',
    label: 'CPU temperature',
    topic: 'cpu',
    intervalMs: 2000,
    quantity: 'temp',
    source: 'sensors',
    unitKey: 'unit',
    read: (c: CpuData | undefined) => (c ? { value: c.temp.package, rule: 'cpu.temp', key: 'cpu.temp', sub: t('CPU package') } : null),
  },
  {
    id: 'cpu-power',
    label: 'CPU power',
    topic: 'cpu',
    intervalMs: 2000,
    quantity: 'power',
    source: 'power.rapl',
    read: (c: CpuData | undefined) => (c ? { value: c.power?.pkgW ?? null, key: 'power.pkg', sub: t('CPU package'), na: c.power?.pkgW == null ? t('not measurable') : undefined } : null),
  },
  {
    id: 'disk-temp',
    label: 'Disk temperature',
    topic: 'storage',
    intervalMs: 3000,
    quantity: 'temp',
    source: 'storage.emhttp',
    subject: 'disk',
    unitKey: 'unit',
    read: (st: StorageData | undefined, subject) => {
      const d = pickDisk(st, subject, (x) => (x.spundown ? null : x.temp));
      if (d === null || d === 'missing') return d;
      return { value: d.spundown ? null : d.temp, name: d.name, rule: d.kind === 'flash' ? undefined : `disk.temp.${d.kind}`, key: histKey(`disk.${d.name}.temp`), sub: d.name, na: d.spundown ? t('spun down') : d.temp === null ? t('no temperature sensor') : undefined };
    },
  },
  {
    id: 'disk-fill',
    label: 'Disk fill',
    topic: 'storage',
    intervalMs: 3000,
    quantity: 'percent',
    source: 'storage.emhttp',
    subject: 'disk',
    percent: true,
    read: (st: StorageData | undefined, subject) => {
      const d = pickDisk(st, subject, fillPct);
      if (d === null || d === 'missing') return d;
      const pct = fillPct(d);
      return {
        value: pct,
        name: d.name,
        rule: 'disk.used',
        own: { warn: d.warnPct ?? undefined, crit: d.critPct ?? undefined },
        key: histKey(`disk.${d.name}.usedPct`),
        sub: pct !== null ? `${d.name} · ${t('{used} of {total}', { used: f.size(d.fsUsed), total: f.size(d.fsSize) })}` : d.name,
        na: pct === null ? (d.role === 'parity' ? t('no usage (parity)') : t('no file system')) : undefined,
      };
    },
  },
  {
    id: 'container-mem',
    label: 'Container memory',
    topic: 'docker',
    intervalMs: 2000,
    quantity: 'ram',
    source: 'docker.cgroups',
    subject: 'container',
    read: (p: { containers?: Container[] } | undefined, subject) => {
      const list = p?.containers;
      if (!list) return null;
      const c = subject && subject !== AUTO ? list.find((x) => x.name === subject) : [...list].sort((a, b) => (b.mem ?? -1) - (a.mem ?? -1))[0];
      if (!c) return 'missing';
      return { value: c.state === 'running' ? c.mem : null, name: c.name, key: histKey(`ctr.${c.name}.mem`), sub: c.memLimit ? `${c.name} · ${t('limit {size}', { size: f.ram(c.memLimit) })}` : c.name, na: c.state !== 'running' ? t('stopped') : undefined };
    },
  },
  ...(['rx', 'tx'] as const).map(
    (dir): MetricDef => ({
      id: dir,
      label: dir === 'rx' ? 'Receive rate' : 'Send rate',
      topic: 'net',
      intervalMs: 2000,
      quantity: 'rate',
      source: 'net.ifaces',
      subject: 'iface',
      unitKey: 'rateUnit',
      read: (n: NetData | undefined, subject) => {
        if (!n?.ifaces) return null;
        const name = subject && subject !== AUTO ? subject : (n.main ?? n.ifaces[0]?.name);
        const i = n.ifaces.find((x) => x.name === name);
        if (!i) return 'missing';
        return { value: i[dir], name: i.name, key: histKey(`net.${i.name}.${dir}`), sub: `${dir === 'rx' ? '↓' : '↑'} ${i.name}` };
      },
    }),
  ),
  ...(['latency', 'loss'] as const).map(
    (m): MetricDef => ({
      id: m,
      label: m === 'latency' ? 'Latency' : 'Packet loss',
      topic: 'ping',
      intervalMs: 10_000,
      quantity: m === 'latency' ? 'latency' : 'percent',
      source: 'net.ping',
      subject: 'target',
      percent: m === 'loss',
      read: (p: Record<string, PingState> | undefined, subject) => {
        if (!p) return null;
        const id = subject && subject !== AUTO ? subject : 'inet' in p ? 'inet' : Object.keys(p)[0];
        const x = id ? p[id] : undefined;
        if (!x) return 'missing';
        return { value: m === 'latency' ? x.rtt : x.loss, name: x.label || id, rule: m === 'latency' ? 'ping.rtt' : 'ping.loss', key: histKey(`ping.${id}.${m === 'latency' ? 'rtt' : 'loss'}`), sub: x.label || id, na: x.error ? x.error : undefined };
      },
    }),
  ),
];
const BY_ID = new Map(METRICS.map((m) => [m.id, m]));
export const METRIC_IDS = METRICS.map((m) => m.id);
export function metricOf(v: unknown): MetricDef {
  return BY_ID.get(v as MetricId) ?? BY_ID.get('cpu')!;
}

// ---------------------------------------------------------------- settings

const auto: Option = { value: AUTO, label: 'Auto' };
function diskOptions(ctx: OptionsContext): Option[] {
  return [auto, ...(ctx.latest<StorageData>('storage')?.disks ?? []).map((d) => ({ value: d.name, label: d.name, hint: d.kind }))];
}
function containerOptions(ctx: OptionsContext): Option[] {
  return [auto, ...(ctx.latest<{ containers: Container[] }>('docker')?.containers ?? []).map((c) => ({ value: c.name, label: c.name })).sort((a, b) => a.label.localeCompare(b.label))];
}
function ifaceOptions(ctx: OptionsContext): Option[] {
  return [auto, ...(ctx.latest<NetData>('net')?.ifaces ?? []).map((i) => ({ value: i.name, label: i.name, hint: i.kind }))];
}
function targetOptions(ctx: OptionsContext): Option[] {
  return [auto, ...Object.entries(ctx.latest<Record<string, PingState>>('ping') ?? {}).map(([id, p]) => ({ value: id, label: p.label || id, hint: p.host }))];
}

const isMetric = (...ids: MetricId[]) => (s: Record<string, unknown>) => ids.includes(metricOf(s.metric).id);
const isStatic = (s: Record<string, unknown>, v: string) => v === 'static-text' || s.metric === 'static';
const notStatic = (s: Record<string, unknown>, v: string) => !isStatic(s, v);

const SETTINGS: SettingDef[] = [
  { key: 'metric', tab: 'data', section: SECTION.source, label: 'Value', control: { kind: 'select', options: METRICS.map((m) => ({ value: m.id, label: m.label })) }, default: 'cpu' },
  { key: 'disk', tab: 'data', section: SECTION.source, label: 'Disk', help: 'Auto: the hottest or fullest disk.', control: { kind: 'select', options: diskOptions }, default: AUTO, when: isMetric('disk-temp', 'disk-fill') },
  { key: 'container', tab: 'data', section: SECTION.source, label: 'Container', help: 'Auto: the container using the most memory.', control: { kind: 'select', options: containerOptions }, default: AUTO, when: isMetric('container-mem') },
  { key: 'iface', tab: 'data', section: SECTION.source, label: 'Network interface', help: 'Auto: the main interface.', control: { kind: 'select', options: ifaceOptions }, default: AUTO, when: isMetric('rx', 'tx') },
  { key: 'target', tab: 'data', section: SECTION.source, label: 'Ping target', control: { kind: 'select', options: targetOptions }, default: AUTO, when: isMetric('latency', 'loss') },
  { key: 'text', tab: 'data', section: 'Content', label: 'Text', control: { kind: 'text', maxLength: 200 }, default: '', when: isStatic },
  { key: 'label', tab: 'data', section: 'Content', label: 'Label', help: 'Empty: the name of the value.', control: { kind: 'text', maxLength: 60 }, default: '' },
  {
    key: 'subMode',
    tab: 'data',
    section: 'Content',
    label: 'Sub-line',
    control: {
      kind: 'segmented',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'custom', label: 'Custom' },
        { value: 'none', label: 'None' },
      ],
    },
    default: 'auto',
  },
  { key: 'sub', tab: 'data', section: 'Content', label: 'Sub-line text', control: { kind: 'text', maxLength: 80 }, default: '', when: (s) => s.subMode === 'custom' },
  { ...unitSetting('temp'), when: (s, v) => notStatic(s, v) && isMetric('cpu-temp', 'disk-temp')(s) },
  { ...unitSetting('rate'), key: 'rateUnit', when: (s, v) => notStatic(s, v) && isMetric('rx', 'tx')(s) },
  { ...decimalsSetting(), when: notStatic },
  { ...intervalSetting(2000), when: notStatic },
  { ...thresholdSetting({ help: 'Empty: the values of the alert rule, where one exists.' }), when: notStatic },
];

// ---------------------------------------------------------------- component

function InfoCard({ item, settings, variant, setLive }: WidgetRenderProps) {
  const isText = isStatic(settings, variant);
  const m = isText ? BY_ID.get('static')! : metricOf(settings.metric);
  const subject = m.subject ? (typeof settings[m.subject] === 'string' ? (settings[m.subject] as string) : AUTO) : '';
  const { data, ts } = useThrottledTopic<unknown>(m.topic, settings.interval);
  useLiveReport(setLive, !isText, isText ? null : ts, isText ? undefined : Math.max(m.intervalMs, intervalMs(settings.interval)));

  const reading = useMemo(() => (isText ? null : m.read(data, subject)), [isText, m, data, subject]);
  const r = reading && reading !== 'missing' ? reading : null;
  const th = useThresholds(settings, 'thresholds', r?.rule, r?.own);
  const unitVal = settings[m.unitKey ?? 'unit'];
  const fmtOpts = { unit: typeof unitVal === 'string' ? unitVal : undefined, decimals: readDecimals(settings.decimals) };

  // Sparkline: last hour from the shared history, extended live from the topic.
  const spark = variant === 'value-with-sparkline' && !isText && !!r?.key;
  const key = r?.key ?? '';
  const extract = useMemo(
    () => (p: unknown) => {
      const x = m.read(p, subject);
      return x && x !== 'missing' && key ? { [key]: x.value } : {};
    },
    [m, subject, key],
  );
  const hist = useSharedHistory(spark ? [key] : [], '1h', { topic: m.topic, extract, enabled: spark });
  const points = useMemo(() => (spark ? (hist.series[key]?.avg ?? []).slice(-60).map((p) => p[1]) : []), [spark, hist.series, key]);

  const label = (typeof settings.label === 'string' && settings.label.trim()) || (isText ? '' : t(m.label));
  const subMode = readEnum(settings.subMode, ['auto', 'custom', 'none'] as const, 'auto');
  const customSub = typeof settings.sub === 'string' ? settings.sub.trim() : '';

  if (isText) {
    const text = typeof settings.text === 'string' ? settings.text : '';
    return (
      <StatLayout
        label={label || undefined}
        foldLabel="sub"
        value={<span className="min-w-0 truncate text-2xl font-medium tracking-tight text-fg-1">{text || f.DASH}</span>}
        sub={subMode === 'custom' && customSub ? <SubLine parts={[customSub]} /> : undefined}
      />
    );
  }
  if (reading === null) return <WidgetSkeleton shape="value" />;
  if (reading === 'missing') return <div className="flex h-full items-center"><NotFoundBlock name={subject && subject !== AUTO ? subject : t(m.label)} /></div>;

  const tone = thresholdTone(reading.value, th);
  const sub = subMode === 'none' ? null : subMode === 'custom' ? customSub : reading.sub;
  const accent = item.appearance?.accent ? cssColor(item.appearance.accent, '').replace(/^var\(--cd-highlight.*$/, 'var(--cd-highlight)') : '';
  return (
    <StatLayout
      label={label}
      foldLabel="sub"
      value={<BigValue value={reading.value} quantity={m.quantity} format={fmtOpts} tone={tone} naLabel={reading.na} naReason={reading.na} />}
      aside={spark ? <Sparkline data={points} color={accent || 1} percent={m.percent} intervalMs={m.intervalMs} ariaLabel={t('Last hour of {name}', { name: label })} /> : undefined}
      sub={sub ? <SubLine parts={[sub]} /> : undefined}
    />
  );
}

export const infoCard: WidgetType = {
  type: 'gen.info',
  category: 'general',
  name: 'Information Card',
  description: 'One labelled value.',
  icon: Info,
  size: { w: 3, h: 2, minW: 2, minH: 1 },
  mobileH: 2,
  variants: [
    { value: 'value', label: 'Value' },
    { value: 'value-with-sparkline', label: 'Value with sparkline' },
    { value: 'static-text', label: 'Static text' },
  ],
  settings: SETTINGS,
  sources: [],
  sourceLabel: 'the chosen value',
  availability: subjectAvailability((s) => (s.metric === 'static' ? undefined : metricOf(s.metric).source)),
  headerDefault: 'hidden',
  keywords: ['value', 'metric', 'kpi', 'card', 'temperature', 'power', 'latency', 'memory'],
  Component: InfoCard,
};
