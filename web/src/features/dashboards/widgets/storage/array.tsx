// Array Status (sto.array), spec §7.5: state of the array and the parity check.
// Variants: state · state with parity progress · detailed (state, mover, last check, errors).
import type { ReactNode } from 'react';
import { Info, Server } from 'lucide-react';
import { Bar, Pill } from '@/components/ui';
import { t, tn } from '@/i18n';
import * as f from '@/lib/format';
import type { StorageData } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { intervalSetting, SubLine, useReportStatus, useValueSize, WidgetSkeleton, type WidgetStatus } from '../common';
import { Body, MaybeTip, useReportLive } from '../network/kit';
import { STORAGE_MS } from './kit';

const SETTINGS: SettingDef[] = [
  { key: 'mover', tab: 'data', section: 'Content', label: 'Show mover', control: { kind: 'toggle' }, default: true },
  { key: 'lastCheck', tab: 'data', section: 'Content', label: 'Show last check', control: { kind: 'toggle' }, default: true },
  intervalSetting(STORAGE_MS),
];

const WORD_SIZE: Record<string, string> = { S: 'text-xl', M: 'text-2xl', L: 'text-3xl', XL: 'text-4xl' };

function stateWord(s: string | null): string {
  if (s === 'STARTED') return t('Started');
  if (s === 'STOPPED') return t('Stopped');
  return s ?? f.DASH;
}

function parityState(st: StorageData): { tone: 'ok' | 'warn' | 'info' | 'off'; text: string } {
  const p = st.parity;
  const parity = st.disks.filter((d) => d.role === 'Parity');
  if (p.running) return { tone: 'info', text: t('Parity check {pct}', { pct: f.pct(p.progressPct) }) };
  if (!parity.length) return { tone: 'off', text: t('No parity disk') };
  if (parity.some((d) => d.status !== 'DISK_OK') || st.array.invalid > 0 || st.array.disabled > 0) return { tone: 'warn', text: t('Parity not valid') };
  return { tone: 'ok', text: t('Parity valid') };
}

/**
 * Status for the critical glow (§8.3): a disabled, invalid or missing disk, or an assigned disk that is not
 * DISK_OK, is crit; a stopped array or a parity check with errors is warn.
 */
export function arrayStatus(st: StorageData): WidgetStatus {
  const a = st.array;
  if (a.disabled + a.invalid + a.missing > 0 || st.disks.some((d) => !!d.status && d.status !== 'DISK_OK')) return 'crit';
  if (a.state !== 'STARTED' || st.parity.errors > 0) return 'warn';
  return 'ok';
}

function lastCheckText(st: StorageData): string | null {
  const p = st.parity;
  if (!p.lastStart) return null;
  const result = p.lastExit === null ? null : p.lastExit === 0 ? t('completed') : t('not completed (exit {code})', { code: p.lastExit });
  const dur = p.lastEnd ? f.duration((p.lastEnd - p.lastStart) / 1000) : null;
  return [t('Last check {date}', { date: f.date(p.lastStart) }), dur, result, tn(p.errors, '{n} error', '{n} errors', { n: f.count(p.errors) })].filter(Boolean).join(' · ');
}

function ArrayStatus({ settings, variant, interactive, setLive, setStatus }: WidgetRenderProps) {
  const { data: st, ts } = useThrottledTopic<StorageData>('storage', settings.interval);
  const vs = useValueSize();
  useReportLive(setLive, true, ts, STORAGE_MS);
  useReportStatus(setStatus, st ? arrayStatus(st) : null);
  if (!st) return <WidgetSkeleton shape="value" />;
  const a = st.array;
  const p = st.parity;
  const started = a.state === 'STARTED';
  const ps = parityState(st);
  const data = st.disks.filter((d) => d.role === 'Data');
  const size = data.reduce((x, d) => x + (d.fsSize ?? 0), 0);
  const used = data.reduce((x, d) => x + (d.fsUsed ?? 0), 0);
  const showMover = settings.mover !== false;
  const showLast = settings.lastCheck !== false;
  const problems = a.disabled + a.invalid + a.missing;

  const head = (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
      <span className={`val truncate tracking-tight ${WORD_SIZE[vs] ?? 'text-2xl'}`} style={{ color: started ? 'var(--cc-text-1)' : 'var(--cc-warn-text)' }}>
        {stateWord(a.state)}
      </span>
      {!started && a.fsState && (
        <Pill tone="warn" icon={false}>
          {a.fsState}
        </Pill>
      )}
      {problems > 0 && (
        <MaybeTip interactive={interactive} content={t('var.ini reports mdNumDisabled {disabled}, mdNumInvalid {invalid}, mdNumMissing {missing}. Assigned disks report {state}.', { disabled: a.disabled, invalid: a.invalid, missing: a.missing, state: st.disks.every((d) => d.status === 'DISK_OK') ? 'DISK_OK' : t('mixed states') })}>
          <span>
            <Pill tone="warn">{t('{disabled} disabled · {invalid} invalid', { disabled: a.disabled, invalid: a.invalid })}</Pill>
          </span>
        </MaybeTip>
      )}
    </div>
  );
  const usedText = size ? t('used {used} of {total}', { used: f.size(used), total: f.size(size) }) : null;
  const moverText = showMover && a.moverActive ? t('Mover running') : null;

  if (variant === 'detailed') {
    const row = (label: string, value: ReactNode) => (
      <div className="contents">
        <span className="label-micro truncate">{label}</span>
        <span className="min-w-0 truncate text-sm text-fg-1">{value}</span>
      </div>
    );
    return (
      <Body>
        {head}
        <div className="mt-2 grid min-h-0 flex-1 auto-rows-[1.5rem] grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-3 overflow-hidden">
          {row('Parity', <Pill tone={ps.tone} icon={ps.tone === 'off' ? false : undefined}>{ps.text}</Pill>)}
          {p.running && row(t('Progress'), <span className="num">{`${f.pct(p.progressPct)} · ${f.io(p.rate)} · ${t('remaining ≈ {d}', { d: f.duration(p.etaSec) })}`}</span>)}
          {usedText && row(t('Used (array)'), <span className="num">{`${f.size(used)} / ${f.size(size)}`}</span>)}
          {showMover && row('Mover', a.moverActive ? t('running') : t('idle'))}
          {showLast && row(t('Last parity check'), <span className="num">{lastCheckText(st) ?? f.DASH}</span>)}
          {row(t('Errors'), <span className="num" style={{ color: p.errors > 0 ? 'var(--cc-warn-text)' : undefined }}>{f.count(p.errors)}</span>)}
        </div>
      </Body>
    );
  }

  if (variant === 'state-with-parity-progress' && p.running) {
    return (
      <Body className="justify-between gap-1.5">
        {head}
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate text-fg-2">
              {t('Parity check running')} · {p.correcting ? t('correcting') : t('check only')}
            </span>
            <span className="num text-fg-1">{f.pct(p.progressPct, true)}</span>
          </div>
          <Bar value={p.progressPct} tone={p.errors > 0 ? 'warn' : undefined} />
          <SubLine parts={[f.io(p.rate), t('remaining ≈ {d}', { d: f.duration(p.etaSec) }), tn(p.errors, '{n} error', '{n} errors', { n: f.count(p.errors) })]} />
        </div>
      </Body>
    );
  }

  return (
    <Body className="justify-between gap-1">
      {head}
      <div className="flex min-w-0 flex-col gap-0.5">
        <SubLine parts={[ps.text, usedText, moverText]} />
        {showLast && variant === 'state-with-parity-progress' && lastCheckText(st) && (
          <div className="flex min-w-0 items-center gap-1.5 truncate text-xs text-fg-3">
            <Info className="size-3 flex-none" aria-hidden />
            <span className="num truncate">{lastCheckText(st)}</span>
          </div>
        )}
        {showLast && variant !== 'state-with-parity-progress' && p.lastStart && <SubLine parts={[t('Last check {date}', { date: f.date(p.lastStart) })]} />}
      </div>
    </Body>
  );
}

export const stoArray: WidgetType = {
  type: 'sto.array',
  category: 'storage',
  name: 'Array Status',
  description: 'State of the array and the parity check.',
  icon: Server,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: 'state', label: 'State' },
    { value: 'state-with-parity-progress', label: 'State with parity progress' },
    { value: 'detailed', label: 'Detailed (state, mover, last check, errors)' },
  ],
  settings: SETTINGS,
  sources: ['storage.emhttp'],
  sourceLabel: 'Unraid disk state',
  intervalMs: STORAGE_MS,
  defaultLink: '/storage',
  keywords: ['array', 'parity', 'mover', 'unraid', 'check', 'state'],
  Component: ArrayStatus,
};
