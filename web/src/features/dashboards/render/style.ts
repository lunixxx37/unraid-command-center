// Pure style helpers of the renderer: theme variables and background of the dashboard root (spec §6.2, §8.2,
// §8.5–§8.7) and the CSS custom properties a widget's Appearance overrides put on its wrapper (§5.6.4).
// Colours that reference the theme ('role:…', 'series:n') become var() expressions here, so DOM-rendered parts
// follow the dashboard theme without knowing it; canvas-drawn parts read the resolved values through the
// scoped chart theme (computed custom properties have their var() references substituted).
import type { CSSProperties } from 'react';
import { normalizeColor } from '../model/color';
import { deriveTheme, PADDING_PX } from '../model/theme';
import type { Appearance, Background, ColorRole, Design, FontId } from '../model/types';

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

/**
 * Inline custom properties of the dashboard root: every derived theme token plus the feature's own values.
 * Surface opacity and glass (Design › Style) are root properties, so changing them re-renders no widget:
 * - --cd-surface-op: default opacity of every widget surface ('60%'); a widget's own Opacity overrides it.
 * - --cd-glass: the backdrop filter of see-through surfaces ('blur(12px) saturate(1.2)'), or 'none'.
 * - --cd-surface-filter: the backdrop filter of widgets without an own Opacity: --cd-glass when the default
 *   opacity is below 100 %, else 'none' (an opaque surface needs no blur).
 */
export function rootVars(design: Design): CssVars {
  const vars: CssVars = { ...deriveTheme(design) };
  vars['--cd-sec-space'] = rem(clamp(Number(design.sectionSpacing), 0, 64, 20));
  const op = designSurfaceOpacity(design);
  const glass = designGlass(design);
  vars['--cd-surface-op'] = `${op}%`;
  vars['--cd-glass'] = glass > 0 ? `blur(${glass}px) saturate(1.2)` : 'none';
  vars['--cd-surface-filter'] = glass > 0 && op < 100 ? 'var(--cd-glass)' : 'none';
  return vars;
}

/** Dashboard default surface opacity in % (20–100, absent or invalid = 100). */
function designSurfaceOpacity(design: Design): number {
  return design.surfaceOpacity === undefined ? 100 : Math.round(clamp(Number(design.surfaceOpacity), 20, 100, 100));
}

/** Backdrop blur of the dashboard in px (0–24, absent or invalid = 0 = off). */
function designGlass(design: Design): number {
  return design.glass === undefined ? 0 : Math.round(clamp(Number(design.glass), 0, 24, 0));
}

/** A widget's own surface opacity in % (20–100), or undefined when it follows the dashboard. */
function ownOpacity(a: Appearance | undefined): number | undefined {
  const v: unknown = a?.opacity;
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.round(clamp(v, 20, 100, 100));
}

/**
 * Surface opacity a widget is rendered with, in %: its own Appearance › Opacity when set, else the dashboard's
 * Style › Surface opacity (absent = 100). Group appearance counts as the widget's own when passed merged
 * (mergeAppearance). A 'transparent' background is not reflected here (it paints no surface at all).
 */
export function effectiveSurfaceOpacity(a: Appearance | undefined, design: Design): number {
  return ownOpacity(a) ?? designSurfaceOpacity(design);
}

/**
 * Backdrop blur in px a widget surface gets: the dashboard's glass when the widget's effective opacity is below
 * 100 % and its background is not 'transparent', else 0.
 */
export function effectiveGlass(a: Appearance | undefined, design: Design): number {
  if (a?.background === 'transparent') return 0;
  return effectiveSurfaceOpacity(a, design) < 100 ? designGlass(design) : 0;
}

export type ImageBg = Extract<Background, { kind: 'image' }>;

/** Focal point (% of the image, 0 = left / top) of each 3×3 anchor. */
export const ANCHOR_FOCUS: Record<ImageBg['position'], { x: number; y: number }> = {
  'top-left': { x: 0, y: 0 },
  top: { x: 50, y: 0 },
  'top-right': { x: 100, y: 0 },
  left: { x: 0, y: 50 },
  center: { x: 50, y: 50 },
  right: { x: 100, y: 50 },
  'bottom-left': { x: 0, y: 100 },
  bottom: { x: 50, y: 100 },
  'bottom-right': { x: 100, y: 100 },
};

const ANCHOR_AT: Record<string, ImageBg['position']> = Object.fromEntries(
  Object.entries(ANCHOR_FOCUS).map(([k, v]) => [`${v.x} ${v.y}`, k as ImageBg['position']]),
);

/**
 * Focal point of an image background in % of the image (§8.7): the free point when both axes are finite (clamped
 * to 0–100), otherwise the 3×3 anchor's (unknown anchor → center).
 */
export function imageFocus(bg: ImageBg): { x: number; y: number } {
  const fx: unknown = bg.focusX;
  const fy: unknown = bg.focusY;
  if (typeof fx === 'number' && typeof fy === 'number' && Number.isFinite(fx) && Number.isFinite(fy)) {
    return { x: Math.min(100, Math.max(0, fx)), y: Math.min(100, Math.max(0, fy)) };
  }
  const a = Object.prototype.hasOwnProperty.call(ANCHOR_FOCUS, bg.position) ? ANCHOR_FOCUS[bg.position] : ANCHOR_FOCUS.center;
  return { x: a.x, y: a.y };
}

/** One axis snapped by thirds: below ⅓ → 0, above ⅔ → 100, else 50 (non-finite → 50). */
function snapThird(v: number): number {
  if (!Number.isFinite(v)) return 50;
  if (v < 100 / 3) return 0;
  if (v > 200 / 3) return 100;
  return 50;
}

/** The 3×3 anchor nearest to a free focal point (written next to focusX/Y so older readers degrade gracefully). */
export function nearestAnchor(x: number, y: number): ImageBg['position'] {
  return ANCHOR_AT[`${snapThird(x)} ${snapThird(y)}`];
}

/** Zoom in integer % as rendered: default 100; cover 100–400 (never reveals gaps), contain and tile 25–400. */
export function effectiveZoom(bg: ImageBg): number {
  const z: unknown = bg.zoom;
  const v = typeof z === 'number' && Number.isFinite(z) ? Math.round(z) : 100;
  return Math.min(400, Math.max(imageFit(bg) === 'cover' ? 100 : 25, v));
}

function imageFit(bg: ImageBg): ImageBg['fit'] {
  return bg.fit === 'contain' || bg.fit === 'tile' ? bg.fit : 'cover';
}

/**
 * Custom property with the display factor of the image box relative to the dashboard at 100 % (1 in view and
 * presentation; the editor zoom on the editor / Preview root, whose box is not transformed while the sheet is; the
 * preview-to-sheet ratio in the placement preview). The tile size and the fixed layer's height follow it, so they
 * keep their proportion to the content.
 */
export const BG_SCALE_VAR = '--cd-bg-z';

export interface ImageLayerStyle {
  /** clipping box: covers its containing block (the dashboard root, or the sticky fixed layer) */
  box: CSSProperties;
  /** the image, inset 0 inside the box: background-image / size / repeat / position plus the zoom transform */
  image: CSSProperties;
  /** colour layer above the image with the dim (§8.7), or null at dim 0 */
  scrim: CSSProperties | null;
}

/**
 * Layers of an image background (§8.7). The focal point is the background position ("x% y%" puts the image's
 * point x/y onto the box's point x/y) and the transform origin, so zooming keeps it in place. Cover / contain zoom
 * scales the image element; tile scales the tile size (natural width × zoom × BG_SCALE_VAR) without a transform.
 * Null when the asset is not a sha256 hash (nothing user-provided reaches a url()).
 */
export function imageLayerStyle(bg: ImageBg, scrimColor = 'var(--cc-bg-1)'): ImageLayerStyle | null {
  const url = assetUrl(bg.asset);
  if (!url) return null;
  const fit = imageFit(bg);
  const { x, y } = imageFocus(bg);
  const pos = `${pct(x)}% ${pct(y)}%`;
  const zoom = effectiveZoom(bg);
  const image: CSSProperties = { position: 'absolute', inset: 0, backgroundImage: `url("${url}")`, backgroundPosition: pos };
  if (fit === 'tile') {
    const w = Number(bg.width);
    image.backgroundSize = w > 0 && Number.isFinite(w) ? `calc(${Math.round(((w * zoom) / 100) * 100) / 100}px * var(${BG_SCALE_VAR}, 1)) auto` : 'auto';
    image.backgroundRepeat = 'repeat';
  } else {
    image.backgroundSize = fit;
    image.backgroundRepeat = 'no-repeat';
    if (zoom !== 100) {
      image.transform = `scale(${zoom / 100})`;
      image.transformOrigin = pos;
    }
  }
  const dim = clamp(Number(bg.dim), 0, 90, 55);
  const scrim: CSSProperties | null =
    dim > 0 ? { position: 'absolute', inset: 0, backgroundColor: `color-mix(in srgb, ${scrimColor} ${dim}%, transparent)` } : null;
  return { box: { position: 'absolute', inset: 0, overflow: 'hidden' }, image, scrim };
}

const pct = (v: number) => Math.round(v * 100) / 100;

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
  /**
   * Image background: separate elements behind the content, inside the root (scrolls) or inside the fixed layer.
   * Null for solid and gradient backgrounds (they stay CSS backgrounds of the root / fixed layer).
   */
  image: ImageLayerStyle | null;
  /** raster dots above the image and its scrim (inset 0 layer in the image box); null without image or dots */
  dots: CSSProperties | null;
}

/**
 * Background of the dashboard root: solid colour, gradient or image with fit / focal point / zoom / dim scrim,
 * plus the raster dots (§8.2 "painted only when Raster dots is on"). Stacking, top to bottom: dots, scrim, image,
 * background colour. `background-attachment: fixed` is never used.
 */
export function backgroundStyle(design: Design): BackgroundStyle {
  const bg = design.background;
  const content: Layer[] = [];
  let fixed = false;
  let image: ImageLayerStyle | null = null;
  if (bg?.kind === 'gradient') {
    const from = cssColor(bg.from) ?? 'var(--cc-bg-1)';
    const to = cssColor(bg.to) ?? 'var(--cc-bg-1)';
    const angle = clamp(Number(bg.angle), 0, 360, 180);
    content.push({ image: `linear-gradient(${angle}deg, ${from}, ${to})`, size: 'auto', repeat: 'no-repeat', position: '0 0' });
    fixed = !!bg.fixed;
  } else if (bg?.kind === 'image') {
    image = imageLayerStyle(bg);
    if (image) fixed = !!bg.fixed;
  }
  const root: CSSProperties = { backgroundColor: 'var(--cc-bg-1)' };
  if (image) {
    // the dots must lie above the image element and its scrim: their own layer inside the image box
    const dots: CSSProperties | null = design.rasterDots ? { position: 'absolute', inset: 0, ...layersStyle([DOTS]) } : null;
    return { root, fixed: fixed ? { backgroundColor: 'var(--cc-bg-1)' } : null, image, dots };
  }
  const dots = design.rasterDots ? [DOTS] : [];
  if (fixed) {
    // dots go onto the fixed layer too, otherwise the layer would paint over them
    return { root, fixed: { backgroundColor: 'var(--cc-bg-1)', ...layersStyle([...dots, ...content]) }, image: null, dots: null };
  }
  return { root: { ...root, ...layersStyle([...dots, ...content]) }, fixed: null, image: null, dots: null };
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
 *
 * Surface: the frame paints color-mix(--cd-w-base | panel colour, --cd-w-op | dashboard --cd-surface-op).
 * - background 'transparent' → --cd-w-bg: transparent and --cd-w-filter: none (no surface, no glass);
 * - a colour → --cd-w-base (it still takes the dashboard opacity unless the widget has its own);
 * - own opacity → --cd-w-op ('100%' too, so the dashboard default never applies) and --cd-w-filter: the
 *   dashboard glass below 100 %, else none.
 */
export function appearanceStyle(a: Appearance | undefined): AppearanceStyle {
  const vars: CssVars = {};
  if (!a) return { vars, chartColors: false };
  // Surface
  if (a.background === 'transparent') {
    vars['--cd-w-bg'] = 'transparent';
    vars['--cd-w-filter'] = 'none';
  } else {
    const base = a.background !== undefined ? cssColor(a.background) : null;
    if (base) vars['--cd-w-base'] = base;
    const op = ownOpacity(a);
    if (op !== undefined) {
      vars['--cd-w-op'] = `${op}%`;
      vars['--cd-w-filter'] = op < 100 ? 'var(--cd-glass)' : 'none';
    }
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
