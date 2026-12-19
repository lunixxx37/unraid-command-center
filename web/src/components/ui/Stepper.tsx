// Stepper (custom-dashboard spec §5.6.2): number field with a leading letter or unit cell (X, W …) and/or
// trailing − / + cells; bg-2, border line-2, radius 5 px, mono 12 px. Dragging horizontally on the letter cell
// scrubs the value. Keyboard: arrows = ±step, Shift + arrows = ±10 steps, typing replaces the value.
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { parseNumberInput, stepDecimals } from './Slider';
import { t } from '@/i18n';

/** px of pointer travel per step while scrubbing */
const SCRUB_PX = 4;

export interface StepperProps {
  /** null = mixed / no value: the field shows `placeholder` (default "–") and typing sets it */
  value: number | null;
  onChange: (value: number) => void;
  /** called when a typed value is committed or a scrub ends (for undo grouping) */
  onCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** leading cell: a letter ('X', 'W') or a small icon; drag on it to scrub */
  letter?: ReactNode;
  /** unit after the number inside the field, e.g. 'px' */
  unit?: string;
  /** trailing − / + cells */
  buttons?: boolean;
  /** accessible name */
  label: string;
  labelledBy?: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** CSS width of the whole control (default 4.5rem, 6rem with buttons) */
  width?: string;
  className?: string;
}

export function Stepper({ value, onChange, onCommit, min = -Infinity, max = Infinity, step = 1, letter, unit, buttons, label, labelledBy, placeholder = '–', disabled, id, width, className = '' }: StepperProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useRef<{ x: number; start: number; last: number } | null>(null);
  const decimals = stepDecimals(step);

  const clamp = (v: number) => Math.min(max, Math.max(min, Number(v.toFixed(decimals))));
  const emit = (v: number, commit: boolean) => {
    const c = clamp(v);
    if (c !== value) onChange(c);
    if (commit) onCommit?.(c);
    return c;
  };
  const current = (): number => {
    const typed = draft !== null ? parseNumberInput(draft) : NaN;
    if (!Number.isNaN(typed)) return typed;
    if (value !== null) return value;
    return Number.isFinite(min) ? min : 0;
  };
  const commitDraft = () => {
    if (draft === null) return;
    const v = parseNumberInput(draft);
    setDraft(null);
    if (!Number.isNaN(v)) emit(v, true);
  };
  const nudge = (dir: 1 | -1, big: boolean) => {
    setDraft(null);
    emit(current() + dir * step * (big ? 10 : 1), true);
  };

  // letter-cell scrubbing
  const onScrubDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = current();
    scrub.current = { x: e.clientX, start, last: start };
    setDraft(null);
  };
  const onScrubMove = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = scrub.current;
    if (!s) return;
    const steps = Math.round((e.clientX - s.x) / SCRUB_PX) * (e.shiftKey ? 10 : 1);
    const next = clamp(s.start + steps * step);
    if (next !== s.last) {
      s.last = next;
      onChange(next);
    }
  };
  const onScrubUp = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = scrub.current;
    if (!s) return;
    scrub.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    if (s.last !== s.start) onCommit?.(s.last);
  };

  const shown = draft ?? (value === null ? '' : value.toFixed(decimals));
  const cell = 'flex flex-none items-center justify-center text-fg-3';

  return (
    <div
      data-cc-keys=""
      className={`num inline-flex h-[1.625rem] min-w-0 items-stretch overflow-hidden rounded-[var(--cc-radius-sm)] border bg-bg-2 text-xs transition-colors dur-1 ${
        disabled ? 'border-line-2 opacity-45' : 'border-line-2 hover:border-line-3 focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--cc-accent-bg)]'
      } ${className}`}
      style={{ width: width ?? (buttons ? '6rem' : '4.5rem') }}
    >
      {letter !== undefined && (
        <span
          aria-hidden
          title={disabled ? undefined : t('Drag to change')}
          className={`${cell} w-[1.375rem] select-none border-r border-line-1 text-2xs font-medium [&>svg]:size-3 ${disabled ? '' : 'cursor-ew-resize hover:text-fg-1'}`}
          style={{ touchAction: 'none' }}
          onPointerDown={onScrubDown}
          onPointerMove={onScrubMove}
          onPointerUp={onScrubUp}
          onPointerCancel={onScrubUp}
        >
          {letter}
        </span>
      )}
      <input
        id={id}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-valuenow={value ?? undefined}
        aria-valuemin={Number.isFinite(min) ? min : undefined}
        aria-valuemax={Number.isFinite(max) ? max : undefined}
        aria-valuetext={value === null ? placeholder : unit ? `${shown} ${unit}` : undefined}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent px-1.5 text-right text-fg-1 outline-none placeholder:text-fg-3"
        // the field shows focus on its frame; no inner ring
        style={{ boxShadow: 'none' }}
        value={shown}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            commitDraft();
          } else if (e.key === 'Escape' && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
      {unit && <span className={`${cell} pr-1.5 text-2xs`}>{unit}</span>}
      {buttons && (
        <>
          <button type="button" tabIndex={-1} disabled={disabled || (value !== null && value <= min)} aria-label={t('Decrease')} className={`${cell} w-5 border-l border-line-1 hover:bg-surface-2 hover:text-fg-1 disabled:opacity-45`} onClick={(e) => nudge(-1, e.shiftKey)}>
            <Minus className="size-3" aria-hidden />
          </button>
          <button type="button" tabIndex={-1} disabled={disabled || (value !== null && value >= max)} aria-label={t('Increase')} className={`${cell} w-5 border-l border-line-1 hover:bg-surface-2 hover:text-fg-1 disabled:opacity-45`} onClick={(e) => nudge(1, e.shiftKey)}>
            <Plus className="size-3" aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}
