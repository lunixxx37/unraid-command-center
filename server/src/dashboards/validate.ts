// Structural validation of Custom Dashboard documents and preferences (spec §2.3, §12.2).
//
// Policy (the browser normalises first, model/validate.ts; this is the second line of defence):
// - Objects are rebuilt from whitelisted fields, so unknown keys never reach the database.
// - Wrong types, unknown enum values, malformed ids or colours and exceeded limits are issues → 400.
// - Finite numbers outside their range are clamped (and rounded/snapped where the model uses steps).
// - Layout entries that point to no existing item are dropped (harmless leftovers).
// The widget registry lives in the browser only, so any well-formed widget type is accepted.
import { L } from '../i18n.js';
import { LIMITS, ID_RE, DASHBOARD_ID_RE, WIDGET_TYPE_RE, ASSET_HASH_RE } from './limits.js';
import type {
  Appearance,
  Background,
  ColorRole,
  DashboardDoc,
  DashboardPrefs,
  Design,
  DesignCore,
  Device,
  DeviceLayout,
  GroupItem,
  Issue,
  LayoutEntry,
  LinkTarget,
  PresentationSettings,
  Section,
  SectionItem,
  WidgetItem,
} from './types.js';

export type ValidateResult<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };

const MAX_ISSUES = 50;

/** Collects issues; every check returns a usable fallback so validation continues and reports all issues. */
class Ctx {
  issues: Issue[] = [];
  add(path: string, message: string) {
    if (this.issues.length < MAX_ISSUES) this.issues.push({ path, message });
  }
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const join = (base: string, key: string | number) => (typeof key === 'number' ? `${base}[${key}]` : base ? `${base}.${key}` : key);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// ---------- messages ----------
const msg = {
  type: (t: string) => L('Expected {type}.', 'Erwartet: {type}.', { type: t }),
  oneOf: (values: readonly (string | number)[]) => L('Must be one of: {values}.', 'Erlaubt sind: {values}.', { values: values.join(', ') }),
  tooLong: (max: number) => L('Longer than {max} characters.', 'Länger als {max} Zeichen.', { max }),
  tooMany: (max: number) => L('More than {max} entries.', 'Mehr als {max} Einträge.', { max }),
  id: (prefix: string) => L('Invalid id (expected {prefix}_ followed by 24 hex characters).', 'Ungültige Kennung (erwartet {prefix}_ und 24 Hex-Zeichen).', { prefix }),
  dupId: (id: string) => L('Duplicate id {id}.', 'Doppelte Kennung {id}.', { id }),
  color: () => L('Invalid colour. Use #rgb, #rrggbb, rgb(), role:<name> or series:<n>.', 'Ungültige Farbe. Erlaubt sind #rgb, #rrggbb, rgb(), role:<Name> oder series:<n>.'),
  fixedColor: () => L('Invalid colour. Use #rgb, #rrggbb or rgb().', 'Ungültige Farbe. Erlaubt sind #rgb, #rrggbb oder rgb().'),
};

// ---------- primitive checks ----------
function str(ctx: Ctx, v: unknown, path: string, max: number): string {
  if (typeof v !== 'string') {
    ctx.add(path, msg.type('string'));
    return '';
  }
  if (v.length > max) ctx.add(path, msg.tooLong(max));
  return v;
}
function optStr(ctx: Ctx, v: unknown, path: string, max: number): string | undefined {
  return v === undefined || v === null ? undefined : str(ctx, v, path, max);
}
function title(ctx: Ctx, v: unknown, path: string): string | null {
  return v === null || v === undefined ? null : str(ctx, v, path, LIMITS.titleChars);
}
function bool(ctx: Ctx, v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') {
    ctx.add(path, msg.type('boolean'));
    return false;
  }
  return v;
}
function optBool(ctx: Ctx, v: unknown, path: string): boolean | undefined {
  return v === undefined || v === null ? undefined : bool(ctx, v, path);
}
/** Finite number, clamped to [lo, hi]; optionally rounded to a step (step 1 = integer). */
function num(ctx: Ctx, v: unknown, path: string, lo: number, hi: number, step?: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    ctx.add(path, msg.type('number'));
    return lo;
  }
  let n = Math.min(hi, Math.max(lo, v));
  if (step) n = Math.min(hi, Math.max(lo, Math.round(n / step) * step));
  return n;
}
function optNum(ctx: Ctx, v: unknown, path: string, lo: number, hi: number, step?: number): number | undefined {
  return v === undefined || v === null ? undefined : num(ctx, v, path, lo, hi, step);
}
function oneOf<T extends string>(ctx: Ctx, v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
  ctx.add(path, msg.oneOf(allowed));
  return allowed[0];
}
function optOneOf<T extends string>(ctx: Ctx, v: unknown, path: string, allowed: readonly T[]): T | undefined {
  return v === undefined || v === null ? undefined : oneOf(ctx, v, path, allowed);
}
/** Numeric enum: a finite number snaps to the nearest allowed value (clamping semantics). */
function nearest<T extends number>(ctx: Ctx, v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    ctx.add(path, msg.type('number'));
    return allowed[0];
  }
  let best = allowed[0];
  for (const a of allowed) if (Math.abs(a - v) < Math.abs(best - v)) best = a;
  return best;
}
/** Numeric enum without snapping (values with structural meaning, e.g. column counts). */
function exactNum<T extends number>(ctx: Ctx, v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v === 'number' && (allowed as readonly number[]).includes(v)) return v as T;
  ctx.add(path, msg.oneOf(allowed));
  return allowed[0];
}
function obj(ctx: Ctx, v: unknown, path: string): Record<string, unknown> {
  if (isObj(v)) return v;
  ctx.add(path, msg.type('object'));
  return {};
}
function arr(ctx: Ctx, v: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(v)) {
    ctx.add(path, msg.type('array'));
    return [];
  }
  if (v.length > max) ctx.add(path, msg.tooMany(max));
  return v.slice(0, max);
}
function id(ctx: Ctx, v: unknown, path: string, prefix: 'd' | 's' | 'w' | 'g'): string {
  if (typeof v !== 'string' || !ID_RE.test(v) || v[0] !== prefix) {
    ctx.add(path, msg.id(prefix));
    return '';
  }
  return v;
}

// ---------- colours ----------
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
// rgb()/rgba() with comma or space separated channels and an optional alpha (", a" or " / a").
const RGB_RE = /^rgba?\(\s*(\d{1,3})\s*(?:,\s*|\s+)(\d{1,3})\s*(?:,\s*|\s+)(\d{1,3})\s*(?:(?:,|\/)\s*(\d*\.?\d+)(%?)\s*)?\)$/;
const ROLES: readonly ColorRole[] = ['background', 'panel', 'border', 'text', 'primary', 'secondary', 'accent'];
const ROLE_RE = new RegExp(`^role:(?:${ROLES.join('|')})$`);
const SERIES_RE = /^series:(?:[0-9]|1[0-6])$/;

/** Fixed colour syntax: '#rgb', '#rrggbb', 'rgb(r g b / a)', 'rgb(r, g, b)'. */
export function isFixedColor(v: string): boolean {
  if (HEX_RE.test(v)) return true;
  const m = RGB_RE.exec(v);
  if (!m) return false;
  if ([m[1], m[2], m[3]].some((c) => Number(c) > 255)) return false;
  if (m[4] !== undefined) {
    const a = Number(m[4]);
    if (!Number.isFinite(a) || a > (m[5] === '%' ? 100 : 1)) return false;
  }
  return true;
}
/** Any stored colour: fixed colour, 'role:<role>' or 'series:<n>'. */
export function isColor(v: string): boolean {
  return v.length <= 64 && (isFixedColor(v) || ROLE_RE.test(v) || SERIES_RE.test(v));
}
function color(ctx: Ctx, v: unknown, path: string, fixedOnly = false): string {
  if (typeof v !== 'string' || v.length > 64 || !(fixedOnly ? isFixedColor(v) : isColor(v))) {
    ctx.add(path, fixedOnly ? msg.fixedColor() : msg.color());
    return '';
  }
  return v.trim();
}
function optColor(ctx: Ctx, v: unknown, path: string): string | undefined {
  return v === undefined || v === null ? undefined : color(ctx, v, path);
}

// ---------- enums ----------
const RANGES = ['1h', '6h', '24h', '7d', '30d'] as const;
const DEVICES: readonly Device[] = ['desktop', 'tablet', 'mobile'];
const FONTS = ['theme', 'geist', 'geist-mono', 'system-ui', 'system-serif', 'system-mono'] as const;
const BUILTIN_PRESETS = ['midnight', 'cyber-blue', 'aurora', 'minimal-dark', 'high-contrast', 'clean-light', 'noc'];
const CUSTOM_PRESET_RE = /^custom:[A-Za-z0-9_-]{1,48}$/;
const POSITIONS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
const PIN_KEY_RE = /^--cc-[a-z0-9-]{1,48}$/;
const ICON_RE = /^[a-z0-9-]{1,48}$/;
const VARIANT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/;

// ---------- widget settings (opaque JSON, bounded) ----------
function json(ctx: Ctx, v: unknown, path: string, depth: number): Json {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) {
      ctx.add(path, msg.type('finite number'));
      return null;
    }
    return v;
  }
  if (typeof v === 'string') {
    if (v.length > LIMITS.markdownChars) ctx.add(path, msg.tooLong(LIMITS.markdownChars));
    return v;
  }
  if (Array.isArray(v) || isObj(v)) {
    if (depth > LIMITS.settingsDepth) {
      ctx.add(path, L('Nested deeper than {max} levels.', 'Tiefer als {max} Ebenen verschachtelt.', { max: LIMITS.settingsDepth }));
      return null;
    }
    if (Array.isArray(v)) return v.map((x, i) => json(ctx, x, join(path, i), depth + 1));
    const out: { [k: string]: Json } = {};
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (k.length > 64) {
        ctx.add(join(path, k.slice(0, 16)), L('Key longer than 64 characters.', 'Schlüssel länger als 64 Zeichen.'));
        continue;
      }
      if (x === undefined) continue;
      out[k] = json(ctx, x, join(path, k), depth + 1);
    }
    return out;
  }
  ctx.add(path, msg.type('JSON value'));
  return null;
}
function settingsObj(ctx: Ctx, v: unknown, path: string): Record<string, unknown> {
  if (v === undefined || v === null) return {};
  if (!isObj(v)) {
    ctx.add(path, msg.type('object'));
    return {};
  }
  const out = json(ctx, v, path, 1) as Record<string, unknown>;
  const bytes = Buffer.byteLength(JSON.stringify(out), 'utf8');
  if (bytes > LIMITS.settingsBytes) ctx.add(path, L('Settings are larger than {max} KiB.', 'Einstellungen sind größer als {max} KiB.', { max: LIMITS.settingsBytes / 1024 }));
  return out;
}

// ---------- appearance ----------
function appearance(ctx: Ctx, v: unknown, path: string): Appearance | undefined {
  if (v === undefined || v === null) return undefined;
  const a = obj(ctx, v, path);
  const p = (k: string) => join(path, k);
  const out: Appearance = {};
  if (a.background !== undefined && a.background !== null) out.background = a.background === 'transparent' ? 'transparent' : color(ctx, a.background, p('background'));
  const opacity = optNum(ctx, a.opacity, p('opacity'), 20, 100, 1);
  if (opacity !== undefined) out.opacity = opacity;
  const borderColor = optColor(ctx, a.borderColor, p('borderColor'));
  if (borderColor !== undefined) out.borderColor = borderColor;
  if (a.borderWidth !== undefined && a.borderWidth !== null) out.borderWidth = nearest(ctx, a.borderWidth, p('borderWidth'), [0, 1, 2] as const);
  const radius = optNum(ctx, a.radius, p('radius'), 0, 24, 1);
  if (radius !== undefined) out.radius = radius;
  const shadow = optOneOf(ctx, a.shadow, p('shadow'), ['none', 'soft', 'raised'] as const);
  if (shadow) out.shadow = shadow;
  if (a.padding !== undefined && a.padding !== null) {
    if (isObj(a.padding)) {
      const pp = a.padding;
      out.padding = { t: num(ctx, pp.t, p('padding.t'), 0, 64, 1), r: num(ctx, pp.r, p('padding.r'), 0, 64, 1), b: num(ctx, pp.b, p('padding.b'), 0, 64, 1), l: num(ctx, pp.l, p('padding.l'), 0, 64, 1) };
    } else out.padding = oneOf(ctx, a.padding, p('padding'), ['compact', 'comfortable'] as const);
  }
  const textColor = optColor(ctx, a.textColor, p('textColor'));
  if (textColor !== undefined) out.textColor = textColor;
  const font = optOneOf(ctx, a.font, p('font'), FONTS);
  if (font) out.font = font;
  const valueSize = optOneOf(ctx, a.valueSize, p('valueSize'), ['S', 'M', 'L', 'XL'] as const);
  if (valueSize) out.valueSize = valueSize;
  const titleStyle = optOneOf(ctx, a.titleStyle, p('titleStyle'), ['micro', 'sentence'] as const);
  if (titleStyle) out.titleStyle = titleStyle;
  if (a.icon !== undefined && a.icon !== null) {
    if (typeof a.icon === 'string' && ICON_RE.test(a.icon)) out.icon = a.icon;
    else ctx.add(p('icon'), L('Invalid icon name.', 'Ungültiger Symbolname.'));
  }
  const accent = optColor(ctx, a.accent, p('accent'));
  if (accent !== undefined) out.accent = accent;
  return out;
}

// ---------- items ----------
function link(ctx: Ctx, v: unknown, path: string): LinkTarget | undefined {
  if (v === undefined || v === null) return undefined;
  if (v === 'default' || v === 'none') return v;
  if (isObj(v) && typeof v.dashboard === 'string' && DASHBOARD_ID_RE.test(v.dashboard)) return { dashboard: v.dashboard };
  ctx.add(path, L('Invalid link target.', 'Ungültiges Verknüpfungsziel.'));
  return undefined;
}

function widget(ctx: Ctx, v: unknown, path: string): WidgetItem {
  const w = obj(ctx, v, path);
  const p = (k: string) => join(path, k);
  if (w.kind !== 'widget') ctx.add(p('kind'), msg.oneOf(['widget']));
  let type = '';
  if (typeof w.type === 'string' && WIDGET_TYPE_RE.test(w.type)) type = w.type;
  else ctx.add(p('type'), L('Invalid widget type.', 'Ungültiger Widget-Typ.'));
  const out: WidgetItem = { kind: 'widget', id: id(ctx, w.id, p('id'), 'w'), type, title: title(ctx, w.title, p('title')), settings: settingsObj(ctx, w.settings, p('settings')) };
  const description = optStr(ctx, w.description, p('description'), LIMITS.descriptionChars);
  if (description !== undefined) out.description = description;
  const header = optOneOf(ctx, w.header, p('header'), ['shown', 'compact', 'hidden'] as const);
  if (header) out.header = header;
  const lnk = link(ctx, w.link, p('link'));
  if (lnk !== undefined) out.link = lnk;
  const locked = optBool(ctx, w.locked, p('locked'));
  if (locked !== undefined) out.locked = locked;
  if (w.variant !== undefined && w.variant !== null) {
    if (typeof w.variant === 'string' && VARIANT_RE.test(w.variant)) out.variant = w.variant;
    else ctx.add(p('variant'), L('Invalid variant id.', 'Ungültige Varianten-Kennung.'));
  }
  const app = appearance(ctx, w.appearance, p('appearance'));
  if (app) out.appearance = app;
  return out;
}

function group(ctx: Ctx, v: Record<string, unknown>, path: string): GroupItem {
  const p = (k: string) => join(path, k);
  const members: WidgetItem[] = [];
  arr(ctx, v.members, p('members'), LIMITS.widgetsPerDashboard).forEach((m, i) => {
    if (isObj(m) && m.kind === 'group') ctx.add(join(p('members'), i), L('Groups cannot be nested.', 'Gruppen können nicht verschachtelt werden.'));
    else members.push(widget(ctx, m, join(p('members'), i)));
  });
  if (members.length < 2) ctx.add(p('members'), L('A group needs at least 2 widgets.', 'Eine Gruppe braucht mindestens 2 Widgets.'));
  const out: GroupItem = { kind: 'group', id: id(ctx, v.id, p('id'), 'g'), members };
  const label = optStr(ctx, v.label, p('label'), LIMITS.titleChars);
  if (label !== undefined) out.label = label;
  const bracket = optBool(ctx, v.bracket, p('bracket'));
  if (bracket !== undefined) out.bracket = bracket;
  const bracketColor = optColor(ctx, v.bracketColor, p('bracketColor'));
  if (bracketColor !== undefined) out.bracketColor = bracketColor;
  const app = appearance(ctx, v.appearance, p('appearance'));
  if (app) out.appearance = app;
  return out;
}

function item(ctx: Ctx, v: unknown, path: string): SectionItem {
  if (isObj(v) && v.kind === 'group') return group(ctx, v, path);
  return widget(ctx, v, path);
}

function section(ctx: Ctx, v: unknown, path: string): Section {
  const s = obj(ctx, v, path);
  const p = (k: string) => join(path, k);
  const out: Section = {
    id: id(ctx, s.id, p('id'), 's'),
    title: title(ctx, s.title, p('title')),
    headerStyle: oneOf(ctx, s.headerStyle, p('headerStyle'), ['rule', 'plain', 'hidden'] as const),
    // the widget limit applies across the document; this per-section cap only bounds the work
    items: arr(ctx, s.items, p('items'), LIMITS.widgetsPerDashboard).map((x, i) => item(ctx, x, join(p('items'), i))),
  };
  const collapsible = optBool(ctx, s.collapsible, p('collapsible'));
  if (collapsible !== undefined) out.collapsible = collapsible;
  const collapsedByDefault = optBool(ctx, s.collapsedByDefault, p('collapsedByDefault'));
  if (collapsedByDefault !== undefined) out.collapsedByDefault = collapsedByDefault;
  if (s.background !== undefined && s.background !== null) out.background = s.background === 'none' || s.background === 'panel' ? s.background : color(ctx, s.background, p('background'));
  if (s.hiddenOn !== undefined && s.hiddenOn !== null) {
    const hidden = new Set<Device>();
    arr(ctx, s.hiddenOn, p('hiddenOn'), 3).forEach((d, i) => hidden.add(oneOf(ctx, d, join(p('hiddenOn'), i), DEVICES)));
    out.hiddenOn = DEVICES.filter((d) => hidden.has(d));
  }
  return out;
}

// ---------- design ----------
function preset(ctx: Ctx, v: unknown, path: string): string {
  if (typeof v === 'string' && (BUILTIN_PRESETS.includes(v) || CUSTOM_PRESET_RE.test(v))) return v;
  ctx.add(path, L('Unknown preset.', 'Unbekannte Vorlage.'));
  return BUILTIN_PRESETS[0];
}

function designCore(ctx: Ctx, d: Record<string, unknown>, path: string): DesignCore {
  const p = (k: string) => join(path, k);
  const r = obj(ctx, d.roles, p('roles'));
  const roles = {} as Record<ColorRole, string>;
  for (const role of ROLES) roles[role] = color(ctx, r[role], join(p('roles'), role), true);
  const out: DesignCore = {
    preset: preset(ctx, d.preset, p('preset')),
    base: oneOf(ctx, d.base, p('base'), ['dark', 'light'] as const),
    roles,
    rasterDots: bool(ctx, d.rasterDots, p('rasterDots')),
    radius: num(ctx, d.radius, p('radius'), 0, 24, 1),
    shadow: nearest(ctx, d.shadow, p('shadow'), [0, 1, 2, 3] as const),
    borderWidth: nearest(ctx, d.borderWidth, p('borderWidth'), [0, 1, 2] as const),
    gap: num(ctx, d.gap, p('gap'), 0, 32, 4),
    outer: num(ctx, d.outer, p('outer'), 0, 48, 4),
    padding: oneOf(ctx, d.padding, p('padding'), ['compact', 'comfortable', 'spacious'] as const),
    font: oneOf(ctx, d.font, p('font'), FONTS),
    numbers: oneOf(ctx, d.numbers, p('numbers'), ['sans', 'mono'] as const),
    sizeScale: nearest(ctx, d.sizeScale, p('sizeScale'), [0.875, 1, 1.12, 1.25, 1.5] as const),
    titleStyle: oneOf(ctx, d.titleStyle, p('titleStyle'), ['micro', 'sentence'] as const),
    valueSize: oneOf(ctx, d.valueSize, p('valueSize'), ['S', 'M', 'L'] as const),
    headerDensity: oneOf(ctx, d.headerDensity, p('headerDensity'), ['normal', 'compact'] as const),
  };
  // optional Style values (absent = 100 % / no glass): clamped and snapped to their step, omitted when absent
  const surfaceOpacity = optNum(ctx, d.surfaceOpacity, p('surfaceOpacity'), 20, 100, 5);
  if (surfaceOpacity !== undefined) out.surfaceOpacity = surfaceOpacity;
  const glass = optNum(ctx, d.glass, p('glass'), 0, 24, 2);
  if (glass !== undefined) out.glass = glass;
  if (d.pins !== undefined && d.pins !== null) {
    const pins: Record<string, string> = {};
    const entries = Object.entries(obj(ctx, d.pins, p('pins')));
    if (entries.length > LIMITS.pins) ctx.add(p('pins'), msg.tooMany(LIMITS.pins));
    for (const [k, c] of entries.slice(0, LIMITS.pins)) {
      if (!PIN_KEY_RE.test(k)) {
        ctx.add(join(p('pins'), k.slice(0, 40)), L('Invalid token name.', 'Ungültiger Token-Name.'));
        continue;
      }
      pins[k] = color(ctx, c, join(p('pins'), k));
    }
    out.pins = pins;
  }
  return out;
}

function background(ctx: Ctx, v: unknown, path: string): Background {
  const b = obj(ctx, v, path);
  const p = (k: string) => join(path, k);
  const kind = oneOf(ctx, b.kind, p('kind'), ['solid', 'gradient', 'image'] as const);
  if (kind === 'gradient') {
    const out: Background = { kind, from: color(ctx, b.from, p('from')), to: color(ctx, b.to, p('to')), angle: num(ctx, b.angle, p('angle'), 0, 360, 1) };
    const fixed = optBool(ctx, b.fixed, p('fixed'));
    if (fixed !== undefined) out.fixed = fixed;
    return out;
  }
  if (kind === 'image') {
    let asset = '';
    if (typeof b.asset === 'string' && ASSET_HASH_RE.test(b.asset)) asset = b.asset;
    else ctx.add(p('asset'), L('Invalid image reference.', 'Ungültiger Bildverweis.'));
    const out: Background = {
      kind,
      asset,
      width: num(ctx, b.width, p('width'), 1, 8192, 1),
      height: num(ctx, b.height, p('height'), 1, 8192, 1),
      fit: oneOf(ctx, b.fit, p('fit'), ['cover', 'contain', 'tile'] as const),
      position: oneOf(ctx, b.position, p('position'), POSITIONS),
      dim: num(ctx, b.dim, p('dim'), 0, 90),
      blur: num(ctx, b.blur, p('blur'), 0, 24),
    };
    // free focal point (% of the image, 2 decimals): both axes or neither. A lone axis (or one sent as null,
    // which is what JSON makes of NaN / Infinity) is dropped like a harmless leftover; 'position' still applies.
    const fx = optNum(ctx, b.focusX, p('focusX'), 0, 100);
    const fy = optNum(ctx, b.focusY, p('focusY'), 0, 100);
    if (fx !== undefined && fy !== undefined) {
      out.focusX = Math.round(fx * 100) / 100;
      out.focusY = Math.round(fy * 100) / 100;
    }
    // zoom in integer %; the renderer raises it to 100 for 'cover' (stored as sent so switching the fit keeps it)
    const zoom = optNum(ctx, b.zoom, p('zoom'), 25, 400, 1);
    if (zoom !== undefined) out.zoom = zoom;
    const fixed = optBool(ctx, b.fixed, p('fixed'));
    if (fixed !== undefined) out.fixed = fixed;
    return out;
  }
  return { kind: 'solid' };
}

function design(ctx: Ctx, v: unknown, path: string): Design {
  const d = obj(ctx, v, path);
  const p = (k: string) => join(path, k);
  return {
    ...designCore(ctx, d, path),
    background: background(ctx, d.background, p('background')),
    width: oneOf(ctx, d.width, p('width'), ['full', 'constrained'] as const),
    maxWidth: nearest(ctx, d.maxWidth, p('maxWidth'), [1280, 1440, 1600, 1920] as const),
    align: oneOf(ctx, d.align, p('align'), ['left', 'center'] as const),
    sectionSpacing: num(ctx, d.sectionSpacing, p('sectionSpacing'), 0, 64, 4),
    sidebar: oneOf(ctx, d.sidebar, p('sidebar'), ['normal', 'collapsed', 'hidden'] as const),
    foldGuide: oneOf(ctx, d.foldGuide, p('foldGuide'), ['off', '16:9', '16:10', '21:9'] as const),
  };
}

function presentation(ctx: Ctx, v: unknown, path: string): PresentationSettings {
  const s = obj(ctx, v, path);
  const p = (k: string) => join(path, k);
  return {
    scale: oneOf(ctx, s.scale, p('scale'), ['fit-screen', 'fit-width', '100', '125', '150'] as const),
    clock: oneOf(ctx, s.clock, p('clock'), ['off', 'time', 'datetime'] as const),
    clockPos: oneOf(ctx, s.clockPos, p('clockPos'), ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const),
  };
}

// ---------- layouts ----------
function layoutEntry(ctx: Ctx, v: unknown, path: string): LayoutEntry {
  const e = obj(ctx, v, path);
  const p = (k: string) => join(path, k);
  const out: LayoutEntry = { x: num(ctx, e.x, p('x'), 0, 23, 1), y: num(ctx, e.y, p('y'), 0, 9999, 1), w: num(ctx, e.w, p('w'), 1, 24, 1), h: num(ctx, e.h, p('h'), 1, 200, 1) };
  const hidden = optBool(ctx, e.hidden, p('hidden'));
  if (hidden !== undefined) out.hidden = hidden;
  const isNew = optBool(ctx, e.isNew, p('isNew'));
  if (isNew !== undefined) out.isNew = isNew;
  return out;
}

/** Entries are kept only for existing item ids (unknown keys are dropped, which also removes '__proto__'). */
function deviceLayout(ctx: Ctx, v: unknown, path: string, itemIds: Set<string>): DeviceLayout {
  const out: DeviceLayout = {};
  for (const [k, e] of Object.entries(obj(ctx, v, path))) if (itemIds.has(k)) out[k] = layoutEntry(ctx, e, join(path, k));
  return out;
}

// ---------- document ----------
/**
 * Validates and normalises a dashboard document. On success `value` is a rebuilt document that contains only
 * known fields and whose serialised size is within LIMITS.docBytes.
 */
export function validateDoc(raw: unknown): ValidateResult<DashboardDoc> {
  const ctx = new Ctx();
  if (!isObj(raw)) return { ok: false, issues: [{ path: '', message: msg.type('object') }] };
  if (raw.format !== 'ucc-dashboard') ctx.add('format', L('Not a dashboard document.', 'Kein Dashboard-Dokument.'));
  if (raw.v !== 1) ctx.add('v', L('Unsupported format version (this server reads v1).', 'Nicht unterstützte Formatversion (dieser Server liest v1).'));
  if (ctx.issues.length) return { ok: false, issues: ctx.issues };

  const c = obj(ctx, raw.cols, 'cols');
  const cols = { desktop: exactNum(ctx, c.desktop, 'cols.desktop', [12, 8, 16, 24] as const), tablet: exactNum(ctx, c.tablet, 'cols.tablet', [8, 6] as const), mobile: exactNum(ctx, c.mobile, 'cols.mobile', [4, 2] as const) };

  const rawSections = arr(ctx, raw.sections, 'sections', LIMITS.sectionsPerDashboard);
  if (Array.isArray(raw.sections) && raw.sections.length === 0) ctx.add('sections', L('A dashboard needs at least one section.', 'Ein Dashboard braucht mindestens einen Abschnitt.'));
  const sections = rawSections.map((s, i) => section(ctx, s, join('sections', i)));

  // ids: unique across sections, widgets, groups and members; count widgets (members count)
  const seen = new Set<string>();
  const itemIds = new Set<string>();
  let widgets = 0;
  const see = (v: string, path: string) => {
    if (!v) return;
    if (seen.has(v)) ctx.add(path, msg.dupId(v));
    seen.add(v);
  };
  sections.forEach((s, si) => {
    see(s.id, `sections[${si}].id`);
    s.items.forEach((it, ii) => {
      const ip = `sections[${si}].items[${ii}]`;
      see(it.id, `${ip}.id`);
      itemIds.add(it.id);
      if (it.kind === 'group') {
        it.members.forEach((m, mi) => {
          see(m.id, `${ip}.members[${mi}].id`);
          itemIds.add(m.id);
        });
        widgets += it.members.length;
      } else widgets++;
    });
  });
  if (widgets > LIMITS.widgetsPerDashboard) ctx.add('sections', L('The dashboard has {n} widgets. The limit is {max}.', 'Das Dashboard hat {n} Widgets. Die Grenze ist {max}.', { n: widgets, max: LIMITS.widgetsPerDashboard }));

  const l = obj(ctx, raw.layouts, 'layouts');
  const layouts = {
    desktop: deviceLayout(ctx, l.desktop, 'layouts.desktop', itemIds),
    tablet: l.tablet === null || l.tablet === undefined ? null : deviceLayout(ctx, l.tablet, 'layouts.tablet', itemIds),
    mobile: l.mobile === null || l.mobile === undefined ? null : deviceLayout(ctx, l.mobile, 'layouts.mobile', itemIds),
  };

  const doc: DashboardDoc = {
    format: 'ucc-dashboard',
    v: 1,
    range: oneOf(ctx, raw.range, 'range', RANGES),
    autoArrange: bool(ctx, raw.autoArrange, 'autoArrange'),
    cols,
    design: design(ctx, raw.design, 'design'),
    presentation: presentation(ctx, raw.presentation, 'presentation'),
    sections,
    layouts,
  };
  if (ctx.issues.length) return { ok: false, issues: ctx.issues };

  const bytes = docBytes(doc);
  if (bytes > LIMITS.docBytes)
    return { ok: false, issues: [{ path: '', message: L('The dashboard is {n} KiB. The limit is {max} KiB.', 'Das Dashboard ist {n} KiB groß. Die Grenze ist {max} KiB.', { n: Math.ceil(bytes / 1024), max: LIMITS.docBytes / 1024 }) }] };
  return { ok: true, value: doc };
}

/** UTF-8 size of the serialised document. */
export function docBytes(doc: DashboardDoc): number {
  return Buffer.byteLength(JSON.stringify(doc), 'utf8');
}

/** Number of widgets (group members count, groups do not). */
export function countWidgets(doc: Pick<DashboardDoc, 'sections'>): number {
  let n = 0;
  for (const s of doc.sections ?? []) for (const it of s.items ?? []) n += it.kind === 'group' ? (it.members?.length ?? 0) : 1;
  return n;
}

/** Asset hash referenced by a document's background, if any. */
export function docAsset(doc: Pick<DashboardDoc, 'design'> | null | undefined): string | null {
  const b = doc?.design?.background;
  return b && b.kind === 'image' && typeof b.asset === 'string' ? b.asset : null;
}

// ---------- names ----------
/** Bidi controls, zero-width characters, word joiners, BOM and line / paragraph separators. */
export const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u2028\u2029]/g;
/** Trims, removes control characters and collapses whitespace. Returns null when empty or too long. */
export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // control characters become spaces; bidi overrides, zero-width marks and line separators are removed, so a name
  // cannot render reversed or impersonate another dashboard in toasts, lists and the audit log
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(INVISIBLE_RE, '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > LIMITS.nameChars) return null;
  return s;
}

// ---------- preferences ----------
const INTERVALS = [15, 30, 60, 120, 300] as const;
const CUSTOM_PRESET_ID_RE = /^[A-Za-z0-9_:-]{1,56}$/;

/**
 * Validates preferences. `existing` is the set of the user's dashboard ids: rotation ids that do not exist
 * (any more) are dropped silently, malformed ones are issues.
 */
export function validatePrefs(raw: unknown, existing: Set<string>): ValidateResult<DashboardPrefs> {
  const ctx = new Ctx();
  const r = obj(ctx, raw, '');
  const rot = obj(ctx, r.rotation, 'rotation');
  const ids: string[] = [];
  arr(ctx, rot.ids, 'rotation.ids', LIMITS.rotationIds).forEach((x, i) => {
    if (typeof x !== 'string' || !DASHBOARD_ID_RE.test(x)) ctx.add(`rotation.ids[${i}]`, msg.id('d'));
    else if (existing.has(x) && !ids.includes(x)) ids.push(x);
  });
  const intervalS = exactNum(ctx, rot.intervalS, 'rotation.intervalS', INTERVALS);
  const customPresets: DashboardPrefs['customPresets'] = [];
  const presetIds = new Set<string>();
  arr(ctx, r.customPresets ?? [], 'customPresets', LIMITS.customPresets).forEach((x, i) => {
    const path = `customPresets[${i}]`;
    const cp = obj(ctx, x, path);
    let pid = '';
    if (typeof cp.id === 'string' && CUSTOM_PRESET_ID_RE.test(cp.id)) pid = cp.id;
    else ctx.add(`${path}.id`, L('Invalid preset id.', 'Ungültige Vorlagen-Kennung.'));
    if (pid && presetIds.has(pid)) ctx.add(`${path}.id`, msg.dupId(pid));
    presetIds.add(pid);
    const name = cleanName(cp.name);
    if (name === null) ctx.add(`${path}.name`, L('Name is empty or longer than {max} characters.', 'Name ist leer oder länger als {max} Zeichen.', { max: LIMITS.nameChars }));
    customPresets.push({ id: pid, name: name ?? '', design: designCore(ctx, obj(ctx, cp.design, `${path}.design`), `${path}.design`) });
  });
  if (ctx.issues.length) return { ok: false, issues: ctx.issues };
  return { ok: true, value: { rotation: { ids, intervalS }, customPresets } };
}
