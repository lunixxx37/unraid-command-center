// Colour parsing, formatting, mixing and contrast for dashboard themes (spec §5.6.2, §8.2).
// Stored fixed colours are '#rgb', '#rrggbb' or rgb() (space or comma syntax, optional alpha).
// References 'role:<role>' and 'series:<3..10>' follow the theme. Everything else is rejected.
// No colour literal lives in this file (repository check); colours are built from numbers.

import type { ColorRole, ColorValue } from './types';

/** Channels 0–255 (may be fractional while computing), alpha 0–1. */
export interface RGBA { r: number; g: number; b: number; a: number }

export const COLOR_ROLES: readonly ColorRole[] = ['background', 'panel', 'border', 'text', 'primary', 'secondary', 'accent'];
/** Series colours offered as theme references (series 1 and 2 are the Primary and Secondary roles). */
export const SERIES_REFS: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10];

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const NUM = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))';
const ALPHA = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)%?)';
const RGB_SPACE_RE = new RegExp(`^rgba?\\(\\s*${NUM}\\s+${NUM}\\s+${NUM}\\s*(?:\\/\\s*${ALPHA}\\s*)?\\)$`, 'i');
const RGB_COMMA_RE = new RegExp(`^rgba?\\(\\s*${NUM}\\s*,\\s*${NUM}\\s*,\\s*${NUM}\\s*(?:,\\s*${ALPHA}\\s*)?\\)$`, 'i');
const ROLE_REF_RE = /^role:(background|panel|border|text|primary|secondary|accent)$/;
const SERIES_REF_RE = /^series:(3|4|5|6|7|8|9|10)$/;
/** Longest accepted colour string; guards the regular expressions against hostile input. */
const MAX_COLOR_LEN = 64;

function parseAlpha(s: string | undefined): number | null {
  if (s === undefined) return 1;
  const pct = s.endsWith('%');
  const n = Number(pct ? s.slice(0, -1) : s);
  if (!Number.isFinite(n)) return null;
  const a = pct ? n / 100 : n;
  return a >= 0 && a <= 1 ? a : null;
}

/** Parse a fixed colour. Returns null for anything that is not '#rgb', '#rrggbb' or rgb(). */
export function parseColor(input: unknown): RGBA | null {
  if (typeof input !== 'string' || input.length > MAX_COLOR_LEN) return null;
  const s = input.trim();
  const hex = HEX_RE.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const m = RGB_SPACE_RE.exec(s) ?? RGB_COMMA_RE.exec(s);
  if (!m) return null;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (![r, g, b].every((c) => Number.isFinite(c) && c >= 0 && c <= 255)) return null;
  const a = parseAlpha(m[4]);
  if (a === null) return null;
  return { r, g, b, a };
}

/** True for a valid fixed colour (no references). */
export function isValidColor(input: unknown): input is string {
  return parseColor(input) !== null;
}

/** True for a theme reference 'role:x' or 'series:n'. */
export function isColorRef(input: unknown): input is string {
  return typeof input === 'string' && (ROLE_REF_RE.test(input) || SERIES_REF_RE.test(input));
}

/** True for anything that may be stored as a ColorValue (fixed colour or reference). */
export function isColorValue(input: unknown): input is ColorValue {
  return isColorRef(input) || isValidColor(input);
}

const clamp255 = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
const hex2 = (v: number) => clamp255(v).toString(16).padStart(2, '0');
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** '#rrggbb' (alpha ignored). */
export function formatHex(c: RGBA): string {
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
}

/** 'rgb(r g b / a)', the notation of tokens.css. */
export function formatRgb(c: RGBA): string {
  return `rgb(${clamp255(c.r)} ${clamp255(c.g)} ${clamp255(c.b)} / ${round3(Math.min(1, Math.max(0, c.a)))})`;
}

/** Opaque → '#rrggbb', translucent → 'rgb(r g b / a)'. */
export function formatColor(c: RGBA): string {
  return c.a >= 1 ? formatHex(c) : formatRgb(c);
}

/** Canonical form of a fixed colour (lowercase hex or rgb() with alpha), or null when invalid. */
export function normalizeColor(input: unknown): string | null {
  const c = parseColor(input);
  return c ? formatColor(c) : null;
}

/** Canonical form of a ColorValue (references are kept as they are), or null when invalid. */
export function normalizeColorValue(input: unknown): ColorValue | null {
  if (isColorRef(input)) return input;
  return normalizeColor(input);
}

/** Linear interpolation in sRGB, `t` towards `b`. `t` outside 0–1 extrapolates (clamped per channel on output). */
export function mix(a: RGBA, b: RGBA, t: number): RGBA {
  return {
    r: Math.min(255, Math.max(0, a.r + (b.r - a.r) * t)),
    g: Math.min(255, Math.max(0, a.g + (b.g - a.g) * t)),
    b: Math.min(255, Math.max(0, a.b + (b.b - a.b) * t)),
    a: a.a + (b.a - a.a) * t,
  };
}

/** Colour `c` with opacity `x`. */
export function alpha(c: RGBA, x: number): RGBA {
  return { r: c.r, g: c.g, b: c.b, a: x };
}

/** `fg` composited over an opaque `bg`. */
export function composite(fg: RGBA, bg: RGBA): RGBA {
  const a = fg.a;
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
}

function channel(v: number): number {
  const s = clamp255(v) / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance (alpha ignored). */
export function luminance(c: RGBA): number {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/**
 * WCAG contrast ratio 1–21 of `fg` on `bg`. A translucent `fg` is composited over `bg` first; the alpha of
 * `bg` is ignored (treated as opaque). Strings are parsed; an invalid colour yields 1.
 */
export function contrast(fg: RGBA | string, bg: RGBA | string): number {
  const f = typeof fg === 'string' ? parseColor(fg) : fg;
  const b = typeof bg === 'string' ? parseColor(bg) : bg;
  if (!f || !b) return 1;
  const bo = { ...b, a: 1 };
  const fo = f.a < 1 ? composite(f, bo) : f;
  const l1 = luminance(fo);
  const l2 = luminance(bo);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export type SeriesFallback = ((n: number) => string | undefined | null) | Partial<Record<number, string>>;

/**
 * Resolve a stored ColorValue to a concrete colour string.
 * - fixed colour → its canonical form
 * - 'role:x' → the role colour of `roles`
 * - 'series:n' → `seriesFallback(n)` (the base set's series colour, e.g. read from computed style)
 * Returns null when the value is invalid or cannot be resolved (the caller then uses its theme default).
 */
export function resolveColorValue(value: unknown, roles: Partial<Record<ColorRole, ColorValue>>, seriesFallback?: SeriesFallback): string | null {
  if (typeof value !== 'string') return null;
  const role = ROLE_REF_RE.exec(value);
  if (role) {
    const v = roles[role[1] as ColorRole];
    // Roles are fixed colours; a reference inside a role is not followed (no cycles).
    return isValidColor(v) ? normalizeColor(v) : null;
  }
  const series = SERIES_REF_RE.exec(value);
  if (series) {
    const n = Number(series[1]);
    if (!seriesFallback) return null;
    const v = typeof seriesFallback === 'function' ? seriesFallback(n) : seriesFallback[n];
    return typeof v === 'string' && v ? v : null;
  }
  return normalizeColor(value);
}

/** Alias used by the architecture document. */
export const resolveColor = resolveColorValue;
