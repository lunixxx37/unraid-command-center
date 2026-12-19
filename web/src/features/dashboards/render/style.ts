// Pure style helpers of the renderer: theme variables and background of the dashboard root (spec §6.2, §8.2,
// §8.5–§8.7) and the CSS custom properties a widget's Appearance overrides put on its wrapper (§5.6.4).
// Colours that reference the theme ('role:…', 'series:n') become var() expressions here, so DOM-rendered parts
// follow the dashboard theme without knowing it; canvas-drawn parts read the resolved values through the
// scoped chart theme (computed custom properties have their var() references substituted).
import type { CSSProperties } from 'react';
import { normalizeColor } from '../model/color';
import { deriveTheme, PADDING_PX } from '../model/theme';
import type { Appearance, ColorRole, Design, FontId } from '../model/types';

export type CssVars = Record<string, string>;

/** Token a colour role stands for inside the dashboard. */
const ROLE_VAR: Record<ColorRole, string> = {
  background: '--cc-bg-1',
  panel: '--cc-surface-1',
  border: '--cc-line-1',
  text: '--cc-text-1',
  primary: '--cc-accent',
  secondary: '--cc-series-2',
  accent: '--cd-highlight',
};

const ROLE_RE = /^role:(background|panel|border|text|primary|secondary|accent)$/;
const SERIES_RE = /^series:(\d{1,2})$/;

/**
 * A stored colour value as a CSS colour: references become var() of the dashboard token (they follow the theme),
 * fixed colours are normalised. Null for anything invalid (the caller keeps the theme default). Never returns
 * user text verbatim, so nothing can be injected into a style declaration.
 */
export function cssColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const role = ROLE_RE.exec(value);
  if (role) return `var(${ROLE_VAR[role[1] as ColorRole]})`;
  const series = SERIES_RE.exec(value);
  if (series) {
    const n = Number(series[1]);
    return n >= 1 && n <= 10 ? `var(--cc-series-${n})` : null;
  }
  return normalizeColor(value);
}

/** Set a custom property unless the value refers to the property itself (would be a cycle → invalid). */
function put(out: CssVars, token: string, expr: string | null | undefined) {
  if (!expr || expr === `var(${token})`) return;
  out[token] = expr;
}

const rem = (px: number) => `${Math.round((px / 16) * 10000) / 10000}rem`;

// ---------------------------------------------------------------------------------------------------------------
// Dashboard root

/** Inline custom properties of the dashboard root: every derived theme token plus the feature's own values. */
export function rootVars(design: Design): CssVars {
  const vars: CssVars = { ...deriveTheme(design) };
  vars['--cd-sec-space'] = rem(clamp(Number(design.sectionSpacing), 0, 64, 20));
  return vars;
}

const POSITION: Record<string, string> = {
  'top-left': 'left top',
  top: 'center top',
  'top-right': 'right top',
  left: 'left center',
  center: 'center center',
  right: 'right center',
  'bottom-left': 'left bottom',
  bottom: 'center bottom',
  'bottom-right': 'right bottom',
};

const ASSET_RE = /^[0-9a-f]{64}$/;

/** Same-origin address of a stored background image (§8.7); null for anything that is not a sha256 hash. */
export function assetUrl(hash: unknown): string | null {
  return typeof hash === 'string' && ASSET_RE.test(hash) ? `/api/dashboards/assets/${hash}` : null;
}

interface Layer {
  image: string;
  size: string;
  repeat: string;
  position: string;
}

const DOTS: Layer = { image: 'radial-gradient(var(--cc-raster-dot) 1px, transparent 1.5px)', size: '24px 24px', repeat: 'repeat', position: '0 0' };

function layersStyle(layers: Layer[]): CSSProperties {
  if (!layers.length) return {};
  return {
    backgroundImage: layers.map((l) => l.image).join(', '),
    backgroundSize: layers.map((l) => l.size).join(', '),
    backgroundRepeat: layers.map((l) => l.repeat).join(', '),
    backgroundPosition: layers.map((l) => l.position).join(', '),
  };
}

export interface BackgroundStyle {
  /** style of the dashboard root (scrolls with the content) */
  root: CSSProperties;
  /** "Fixed while scrolling": a separate sticky layer at viewport size behind the content (§8.7), or null */
  fixed: CSSProperties | null;
}

/**
 * Background of the dashboard root: solid colour, gradient or image with fit / position / dim scrim, plus the
 * raster dots (§8.2 "painted only when Raster dots is on"). `background-attachment: fixed` is never used.
 */
export function backgroundStyle(design: Design): BackgroundStyle {
  const bg = design.background;
  const content: Layer[] = [];
  let fixed = false;
  if (bg?.kind === 'gradient') {
    const from = cssColor(bg.from) ?? 'var(--cc-bg-1)';
    const to = cssColor(bg.to) ?? 'var(--cc-bg-1)';
    const angle = clamp(Number(bg.angle), 0, 360, 180);
    content.push({ image: `linear-gradient(${angle}deg, ${from}, ${to})`, size: 'auto', repeat: 'no-repeat', position: '0 0' });
    fixed = !!bg.fixed;
  } else if (bg?.kind === 'image') {
    const url = assetUrl(bg.asset);
    if (url) {
      const dim = clamp(Number(bg.dim), 0, 90, 55);
      if (dim > 0) {
        const scrim = `color-mix(in srgb, var(--cc-bg-1) ${dim}%, transparent)`;
        content.push({ image: `linear-gradient(${scrim}, ${scrim})`, size: 'auto', repeat: 'no-repeat', position: '0 0' });
      }
      const fit = bg.fit === 'contain' || bg.fit === 'tile' ? bg.fit : 'cover';
      content.push({
        image: `url("${url}")`,
        size: fit === 'tile' ? 'auto' : fit,
        repeat: fit === 'tile' ? 'repeat' : 'no-repeat',
        position: POSITION[bg.position] ?? POSITION.center,
      });
      fixed = !!bg.fixed;
    }
  }
  const dots = design.rasterDots ? [DOTS] : [];
  const root: CSSProperties = { backgroundColor: 'var(--cc-bg-1)' };
  if (fixed) {
    // dots go onto the fixed layer too, otherwise the layer would paint over them
    return { root, fixed: { backgroundColor: 'var(--cc-bg-1)', ...layersStyle([...dots, ...content]) } };
  }
  return { root: { ...root, ...layersStyle([...dots, ...content]) }, fixed: null };
}

// ---------------------------------------------------------------------------------------------------------------
// Widget appearance

export interface AppearanceStyle {
  /** custom properties for the widget wrapper */
  vars: CssVars;
  /** the overrides change tokens canvas-drawn charts read → the frame mounts a nested chart theme provider */
  chartColors: boolean;
}

/** Font faces of the Appearance › Font setting. 'theme' writes nothing (the dashboard font applies). */
const WIDGET_FONTS: Partial<Record<FontId, string>> = {
  geist: '"Geist Variable", "Geist", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
  'geist-mono': 'var(--cc-font-mono)',
  'system-ui': 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  'system-serif': 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  'system-mono': 'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};

const CHART_TOKENS = ['--cc-text-1', '--cc-accent', '--cc-series-1', '--cc-font-sans'];

/** Widget padding presets in px (§5.6.4 "Compact · Comfortable"). */
const W_PADDING: Record<'compact' | 'comfortable', number> = { compact: PADDING_PX.compact, comfortable: PADDING_PX.comfortable };

/**
 * CSS custom properties of a widget's Appearance overrides (§5.6.4). Every field is optional and absent means
 * "follow the dashboard theme". dashboard.css consumes the --cd-w-* properties; text colour, accent and font
 * override the theme tokens on the wrapper so the widget content follows without knowing.
 */
export function appearanceStyle(a: Appearance | undefined): AppearanceStyle {
  const vars: CssVars = {};
  if (!a) return { vars, chartColors: false };
  // Surface
  if (a.background === 'transparent') vars['--cd-w-bg'] = 'transparent';
  else {
    const base = a.background !== undefined ? cssColor(a.background) : null;
    const op = a.opacity === undefined ? 100 : clamp(Number(a.opacity), 20, 100, 100);
    if (op < 100) vars['--cd-w-bg'] = `color-mix(in srgb, ${base ?? 'var(--cc-surface-1)'} ${op}%, transparent)`;
    else if (base) vars['--cd-w-bg'] = base;
  }
  put(vars, '--cd-w-border', a.borderColor !== undefined ? cssColor(a.borderColor) : null);
  if (a.borderWidth === 0 || a.borderWidth === 1 || a.borderWidth === 2) vars['--cd-w-border-w'] = `${a.borderWidth}px`;
  if (a.radius !== undefined && Number.isFinite(Number(a.radius))) vars['--cd-w-radius'] = `${clamp(Number(a.radius), 0, 24, 10)}px`;
  if (a.shadow === 'none') vars['--cd-w-shadow'] = 'none';
  else if (a.shadow === 'soft') vars['--cd-w-shadow'] = 'var(--cd-shadow-soft)';
  else if (a.shadow === 'raised') vars['--cd-w-shadow'] = 'var(--cc-shadow-raised)';
  // Spacing
  if (a.padding === 'compact' || a.padding === 'comfortable') vars['--cd-w-pad'] = rem(W_PADDING[a.padding]);
  else if (a.padding && typeof a.padding === 'object') {
    const p = a.padding;
    vars['--cd-w-pad'] = [p.t, p.r, p.b, p.l].map((v) => rem(clamp(Number(v), 0, 32, 0))).join(' ');
  }
  // Text
  put(vars, '--cc-text-1', a.textColor !== undefined ? cssColor(a.textColor) : null);
  if (a.font && WIDGET_FONTS[a.font]) vars['--cc-font-sans'] = WIDGET_FONTS[a.font] as string;
  // Identity: accent = live mark, bars, main series when the series colour is "Theme"
  if (a.accent !== undefined) {
    const acc = cssColor(a.accent);
    put(vars, '--cc-accent', acc);
    put(vars, '--cc-series-1', acc);
  }
  // tokens the chart theme reads (text, accent, main series, font face)
  const chartColors = CHART_TOKENS.some((k) => k in vars);
  return { vars, chartColors };
}

/** Group appearance applies to its members; a member's own values win. */
export function mergeAppearance(base: Appearance | undefined, own: Appearance | undefined): Appearance | undefined {
  if (!base) return own;
  if (!own) return base;
  return { ...base, ...own };
}

function clamp(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}
