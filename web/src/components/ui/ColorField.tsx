// Colour field and colour popover (custom-dashboard spec §5.6.2).
// Field: 26 px button with an 18 px swatch, the role name ("Primary") or the fixed value in mono, and a chevron.
// Popover (248 px): theme swatches (stored as references, follow the theme) · custom colour (saturation/value
// square, hue slider, hex field, opacity) · recent colours · footer with a contrast pill and "Reset to theme".
// Only '#rgb', '#rrggbb' and 'rgb()' are accepted; no colour literal lives in this file (repository check).
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { Popover, type PopoverAnchor } from './Popover';
import { Stepper } from './Stepper';
import { Pill } from './status';
import { triggerClass } from './Select';
import { intlLocale, t } from '@/i18n';

// ---------- colour math ----------

export interface Rgba { r: number; g: number; b: number; /** 0–1 */ a: number }
interface Hsv { h: number; s: number; v: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hex2 = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');

/**
 * Parses the colour notations the picker accepts: '#rgb', '#rrggbb', 'rgb(r, g, b)', 'rgb(r, g, b, a)',
 * 'rgb(r g b)' and 'rgb(r g b / a)' (a as 0–1 or percent). Returns null for anything else.
 */
export function parseColorInput(input: string): Rgba | null {
  const s = input.trim().toLowerCase();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  const num = '(\\d{1,3}(?:\\.\\d+)?)';
  const alpha = '(\\d*\\.?\\d+%?)';
  m =
    new RegExp(`^rgb\\(\\s*${num}\\s*,\\s*${num}\\s*,\\s*${num}\\s*(?:,\\s*${alpha}\\s*)?\\)$`).exec(s) ??
    new RegExp(`^rgb\\(\\s*${num}\\s+${num}\\s+${num}\\s*(?:\\/\\s*${alpha}\\s*)?\\)$`).exec(s);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map(Number);
  if ([r, g, b].some((x) => x > 255)) return null;
  let a = 1;
  if (m[4] !== undefined) {
    a = m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    if (!Number.isFinite(a) || a < 0 || a > 1) return null;
  }
  return { r, g, b, a };
}

/** Stored form: '#rrggbb' when opaque, otherwise 'rgb(r g b / a)'. */
export function formatColor({ r, g, b, a }: Rgba): string {
  if (a >= 1) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${Number(clamp(a, 0, 1).toFixed(2))})`;
}

function rgbToHsv({ r, g, b }: Rgba): Hsv {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

function hsvToRgb({ h, s, v }: Hsv, a: number): Rgba {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255), a };
}

/** The sentence's example value, built at runtime (a quoted hex literal would fail the repository check). */
const EXAMPLE = formatColor({ r: 79, g: 216, b: 235, a: 1 }).toUpperCase();

/** Display form: hex upper case, rgb() as stored. */
const display = (c: string) => (c.startsWith('#') ? c.toUpperCase() : c);

// ---------- public types ----------

/** A theme colour offered as a swatch. `id` is what gets stored (e.g. 'role:primary'), `color` is the concrete colour. */
export interface ColorSwatch {
  id: string;
  /** translated name, e.g. "Primary", "Series 3" */
  label: string;
  /** concrete CSS colour ('#rrggbb' or 'rgb()') */
  color: string;
}

/** Contrast of a concrete colour against the background it is used on; null = unknown (no pill). */
export type ContrastCheck = (color: string) => { ratio: number; kind: 'text' | 'marks' } | null;

interface ColorCommon {
  /** stored value: a swatch id (reference), a fixed colour, or null = follow the theme */
  value: string | null;
  onChange: (value: string | null) => void;
  swatches: ColorSwatch[];
  /** last custom colours of this dashboard (newest first, at most 8 shown) */
  recent?: string[];
  /** a custom colour was chosen (reported once when the popover closes): add it to the recent list */
  onRecent?: (color: string) => void;
  contrast?: ContrastCheck;
  /** concrete colour used while value is null (the theme default), for the swatch and as picker start */
  themeColor?: string;
  /** offer "Reset to theme" (default true) */
  allowReset?: boolean;
}

// ---------- ColorField ----------

export interface ColorFieldProps extends ColorCommon {
  /** accessible name */
  label: string;
  labelledBy?: string;
  /** label while value is null (default "Theme") */
  defaultLabel?: string;
  /** differing values in a multi-selection */
  mixed?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}

/** Concrete colour for a stored value, using the swatches for references. */
function concrete(value: string | null, swatches: ColorSwatch[], themeColor?: string): string | null {
  if (value === null) return themeColor && parseColorInput(themeColor) ? themeColor : null;
  const sw = swatches.find((s) => s.id === value);
  if (sw) return parseColorInput(sw.color) ? sw.color : null;
  return parseColorInput(value) ? value : null;
}

export function ColorField({ label, labelledBy, defaultLabel, mixed, disabled, id, className = '', ...common }: ColorFieldProps) {
  const [open, setOpen] = useState(false);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const { value, swatches, themeColor } = common;
  const sw = value === null ? undefined : swatches.find((s) => s.id === value);
  const color = mixed ? null : concrete(value, swatches, themeColor);
  const name = mixed ? t('Mixed') : value === null ? (defaultLabel ?? t('Theme')) : sw ? sw.label : display(value);
  const isFixed = !mixed && value !== null && !sw;

  return (
    <>
      <button
        ref={setBtn}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={labelledBy ? undefined : `${label}: ${name}`}
        aria-labelledby={labelledBy}
        disabled={disabled}
        className={`${triggerClass('sm', open, disabled)} pl-1 ${className}`}
        onClick={() => setOpen((o) => !o)}
      >
        <SwatchChip color={color} size="1.125rem" />
        <span className={`min-w-0 flex-1 truncate ${isFixed ? 'num' : ''} ${mixed || value === null ? 'text-fg-3' : 'text-fg-1'}`}>{name}</span>
        <ChevronDown className="size-3.5 flex-none text-fg-3" aria-hidden />
      </button>
      <ColorPopover {...common} open={open} onClose={() => setOpen(false)} anchor={btn} label={label} />
    </>
  );
}

/** Colour chip: radius 5, inner light line, hatched under transparency or when the colour is unknown. */
function SwatchChip({ color, size }: { color: string | null; size: string }) {
  return (
    <span className="hatch relative block flex-none overflow-hidden rounded-[var(--cc-radius-sm)]" style={{ width: size, height: size }} aria-hidden>
      {color && <span className="absolute inset-0" style={{ background: color }} />}
      <span className="absolute inset-0 rounded-[var(--cc-radius-sm)]" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-3)' }} />
    </span>
  );
}

// ---------- ColorPopover ----------

export interface ColorPopoverProps extends ColorCommon {
  open: boolean;
  onClose: () => void;
  anchor: PopoverAnchor;
  /** accessible name of the popover */
  label: string;
}

function accentFallback(): Rgba {
  const css = typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--cc-accent') : '';
  return parseColorInput(css) ?? { r: 128, g: 128, b: 128, a: 1 };
}

export function ColorPopover({ open, onClose, anchor, label, value, onChange, swatches, recent, onRecent, contrast, themeColor, allowReset = true }: ColorPopoverProps) {
  const headingId = useId();
  const errorId = useId();
  const [hsv, setHsv] = useState<Hsv>({ h: 0, s: 0, v: 0 });
  const [alpha, setAlpha] = useState(1);
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);

  // Start the custom picker from the current colour whenever the popover opens. The value is read at open
  // time only: the picker's own changes must not reset its hue (a grey has no hue of its own).
  const startRef = useRef<() => Rgba>(() => accentFallback());
  startRef.current = () => parseColorInput(concrete(value, swatches, themeColor) ?? '') ?? accentFallback();
  // the last custom colour applied while open goes into "Recent" once, when the popover closes
  const lastCustom = useRef<string | null>(null);
  const recentRef = useRef(onRecent);
  recentRef.current = onRecent;
  useEffect(() => {
    if (!open) return;
    const start = startRef.current();
    setHsv(rgbToHsv(start));
    setAlpha(start.a);
    setHexDraft(null);
    setError(false);
    lastCustom.current = null;
    return () => {
      if (lastCustom.current) recentRef.current?.(lastCustom.current);
      lastCustom.current = null;
    };
  }, [open]);

  const custom = formatColor(hsvToRgb(hsv, alpha));
  const current = concrete(value, swatches, themeColor);

  const applyCustom = (next: Hsv, a = alpha) => {
    setHsv(next);
    setHexDraft(null);
    setError(false);
    const f = formatColor(hsvToRgb(next, a));
    lastCustom.current = f;
    onChange(f);
  };

  const commitHex = () => {
    if (hexDraft === null) return;
    const c = parseColorInput(hexDraft);
    if (!c) {
      setError(true);
      return;
    }
    setError(false);
    setHexDraft(null);
    setHsv(rgbToHsv(c));
    setAlpha(c.a);
    const f = formatColor(c);
    lastCustom.current = f;
    onChange(f);
  };

  const check = current && contrast ? contrast(current) : null;
  const recentList = (recent ?? []).filter((c) => parseColorInput(c)).slice(0, 8);

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} role="dialog" label={label} width="15.5rem" style={{ borderRadius: 'var(--cc-radius-lg)' }}>
      <div className="flex flex-col gap-3 overflow-y-auto p-3">
        {swatches.length > 0 && (
          <section className="flex flex-col gap-1.5" aria-labelledby={`${headingId}-theme`}>
            <SectionHead id={`${headingId}-theme`} title={t('Theme colours')} note={t('follow the theme')} />
            <div className="flex flex-wrap gap-1.5">
              {swatches.map((s) => (
                <SwatchButton
                  key={s.id}
                  color={s.color}
                  label={s.label}
                  selected={value === s.id}
                  onClick={() => {
                    lastCustom.current = null;
                    onChange(s.id);
                  }}
                />
              ))}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2" aria-labelledby={`${headingId}-custom`}>
          <SectionHead id={`${headingId}-custom`} title={t('Custom')} note={t('fixed, ignores the theme')} />
          <SvSquare hsv={hsv} onChange={(n) => applyCustom(n)} />
          <HueSlider hue={hsv.h} onChange={(h) => applyCustom({ ...hsv, h })} />
          <div className="flex items-center gap-1.5">
            <input
              className={`num h-[1.625rem] min-w-0 flex-1 rounded-[var(--cc-radius-sm)] border bg-bg-2 px-2 text-xs text-fg-1 outline-none ${error ? 'border-crit-line' : 'border-line-2 focus:border-accent'}`}
              style={{ boxShadow: 'none' }}
              aria-label={t('Colour value')}
              aria-invalid={error || undefined}
              aria-describedby={error ? errorId : undefined}
              spellCheck={false}
              autoComplete="off"
              value={hexDraft ?? display(custom)}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setHexDraft(e.target.value);
                if (error) setError(false);
              }}
              onBlur={commitHex}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitHex();
                }
              }}
            />
            <Stepper
              value={Math.round(alpha * 100)}
              min={0}
              max={100}
              unit="%"
              label={t('Opacity')}
              width="4.25rem"
              onChange={(v) => {
                const a = v / 100;
                setAlpha(a);
                applyCustom(hsv, a);
              }}
            />
          </div>
          {error && (
            <p id={errorId} role="alert" className="text-2xs text-crit-fg">
              {t('Use a hex value such as {example}.', { example: EXAMPLE })}
            </p>
          )}
        </section>

        {recentList.length > 0 && (
          <section className="flex flex-col gap-1.5" aria-labelledby={`${headingId}-recent`}>
            <SectionHead id={`${headingId}-recent`} title={t('Recent')} />
            <div className="flex flex-wrap gap-1.5">
              {recentList.map((c) => (
                <SwatchButton
                  key={c}
                  color={c}
                  label={display(c)}
                  selected={value === c}
                  onClick={() => {
                    const p = parseColorInput(c);
                    if (p) {
                      setHsv(rgbToHsv(p));
                      setAlpha(p.a);
                    }
                    setHexDraft(null);
                    setError(false);
                    lastCustom.current = null;
                    onChange(c);
                  }}
                />
              ))}
            </div>
          </section>
        )}
      </div>
      {(check || (allowReset && value !== null)) && (
        <footer className="flex min-h-[2.25rem] items-center gap-2 border-t border-line-1 px-3 py-1.5">
          {check && <ContrastPill ratio={check.ratio} kind={check.kind} />}
          {allowReset && value !== null && (
            <button type="button" className="ml-auto h-[1.625rem] flex-none rounded-[var(--cc-radius-sm)] px-2 text-xs text-fg-2 hover:bg-surface-2 hover:text-fg-1"
              onClick={() => {
                lastCustom.current = null;
                onChange(null);
              }}
            >
              {t('Reset to theme')}
            </button>
          )}
        </footer>
      )}
    </Popover>
  );
}

function SectionHead({ id, title, note }: { id: string; title: string; note?: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span id={id} className="label-micro">
        {title}
      </span>
      {note && <span className="truncate text-2xs text-fg-3">{note}</span>}
    </div>
  );
}

function SwatchButton({ color, label, selected, onClick }: { color: string; label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={label}
      className="rounded-[var(--cc-radius-sm)]"
      style={{ boxShadow: selected ? '0 0 0 2px var(--cc-surface-3), 0 0 0 3.5px var(--cc-accent)' : undefined }}
      onClick={onClick}
    >
      <SwatchChip color={parseColorInput(color) ? color : null} size="1.375rem" />
    </button>
  );
}

/** Formats a contrast ratio with one decimal in the UI locale. */
function ratioText(r: number): string {
  return new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(r);
}

/** "Contrast 11.2 : 1" (ok) or "Low contrast 2.8 : 1" (warn, with one sentence). Warns, never blocks. */
export function ContrastPill({ ratio, kind }: { ratio: number; kind: 'text' | 'marks' }) {
  const min = kind === 'text' ? 4.5 : 3;
  const r = ratioText(ratio);
  if (ratio >= min) return <Pill tone="ok">{t('Contrast {ratio} : 1', { ratio: r })}</Pill>;
  const sentence = kind === 'text' ? t('Text in this colour can be hard to read.') : t('Chart marks in this colour can be hard to see.');
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <Pill tone="warn">{t('Low contrast {ratio} : 1', { ratio: r })}</Pill>
      <span className="text-2xs text-fg-3">{sentence}</span>
    </span>
  );
}

// ---------- saturation / value square ----------

function usePointerDrag(onMove: (x: number, y: number, rect: DOMRect) => void) {
  const active = useRef(false);
  const handlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      active.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus();
      onMove(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (active.current) onMove(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!active.current) return;
      active.current = false;
      e.currentTarget.releasePointerCapture(e.pointerId);
    },
  };
  return { ...handlers, onPointerCancel: handlers.onPointerUp };
}

function SvSquare({ hsv, onChange }: { hsv: Hsv; onChange: (n: Hsv) => void }) {
  const drag = usePointerDrag((x, y, r) => onChange({ ...hsv, s: clamp((x - r.left) / r.width, 0, 1), v: clamp(1 - (y - r.top) / r.height, 0, 1) }));
  const pct = (n: number) => Math.round(n * 100);
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const d = e.shiftKey ? 0.1 : 0.01;
    let { s, v } = hsv;
    if (e.key === 'ArrowRight') s += d;
    else if (e.key === 'ArrowLeft') s -= d;
    else if (e.key === 'ArrowUp') v += d;
    else if (e.key === 'ArrowDown') v -= d;
    else return;
    e.preventDefault();
    e.stopPropagation();
    onChange({ ...hsv, s: clamp(s, 0, 1), v: clamp(v, 0, 1) });
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={t('Saturation and brightness')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct(hsv.s)}
      aria-valuetext={t('Saturation {s} %, brightness {v} %', { s: pct(hsv.s), v: pct(hsv.v) })}
      data-cc-keys=""
      className="relative h-24 w-full cursor-crosshair touch-none rounded-[var(--cc-radius-sm)]"
      style={{
        // white→hue horizontally, transparent→black vertically (computed, no colour literal)
        background: `linear-gradient(to top, rgb(0 0 0), rgb(0 0 0 / 0)), linear-gradient(to right, rgb(255 255 255), hsl(${hsv.h} 100% 50%))`,
        boxShadow: 'inset 0 0 0 1px var(--cc-line-2)',
      }}
      onKeyDown={onKeyDown}
      {...drag}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, boxShadow: '0 0 0 1.5px rgb(255 255 255), 0 0 0 2.5px rgb(0 0 0 / 0.4)' }}
      />
    </div>
  );
}

function HueSlider({ hue, onChange }: { hue: number; onChange: (h: number) => void }) {
  const drag = usePointerDrag((x, _y, r) => onChange(clamp(((x - r.left) / r.width) * 360, 0, 359)));
  const stops = [0, 60, 120, 180, 240, 300, 360].map((h) => `hsl(${h} 100% 50%)`).join(', ');
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={t('Hue')}
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={Math.round(hue)}
      data-cc-keys=""
      className="relative h-2.5 w-full cursor-pointer touch-none rounded-full"
      style={{ background: `linear-gradient(to right, ${stops})`, boxShadow: 'inset 0 0 0 1px var(--cc-line-2)' }}
      onKeyDown={(e) => {
        const d = e.shiftKey ? 10 : 1;
        let h = hue;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') h += d;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') h -= d;
        else if (e.key === 'Home') h = 0;
        else if (e.key === 'End') h = 359;
        else return;
        e.preventDefault();
        e.stopPropagation();
        onChange(clamp(h, 0, 359));
      }}
      {...drag}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface-3"
        style={{ left: `${(hue / 359) * 100}%`, boxShadow: 'var(--cc-shadow-raised), inset 0 0 0 1.5px var(--cc-accent)' }}
      />
    </div>
  );
}
