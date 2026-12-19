// Slider (custom-dashboard spec §5.6.2): 4 px track (bg-2, inner line-1), accent fill, 14 px thumb
// (surface-3, 1.5 px accent ring, raised shadow), value in mono 12 px to the right, editable on click.
// Keyboard: arrows = step, Shift + arrows / PageUp / PageDown = 10 steps, Home / End.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '@/i18n';

/** Decimal places of a step (0.25 → 2). */
export function stepDecimals(step: number): number {
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/** Clamps v into [min, max] and snaps it to the step grid that starts at min. */
export function snapToStep(v: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(v)) return min;
  const snapped = min + Math.round((v - min) / step) * step;
  const d = stepDecimals(step);
  return Math.min(max, Math.max(min, Number(snapped.toFixed(d))));
}

/** Parses a typed number; accepts a decimal comma. Returns NaN for anything else. */
export function parseNumberInput(s: string): number {
  const v = s.trim().replace(',', '.');
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : NaN;
}

export interface SliderProps {
  value: number;
  /** called continuously while dragging or typing keys */
  onChange: (value: number) => void;
  /** called once when a drag ends or a typed value is committed (for undo grouping) */
  onCommit?: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  /** unit shown after the value, e.g. 'px', '%' */
  unit?: string;
  /** custom value text (overrides number + unit) */
  format?: (value: number) => string;
  /** tick marks (1 × 6 px, line-3), e.g. the default value */
  ticks?: number[];
  /** accessible name */
  label: string;
  labelledBy?: string;
  disabled?: boolean;
  /** width of the value column in ch (default: fits min and max) */
  valueWidth?: number;
  /** placeholder value text for a mixed multi-selection; the thumb is hidden */
  mixed?: boolean;
  className?: string;
}

export function Slider({ value, onChange, onCommit, min, max, step = 1, unit, format, ticks, label, labelledBy, disabled, valueWidth, mixed, className = '' }: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const last = useRef(value);
  last.current = value;
  const [editing, setEditing] = useState<string | null>(null);
  // after Enter / Esc in the value field, focus returns to the value button
  const valueBtn = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (editing === null && refocus.current) {
      refocus.current = false;
      valueBtn.current?.focus();
    }
  }, [editing]);
  const decimals = stepDecimals(step);

  const text = (v: number) => (format ? format(v) : `${v.toFixed(decimals)}${unit ? ` ${unit}` : ''}`);
  const width = valueWidth ?? Math.max(text(min).length, text(max).length, mixed ? t('Mixed').length : 0) + 1;
  const pct = max > min ? ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100 : 0;

  const set = (v: number) => {
    const s = snapToStep(v, min, max, step);
    if (s !== last.current) {
      last.current = s;
      onChange(s);
    }
    return s;
  };
  const fromPointer = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return value;
    return set(min + ((clientX - r.left) / r.width) * (max - min));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    (e.currentTarget.querySelector('[role="slider"]') as HTMLElement | null)?.focus();
    fromPointer(e.clientX);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragging.current) fromPointer(e.clientX);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
    onCommit?.(last.current);
  };

  const commitTyped = () => {
    if (editing === null) return;
    const v = parseNumberInput(editing);
    setEditing(null);
    if (Number.isNaN(v)) return;
    // set() must run even without onCommit (`onCommit?.(set(v))` would skip it)
    const s = set(v);
    onCommit?.(s);
  };

  return (
    <div className={`flex h-[1.625rem] min-w-0 items-center gap-2.5 ${disabled ? 'opacity-45' : ''} ${className}`}>
      <div
        className={`relative flex h-full min-w-0 flex-1 touch-none items-center ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div ref={trackRef} className="relative h-1 w-full rounded-full bg-bg-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-1)' }}>
          {!mixed && <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${pct}%` }} />}
          {ticks?.map((tk) => (
            <span key={tk} aria-hidden className="absolute top-1/2 h-1.5 w-px -translate-x-1/2 -translate-y-1/2 bg-line-3" style={{ left: `${max > min ? ((tk - min) / (max - min)) * 100 : 0}%` }} />
          ))}
        </div>
        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={labelledBy ? undefined : label}
          aria-labelledby={labelledBy}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={mixed ? undefined : value}
          aria-valuetext={mixed ? t('Mixed') : text(value)}
          aria-disabled={disabled || undefined}
          data-cc-keys=""
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface-3"
          style={{ left: `${mixed ? 50 : pct}%`, boxShadow: 'var(--cc-shadow-raised), inset 0 0 0 1.5px var(--cc-accent)', opacity: mixed ? 0.5 : 1, borderRadius: 'var(--cc-radius-full)' }}
          onKeyDown={(e) => {
            if (disabled) return;
            const big = step * 10;
            let next: number | null = null;
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + (e.shiftKey ? big : step);
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - (e.shiftKey ? big : step);
            else if (e.key === 'PageUp') next = value + big;
            else if (e.key === 'PageDown') next = value - big;
            else if (e.key === 'Home') next = min;
            else if (e.key === 'End') next = max;
            if (next === null) return;
            e.preventDefault();
            e.stopPropagation();
            const s = set(next);
            onCommit?.(s);
          }}
        />
      </div>
      {editing === null ? (
        <button
          ref={valueBtn}
          type="button"
          disabled={disabled}
          className="num h-[1.375rem] flex-none rounded-[var(--cc-radius-xs)] px-0.5 text-right text-xs text-fg-1 hover:bg-bg-2"
          style={{ width: `${width}ch` }}
          title={t('Edit value')}
          aria-label={t('Edit value of {name}', { name: label })}
          onClick={() => setEditing(mixed ? '' : value.toFixed(decimals))}
        >
          {mixed ? <span className="text-fg-3">{t('Mixed')}</span> : text(value)}
        </button>
      ) : (
        <input
          autoFocus
          inputMode="decimal"
          aria-label={label}
          className="num h-[1.375rem] flex-none rounded-[var(--cc-radius-xs)] border border-accent bg-bg-2 px-1 text-right text-xs text-fg-1 outline-none"
          style={{ width: `${width}ch` }}
          value={editing}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setEditing(e.target.value)}
          onBlur={commitTyped}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              refocus.current = true;
              commitTyped();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              refocus.current = true;
              setEditing(null);
            }
          }}
        />
      )}
    </div>
  );
}
