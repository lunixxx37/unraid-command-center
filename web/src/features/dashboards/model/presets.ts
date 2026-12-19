// Built-in theme presets (spec §8.1, §8.3). Values are data in presets.json (check.mjs forbids hex literals here).
// Applying a preset replaces all Theme and Style values; layout, background image, widgets and per-widget
// overrides stay (§8.1).

import { t } from '@/i18n';
import raw from '../presets.json';
import { normalizeColor, normalizeColorValue } from './color';
import type { Background, ColorRole, DashboardPrefs, Design, FontId, PresetId } from './types';

export type BuiltinPresetId = Exclude<PresetId, `custom:${string}`>;

/** Design fields a preset sets ("Theme" and "Style" tabs). */
export const STYLE_KEYS = [
  'base', 'roles', 'pins', 'rasterDots', 'radius', 'shadow', 'borderWidth', 'gap', 'outer', 'padding', 'font', 'numbers',
  'sizeScale', 'titleStyle', 'valueSize', 'headerDensity', 'surfaceOpacity', 'glass',
] as const satisfies readonly (keyof Design)[];
export type StyleKey = (typeof STYLE_KEYS)[number];
export type PresetStyle = Pick<Design, StyleKey>;

/**
 * Optional Style values and the value their absence means. Built-in presets do not set them (100 % / no glass);
 * a style without the key resets the design to that default, and absent equals the default when comparing.
 */
export const OPTIONAL_STYLE_DEFAULTS = { surfaceOpacity: 100, glass: 0 } as const satisfies Partial<Record<StyleKey, number>>;
type OptionalStyleKey = keyof typeof OPTIONAL_STYLE_DEFAULTS;
const OPTIONAL_STYLE_KEYS = Object.keys(OPTIONAL_STYLE_DEFAULTS) as OptionalStyleKey[];
const isOptionalStyleKey = (k: StyleKey): k is OptionalStyleKey => (OPTIONAL_STYLE_KEYS as StyleKey[]).includes(k);

/** Design fields of the "Layout" tab, never touched by a preset. */
export const LAYOUT_KEYS = ['width', 'maxWidth', 'align', 'sectionSpacing', 'sidebar', 'foldGuide'] as const satisfies readonly (keyof Design)[];

export interface PresetDef {
  id: BuiltinPresetId;
  /** proper name, English in every locale */
  name: string;
  style: PresetStyle;
  /** background a preset brings along (solid or gradient); an image background of a dashboard is kept */
  background: Extract<Background, { kind: 'solid' } | { kind: 'gradient' }>;
}

export const BUILTIN_PRESET_IDS: readonly BuiltinPresetId[] = ['midnight', 'cyber-blue', 'aurora', 'minimal-dark', 'high-contrast', 'clean-light', 'noc'];
export const DEFAULT_PRESET: BuiltinPresetId = 'midnight';

/** One line of character per preset (English source, translated where shown). */
const CHARACTER: Record<BuiltinPresetId, string> = {
  midnight: 'Default instrument look',
  'cyber-blue': 'Deep navy with an electric blue',
  aurora: 'Soft gradient, large radii, more air',
  'minimal-dark': 'Hairlines only, monochrome charts',
  'high-contrast': 'Pure black, white text, strong borders',
  'clean-light': 'Light panels for bright rooms',
  noc: 'Large type for wall displays',
};

// ---- loading presets.json (trusted data; a malformed file is a developer error and throws) ----

const ROLE_KEYS: ColorRole[] = ['background', 'panel', 'border', 'text', 'primary', 'secondary', 'accent'];

function need<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new Error(`presets.json: invalid ${what}`);
  return v;
}

type RawPreset = (typeof raw.presets)[number];

function loadPreset(p: RawPreset): PresetDef {
  const id = p.id as BuiltinPresetId;
  if (!BUILTIN_PRESET_IDS.includes(id)) throw new Error(`presets.json: unknown preset ${p.id}`);
  const rolesRaw = p.roles as Record<string, string>;
  const roles = {} as Record<ColorRole, string>;
  for (const k of ROLE_KEYS) roles[k] = need(normalizeColor(rolesRaw[k]), `${id}.roles.${k}`);
  const pins: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.pins as Record<string, string>)) pins[k] = need(normalizeColor(v), `${id}.pins.${k}`);
  const bg = p.background as { kind: string; from?: string; to?: string; angle?: number };
  const background: PresetDef['background'] =
    bg.kind === 'gradient'
      ? { kind: 'gradient', from: need(normalizeColorValue(bg.from), `${id}.from`), to: need(normalizeColorValue(bg.to), `${id}.to`), angle: Number(bg.angle) }
      : { kind: 'solid' };
  return {
    id,
    name: p.name,
    background,
    style: {
      base: p.base === 'light' ? 'light' : 'dark',
      roles,
      pins,
      rasterDots: !!p.rasterDots,
      radius: p.radius,
      shadow: p.shadow as Design['shadow'],
      borderWidth: p.borderWidth as Design['borderWidth'],
      gap: p.gap,
      outer: p.outer,
      padding: p.padding as Design['padding'],
      font: p.font as FontId,
      numbers: p.numbers as Design['numbers'],
      sizeScale: p.sizeScale,
      titleStyle: p.titleStyle as Design['titleStyle'],
      valueSize: p.valueSize as Design['valueSize'],
      headerDensity: p.headerDensity as Design['headerDensity'],
    },
  };
}

/** The seven built-in presets in display order. */
export const PRESETS: readonly PresetDef[] = BUILTIN_PRESET_IDS.map((id) => {
  const p = raw.presets.find((x) => x.id === id);
  return loadPreset(need(p, `preset ${id}`));
});

/** Inks of the base token sets: text on an accent surface (§8.2 text-on-accent). */
export const BASE_INKS: { dark: string; light: string } = {
  dark: need(normalizeColor(raw.inks.dark), 'inks.dark'),
  light: need(normalizeColor(raw.inks.light), 'inks.light'),
};
/** Shadow colour of each base set (shadow intensity, §8.5). */
export const SHADOW_INKS: { dark: string; light: string } = {
  dark: need(normalizeColor(raw.shadowInk.dark), 'shadowInk.dark'),
  light: need(normalizeColor(raw.shadowInk.light), 'shadowInk.light'),
};

export function isBuiltinPreset(id: unknown): id is BuiltinPresetId {
  return typeof id === 'string' && (BUILTIN_PRESET_IDS as readonly string[]).includes(id);
}

export function getPreset(id: string): PresetDef | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** Translated character line of a built-in preset ('' for custom ones). */
export function presetCharacter(id: string): string {
  return isBuiltinPreset(id) ? t(CHARACTER[id]) : '';
}

/** English source of the character line (for dictionaries and tests). */
export function presetCharacterSource(id: BuiltinPresetId): string {
  return CHARACTER[id];
}

/** Deep copy of a preset style (roles and pins are fresh objects; absent optional values have no key). */
function cloneStyle(s: PresetStyle): PresetStyle {
  const out: PresetStyle = { ...s, roles: { ...s.roles }, pins: s.pins ? { ...s.pins } : undefined };
  for (const k of OPTIONAL_STYLE_KEYS) if (out[k] === undefined) delete out[k];
  return out;
}

type CustomPreset = DashboardPrefs['customPresets'][number];

/** Style values of a preset id (built-in or 'custom:<id>' from the user's list), or undefined. */
export function presetStyle(id: string, custom?: readonly CustomPreset[]): PresetStyle | undefined {
  const builtin = getPreset(id);
  if (builtin) return cloneStyle(builtin.style);
  if (id.startsWith('custom:')) {
    const c = custom?.find((p) => p.id === id.slice(7));
    if (!c) return undefined;
    const s = {} as Record<StyleKey, unknown>;
    for (const k of STYLE_KEYS) s[k] = c.design[k];
    return cloneStyle(s as PresetStyle);
  }
  return undefined;
}

/**
 * Apply a preset to a design (one undo step for the caller). Theme and Style values are replaced; Layout values
 * are kept; an image background is kept, otherwise the preset's solid or gradient background is used.
 * Unknown ids return the design unchanged.
 */
export function applyPreset(design: Design, id: PresetId | string, custom?: readonly CustomPreset[]): Design {
  const style = presetStyle(id, custom);
  if (!style) return design;
  const builtin = getPreset(id);
  let background: Background = design.background;
  if (design.background.kind !== 'image' && builtin) background = { ...builtin.background };
  const out: Design = { ...design, ...style, preset: id as PresetId, background };
  // optional Style values the preset does not set fall back to their default (no key)
  for (const k of OPTIONAL_STYLE_KEYS) if (style[k] === undefined) delete out[k];
  return out;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** True when a Theme or Style value differs from the preset the design is based on ("· edited"). */
export function isPresetEdited(design: Design, custom?: readonly CustomPreset[]): boolean {
  const style = presetStyle(design.preset, custom);
  if (!style) return false;
  for (const k of STYLE_KEYS) {
    if (k === 'roles') {
      if (ROLE_KEYS.some((r) => normalizeColor(design.roles[r]) !== normalizeColor(style.roles[r]))) return true;
    } else if (k === 'pins') {
      if (!sameJson(sortKeys(design.pins ?? {}), sortKeys(style.pins ?? {}))) return true;
    } else if (isOptionalStyleKey(k)) {
      if ((design[k] ?? OPTIONAL_STYLE_DEFAULTS[k]) !== (style[k] ?? OPTIONAL_STYLE_DEFAULTS[k])) return true;
    } else if (!sameJson(design[k], style[k])) return true;
  }
  return false;
}

function sortKeys(o: Record<string, string>): [string, string | null][] {
  return Object.keys(o)
    .sort()
    .map((k) => [k, normalizeColor(o[k])]);
}

/** Copy of the Theme and Style values of a design, e.g. for "Save current style as my preset". */
export function extractStyle(design: Design): PresetStyle & { preset: PresetId } {
  const s = {} as Record<StyleKey, unknown>;
  for (const k of STYLE_KEYS) s[k] = design[k];
  return { ...cloneStyle(s as PresetStyle), preset: design.preset };
}
