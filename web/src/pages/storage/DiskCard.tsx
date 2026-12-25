// Disk card (§6.10): glyph with I/O dot, role/model/serial number, temperature edge, SMART, fill bar, rates, power-on hours, errors.
import { useEffect, useState } from 'react';
import { t } from '@/i18n';
import { Pill, Bar, Sparkline, Tip } from '@/components/ui';
import { DiskGlyph, diskKindLabel, tempKind } from '@/components/domain';
import { tempLevel, tempStatus } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import type { Disk } from '@/shell/types';

export const roleLabel = (d: Disk) => (d.role === 'Parity' ? t('Parity') : d.role === 'Data' ? t('Data disk') : d.role === 'Cache' ? `Pool ${d.pool ?? ''}`.trim() : d.role === 'Flash' || d.role === 'Boot' ? t('Boot device') : d.role);

export function fillPct(d: Disk): number | null {
  return d.fsSize && d.fsUsed !== null ? (d.fsUsed / d.fsSize) * 100 : null;
}

/** Blinking activity dot: at most 2 Hz, steady on with reduced motion. */
function useBlink(active: 'read' | 'write' | null): 'read' | 'write' | null {
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!active || reducedMotion()) return;
    const id = setInterval(() => setOn((x) => !x), 250);
    return () => clearInterval(id);
  }, [active]);
  return active && (on || reducedMotion()) ? active : null;
}

export function SmartPill({ d }: { d: Disk }) {
  const s = d.smart;
  if (!s || s.kind === 'none') return <Pill tone="na" tip={d.kind === 'flash' ? t('USB flash drives do not report SMART.') : t('No SMART data from Unraid.')}>{t('no SMART')}</Pill>;
  if (s.health === 'ok') return <Pill tone="ok">SMART ok</Pill>;
  if (s.health === 'unknown') return <Pill tone="off">{t('SMART unknown')}</Pill>;
  return (
    <Pill tone={s.health} tip={s.issues.join(' · ')}>
      {s.health === 'crit' ? t('SMART critical') : t('SMART warning')}
    </Pill>
  );
}

export function TempValue({ d, size = 'lg' }: { d: Disk; size?: 'lg' | 'sm' }) {
  const lvl = tempLevel(d.temp, tempKind(d.kind));
  const st = tempStatus(d.temp, tempKind(d.kind));
  const reason = d.temp === null ? (d.kind === 'flash' ? t('no temperature sensor') : d.spundown ? t('disk spun down') : t('no value')) : undefined;
  return (
    <Tip content={reason}>
      <span className={`inline-flex items-baseline gap-1.5 pl-2 ${size === 'lg' ? 'val text-xl tracking-tight' : 'num text-sm'}`} style={{ boxShadow: `inset 2px 0 0 ${lvl >= 0 ? `var(--cc-temp-${lvl})` : 'var(--cc-line-2)'}`, color: d.temp === null ? 'var(--cc-text-4)' : st && st !== 'ok' ? `var(--cc-${st}-text)` : 'var(--cc-text-1)' }}>
        {f.temp(d.temp)}
      </span>
    </Tip>
  );
}

export function FillOrNote({ d, poolFill }: { d: Disk; poolFill?: number | null }) {
  const pct = fillPct(d);
  if (d.role === 'Parity') return <span className="text-xs text-fg-3">{t('no usage (parity)')}</span>;
  if (pct === null && d.pool && poolFill !== undefined) return <span className="text-xs text-fg-3">{t('Mirror member · see pool for usage')}</span>;
  if (pct === null) return <span className="text-xs text-fg-4">–</span>;
  return (
    <div className="flex items-center gap-2">
      <Bar value={pct} warn={d.warnPct ?? 80} crit={d.critPct ?? 90} ticks={[80, 90]} className="flex-1" />
      <span className="num w-10 text-right text-xs text-fg-1">{f.pct(pct)}</span>
    </div>
  );
}

export function DiskCard({ d, spark, onOpen, poolFill }: { d: Disk; spark: { r: (number | null)[]; w: (number | null)[] }; onOpen: () => void; poolFill?: number | null }) {
  const r = d.io?.read ?? 0, w = d.io?.write ?? 0;
  const act = useBlink(r > 0 || w > 0 ? (r >= w ? 'read' : 'write') : null);
  const pct = fillPct(d);
  return (
    <button type="button" onClick={onOpen} className="cc-panel-inset flex min-w-0 flex-col gap-3 p-3 text-left transition-colors hover:border-line-3 hover:bg-surface-1" style={{ transitionDuration: 'var(--cc-dur-2)' }} aria-label={t('Open disk {name}', { name: d.name })}>
      <div className="flex items-start gap-3">
        <DiskGlyph kind={d.kind} size={2} activity={act} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-base font-medium text-fg-1">{d.name}</span>
            <span className="num text-xs text-fg-3">{d.device}</span>
          </div>
          <div className="truncate text-xs text-fg-2">
            {roleLabel(d)} · {diskKindLabel(d.kind)} · {f.size(d.size)}
          </div>
          <div className="num truncate text-2xs text-fg-3" title={`${d.model} · ${d.serial}`}>
            {d.model} · {d.serial}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <TempValue d={d} />
        <SmartPill d={d} />
        {d.boot && <Pill tone="off" icon={false} tip={t('Unraid boots from this disk')}>Boot</Pill>}
        {d.status !== 'DISK_OK' && <Pill tone="crit">{d.status}</Pill>}
        {d.smart?.wear !== null && d.smart?.wear !== undefined && (
          <Pill tone={d.smart.wear >= 90 ? 'crit' : d.smart.wear >= 70 ? 'warn' : 'off'} icon={d.smart.wear >= 70 ? undefined : false} tip={t('NVMe "Percentage Used": share of the rated write endurance specified by the manufacturer')}>
            {t('Wear {n} %', { n: f.int(d.smart.wear) })}
          </Pill>
        )}
      </div>
      <div>
        <div className="mb-1 flex justify-between text-2xs text-fg-3">
          <span>{t('Usage')}</span>
          {pct !== null && <span className="num">{f.size(d.fsUsed)} / {f.size(d.fsSize)}</span>}
        </div>
        <FillOrNote d={d} poolFill={poolFill} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <div className="num flex justify-between text-xs"><span className="text-fg-3">R</span><span className="text-fg-1">{f.io(d.io?.read)}</span></div>
          <Sparkline data={spark.r} color={1} height={1.5} intervalMs={3000} ariaLabel={t('{name} read', { name: d.name })} />
        </div>
        <div className="min-w-0">
          <div className="num flex justify-between text-xs"><span className="text-fg-3">W</span><span className="text-fg-1">{f.io(d.io?.write)}</span></div>
          <Sparkline data={spark.w} color={2} height={1.5} intervalMs={3000} ariaLabel={t('{name} write', { name: d.name })} />
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-fg-3">{t('Power-on hours')}</dt>
        <dd className="num text-right text-fg-2">{d.smart?.powerOnHours != null ? t('{h} h · {y} y', { h: f.count(d.smart.powerOnHours), y: f.dec(d.smart.powerOnHours / 8766, 1) }) : '–'}</dd>
        <dt className="text-fg-3">{t('Errors')}</dt>
        <dd className="num text-right" style={{ color: d.errors > 0 ? 'var(--cc-crit-text)' : 'var(--cc-text-2)' }}>{f.count(d.errors)}</dd>
      </dl>
    </button>
  );
}

/** Two-line row for phones: name + temperature, bar + I/O below. */
export function DiskLine({ d, onOpen, poolFill }: { d: Disk; onOpen: () => void; poolFill?: number | null }) {
  const r = d.io?.read ?? 0, w = d.io?.write ?? 0;
  const act = useBlink(r > 0 || w > 0 ? (r >= w ? 'read' : 'write') : null);
  return (
    <button type="button" onClick={onOpen} className="flex w-full flex-col gap-1.5 border-b border-line-1 py-2 text-left last:border-0">
      <div className="flex items-center gap-2.5">
        <DiskGlyph kind={d.kind} activity={act} />
        <span className="min-w-0 flex-1 truncate text-sm text-fg-1">
          {d.name} <span className="text-xs text-fg-3">· {diskKindLabel(d.kind)} · {f.size(d.size)}</span>
        </span>
        <SmartPill d={d} />
        <TempValue d={d} size="sm" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3 pl-[2.5rem]">
        <FillOrNote d={d} poolFill={poolFill} />
        <span className="num truncate text-right text-xs text-fg-2">{r || w ? (r >= w ? `R ${f.io(r)}` : `W ${f.io(w)}`) : '–'}</span>
      </div>
    </button>
  );
}
