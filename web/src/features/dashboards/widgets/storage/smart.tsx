// SMART Status (sto.smart), spec §7.5: health of all disks from Unraid's last SMART poll.
// Variants: summary ("5 ok · 1 warning") · disk list with pills · matrix. Footer: values come from Unraid's last
// poll; disks are not woken for this.
import { useMemo } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Pill } from '@/components/ui';
import { t, tn } from '@/i18n';
import * as f from '@/lib/format';
import type { Disk, StorageData } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, EmptyNone, intervalSetting, MoreLine, StatLayout, useFitRows, useReportStatus, WidgetSkeleton, worstStatus } from '../common';
import { Body, FootNote, MaybeTip, useReportLive } from '../network/kit';
import { disksSetting, selectDisks, STORAGE_MS } from './kit';

const SETTINGS: SettingDef[] = [
  disksSetting({ help: 'Empty shows every disk.' }),
  { key: 'powerOnHours', tab: 'data', section: 'Content', label: 'Show power-on hours', control: { kind: 'toggle' }, default: false },
  { key: 'wear', tab: 'data', section: 'Content', label: 'Show wear', help: 'NVMe "Percentage Used": share of the rated write endurance.', control: { kind: 'toggle' }, default: false },
  intervalSetting(STORAGE_MS),
];

type Health = 'ok' | 'warn' | 'crit' | 'unknown' | 'none';
function healthOf(d: Disk): Health {
  if (!d.smart || d.smart.kind === 'none') return 'none';
  return d.smart.health;
}
const TONE: Record<Health, 'ok' | 'warn' | 'crit' | 'off' | 'na'> = { ok: 'ok', warn: 'warn', crit: 'crit', unknown: 'off', none: 'na' };

function word(h: Health): string {
  switch (h) {
    case 'ok':
      return 'SMART ok';
    case 'warn':
      return t('SMART warning');
    case 'crit':
      return t('SMART critical');
    case 'unknown':
      return t('SMART unknown');
    case 'none':
      return t('no SMART');
  }
}

function reason(d: Disk): string | undefined {
  const h = healthOf(d);
  if (h === 'none') return d.kind === 'flash' ? t('USB flash drives do not report SMART.') : t('No SMART data from Unraid.');
  if (h === 'warn' || h === 'crit') return d.smart?.issues.join(' · ') || undefined;
  return undefined;
}

function SmartPill({ d, interactive }: { d: Disk; interactive: boolean }) {
  const h = healthOf(d);
  return (
    <MaybeTip interactive={interactive} content={reason(d)}>
      <span className="flex-none">
        <Pill tone={TONE[h]} icon={h === 'unknown' ? false : undefined}>
          {word(h)}
        </Pill>
      </span>
    </MaybeTip>
  );
}

function hours(h: number | null): string {
  if (h === null) return f.DASH;
  return t('{h} h · {y} y', { h: f.count(h), y: f.dec(h / 8766, 1) });
}

function Smart({ settings, variant, size, interactive, setLive, setStatus }: WidgetRenderProps) {
  const { data: st, ts } = useThrottledTopic<StorageData>('storage', settings.interval);
  useReportLive(setLive, true, ts, STORAGE_MS);
  const { disks, missing } = useMemo(() => selectDisks(st, settings.disks), [st, settings.disks]);
  const [fitRef, fits] = useFitRows();
  // Critical glow (§8.3): a disk with SMART critical is crit, one with a warning warn (disks without SMART: ok).
  const status = useMemo(() => (st && disks.length ? worstStatus(disks.map(healthOf)) : null), [st, disks]);
  useReportStatus(setStatus, status);

  if (!st) return <WidgetSkeleton shape={variant === 'summary' ? 'value' : 'list'} />;
  if (!disks.length) return <EmptyNone title={missing.length ? t('Not found: {name}', { name: missing.join(', ') }) : t('No disks selected')} />;
  const count = (h: Health) => disks.filter((d) => healthOf(d) === h).length;
  const foot = size.h >= 3 ? <FootNote>{t("Values from Unraid's last poll. Disks are not woken for this.")}</FootNote> : null;

  if (variant === 'summary' || !variant) {
    const ok = count('ok');
    const warn = count('warn');
    const crit = count('crit');
    const none = count('none') + count('unknown');
    return (
      <Body>
        <div className="min-h-0 flex-1">
          <StatLayout
            value={
              <span className="flex min-w-0 items-baseline gap-2">
                <BigValue value={ok} quantity="count" tone={crit ? 'crit' : warn ? 'warn' : undefined} />
                <span className="text-sm text-fg-3">{t('of {n} ok', { n: disks.length })}</span>
              </span>
            }
            sub={
              <span className="flex flex-wrap items-center gap-1.5">
                {crit > 0 && <Pill tone="crit">{t('{n} critical', { n: crit })}</Pill>}
                {warn > 0 && <Pill tone="warn">{tn(warn, '{n} warning', '{n} warnings')}</Pill>}
                {!crit && !warn && <Pill tone="ok">{t('All disks healthy')}</Pill>}
                {none > 0 && <span className="text-xs text-fg-3">{t('{n} without SMART', { n: none })}</span>}
              </span>
            }
          />
        </div>
        {foot}
      </Body>
    );
  }

  if (variant === 'matrix') {
    return (
      <Body>
        <div className="flex min-h-0 flex-1 flex-wrap content-start gap-1.5 overflow-hidden" role="list">
          {disks.map((d) => {
            const h = healthOf(d);
            return (
              <MaybeTip key={d.name} interactive={interactive} content={`${d.name} · ${word(h)}${reason(d) ? ` · ${reason(d)}` : ''}`}>
                <span
                  role="listitem"
                  aria-label={`${d.name} · ${word(h)}`}
                  className={`flex h-7 min-w-[3.25rem] items-center justify-center rounded-[var(--cc-radius-sm)] px-1.5 text-2xs ${h === 'none' ? 'hatch text-fg-3' : 'text-fg-1'}`}
                  style={{
                    background: h === 'ok' ? 'var(--cc-ok-bg)' : h === 'warn' ? 'var(--cc-warn-bg)' : h === 'crit' ? 'var(--cc-crit-bg)' : undefined,
                    boxShadow: `inset 0 0 0 1px ${h === 'ok' ? 'var(--cc-ok-line)' : h === 'warn' ? 'var(--cc-warn-line)' : h === 'crit' ? 'var(--cc-crit-line)' : 'var(--cc-line-2)'}`,
                  }}
                >
                  <span className="truncate">{d.name}</span>
                </span>
              </MaybeTip>
            );
          })}
        </div>
        {foot}
      </Body>
    );
  }

  // Disk list with pills
  const showHours = settings.powerOnHours === true;
  const showWear = settings.wear === true;
  const room = fits;
  const n = disks.length > room ? Math.max(0, room - 1) : room;
  return (
    <Body>
      <div ref={fitRef} className="min-h-0 flex-1 overflow-hidden">
        <ul>
          {disks.slice(0, n).map((d) => (
            <li key={d.name} className="flex h-[1.875rem] min-w-0 items-center gap-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate text-fg-1">{d.name}</span>
              {showHours && <span className="num truncate text-2xs text-fg-3 @max-[20rem]:hidden">{hours(d.smart?.powerOnHours ?? null)}</span>}
              {showWear && d.smart?.wear !== null && d.smart?.wear !== undefined && (
                <span className="num flex-none text-2xs text-fg-3 @max-[16rem]:hidden">{t('Wear {n} %', { n: f.int(d.smart.wear) })}</span>
              )}
              <SmartPill d={d} interactive={interactive} />
            </li>
          ))}
        </ul>
        <MoreLine n={disks.length - n} />
      </div>
      {foot}
    </Body>
  );
}

export const stoSmart: WidgetType = {
  type: 'sto.smart',
  category: 'storage',
  name: 'SMART Status',
  description: 'Health of all disks.',
  icon: ShieldCheck,
  size: { w: 4, h: 3, minW: 3, minH: 2 },
  mobileH: 4,
  variants: [
    { value: 'summary', label: 'Summary' },
    { value: 'disk-list-with-pills', label: 'Disk list with pills' },
    { value: 'matrix', label: 'Matrix' },
  ],
  settings: SETTINGS,
  sources: ['storage.smart', 'storage.emhttp'],
  sourceLabel: 'SMART (Unraid)',
  intervalMs: STORAGE_MS,
  defaultLink: '/storage',
  keywords: ['smart', 'health', 'disk', 'wear', 'power-on hours'],
  Component: Smart,
};
