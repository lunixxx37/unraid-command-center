// Ring gauge, bar with thresholds, top list (DESIGN §6.3, §6.7).
import type { ReactNode } from 'react';
import { Tip } from './Tooltip';
import { t } from '@/i18n';

export function levelTone(v: number | null | undefined, warn?: number, crit?: number): 'warn' | 'crit' | undefined {
  if (v === null || v === undefined) return undefined;
  if (crit !== undefined && v >= crit) return 'crit';
  if (warn !== undefined && v >= warn) return 'warn';
  return undefined;
}

/** 270° ring, opening at the bottom. value 0–100. */
export function Ring({ value, label, center, warn, crit, size = 6.5 }: { value: number | null | undefined; label?: ReactNode; center?: ReactNode; warn?: number; crit?: number; size?: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const arc = c * 0.75;
  const v = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, value));
  const tone = levelTone(value, warn, crit);
  const color = tone === 'crit' ? 'var(--cc-crit)' : tone === 'warn' ? 'var(--cc-warn)' : 'var(--cc-accent)';
  const tick = (p: number) => {
    const ang = (135 + p * 2.7) * (Math.PI / 180);
    return { x1: 52 + Math.cos(ang) * 50, y1: 52 + Math.sin(ang) * 50, x2: 52 + Math.cos(ang) * 53, y2: 52 + Math.sin(ang) * 53 };
  };
  return (
    <div className="relative flex-none" style={{ width: `${size}rem`, height: `${size}rem` }} role="img" aria-label={`${label ?? ''} ${value ?? t('no data')}`}>
      <svg viewBox="0 0 104 104" className="size-full">
        <circle cx="52" cy="52" r={r} fill="none" stroke="var(--cc-bg-2)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${arc} ${c}`} transform="rotate(135 52 52)" />
        {value !== null && value !== undefined && (
          <circle cx="52" cy="52" r={r} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(arc * v) / 100} ${c}`} transform="rotate(135 52 52)" style={{ transition: 'stroke-dasharray var(--cc-dur-value) var(--cc-ease-in-out), stroke var(--cc-dur-3)' }} />
        )}
        {[warn, crit].filter((x): x is number => x !== undefined).map((p) => {
          const t = tick(p);
          return <line key={p} {...t} stroke="var(--cc-line-3)" strokeWidth="2" />;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {center}
        {label && <span className="label-micro mt-0.5">{label}</span>}
      </div>
    </div>
  );
}

/** 6 px bar with threshold ticks; warn/crit colour above the thresholds. */
export function Bar({ value, max = 100, warn, crit, ticks, tone, className = '', height }: { value: number | null | undefined; max?: number; warn?: number; crit?: number; ticks?: number[]; tone?: 'warn' | 'crit'; className?: string; height?: string }) {
  const pct = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, value / max));
  const t = tone ?? levelTone(value === null || value === undefined ? null : (value / max) * 100, warn, crit);
  const allTicks = ticks ?? [warn, crit].filter((x): x is number => x !== undefined);
  return (
    <div className={`cc-bar ${className}`} style={height ? { height } : undefined}>
      <i data-tone={t} style={{ transform: `scaleX(${pct})` }} />
      {allTicks.map((p) => (
        <b key={p} style={{ left: `${p}%` }} />
      ))}
    </div>
  );
}

/** Split bar (segments without gaps). */
export function SplitBar({ parts, total, height = '0.375rem' }: { parts: { value: number; color: string; label: string; hatch?: boolean }[]; total?: number; height?: string }) {
  const sum = total ?? parts.reduce((a, p) => a + p.value, 0);
  return (
    <div className="flex w-full overflow-hidden rounded-[2px] bg-bg-2" style={{ height }}>
      {parts.map((p, i) => (
        <Tip key={i} content={p.label}>
          <span className={p.hatch ? 'hatch-strong' : ''} style={{ width: `${sum ? (p.value / sum) * 100 : 0}%`, background: p.hatch ? undefined : p.color, transition: 'width var(--cc-dur-value) var(--cc-ease-in-out)' }} />
        </Tip>
      ))}
    </div>
  );
}

/** Top list: rank/dot · name · bar relative to the largest · value. */
export function TopList<T>({ items, name, value, display, lead, max = 8, color = 'var(--cc-accent)', onClick, onHover }: { items: T[]; name: (t: T) => ReactNode; value: (t: T) => number; display: (t: T) => ReactNode; lead?: (t: T, i: number) => ReactNode; max?: number; color?: string | ((t: T) => string); onClick?: (t: T) => void; onHover?: (t: T | null) => void }) {
  const list = items.slice(0, max);
  const top = Math.max(1e-9, ...list.map(value));
  return (
    <ul className="flex flex-col">
      {list.map((t, i) => (
        <li
          key={i}
          className={`grid h-[1.875rem] grid-cols-[auto_minmax(0,1fr)_minmax(3rem,30%)_auto] items-center gap-2.5 text-sm ${onClick ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`}
          onClick={onClick ? () => onClick(t) : undefined}
          onMouseEnter={onHover ? () => onHover(t) : undefined}
          onMouseLeave={onHover ? () => onHover(null) : undefined}
        >
          <span className="num w-4 text-right text-xs text-fg-3">{lead ? lead(t, i) : i + 1}</span>
          <span className="truncate text-fg-1">{name(t)}</span>
          <span className="cc-bar">
            <i style={{ transform: `scaleX(${value(t) / top})`, background: typeof color === 'function' ? color(t) : color }} />
          </span>
          <span className="num text-right text-fg-1">{display(t)}</span>
        </li>
      ))}
    </ul>
  );
}
