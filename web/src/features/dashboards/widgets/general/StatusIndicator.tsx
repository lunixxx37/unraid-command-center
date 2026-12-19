// Status Indicator `gen.status` (spec §7.10): one state at a glance. Subjects: system status, array, a service
// check, a container, a ping target or a data source. Dot shape and word follow DS §2.3. A chosen subject that
// does not exist shows `off` with "Not found: <name>" (a missing subject is not an unavailable source, §6.5).
import { useMemo } from 'react';
import { CircleDot } from 'lucide-react';
import { Dot, Pill } from '@/components/ui';
import { useTopic } from '@/lib/live';
import type { Range } from '@/lib/series';
import * as f from '@/lib/format';
import { t, tn } from '@/i18n';
import { containerStateWord, containerTone } from '@/pages/overview/data';
import type { Container, PingState, ServiceState, StatusBar } from '@/shell/types';
import { peekSharedApi, useSharedApi } from '../../data/api';
import { rangeLabel, rangeRefreshMs, resolveRange, SOURCE_RANGES } from '../../data/range';
import { useSources, type SourceInfo } from '../../data/sources';
import { NotFoundBlock, WidgetSkeleton } from '../common/blocks';
import { useReportStatus, worstStatus } from '../common/status';
import { rangeSetting } from '../common/settings';
import type { Availability, AvailabilityInput, Option, OptionsContext, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { useLiveReport } from './runtime';

export type Subject = 'system' | 'array' | 'service' | 'container' | 'ping' | 'source';
const SUBJECTS: Subject[] = ['system', 'array', 'service', 'container', 'ping', 'source'];
type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'off' | 'na';

const SUBJECT_OPTIONS: Option[] = [
  { value: 'system', label: 'System status' },
  { value: 'array', label: 'Array' },
  { value: 'service', label: 'A service check' },
  { value: 'container', label: 'A container' },
  { value: 'ping', label: 'A ping target' },
  { value: 'source', label: 'A data source' },
];

const TOPIC: Record<Subject, string> = { system: 'status', array: 'status', service: 'services', container: 'docker', ping: 'ping', source: '__none' };
const INTERVAL: Record<Subject, number> = { system: 2000, array: 2000, service: 30_000, container: 2000, ping: 10_000, source: 30_000 };
/** /api/sources id each subject depends on (availability); system status and data sources always exist. */
const SOURCE_OF: Partial<Record<Subject, string>> = { array: 'storage.emhttp', service: 'services.checks', container: 'docker.api', ping: 'net.ping' };

export function readSubject(v: unknown): Subject {
  return SUBJECTS.includes(v as Subject) ? (v as Subject) : 'system';
}

// ---------------------------------------------------------------- instance options (names are data, not translated)

export function serviceOptions(ctx: OptionsContext): Option[] {
  return (ctx.latest<{ services: ServiceState[] }>('services')?.services ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.group }));
}
export function containerOptions(ctx: OptionsContext): Option[] {
  return (ctx.latest<{ containers: Container[] }>('docker')?.containers ?? []).map((c) => ({ value: c.name, label: c.name })).sort((a, b) => a.label.localeCompare(b.label));
}
export function pingOptions(ctx: OptionsContext): Option[] {
  return Object.entries(ctx.latest<Record<string, PingState>>('ping') ?? {}).map(([id, p]) => ({ value: id, label: p.label || id, hint: p.host }));
}
export function sourceOptions(): Option[] {
  const list = peekSharedApi<SourceInfo[]>('/sources');
  return (Array.isArray(list) ? list : []).map((s) => ({ value: s.id, label: s.label, hint: s.id }));
}

const when = (s: Subject) => (settings: Record<string, unknown>) => readSubject(settings.subject) === s;

const SETTINGS: SettingDef[] = [
  { key: 'subject', tab: 'data', section: 'Source', label: 'What to show', control: { kind: 'select', options: SUBJECT_OPTIONS }, default: 'system' },
  { key: 'service', tab: 'data', section: 'Source', label: 'Service check', control: { kind: 'select', options: serviceOptions }, default: '', when: when('service') },
  { key: 'container', tab: 'data', section: 'Source', label: 'Container', control: { kind: 'select', options: containerOptions }, default: '', when: when('container') },
  { key: 'ping', tab: 'data', section: 'Source', label: 'Ping target', control: { kind: 'select', options: pingOptions }, default: '', when: when('ping') },
  { key: 'source', tab: 'data', section: 'Source', label: 'Data source', control: { kind: 'select', options: sourceOptions }, default: '', when: when('source') },
  { ...rangeSetting(SOURCE_RANGES.services), label: 'Availability period', help: 'Period of the availability shown in the tile.', when: when('service') },
  { key: 'label', tab: 'data', section: 'Content', label: 'Label', help: 'Empty: the name of the subject.', control: { kind: 'text', maxLength: 60 }, default: '' },
];

interface StateView {
  tone: Tone;
  word: string;
  /** subject name (data or translated fixed name) */
  name: string;
  detail?: string;
}

type Resolved = { kind: 'loading' } | { kind: 'unset' } | { kind: 'missing'; name: string } | { kind: 'state'; v: StateView };

function systemState(s: StatusBar): StateView {
  if (s.alerts.crit || s.system === 'crit') return { tone: 'crit', word: s.alerts.crit ? t('{n} critical', { n: s.alerts.crit }) : t('Critical'), name: t('System') };
  if (s.alerts.warn || s.system === 'warn') return { tone: 'warn', word: s.alerts.warn ? tn(s.alerts.warn, '{n} warning', '{n} warnings') : t('Warning'), name: t('System') };
  return { tone: 'ok', word: t('All normal'), name: t('System') };
}

function arrayState(s: StatusBar): StateView {
  const name = t('Array');
  if (s.parity && s.parity.progressPct !== null) return { tone: 'info', word: t('Parity check {pct}', { pct: `${f.dec(s.parity.progressPct, 1)}${f.NNBSP}%` }), name, detail: s.parity.etaSec ? t('{time} left', { time: f.duration(s.parity.etaSec) }) : undefined };
  const st = (s.arrayState ?? '').toUpperCase();
  if (st === 'STARTED') return { tone: 'ok', word: t('Started'), name };
  if (st === 'STOPPED') return { tone: 'off', word: t('Stopped'), name };
  if (!st) return { tone: 'off', word: f.DASH, name };
  return { tone: 'warn', word: st.toLowerCase(), name };
}

function pingState(id: string, p: PingState): StateView {
  const name = p.label || id;
  const rtt = p.rtt !== null ? f.ms(p.rtt) : undefined;
  if (p.error || (p.loss !== null && p.loss >= 100)) return { tone: 'crit', word: t('Unreachable'), name, detail: p.error ?? undefined };
  if (p.loss !== null && p.loss > 0) return { tone: 'warn', word: t('{pct} loss', { pct: `${f.dec(p.loss, 0)}${f.NNBSP}%` }), name, detail: rtt };
  if (p.rtt === null) return { tone: 'off', word: f.DASH, name };
  return { tone: 'ok', word: t('Reachable'), name, detail: rtt };
}

const SOURCE_WORD: Record<SourceInfo['state'], [Tone, string]> = {
  ok: ['ok', 'OK'],
  degraded: ['warn', 'Limited'],
  stale: ['warn', 'Stale'],
  unavailable: ['na', 'Not available'],
  error: ['crit', 'Not responding'],
  pending: ['off', 'Starting'],
};

function StatusIndicator({ settings, variant, range, interactive, setLive, setStatus }: WidgetRenderProps) {
  const subject = readSubject(settings.subject);
  const target = typeof settings[subject] === 'string' ? (settings[subject] as string) : '';
  const { data, ts } = useTopic<unknown>(TOPIC[subject]);
  const src = useSources();
  useLiveReport(setLive, subject !== 'source', subject === 'source' ? src.ts : ts, INTERVAL[subject]);

  // Availability of a service check over a period (tile only).
  const svcRange = resolveRange(SOURCE_RANGES.services, range as Range, settings.range).range as Range;
  const avail = useSharedApi<{ uptime?: { availability?: Record<string, number | null> } }>(
    subject === 'service' && variant === 'tile' && target ? `/services?range=${svcRange}` : null,
    rangeRefreshMs(svcRange),
  );

  const res: Resolved = useMemo(() => {
    switch (subject) {
      case 'system':
      case 'array': {
        const s = data as StatusBar | undefined;
        if (!s) return { kind: 'loading' };
        return { kind: 'state', v: subject === 'system' ? systemState(s) : arrayState(s) };
      }
      case 'service': {
        if (!target) return { kind: 'unset' };
        const list = (data as { services?: ServiceState[] } | undefined)?.services;
        if (!list) return { kind: 'loading' };
        const svc = list.find((x) => x.id === target);
        if (!svc) return { kind: 'missing', name: target };
        const v: StateView =
          svc.ok === true
            ? { tone: 'ok', word: t('Reachable'), name: svc.name, detail: svc.ms !== null ? f.ms(svc.ms) : undefined }
            : svc.ok === false
              ? { tone: 'crit', word: t('Not reachable'), name: svc.name, detail: svc.error ?? undefined }
              : { tone: 'off', word: t('Not checked yet'), name: svc.name };
        return { kind: 'state', v };
      }
      case 'container': {
        if (!target) return { kind: 'unset' };
        const list = (data as { containers?: Container[] } | undefined)?.containers;
        if (!list) return { kind: 'loading' };
        const c = list.find((x) => x.name === target);
        if (!c) return { kind: 'missing', name: target };
        const up = c.state === 'running' && c.startedAt ? t('up {time}', { time: f.duration((Date.now() - c.startedAt) / 1000) }) : c.status || undefined;
        return { kind: 'state', v: { tone: containerTone(c), word: containerStateWord(c), name: c.name, detail: up } };
      }
      case 'ping': {
        if (!target) return { kind: 'unset' };
        const map = data as Record<string, PingState> | undefined;
        if (!map) return { kind: 'loading' };
        const p = map[target];
        return p ? { kind: 'state', v: pingState(target, p) } : { kind: 'missing', name: target };
      }
      case 'source': {
        if (!target) return { kind: 'unset' };
        if (!src.sources) return { kind: 'loading' };
        const s = src.byId.get(target);
        if (!s) return { kind: 'missing', name: target };
        const [tone, word] = SOURCE_WORD[s.state] ?? SOURCE_WORD.pending;
        return { kind: 'state', v: { tone, word: t(word), name: s.label, detail: s.reason } };
      }
    }
    // data changes with every payload; the minute-rounded container uptime needs no extra dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, target, data, src.sources, src.byId]);

  // Critical glow (§8.3): a crit subject (service or ping target down, container crashed, system critical, source
  // not responding) lights the panel in presentation; info, off and not available count as ok.
  useReportStatus(setStatus, res.kind === 'state' ? worstStatus([res.v.tone]) : null);

  const compact = variant !== 'tile';
  if (res.kind === 'loading') return <WidgetSkeleton shape={compact ? 'block' : 'value'} />;
  if (res.kind === 'missing') return <div className="flex h-full items-center"><NotFoundBlock name={res.name} compact={compact} /></div>;
  if (res.kind === 'unset')
    return (
      <div className="flex h-full min-w-0 items-center gap-2 text-sm text-fg-3">
        <Dot tone="off" />
        <span className="truncate">{t('Choose a subject in the properties panel.')}</span>
      </div>
    );

  const v = res.v;
  const label = (typeof settings.label === 'string' && settings.label.trim()) || v.name;
  const tip = interactive && v.detail ? v.detail : undefined;
  const pct = subject === 'service' && target ? avail.data?.uptime?.availability?.[target] : undefined;

  if (variant === 'pill')
    return (
      <div className="@container flex h-full min-w-0 items-center gap-2.5">
        <span className="min-w-0 truncate text-sm text-fg-2 @max-[9rem]:hidden">{label}</span>
        <Pill tone={v.tone === 'off' ? 'off' : v.tone} icon={v.tone === 'off' ? false : undefined} tip={tip} className="max-w-full">
          <span className="truncate">{v.word}</span>
        </Pill>
      </div>
    );

  if (variant === 'tile')
    return (
      <div className="flex h-full min-h-0 min-w-0 flex-col justify-center gap-1">
        <span className="label-micro truncate">{label}</span>
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="scale-125">
            <Dot tone={v.tone} />
          </span>
          <span className="truncate text-2xl font-medium tracking-tight text-fg-1" style={{ color: v.tone === 'crit' || v.tone === 'warn' ? `var(--cc-${v.tone}-text)` : undefined }}>
            {v.word}
          </span>
        </div>
        {(v.detail || typeof pct === 'number') && (
          <span className="num truncate text-xs text-fg-3">
            {[v.detail, typeof pct === 'number' ? t('{pct} available · {range}', { pct: `${f.dec(pct, pct >= 99.95 ? 0 : 2)}${f.NNBSP}%`, range: rangeLabel(svcRange) }) : null].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>
    );

  // dot with label
  return (
    <div className="flex h-full min-w-0 items-center gap-2 text-sm" title={tip}>
      <Dot tone={v.tone} />
      <span className="min-w-0 truncate text-fg-1">{label}</span>
      <span className="flex-none text-fg-3">·</span>
      <span className="min-w-0 truncate" style={{ color: v.tone === 'crit' || v.tone === 'warn' ? `var(--cc-${v.tone}-text)` : 'var(--cc-text-2)' }}>
        {v.word}
      </span>
    </div>
  );
}

/** Unavailable only when the source behind the subject is not delivering; a missing subject is shown by the widget. */
export function subjectAvailability(sourceOf: (settings: Record<string, unknown>) => string | undefined) {
  return (input: AvailabilityInput): Availability => {
    const id = sourceOf(input.settings);
    if (!id) return { state: 'available' };
    const s = input.sources?.find((x) => x.id === id);
    if (!s || s.state === 'ok' || s.state === 'degraded' || s.state === 'stale') return { state: 'available' };
    if (s.state === 'pending') return { state: 'checking' };
    if (s.state === 'error') return { state: 'error', reason: s.reason };
    return { state: 'unavailable', reason: s.reason ?? 'The data source is not available on this server.' };
  };
}

export const statusIndicator: WidgetType = {
  type: 'gen.status',
  category: 'general',
  name: 'Status Indicator',
  description: 'One state at a glance.',
  icon: CircleDot,
  size: { w: 3, h: 1, minW: 1, minH: 1 },
  mobileH: 1,
  variants: [
    { value: 'dot-with-label', label: 'Dot with label' },
    { value: 'pill', label: 'Pill' },
    { value: 'tile', label: 'Tile' },
  ],
  settings: SETTINGS,
  sources: [],
  sourceLabel: 'state of the chosen subject',
  availability: subjectAvailability((s) => SOURCE_OF[readSubject(s.subject)]),
  headerDefault: 'hidden',
  keywords: ['status', 'state', 'indicator', 'service', 'container', 'ping', 'array', 'health'],
  Component: StatusIndicator,
};
