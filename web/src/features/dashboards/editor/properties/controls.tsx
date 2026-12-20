// Panel-level controls of the properties panel (spec §5.6.1, §5.6.2, §13). They build on the app's existing
// look (`cc-seg`, `cc-input`, the Toggle switch) and add what the panel needs and the shared primitives lack:
// full-width segmented choice with radio semantics and a "Mixed" state, a switch that takes its name from the
// row label, a text field with the 80 % counter, independent device toggles, the 3 × 3 anchor grid, the angle
// dial and the panel tabs. Everything uses tokens only and owns its keys (`data-cc-keys`), so editor shortcuts
// never fire through them.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { t } from '@/i18n';
import { Tip } from '@/components/ui';
import type { Device } from '../../model/types';
import { DEVICE_ICON, deviceName } from './shared';

// ---------------------------------------------------------------------------------------------------------------
// SegField: segmented choice, full width, radio semantics

export interface SegOption<T extends string> {
  value: T;
  /** visible content (text or an icon) */
  label: ReactNode;
  /** accessible name when the label is an icon; also the tooltip */
  name?: string;
  disabled?: boolean;
}

export interface SegFieldProps<T extends string> {
  /** null = no choice (a mixed multi-selection) */
  value: T | null;
  options: SegOption<T>[];
  onChange: (value: T) => void;
  label?: string;
  labelledBy?: string;
  /** stretch over the row (default true) */
  full?: boolean;
  /**
   * segments sized to their labels instead of equal shares, long labels wrap onto a second line instead of being
   * cut off (segLayout 'wrap'; needs `full`)
   */
  wrap?: boolean;
  disabled?: boolean;
  /** pointer / focus is on an option that is not the current value (preview notes); null when it leaves */
  onPreview?: (value: T | null) => void;
  className?: string;
}

export function SegField<T extends string>({ value, options, onChange, label, labelledBy, full = true, wrap: wrapLabels = false, disabled, onPreview, className = '' }: SegFieldProps<T>) {
  const wrap = useRef<HTMLDivElement>(null);
  // content-sized grid tracks: a short label keeps its one line, the long one gets the rest and wraps
  const fitted = wrapLabels && full;
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const index = options.findIndex((o) => o.value === value);
  const focusIndex = index >= 0 ? index : Math.max(0, options.findIndex((o) => !o.disabled));

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const b = el.querySelector<HTMLButtonElement>('button[aria-checked="true"]');
      setThumb(b ? { left: b.offsetLeft, width: b.offsetWidth } : null);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options.length, fitted]);

  const move = (from: number, dir: 1 | -1) => {
    for (let i = 1; i <= options.length; i++) {
      const j = (from + dir * i + options.length) % options.length;
      if (!options[j].disabled) return j;
    }
    return from;
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    let next = -1;
    const cur = Math.max(0, options.findIndex((o) => o.value === (document.activeElement as HTMLElement | null)?.dataset.value));
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = move(cur, 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = move(cur, -1);
    else if (e.key === 'Home') next = options.findIndex((o) => !o.disabled);
    else if (e.key === 'End') next = options.length - 1 - [...options].reverse().findIndex((o) => !o.disabled);
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const o = options[next];
    if (o.value !== value) onChange(o.value);
    wrap.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };

  return (
    <div
      ref={wrap}
      role="radiogroup"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-disabled={disabled || undefined}
      data-cc-keys=""
      className={`cc-seg ${fitted ? 'grid w-full min-w-0 grid-flow-col auto-cols-auto' : full ? 'flex w-full min-w-0' : ''} ${disabled ? 'opacity-45' : ''} ${className}`}
      onKeyDown={onKeyDown}
      onPointerLeave={() => onPreview?.(null)}
    >
      {thumb && <span className="cc-seg-thumb" style={{ left: thumb.left, width: thumb.width }} aria-hidden />}
      {options.map((o, i) => {
        const checked = o.value === value;
        const btn = (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={o.name}
            data-value={o.value}
            tabIndex={i === focusIndex ? 0 : -1}
            disabled={disabled || o.disabled}
            className={`${fitted ? 'whitespace-normal text-center leading-tight text-balance' : `${full ? 'min-w-0 flex-1' : ''} truncate`} inline-flex items-center justify-center gap-1 disabled:opacity-45 [&>svg]:size-3.5 ${checked ? 'text-fg-1' : value === null ? 'text-fg-3' : ''}`}
            style={fitted ? { height: 'auto', minHeight: '1.375rem', padding: '0.1875rem 0.5rem' } : { height: '1.375rem', padding: '0 0.5rem' }}
            onClick={() => !checked && onChange(o.value)}
            onPointerEnter={() => onPreview?.(checked ? null : o.value)}
            onFocus={() => onPreview?.(checked ? null : o.value)}
            onBlur={() => onPreview?.(null)}
          >
            {o.label}
          </button>
        );
        return o.name && typeof o.label !== 'string' ? (
          <Tip key={o.value} content={o.name}>
            {btn}
          </Tip>
        ) : (
          btn
        );
      })}
      {value === null && <span className="sr-only">{t('Mixed')}</span>}
    </div>
  );
}

/**
 * True when a segmented control with these (translated) labels fits the 176 px control column of a panel row;
 * otherwise the row stacks the control under its label (full 288 px), so labels never truncate.
 */
export function segFits(labels: readonly string[], width = 176): boolean {
  const text = labels.reduce((n, l) => n + l.length * 6.4, 0);
  return text + labels.length * 16 + 6 <= width;
}

/** Width estimate of segFits: 6.4 px per character of the 12 px label, 16 px segment padding, 6 px control frame. */
const SEG_CHAR = 6.4;
const SEG_PAD = 16;
const SEG_FRAME = 6;
/** control column beside the row label, and the full row width a stacked control gets */
const SEG_INLINE_W = 176;
const SEG_STACKED_W = 288;

/** Narrowest segment (padding included) that shows the label in at most two lines, breaking between words only. */
function twoLineWidth(label: string): number {
  const words = label.trim().split(/\s+/);
  let chars = label.length;
  for (let i = 1; i < words.length; i++) chars = Math.min(chars, Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length));
  return chars * SEG_CHAR + SEG_PAD;
}

export type SegLayout = 'equal' | 'wrap' | 'select';

/**
 * How a segmented choice with these (translated) labels fits a control `width` px wide. SegField gives every
 * segment an equal share, so a single long label ("Compact stat with sparkline") is cut off even when the sum of
 * all labels would fit:
 * - 'equal': the longest label fits an equal share on one line (the usual look);
 * - 'wrap': segments sized to their labels, long labels wrap onto a second line (SegField `wrap`);
 * - 'select': not even that fits (long single words, e.g. German): the caller shows a Select instead.
 */
export function segLayout(labels: readonly string[], width: number): SegLayout {
  if (!labels.length) return 'equal';
  const longest = Math.max(...labels.map((l) => l.length));
  if (labels.length * (longest * SEG_CHAR + SEG_PAD) + SEG_FRAME <= width) return 'equal';
  if (labels.reduce((n, l) => n + twoLineWidth(l), 0) + SEG_FRAME <= width) return 'wrap';
  return 'select';
}

/**
 * Placement of a segmented choice in a panel row: beside its label while the labels fit the 176 px column (segFits),
 * else stacked under it (288 px), with the segment layout for that width. With layout 'select' the caller shows a
 * Select, which stays beside its label like every Select (`stacked` false), so no label is ever truncated.
 */
export function segRow(labels: readonly string[]): { stacked: boolean; layout: SegLayout } {
  if (segFits(labels, SEG_INLINE_W)) return { stacked: false, layout: segLayout(labels, SEG_INLINE_W) };
  const layout = segLayout(labels, SEG_STACKED_W);
  return { stacked: layout !== 'select', layout };
}

// ---------------------------------------------------------------------------------------------------------------
// SwitchField: the app's Toggle look, named by the row label

export interface SwitchFieldProps {
  /** null = mixed */
  checked: boolean | null;
  onChange: (value: boolean) => void;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
}

export function SwitchField({ checked, onChange, label, labelledBy, disabled }: SwitchFieldProps) {
  const on = checked === true;
  const mixed = checked === null;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={mixed ? 'mixed' : on}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="relative h-5 w-9 flex-none rounded-full border transition-colors dur-2 disabled:opacity-45"
      style={{ background: on ? 'var(--cc-accent)' : 'var(--cc-bg-2)', borderColor: on ? 'transparent' : 'var(--cc-line-2)' }}
    >
      <span
        aria-hidden
        className="absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full transition-[left]"
        style={{
          left: on ? '1.125rem' : mixed ? '0.65625rem' : '0.1875rem',
          background: on ? 'var(--cc-text-on-accent)' : 'var(--cc-text-3)',
          transitionDuration: 'var(--cc-dur-2)',
          opacity: mixed ? 0.6 : 1,
        }}
      />
    </button>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// TextField: input or text area in the cc-input look, 26 px, counter from 80 % of the limit

export interface TextFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** blur or Enter (single line) */
  onCommit?: (value: string) => void;
  maxLength: number;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  mono?: boolean;
  label?: string;
  labelledBy?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
}

export function TextField({ value, onChange, onCommit, maxLength, placeholder, multiline, rows = 3, mono, label, labelledBy, id, disabled, invalid, describedBy, onKeyDown }: TextFieldProps) {
  const counterId = useId();
  const showCount = value.length >= maxLength * 0.8;
  const cls = [
    'w-full min-w-0 rounded-[var(--cc-radius-sm)] border bg-bg-2 px-2 text-xs text-fg-1 outline-none transition-colors dur-1 placeholder:text-fg-3',
    invalid ? 'border-crit-line' : 'border-line-2 hover:border-line-3',
    'focus:border-accent focus:shadow-[0_0_0_3px_var(--cc-accent-bg)] disabled:opacity-45',
    mono ? 'font-mono' : '',
    multiline ? 'resize-y py-1.5 leading-[1.125rem]' : 'h-[1.625rem]',
  ].join(' ');
  const common = {
    id,
    value,
    maxLength,
    placeholder,
    disabled,
    spellCheck: false,
    'aria-label': labelledBy ? undefined : label,
    'aria-labelledby': labelledBy,
    'aria-invalid': invalid || undefined,
    'aria-describedby': [describedBy, showCount ? counterId : undefined].filter(Boolean).join(' ') || undefined,
    className: cls,
  };
  return (
    <div className="relative flex w-full min-w-0 flex-col gap-0.5">
      {multiline ? (
        <textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} onBlur={(e) => onCommit?.(e.target.value)} onKeyDown={onKeyDown} />
      ) : (
        <input
          {...common}
          type="text"
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => onCommit?.(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onCommit?.(e.currentTarget.value);
            }
            onKeyDown?.(e);
          }}
        />
      )}
      {showCount && (
        <span id={counterId} className={`num self-end text-2xs ${value.length >= maxLength ? 'text-warn-fg' : 'text-fg-3'}`}>
          {value.length} / {maxLength}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// DeviceToggles: independent visibility per device (§5.6.1 "Visible on", §9.3)

export interface DeviceTogglesProps {
  /** visible per device; null = mixed */
  visible: Record<Device, boolean | null>;
  onChange: (device: Device, visible: boolean) => void;
  /** the device being edited (marked) */
  current: Device;
  labelledBy?: string;
  disabled?: boolean;
}

export function DeviceToggles({ visible, onChange, current, labelledBy, disabled }: DeviceTogglesProps) {
  const devices: Device[] = ['desktop', 'tablet', 'mobile'];
  return (
    <div role="group" aria-labelledby={labelledBy} className="cc-seg" data-cc-keys="">
      {devices.map((d) => {
        const v = visible[d];
        const Icon = DEVICE_ICON[d];
        const name = v === null ? t('{device}: mixed', { device: deviceName(d) }) : v ? t('Visible on {device}', { device: deviceName(d) }) : t('Hidden on {device}', { device: deviceName(d) });
        return (
          <Tip key={d} content={name}>
            <button
              type="button"
              aria-pressed={v === null ? 'mixed' : v}
              aria-label={deviceName(d)}
              aria-description={name}
              disabled={disabled}
              onClick={() => onChange(d, v !== true)}
              className={`relative inline-flex items-center justify-center rounded-[0.3125rem] transition-colors dur-1 disabled:opacity-45 ${
                v === true ? 'bg-surface-3 text-fg-1 shadow-[inset_0_0_0_1px_var(--cc-line-2)]' : v === null ? 'text-fg-3' : 'text-fg-4 hover:text-fg-2'
              }`}
              style={{ height: '1.375rem', width: '2rem', padding: 0 }}
            >
              <Icon className="size-3.5" aria-hidden />
              {v === false && <span aria-hidden className="absolute h-px w-4 rotate-[-35deg] bg-fg-4" />}
              {d === current && <span aria-hidden className="absolute bottom-0.5 left-1/2 size-[0.1875rem] -translate-x-1/2 rounded-full bg-accent" />}
            </button>
          </Tip>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// AnchorGrid: a grid of anchor cells (3 × 3 image position, 2 × 2 clock corner) as a radio group

export interface AnchorCell<T extends string> {
  value: T;
  name: string;
}

export function AnchorGrid<T extends string>({ value, cells, onChange, label, disabled }: { value: T | null; cells: AnchorCell<T>[][]; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const flat = cells.flat();
  const cols = cells[0]?.length ?? 1;
  const cur = Math.max(0, flat.findIndex((c) => c.value === value));
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const at = Math.max(0, flat.findIndex((c) => c.value === (document.activeElement as HTMLElement | null)?.dataset.value));
    const r = Math.floor(at / cols);
    const c = at % cols;
    const rows = cells.length;
    let n = -1;
    if (e.key === 'ArrowRight') n = r * cols + Math.min(cols - 1, c + 1);
    else if (e.key === 'ArrowLeft') n = r * cols + Math.max(0, c - 1);
    else if (e.key === 'ArrowDown') n = Math.min(rows - 1, r + 1) * cols + c;
    else if (e.key === 'ArrowUp') n = Math.max(0, r - 1) * cols + c;
    if (n < 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (flat[n].value !== value) onChange(flat[n].value);
    ref.current?.querySelectorAll<HTMLButtonElement>('button')[n]?.focus();
  };
  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      data-cc-keys=""
      onKeyDown={onKeyDown}
      className={`grid gap-0.5 rounded-[var(--cc-radius-sm)] border border-line-1 bg-bg-2 p-0.5 ${disabled ? 'opacity-45' : ''}`}
      style={{ gridTemplateColumns: `repeat(${cols}, 1.375rem)` }}
    >
      {flat.map((cell, i) => {
        const on = cell.value === value;
        return (
          <Tip key={cell.value} content={cell.name}>
            <button
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={cell.name}
              data-value={cell.value}
              tabIndex={i === cur ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(cell.value)}
              className={`flex size-[1.375rem] items-center justify-center rounded-[0.1875rem] transition-colors dur-1 ${on ? 'bg-accent-bg' : 'hover:bg-surface-2'}`}
            >
              <span aria-hidden className={`block rounded-full ${on ? 'size-2 bg-accent' : 'size-1 bg-fg-4'}`} />
            </button>
          </Tip>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// AngleDial: drag around the dial to set a gradient angle; the face previews the gradient

export function AngleDial({ value, onChange, onCommit, label, preview, disabled }: { value: number; onChange: (v: number) => void; onCommit?: (v: number) => void; label: string; preview?: string; disabled?: boolean }) {
  const drag = useRef<{ last: number } | null>(null);
  const norm = (v: number) => ((Math.round(v) % 360) + 360) % 360;
  const fromPointer = (e: ReactPointerEvent<HTMLDivElement>, snap: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    if (dx === 0 && dy === 0) return value;
    const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    return norm(Math.round(deg / snap) * snap);
  };
  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={value}
      aria-valuetext={`${value}°`}
      aria-disabled={disabled || undefined}
      data-cc-keys=""
      className={`relative size-11 flex-none touch-none rounded-full border border-line-2 bg-bg-2 outline-none transition-shadow dur-1 focus-visible:shadow-[0_0_0_3px_var(--cc-accent-bg)] ${disabled ? 'opacity-45' : 'cursor-grab active:cursor-grabbing'}`}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus();
        const v = fromPointer(e, e.shiftKey ? 1 : 5);
        drag.current = { last: v };
        if (v !== value) onChange(v);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const v = fromPointer(e, e.shiftKey ? 1 : 5);
        if (v !== drag.current.last) {
          drag.current.last = v;
          onChange(v);
        }
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        const v = drag.current.last;
        drag.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        onCommit?.(v);
      }}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(e) => {
        if (disabled) return;
        let n: number | null = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') n = value + (e.shiftKey ? 15 : 1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') n = value - (e.shiftKey ? 15 : 1);
        else if (e.key === 'PageUp') n = value + 45;
        else if (e.key === 'PageDown') n = value - 45;
        else if (e.key === 'Home') n = 0;
        else if (e.key === 'End') n = 315;
        if (n === null) return;
        e.preventDefault();
        e.stopPropagation();
        const v = norm(n);
        onChange(v);
        onCommit?.(v);
      }}
    >
      {preview && <span aria-hidden className="absolute inset-1 rounded-full" style={{ background: preview, boxShadow: 'inset 0 0 0 1px var(--cc-line-2)' }} />}
      <span aria-hidden className="absolute inset-0" style={{ transform: `rotate(${value}deg)` }}>
        <span className="absolute left-1/2 top-1 h-[0.9rem] w-0.5 -translate-x-1/2 rounded-full bg-accent shadow-[0_0_0_1px_var(--cc-surface-1)]" />
        <span className="absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface-1 shadow-[inset_0_0_0_1.5px_var(--cc-accent)]" />
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// PanelTabs: the full-width tab strip of the panel (§5.6.1), tab semantics with arrow keys

export interface PanelTab<T extends string> {
  value: T;
  label: string;
}

export function PanelTabs<T extends string>({ value, tabs, onChange, label, idBase }: { value: T; tabs: PanelTab<T>[]; onChange: (v: T) => void; label: string; idBase: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const b = el.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      setThumb(b ? { left: b.offsetLeft, width: b.offsetWidth } : null);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, tabs.length]);
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((x) => x.value === value);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(tabs[n].value);
    requestAnimationFrame(() => wrap.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[n]?.focus());
  };
  return (
    <div ref={wrap} role="tablist" aria-label={label} data-cc-keys="" className="cc-seg flex w-full min-w-0" onKeyDown={onKeyDown}>
      {thumb && <span className="cc-seg-thumb" style={{ left: thumb.left, width: thumb.width }} aria-hidden />}
      {tabs.map((tb) => {
        const on = tb.value === value;
        return (
          <button
            key={tb.value}
            type="button"
            role="tab"
            id={`${idBase}-tab-${tb.value}`}
            aria-selected={on}
            aria-controls={`${idBase}-panel`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(tb.value)}
            className={`min-w-0 flex-auto truncate ${on ? 'text-fg-1' : ''}`}
            style={{ height: '1.5rem', padding: '0 0.3125rem' }}
          >
            {tb.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Small pieces

/** One sentence of guidance inside a section (info) or a warning; never a status colour without an icon. */
export function Note({ tone = 'info', icon, children, action }: { tone?: 'info' | 'warn'; icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`flex items-start gap-2 rounded-[var(--cc-radius-sm)] px-2 py-1.5 text-2xs ${tone === 'warn' ? 'bg-warn-bg text-warn-fg' : 'bg-bg-2 text-fg-2'}`} role={tone === 'warn' ? 'status' : undefined}>
      {icon && <span className="mt-px flex-none [&>svg]:size-3.5">{icon}</span>}
      <div className="min-w-0 flex-1 leading-[1.0625rem]">{children}</div>
      {action && <div className="flex-none">{action}</div>}
    </div>
  );
}

/** Text button in the accent (links inside the panel: "Reset style to preset", "Open Design mode"). */
export function LinkButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`inline-flex items-center gap-1 rounded-[var(--cc-radius-xs)] text-2xs text-accent-fg hover:underline disabled:opacity-45 [&>svg]:size-3 ${className}`}>
      {children}
    </button>
  );
}

/** A transient message that disappears after `ms` (e.g. "No room here" under the frame strip). */
export function useFlash(ms = 1600): [string | null, (msg: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return [
    msg,
    (m: string) => {
      setMsg(m);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setMsg(null), ms);
    },
  ];
}
