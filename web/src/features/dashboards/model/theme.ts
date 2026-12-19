// deriveTheme: role colours + style values → concrete CSS custom properties for the dashboard root (spec §8.2, §8.5).
// Every colour is written as '#rrggbb' (opaque) or 'rgb(r g b / a)' (translucent). Never var() or color-mix():
// chart code parses these strings. Status, hatch, temperature and series 3–10 tokens are never written; the
// alias tokens are re-declared by CSS on the dashboard root (render/dashboard.css), not by this function.

import { alpha, composite, contrast, formatColor, formatHex, formatRgb, mix, parseColor, type RGBA } from './color';
import { BASE_INKS, PRESETS, SHADOW_INKS, getPreset } from './presets';
import type { ColorRole, Design, FontId } from './types';

export type ThemeVars = Record<string, string>;

/**
 * Tokens defined through other tokens in tokens.css. They are re-declared on the dashboard root with their
 * original expressions so they resolve against the dashboard's values (§6.2 item 3). A unit test compares this
 * list with tokens.css.
 */
export const ALIAS_TOKENS: readonly string[] = [
  '--cc-map-http',
  '--cc-map-direct',
  '--cc-map-outbound',
  '--cc-shadow-popover',
  '--cc-shadow-dialog',
  '--cc-focus-ring',
];

const STATUS = ['ok', 'warn', 'crit', 'info', 'off'].flatMap((s) => [`--cc-${s}`, `--cc-${s}-text`, `--cc-${s}-bg`, `--cc-${s}-line`]);

/** Tokens a theme never writes; they keep the value of the base set (§8.2). */
export const NEVER_WRITTEN: readonly string[] = [
  ...STATUS,
  '--cc-glow-warn',
  '--cc-glow-crit',
  '--cc-na-bg',
  '--cc-na-hatch',
  '--cc-na-hatch-strong',
  '--cc-temp-0', '--cc-temp-1', '--cc-temp-2', '--cc-temp-3', '--cc-temp-4',
  '--cc-series-3', '--cc-series-4', '--cc-series-5', '--cc-series-6', '--cc-series-7', '--cc-series-8', '--cc-series-9', '--cc-series-10',
  '--cc-series-area-opacity',
  '--cc-glass', '--cc-glass-strong', '--cc-scrim', '--cc-blur', '--cc-blur-strong', '--cc-saturate',
  '--cc-radius-xs', '--cc-radius-xl', '--cc-radius-full',
  '--cc-font-mono',
  '--cc-dur-1', '--cc-dur-2', '--cc-dur-3', '--cc-dur-4', '--cc-dur-value', '--cc-dur-live', '--cc-dur-flow',
  '--cc-ease-out', '--cc-ease-in-out', '--cc-ease-in', '--cc-stagger',
];

/** True for a token deriveTheme must not write (never-written or alias). */
export function isProtectedToken(token: string): boolean {
  return NEVER_WRITTEN.includes(token) || ALIAS_TOKENS.includes(token);
}

/**
 * Derived colour tokens and the roles they derive from. A pinned value wins over the derivation until the user
 * changes one of these roles (§8.2); `setRole` drops such pins. Only these tokens may be pinned.
 */
export const PIN_SOURCES: Readonly<Record<string, readonly ColorRole[]>> = {
  '--cc-bg-0': ['background', 'text'],
  '--cc-bg-2': ['background', 'text'],
  '--cc-raster-dot': ['background', 'text'],
  '--cc-map-land': ['background', 'text'],
  '--cc-map-land-hover': ['background', 'text'],
  '--cc-map-border': ['background', 'text'],
  '--cc-map-dot': ['background', 'text'],
  '--cc-surface-2': ['panel', 'text'],
  '--cc-surface-3': ['panel', 'text'],
  '--cc-line-2': ['border', 'text'],
  '--cc-line-3': ['border', 'text'],
  '--cc-grid': ['panel', 'border'],
  '--cc-text-2': ['text', 'panel'],
  '--cc-text-3': ['text', 'panel'],
  '--cc-text-4': ['text', 'panel'],
  '--cc-map-approx': ['text', 'panel'],
  '--cc-accent-text': ['primary', 'text'],
  '--cc-accent-strong': ['primary'],
  '--cc-text-on-accent': ['primary'],
  '--cc-heat-1': ['panel', 'text', 'primary'],
  '--cc-heat-2': ['panel', 'text', 'primary'],
  '--cc-heat-3': ['panel', 'text', 'primary'],
  '--cc-heat-4': ['panel', 'text', 'primary'],
  '--cc-heat-5': ['panel', 'text', 'primary'],
};

export const PINNABLE_TOKENS: readonly string[] = Object.keys(PIN_SOURCES);

const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };

/** Font stacks of the "Font" setting (§8.5). 'theme' and 'geist' keep the base stack and write nothing. */
const FONT_STACKS: Partial<Record<FontId, string>> = {
  'geist-mono': '"Geist Mono Variable", "Geist Mono", ui-monospace, "Cascadia Mono", "SF Mono", Consolas, monospace',
  'system-ui': 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  'system-serif': 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  'system-mono': 'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};

/** Widget padding of the "Widget padding" setting in px (§8.5). */
export const PADDING_PX: Record<Design['padding'], number> = { compact: 12, comfortable: 16, spacious: 20 };
/** Panel header height of the "Header density" setting in px (§8.5). */
export const HEADER_PX: Record<Design['headerDensity'], number> = { normal: 40, compact: 32 };

const rem = (px: number) => `${Math.round((px / 16) * 10000) / 10000}rem`;

function roleColor(design: Design, role: ColorRole): RGBA {
  const own = parseColor(design.roles?.[role]);
  if (own) return { ...own, a: 1 };
  // Fallback: the preset's (or Midnight's) role value. Roles are opaque by definition.
  const p = getPreset(design.preset) ?? PRESETS[0];
  return { ...(parseColor(p.style.roles[role]) as RGBA), a: 1 };
}

/** text-3 = mix(Text, Panel, 0.5), then moved towards Text until it reaches 4.5 : 1 on Panel (§8.2). */
function deriveText3(text: RGBA, panel: RGBA): RGBA {
  for (let t = 0.5; t > 0; t = Math.round((t - 0.01) * 100) / 100) {
    const c = mix(text, panel, t);
    if (contrast(c, panel) >= 4.5) return c;
  }
  return text;
}

function shadowTokens(level: Design['shadow'], base: Design['base']): { panel: string; raised: string } {
  const ink = parseColor(base === 'light' ? SHADOW_INKS.light : SHADOW_INKS.dark) as RGBA;
  const a = (x: number) => formatRgb(alpha(ink, x));
  const light = base === 'light';
  switch (level) {
    case 0:
      return { panel: 'none', raised: 'none' };
    case 1:
      // the base set's own values (subtle)
      return light
        ? { panel: `0 1px 2px ${a(0.06)}, 0 0 0 1px ${a(0.02)}`, raised: `0 6px 18px -8px ${a(0.22)}` }
        : { panel: `inset 0 1px 0 ${formatRgb(alpha(WHITE, 0.035))}, 0 1px 2px ${a(0.35)}`, raised: `0 6px 18px -6px ${a(0.55)}` };
    case 2:
      return light
        ? { panel: `0 4px 14px -6px ${a(0.16)}, 0 0 0 1px ${a(0.02)}`, raised: `0 10px 24px -10px ${a(0.28)}` }
        : { panel: `inset 0 1px 0 ${formatRgb(alpha(WHITE, 0.04))}, 0 6px 18px -8px ${a(0.5)}`, raised: `0 10px 26px -8px ${a(0.62)}` };
    default:
      return light
        ? { panel: `0 10px 28px -12px ${a(0.3)}, 0 0 0 1px ${a(0.03)}`, raised: `0 16px 36px -12px ${a(0.36)}` }
        : { panel: `inset 0 1px 0 ${formatRgb(alpha(WHITE, 0.05))}, 0 12px 30px -10px ${a(0.68)}`, raised: `0 18px 40px -12px ${a(0.75)}` };
  }
}

/**
 * Complete list of custom properties for a dashboard root. Keys are '--cc-*' tokens plus the feature's own
 * '--cd-highlight' (Accent role) and '--cd-border-w' (border width). Not covered here (render/ThemeRoot decides
 * by data attributes): numbers face, title style, value size, size scale, raster dots, background painting.
 */
export function deriveTheme(design: Design): ThemeVars {
  const base = design.base === 'light' ? 'light' : 'dark';
  const pins = design.pins ?? {};
  const out: ThemeVars = {};
  /** Set a colour token: a valid pin wins over the derived value. Returns the effective colour. */
  const put = (token: string, derived: RGBA): RGBA => {
    const pinned = PIN_SOURCES[token] && Object.prototype.hasOwnProperty.call(pins, token) ? parseColor(pins[token]) : null;
    const c = pinned ?? derived;
    out[token] = formatColor(c);
    return c;
  };

  const bg = roleColor(design, 'background');
  const panel = roleColor(design, 'panel');
  const border = roleColor(design, 'border');
  const text = roleColor(design, 'text');
  const primary = roleColor(design, 'primary');
  const secondary = roleColor(design, 'secondary');
  const accent = roleColor(design, 'accent');
  const inkDark = parseColor(BASE_INKS.dark) as RGBA;
  const inkLight = parseColor(BASE_INKS.light) as RGBA;

  // Background
  put('--cc-bg-1', bg);
  put('--cc-bg-0', mix(bg, text, -0.03));
  put('--cc-bg-2', mix(bg, text, 0.03));
  put('--cc-raster-dot', mix(bg, text, 0.07));
  put('--cc-map-land', mix(bg, text, 0.07));
  put('--cc-map-land-hover', mix(bg, text, 0.14));
  put('--cc-map-border', mix(bg, text, 0.16));
  put('--cc-map-dot', mix(bg, text, 0.42));
  out['--cc-map-ocean'] = formatRgb(alpha(bg, 0));

  // Panel
  put('--cc-surface-1', panel);
  const surface2 = put('--cc-surface-2', mix(panel, text, 0.04));
  put('--cc-surface-3', mix(panel, text, 0.08));

  // Border
  put('--cc-line-1', border);
  put('--cc-line-2', mix(border, text, 0.12));
  put('--cc-line-3', mix(border, text, 0.28));
  put('--cc-grid', mix(panel, border, 0.6));

  // Text
  put('--cc-text-1', text);
  out['--cc-map-server'] = formatHex(text);
  const text2 = put('--cc-text-2', mix(text, panel, 0.28));
  put('--cc-text-3', deriveText3(text, panel));
  put('--cc-text-4', mix(text, panel, 0.66));
  put('--cc-map-approx', text2);

  // Primary
  put('--cc-accent', primary);
  out['--cc-series-1'] = formatHex(primary);
  put('--cc-accent-text', mix(primary, text, 0.25));
  const strong = put('--cc-accent-strong', base === 'light' ? mix(primary, BLACK, 0.25) : mix(primary, WHITE, 0.35));
  out['--cc-accent-bg'] = formatRgb(alpha(primary, 0.12));
  out['--cc-accent-bg-strong'] = formatRgb(alpha(primary, 0.2));
  out['--cc-line-accent'] = formatRgb(alpha(primary, 0.45));
  out['--cc-ambient-1'] = formatRgb(alpha(primary, 0.055));
  out['--cc-glow-accent'] =
    base === 'light'
      ? `0 0 0 1px ${formatRgb(alpha(primary, 0.5))}, 0 0 0 4px ${formatRgb(alpha(primary, 0.12))}`
      : `0 0 0 1px ${formatRgb(alpha(primary, 0.4))}, 0 0 18px -4px ${formatRgb(alpha(primary, 0.45))}`;
  put('--cc-text-on-accent', contrast(inkDark, primary) >= contrast(inkLight, primary) ? inkDark : inkLight);

  // Heat ramp: heat-0 = surface-2, 1…5 mixed towards Primary, heat-6 = accent-strong
  out['--cc-heat-0'] = formatHex(composite(surface2, panel));
  [0.2, 0.4, 0.6, 0.8, 0.9].forEach((t, i) => put(`--cc-heat-${i + 1}`, mix(composite(surface2, panel), primary, t)));
  out['--cc-heat-6'] = formatHex(composite(strong, panel));

  // Secondary
  out['--cc-series-2'] = formatHex(secondary);
  out['--cc-ambient-2'] = formatRgb(alpha(secondary, 0.04));

  // Accent role: the dashboard highlight (section markers, group brackets, header marker)
  out['--cd-highlight'] = formatHex(accent);

  // Style values
  const sh = shadowTokens(design.shadow, base);
  out['--cc-shadow-panel'] = sh.panel;
  out['--cc-shadow-raised'] = sh.raised;
  const r = Math.min(24, Math.max(0, Math.round(Number(design.radius) || 0)));
  out['--cc-radius-lg'] = `${r}px`;
  out['--cc-radius-md'] = `${Math.round(r * 0.7)}px`;
  out['--cc-radius-sm'] = `${Math.round(r * 0.5)}px`;
  out['--cd-border-w'] = `${design.borderWidth === 0 || design.borderWidth === 2 ? design.borderWidth : 1}px`;
  out['--cc-gap'] = rem(Number(design.gap) || 0);
  out['--cc-page-pad'] = rem(Number(design.outer) || 0);
  out['--cc-panel-pad'] = rem(PADDING_PX[design.padding] ?? 16);
  out['--cc-panel-head-h'] = rem(HEADER_PX[design.headerDensity] ?? 40);
  const font = FONT_STACKS[design.font];
  if (font) out['--cc-font-sans'] = font;

  return out;
}

/**
 * Change one role colour. Pins that derive from this role are removed, so the derivation takes over again
 * (§8.2: "a pinned value wins … until the user changes the role it derives from").
 */
export function setRole(design: Design, role: ColorRole, value: string): Design {
  const pins: Record<string, string> = {};
  for (const [k, v] of Object.entries(design.pins ?? {})) if (!(PIN_SOURCES[k] ?? []).includes(role)) pins[k] = v;
  return { ...design, roles: { ...design.roles, [role]: value }, pins };
}

export interface ContrastCheck {
  id: 'text-panel' | 'text-background' | 'primary-panel';
  /** English label (translated where shown) */
  label: string;
  ratio: number;
  /** required ratio: 4.5 for text, 3 for marks */
  min: number;
  ok: boolean;
}

/** The three contrast checks under the colour roles (§8.2). They warn and never block. */
export function contrastChecks(design: Design): ContrastCheck[] {
  const v = deriveTheme(design);
  const row = (id: ContrastCheck['id'], label: string, fg: string, bgc: string, min: number): ContrastCheck => {
    const ratio = Math.round(contrast(fg, bgc) * 10) / 10;
    return { id, label, ratio, min, ok: ratio >= min };
  };
  return [
    row('text-panel', 'Text on Panel', v['--cc-text-1'], v['--cc-surface-1'], 4.5),
    row('text-background', 'Text on Background', v['--cc-text-1'], v['--cc-bg-1'], 4.5),
    row('primary-panel', 'Primary on Panel', v['--cc-accent'], v['--cc-surface-1'], 3),
  ];
}
