// Validation and normalisation of dashboard documents and export files (spec §2.3, §12.2, G10, G11).
//
// Every document that enters the app from outside the editor (import file, server response, local mirror) passes
// normalizeDoc(). It must survive arbitrary hostile JSON: objects are rebuilt field by field from own properties
// (never spread or merged), '__proto__' / 'constructor' / 'prototype' keys are ignored, arrays and nesting are
// bounded, wrong types fall back to defaults. Unknown fields are dropped. Unknown widget types are kept as
// placeholders (G11).
//
// Issue messages are English source sentences with {placeholders}; the UI translates them with t(message, args).
// Severities: 'error' blocks (doc is null), 'warning' = something will differ on this server, 'adjusted' = a value
// was corrected automatically.

import type { Range } from '@/lib/series';
import { isColorValue, isValidColor, normalizeColor, normalizeColorValue } from './color';
import { DEFAULT_COLS, DEFAULT_RANGE, DESKTOP_COLS, MAX_WIDTHS, MOBILE_COLS, RANGES, SIZE_SCALES, TABLET_COLS, defaultDesign, defaultPresentation } from './defaults';
import { isCuratedIcon } from './icons';
import { base64Bytes, imageHeaderSize, imageSizeAccepted } from './imageSize';
import { ID_RE, newId, type IdPrefix } from './ids';
import { findRejectedLinks } from './markdown';
import { isPlainObject, migrate, type JsonObject } from './migrate';
import { isBuiltinPreset } from './presets';
import { remapIds } from './remap';
import { PINNABLE_TOKENS } from './theme';
import { countWidgets } from './traverse';
import {
  DASHBOARD_FORMAT,
  DASHBOARD_FORMAT_VERSION,
  DEVICES,
  LIMITS,
  type Appearance,
  type Background,
  type ColorRole,
  type DashboardDoc,
  type DashboardExport,
  type Design,
  type Device,
  type DeviceLayout,
  type FontId,
  type GroupItem,
  type LayoutEntry,
  type LinkTarget,
  type PresentationSettings,
  type PresetId,
  type Section,
  type SectionItem,
  type Title,
  type WidgetItem,
} from './types';
import { completeLayout, type LayoutLookup } from '../layout/derive';
import { resolveCollisions, type Placed } from '../layout/compact';
import { scaledMin } from '../layout/scale';

// ---------------------------------------------------------------------------------------------------------------
// Public types

export type IssueSeverity = 'error' | 'warning' | 'adjusted';

export interface ValidationIssue {
  severity: IssueSeverity;
  /** location in the file, e.g. 'sections[1].items[3].type' */
  path: string;
  /** English source sentence, may contain {placeholders} filled from args */
  message: string;
  args?: Record<string, string | number>;
}

export interface TypeDefaults {
  settings: Record<string, unknown>;
  /** catalogue sizes in 12-column units */
  size: { w: number; h: number; minW: number; minH: number };
}

export interface NormalizeContext {
  /** true for widget types the registry knows */
  knownType: (type: string) => boolean;
  /** defaults of a known type (settings type check, minimum sizes) */
  typeDefaults?: (type: string) => TypeDefaults | undefined;
  /** false for link-target dashboards that do not exist on this server (warning, link falls back to default) */
  dashboardExists?: (id: string) => boolean;
  /** additional per-widget checks (availability, ranges, missing instances), appended to the issue list */
  extraChecks?: (widget: WidgetItem, path: string) => ValidationIssue[];
}

export interface NormalizeResult {
  /** null when at least one error was found */
  doc: DashboardDoc | null;
  issues: ValidationIssue[];
}

export interface ParseExportResult extends NormalizeResult {
  /** dashboard name from the file (trimmed, limited), null if missing */
  name: string | null;
  /** validated embedded background image, null if none or removed */
  image: { dataUrl: string } | null;
  /** format version of the file, if readable */
  version: number | null;
  /** id for the dashboard to create: a link to the exported dashboard itself already points to it (§2.3) */
  id?: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Messages (English source; German in i18n/de/cd-model.ts)

export const MSG = {
  notObject: 'The dashboard document is not an object.',
  noFormat: 'This JSON file is not a dashboard export (no dashboard format marker).',
  newer: 'This export was created by a newer version (format v{v}). This server reads up to v{max}. Update the Command Center.',
  badVersion: 'The format version of the file is missing or invalid.',
  notJson: 'This is not a JSON file.',
  notJsonEnd: 'This is not a JSON file. Line {line}: unexpected end of file.',
  notJsonChar: 'This is not a JSON file. Line {line}: unexpected character.',
  fileSize: 'The file is {size} KiB. The limit is {max} KiB.',
  docSize: 'The dashboard is {size} KiB after reading. The limit is {max} KiB. Remove widgets or shorten texts and export again.',
  docMissing: '`doc` is missing or not an object.',
  sectionsMissing: '`sections` is missing or not a list.',
  tooManyWidgets: 'The dashboard has {n} widgets. The limit is {max}.',
  tooManySections: 'The dashboard has {n} sections. The limit is {max}.',
  unknownType: 'Unknown widget type "{type}". It is kept as a placeholder and can be replaced in the editor.',
  linkMissing: 'Link target dashboard not found; the widget links to its default area.',
  color: 'Colour "{value}" is not a hex value; the theme colour is used.',
  text: 'Text shortened to {n} characters.',
  value: 'The value is not valid and was replaced by the default.',
  number: 'The value {old} was changed to {new}.',
  groupNested: 'A group inside a group was dissolved.',
  groupSmall: 'A group with fewer than two widgets was dissolved.',
  groupDepth: 'Groups nested too deeply were removed.',
  /** {max}: LIMITS.imageDataUrlBytes formatted by sizeLabel(), e.g. '1 MiB' (the issue carries the argument) */
  imageSize: 'Removed: the background image is above the {max} limit.',
  focusDropped: 'The focal point of the background image was incomplete and was removed; the anchor position applies.',
  imageExternal: 'Removed: an external image address is not allowed.',
  imageType: 'Removed: the background image is not a JPEG, PNG or WebP image.',
  imageDimensions: 'Removed: the background image is larger than 8192 pixels per side.',
  imageMissing: 'Removed: the background image is missing from the file.',
  imageRef: 'Removed: the background image reference is invalid.',
  markdownLink: 'A link in ‘{title}’ uses an unsupported address and is shown as text.',
  wMin: '`w` was {old} and was set to the minimum {new}.',
  wMax: '`w` was {old} and was set to {new}.',
  hMin: '`h` was {old} and was set to the minimum {new}.',
  position: 'The position was outside the grid and was moved inside.',
  positionMissing: 'A position was missing; the item was placed at the end of its section.',
  overlap: 'Overlapping widgets were moved apart.',
  itemRemoved: 'An item without a valid widget type was removed.',
  id: 'An invalid or duplicate id was replaced.',
  sectionAdded: 'A dashboard needs at least one section; an empty section was added.',
  settingsDropped: 'Settings that were too large or too deeply nested were removed.',
  settingType: 'Setting “{key}” had a value of the wrong type; the default is used.',
  icon: 'Icon "{value}" is not available; no icon is used.',
  pin: 'A pinned theme value was removed.',
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Low-level readers (own properties only)

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const KEY_RE = /^[A-Za-z_$][\w$.-]{0,63}$/;
const TYPE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ASSET_RE = /^[0-9a-f]{64}$/;
const URLISH_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const PRESET_RE = /^custom:[A-Za-z0-9_-]{1,64}$/;

/** Settings nesting depth (settings object = depth 0). */
const MAX_SETTINGS_DEPTH = 4;
const MAX_ARRAY = 100;
const MAX_KEYS = 64;
const MAX_GROUP_DEPTH = 3;

function own(o: JsonObject, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined;
}
function has(o: JsonObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}
function asObj(v: unknown): JsonObject | null {
  return isPlainObject(v) ? v : null;
}
/** Keys safe to copy into a new object. */
function safeKeys(o: JsonObject): string[] {
  return Object.keys(o).filter((k) => !FORBIDDEN_KEYS.has(k));
}
/** Bidi controls, zero-width characters, word joiners, BOM and line / paragraph separators (SEC-6). */
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u2028\u2029]/g;

/**
 * Remove control characters; keep newlines and tabs where text may span lines. Single-line fields (names,
 * titles, labels) also lose invisible bidi / zero-width characters, so they cannot render reversed or
 * impersonate another name.
 */
function cleanText(s: string, multiline: boolean): string {
  // eslint-disable-next-line no-control-regex
  return multiline ? s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '') : s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(INVISIBLE_RE, '');
}
const kib = (bytes: number) => Math.round((bytes / 1024) * 10) / 10;
/** A byte limit as a short unit label: '1 MiB', '1.5 MiB', '128 KiB' (unit symbols need no translation). */
export function sizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${Math.round((bytes / (1024 * 1024)) * 100) / 100} MiB` : `${kib(bytes)} KiB`;
}
/** Short display form of a rejected value (never serialises nested structures of hostile input). */
const short = (v: unknown): string => {
  const s = typeof v === 'string' ? v : v !== null && typeof v === 'object' ? (Array.isArray(v) ? '[…]' : '{…}') : String(v);
  return s.length > 40 ? `${s.slice(0, 40)}…` : s;
};

export function docBytes(doc: unknown): number {
  return new TextEncoder().encode(JSON.stringify(doc)).length;
}

export function hasErrors(issues: readonly ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}

/** Highest severity for the import panel edge colour ('ok' when there is no issue). */
export function highestSeverity(issues: readonly ValidationIssue[]): IssueSeverity | 'ok' {
  if (issues.some((i) => i.severity === 'error')) return 'error';
  if (issues.some((i) => i.severity === 'warning')) return 'warning';
  return issues.length ? 'adjusted' : 'ok';
}

// ---------------------------------------------------------------------------------------------------------------
// Normaliser

/** Pending positional fix for members lifted out of dissolved groups: raw layout keys of the dissolved groups. */
interface Lift { id: string; chain: string[] }

class Normalizer {
  issues: ValidationIssue[] = [];
  /** raw id (as found in the file) → final id; only for first occurrences of string ids */
  keyMap = new Map<string, string>();
  usedIds = new Set<string>();
  lifts: Lift[] = [];
  typeOf = new Map<string, string>();

  constructor(private ctx: NormalizeContext) {}

  issue(severity: IssueSeverity, path: string, message: string, args?: Record<string, string | number>) {
    // bounded: a hostile file must not produce millions of rows
    if (this.issues.length < 500) this.issues.push(args ? { severity, path, message, args } : { severity, path, message });
  }
  adjusted(path: string, message: string, args?: Record<string, string | number>) {
    this.issue('adjusted', path, message, args);
  }

  // ---- scalars ----

  bool(o: JsonObject, key: string, path: string, def: boolean): boolean {
    const v = own(o, key);
    if (v === undefined) return def;
    if (typeof v === 'boolean') return v;
    this.adjusted(`${path}.${key}`, MSG.value);
    return def;
  }

  enumOf<T extends string | number>(o: JsonObject, key: string, path: string, allowed: readonly T[], def: T): T {
    const v = own(o, key);
    if (v === undefined) return def;
    if ((allowed as readonly unknown[]).includes(v)) return v as T;
    this.adjusted(`${path}.${key}`, MSG.value);
    return def;
  }

  /** Number clamped to [min, max] and rounded to `step`. */
  num(o: JsonObject, key: string, path: string, min: number, max: number, step: number, def: number): number {
    const v = own(o, key);
    if (v === undefined) return def;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.adjusted(`${path}.${key}`, MSG.value);
      return def;
    }
    const n = Math.min(max, Math.max(min, Math.round((v - min) / step) * step + min));
    const r = Math.round(n * 1000) / 1000;
    if (r !== v) this.adjusted(`${path}.${key}`, MSG.number, { old: short(v), new: r });
    return r;
  }

  /**
   * Optional number: absent or null → undefined (no key); a non-number is dropped (adjusted); otherwise clamped
   * to [min, max] and rounded to `step` like num().
   */
  optNum(o: JsonObject, key: string, path: string, min: number, max: number, step: number): number | undefined {
    const v = own(o, key);
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.adjusted(`${path}.${key}`, MSG.value);
      return undefined;
    }
    return this.num(o, key, path, min, max, step, min);
  }

  text(v: unknown, path: string, max: number, multiline = false): string | undefined {
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'string') {
      this.adjusted(path, MSG.value);
      return undefined;
    }
    if (v.length > max) this.adjusted(path, MSG.text, { n: max });
    return cleanText(v.length > max ? v.slice(0, max) : v, multiline);
  }

  title(o: JsonObject, key: string, path: string): Title {
    const v = own(o, key);
    if (v === null || v === undefined) return null;
    return this.text(v, `${path}.${key}`, LIMITS.titleChars) ?? null;
  }

  color(v: unknown, path: string, allowRefs: boolean): string | undefined {
    if (v === undefined || v === null) return undefined;
    const n = allowRefs ? normalizeColorValue(v) : normalizeColor(v);
    if (n) return n;
    this.adjusted(path, MSG.color, { value: short(v) });
    return undefined;
  }

  id(v: unknown, prefix: IdPrefix, path: string): string {
    const raw = typeof v === 'string' ? v : null;
    if (raw && ID_RE.test(raw) && raw[0] === prefix && !this.usedIds.has(raw)) {
      this.usedIds.add(raw);
      this.keyMap.set(raw, raw);
      return raw;
    }
    const id = newId(prefix);
    this.usedIds.add(id);
    // a malformed (but unique) id still maps its layout entries; duplicates do not
    if (raw !== null && raw.length <= 64 && !this.keyMap.has(raw) && !FORBIDDEN_KEYS.has(raw)) this.keyMap.set(raw, id);
    this.adjusted(`${path}.id`, MSG.id);
    return id;
  }

  // ---- settings ----

  /** JSON-safe copy of a settings value; undefined = dropped. */
  sanitize(v: unknown, depth: number, state: { dropped: boolean }): unknown {
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'string') {
      if (v.length > LIMITS.markdownChars) state.dropped = true;
      return cleanText(v.slice(0, LIMITS.markdownChars), true);
    }
    if (depth >= MAX_SETTINGS_DEPTH) {
      state.dropped = true;
      return undefined;
    }
    if (Array.isArray(v)) {
      if (v.length > MAX_ARRAY) state.dropped = true;
      const out: unknown[] = [];
      for (let i = 0; i < Math.min(v.length, MAX_ARRAY); i++) {
        const x = this.sanitize(v[i], depth + 1, state);
        if (x !== undefined) out.push(x);
      }
      return out;
    }
    const o = asObj(v);
    if (!o) {
      state.dropped = true;
      return undefined;
    }
    const out: Record<string, unknown> = {};
    let n = 0;
    for (const k of safeKeys(o)) {
      if (!KEY_RE.test(k) || n >= MAX_KEYS) {
        state.dropped = true;
        continue;
      }
      const x = this.sanitize(o[k], depth + 1, state);
      if (x !== undefined) {
        out[k] = x;
        n++;
      }
    }
    return out;
  }

  settings(v: unknown, type: string, path: string): Record<string, unknown> {
    if (v === undefined || v === null) return {};
    const state = { dropped: false };
    const s = asObj(v) ? (this.sanitize(v, 0, state) as Record<string, unknown>) : {};
    if (!asObj(v)) state.dropped = true;
    if (state.dropped) this.adjusted(path, MSG.settingsDropped);
    const defs = this.ctx.typeDefaults?.(type)?.settings;
    if (defs) {
      for (const k of Object.keys(s)) {
        if (!Object.prototype.hasOwnProperty.call(defs, k)) continue;
        const d = defs[k];
        if (d === null || d === undefined) continue;
        const kind = (x: unknown) => (Array.isArray(x) ? 'array' : x === null ? 'null' : typeof x);
        if (kind(d) !== kind(s[k])) {
          s[k] = cloneDefault(d);
          this.adjusted(`${path}.${k}`, MSG.settingType, { key: k });
        }
      }
    }
    return s;
  }

  // ---- appearance ----

  appearance(v: unknown, path: string): Appearance | undefined {
    const o = asObj(v);
    if (!o) {
      if (v !== undefined && v !== null) this.adjusted(path, MSG.value);
      return undefined;
    }
    const a: Appearance = {};
    const bg = own(o, 'background');
    if (bg === 'transparent') a.background = 'transparent';
    else {
      const c = this.color(bg, `${path}.background`, true);
      if (c) a.background = c;
    }
    if (has(o, 'opacity')) a.opacity = this.num(o, 'opacity', path, 20, 100, 1, 100);
    const bc = this.color(own(o, 'borderColor'), `${path}.borderColor`, true);
    if (bc) a.borderColor = bc;
    if (has(o, 'borderWidth')) a.borderWidth = this.enumOf(o, 'borderWidth', path, [0, 1, 2] as const, 1);
    if (has(o, 'radius')) a.radius = this.num(o, 'radius', path, 0, 24, 1, 10);
    if (has(o, 'shadow')) a.shadow = this.enumOf(o, 'shadow', path, ['none', 'soft', 'raised'] as const, 'soft');
    const pad = own(o, 'padding');
    if (pad === 'compact' || pad === 'comfortable') a.padding = pad;
    else if (asObj(pad)) {
      const p = asObj(pad) as JsonObject;
      const side = (k: string) => this.num(p, k, `${path}.padding`, 0, 32, 1, 16);
      a.padding = { t: side('t'), r: side('r'), b: side('b'), l: side('l') };
    } else if (pad !== undefined) this.adjusted(`${path}.padding`, MSG.value);
    const tc = this.color(own(o, 'textColor'), `${path}.textColor`, true);
    if (tc) a.textColor = tc;
    if (has(o, 'font')) a.font = this.enumOf<FontId>(o, 'font', path, FONTS, 'theme');
    if (has(o, 'valueSize')) a.valueSize = this.enumOf(o, 'valueSize', path, ['S', 'M', 'L', 'XL'] as const, 'M');
    if (has(o, 'titleStyle')) a.titleStyle = this.enumOf(o, 'titleStyle', path, ['micro', 'sentence'] as const, 'micro');
    const icon = own(o, 'icon');
    if (icon !== undefined && icon !== null) {
      if (isCuratedIcon(icon)) a.icon = icon;
      else this.adjusted(`${path}.icon`, MSG.icon, { value: short(icon) });
    }
    const ac = this.color(own(o, 'accent'), `${path}.accent`, true);
    if (ac) a.accent = ac;
    return Object.keys(a).length ? a : undefined;
  }

  // ---- items ----

  link(v: unknown, path: string): LinkTarget | undefined {
    if (v === undefined || v === null) return undefined;
    if (v === 'default' || v === 'none') return v;
    const o = asObj(v);
    const d = o ? own(o, 'dashboard') : undefined;
    if (typeof d === 'string' && ID_RE.test(d) && d.startsWith('d_')) {
      if (this.ctx.dashboardExists && !this.ctx.dashboardExists(d)) {
        this.issue('warning', path, MSG.linkMissing);
        return 'default';
      }
      return { dashboard: d };
    }
    this.issue('warning', path, MSG.linkMissing);
    return 'default';
  }

  widget(o: JsonObject, path: string): WidgetItem | null {
    const type = own(o, 'type');
    if (typeof type !== 'string' || !TYPE_RE.test(type)) {
      this.adjusted(path, MSG.itemRemoved);
      return null;
    }
    const id = this.id(own(o, 'id'), 'w', path);
    this.typeOf.set(id, type);
    if (!this.ctx.knownType(type)) this.issue('warning', `${path}.type`, MSG.unknownType, { type });
    const w: WidgetItem = { kind: 'widget', id, type, title: this.title(o, 'title', path), settings: this.settings(own(o, 'settings'), type, `${path}.settings`) };
    const desc = this.text(own(o, 'description'), `${path}.description`, LIMITS.descriptionChars);
    if (desc) w.description = desc;
    if (has(o, 'header')) w.header = this.enumOf(o, 'header', path, ['shown', 'compact', 'hidden'] as const, 'shown');
    const link = this.link(own(o, 'link'), `${path}.link`);
    if (link !== undefined) w.link = link;
    if (own(o, 'locked') === true) w.locked = true;
    const variant = own(o, 'variant');
    if (typeof variant === 'string' && TYPE_RE.test(variant)) w.variant = variant;
    else if (variant !== undefined && variant !== null) this.adjusted(`${path}.variant`, MSG.value);
    const ap = this.appearance(own(o, 'appearance'), `${path}.appearance`);
    if (ap) w.appearance = ap;
    if (type === 'gen.markdown') {
      const bad = Object.values(w.settings).some((v) => typeof v === 'string' && findRejectedLinks(v).length > 0);
      if (bad) this.adjusted(`${path}.settings`, MSG.markdownLink, { title: w.title || 'Markdown' });
    }
    if (this.ctx.extraChecks) for (const i of this.ctx.extraChecks(w, path)) this.issue(i.severity, i.path, i.message, i.args);
    return w;
  }

  /** Members of a group; nested groups are dissolved into the list (positions fixed later through `lifts`). */
  members(v: unknown, path: string, depth: number, chain: string[], out: WidgetItem[]): void {
    if (!Array.isArray(v)) {
      if (v !== undefined) this.adjusted(path, MSG.value);
      return;
    }
    for (let i = 0; i < Math.min(v.length, LIMITS.widgetsPerDashboard); i++) {
      const o = asObj(v[i]);
      const p = `${path}[${i}]`;
      if (!o) {
        this.adjusted(p, MSG.itemRemoved);
        continue;
      }
      if (isGroupLike(o)) {
        if (depth >= MAX_GROUP_DEPTH) {
          this.adjusted(p, MSG.groupDepth);
          continue;
        }
        this.adjusted(p, MSG.groupNested);
        const key = typeof own(o, 'id') === 'string' ? (own(o, 'id') as string) : '';
        this.members(own(o, 'members'), `${p}.members`, depth + 1, [...chain, key], out);
        continue;
      }
      const w = this.widget(o, p);
      if (!w) continue;
      out.push(w);
      if (chain.length) this.lifts.push({ id: w.id, chain });
    }
  }

  /** One section item; a dissolved group returns its members. */
  item(o: JsonObject, path: string): SectionItem[] {
    if (!isGroupLike(o)) {
      const w = this.widget(o, path);
      return w ? [w] : [];
    }
    const rawKey = typeof own(o, 'id') === 'string' ? (own(o, 'id') as string) : '';
    const members: WidgetItem[] = [];
    this.members(own(o, 'members'), `${path}.members`, 1, [], members);
    if (members.length < 2) {
      this.adjusted(path, MSG.groupSmall);
      // members return to the section at their absolute cells
      for (const m of members) {
        const lift = this.lifts.find((l) => l.id === m.id);
        if (lift) lift.chain = [rawKey, ...lift.chain];
        else this.lifts.push({ id: m.id, chain: [rawKey] });
      }
      return members;
    }
    const g: GroupItem = { kind: 'group', id: this.id(own(o, 'id'), 'g', path), members };
    const label = this.text(own(o, 'label'), `${path}.label`, LIMITS.titleChars);
    if (label) g.label = label;
    if (has(o, 'bracket')) g.bracket = this.bool(o, 'bracket', path, true);
    const bc = this.color(own(o, 'bracketColor'), `${path}.bracketColor`, true);
    if (bc) g.bracketColor = bc;
    const ap = this.appearance(own(o, 'appearance'), `${path}.appearance`);
    if (ap) g.appearance = ap;
    return [g];
  }

  section(o: JsonObject, path: string): Section {
    const s: Section = {
      id: this.id(own(o, 'id'), 's', path),
      title: this.title(o, 'title', path),
      headerStyle: this.enumOf(o, 'headerStyle', path, ['rule', 'plain', 'hidden'] as const, 'rule'),
      items: [],
    };
    if (own(o, 'collapsible') !== undefined) s.collapsible = this.bool(o, 'collapsible', path, false);
    if (own(o, 'collapsedByDefault') !== undefined) s.collapsedByDefault = this.bool(o, 'collapsedByDefault', path, false);
    const bg = own(o, 'background');
    if (bg === 'none' || bg === 'panel') s.background = bg;
    else if (bg !== undefined && bg !== null) {
      const c = this.color(bg, `${path}.background`, true);
      s.background = c ?? 'none';
    }
    const hidden = own(o, 'hiddenOn');
    if (Array.isArray(hidden)) {
      const devs = DEVICES.filter((d) => hidden.slice(0, 10).includes(d));
      if (devs.length) s.hiddenOn = devs;
    } else if (hidden !== undefined) this.adjusted(`${path}.hiddenOn`, MSG.value);
    const items = own(o, 'items');
    if (!Array.isArray(items)) {
      if (items !== undefined) this.adjusted(`${path}.items`, MSG.value);
      return s;
    }
    for (let i = 0; i < items.length; i++) {
      const io = asObj(items[i]);
      if (!io) {
        this.adjusted(`${path}.items[${i}]`, MSG.itemRemoved);
        continue;
      }
      s.items.push(...this.item(io, `${path}.items[${i}]`));
    }
    return s;
  }

  // ---- design ----

  design(v: unknown, path: string): Design {
    const o = asObj(v);
    const presetRaw = o ? own(o, 'preset') : undefined;
    const preset: PresetId = isBuiltinPreset(presetRaw) || (typeof presetRaw === 'string' && PRESET_RE.test(presetRaw)) ? (presetRaw as PresetId) : 'midnight';
    const base = defaultDesign(isBuiltinPreset(preset) ? preset : 'midnight');
    if (!o) {
      if (v !== undefined) this.adjusted(path, MSG.value);
      return base;
    }
    if (presetRaw !== undefined && presetRaw !== preset) this.adjusted(`${path}.preset`, MSG.value);
    const d: Design = { ...base, roles: { ...base.roles }, pins: {}, preset };
    d.base = this.enumOf(o, 'base', path, ['dark', 'light'] as const, base.base);
    const roles = asObj(own(o, 'roles'));
    if (roles) {
      for (const r of ROLES) {
        const c = own(roles, r);
        if (c === undefined) continue;
        const n = isValidColor(c) ? normalizeColor(c) : null;
        if (n) d.roles[r] = n;
        else this.adjusted(`${path}.roles.${r}`, MSG.color, { value: short(c) });
      }
    } else if (own(o, 'roles') !== undefined) this.adjusted(`${path}.roles`, MSG.value);
    const pins = asObj(own(o, 'pins'));
    if (pins) {
      for (const k of safeKeys(pins)) {
        const n = PINNABLE_TOKENS.includes(k) ? normalizeColor(pins[k]) : null;
        if (n) (d.pins as Record<string, string>)[k] = n;
        else this.adjusted(`${path}.pins`, MSG.pin);
      }
    } else if (own(o, 'pins') === undefined) {
      d.pins = base.pins ? { ...base.pins } : {};
    } else if (own(o, 'pins') !== null) this.adjusted(`${path}.pins`, MSG.pin);
    d.rasterDots = this.bool(o, 'rasterDots', path, base.rasterDots);
    d.background = this.background(own(o, 'background'), `${path}.background`);
    d.radius = this.num(o, 'radius', path, 0, 24, 1, base.radius);
    d.shadow = this.enumOf(o, 'shadow', path, [0, 1, 2, 3] as const, base.shadow);
    d.borderWidth = this.enumOf(o, 'borderWidth', path, [0, 1, 2] as const, base.borderWidth);
    // optional Style values: absent → no key (100 % / no glass)
    const surfaceOpacity = this.optNum(o, 'surfaceOpacity', path, 20, 100, 5);
    if (surfaceOpacity === undefined) delete d.surfaceOpacity;
    else d.surfaceOpacity = surfaceOpacity;
    const glass = this.optNum(o, 'glass', path, 0, 24, 2);
    if (glass === undefined) delete d.glass;
    else d.glass = glass;
    d.gap = this.num(o, 'gap', path, 0, 32, 4, base.gap);
    d.outer = this.num(o, 'outer', path, 0, 48, 4, base.outer);
    d.padding = this.enumOf(o, 'padding', path, ['compact', 'comfortable', 'spacious'] as const, base.padding);
    d.font = this.enumOf<FontId>(o, 'font', path, FONTS, base.font);
    d.numbers = this.enumOf(o, 'numbers', path, ['sans', 'mono'] as const, base.numbers);
    d.sizeScale = this.enumOf(o, 'sizeScale', path, SIZE_SCALES, base.sizeScale);
    d.titleStyle = this.enumOf(o, 'titleStyle', path, ['micro', 'sentence'] as const, base.titleStyle);
    d.valueSize = this.enumOf(o, 'valueSize', path, ['S', 'M', 'L'] as const, base.valueSize);
    d.headerDensity = this.enumOf(o, 'headerDensity', path, ['normal', 'compact'] as const, base.headerDensity);
    d.width = this.enumOf(o, 'width', path, ['full', 'constrained'] as const, base.width);
    d.maxWidth = this.enumOf(o, 'maxWidth', path, MAX_WIDTHS, base.maxWidth);
    d.align = this.enumOf(o, 'align', path, ['left', 'center'] as const, base.align);
    d.sectionSpacing = this.num(o, 'sectionSpacing', path, 0, 64, 4, base.sectionSpacing);
    d.sidebar = this.enumOf(o, 'sidebar', path, ['normal', 'collapsed', 'hidden'] as const, base.sidebar);
    d.foldGuide = this.enumOf(o, 'foldGuide', path, ['off', '16:9', '16:10', '21:9'] as const, base.foldGuide);
    return d;
  }

  background(v: unknown, path: string): Background {
    const o = asObj(v);
    if (!o) {
      if (v !== undefined) this.adjusted(path, MSG.value);
      return { kind: 'solid' };
    }
    const kind = own(o, 'kind');
    if (kind === 'solid') return { kind: 'solid' };
    if (kind === 'gradient') {
      const from = this.color(own(o, 'from'), `${path}.from`, true) ?? 'role:background';
      const to = this.color(own(o, 'to'), `${path}.to`, true) ?? 'role:panel';
      const angleRaw = own(o, 'angle');
      let angle = typeof angleRaw === 'number' && Number.isFinite(angleRaw) ? Math.round(((angleRaw % 360) + 360) % 360) : 180;
      if (angleRaw !== undefined && angle !== angleRaw) this.adjusted(`${path}.angle`, MSG.number, { old: short(angleRaw), new: angle });
      if (!Number.isFinite(angle)) angle = 180;
      const g: Background = { kind: 'gradient', from, to, angle };
      if (own(o, 'fixed') === true) g.fixed = true;
      return g;
    }
    if (kind === 'image') {
      const asset = own(o, 'asset');
      if (typeof asset !== 'string' || !ASSET_RE.test(asset)) {
        this.adjusted(`${path}.asset`, typeof asset === 'string' && URLISH_RE.test(asset.trim()) ? MSG.imageExternal : MSG.imageRef);
        return { kind: 'solid' };
      }
      return {
        kind: 'image',
        asset,
        width: this.num(o, 'width', path, 1, 8192, 1, 1920),
        height: this.num(o, 'height', path, 1, 8192, 1, 1080),
        fit: this.enumOf(o, 'fit', path, ['cover', 'contain', 'tile'] as const, 'cover'),
        position: this.enumOf(o, 'position', path, POSITIONS, 'center'),
        ...this.imageFocus(o, path),
        ...this.imageZoom(o, path),
        dim: this.num(o, 'dim', path, 0, 90, 1, 55),
        blur: this.num(o, 'blur', path, 0, 24, 1, 0),
        ...(own(o, 'fixed') === true ? { fixed: true } : {}),
      };
    }
    this.adjusted(`${path}.kind`, MSG.value);
    return { kind: 'solid' };
  }

  /**
   * Free focal point of an image background (§8.7): % of the image with 2 decimals, both axes or neither. Out of
   * range is clamped (adjusted); a lone axis or a non-finite value drops both (adjusted; the anchor applies).
   * Absent → no keys (old documents stay as they were).
   */
  imageFocus(o: JsonObject, path: string): { focusX?: number; focusY?: number } {
    const rx = own(o, 'focusX');
    const ry = own(o, 'focusY');
    if (rx === undefined && ry === undefined) return {};
    const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    if (!finite(rx) || !finite(ry)) {
      this.adjusted(`${path}.${rx === undefined || finite(rx) ? 'focusY' : 'focusX'}`, MSG.focusDropped);
      return {};
    }
    const axis = (key: 'focusX' | 'focusY', v: number) => {
      const c = Math.min(100, Math.max(0, v));
      const r = Math.round(c * 100) / 100;
      if (c !== v) this.adjusted(`${path}.${key}`, MSG.number, { old: short(v), new: r });
      return r;
    };
    return { focusX: axis('focusX', rx), focusY: axis('focusY', ry) };
  }

  /** Zoom of an image background (§8.7): integer % in 25–400, absent → no key; anything else is adjusted. */
  imageZoom(o: JsonObject, path: string): { zoom?: number } {
    const v = own(o, 'zoom');
    if (v === undefined) return {};
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.adjusted(`${path}.zoom`, MSG.value);
      return {};
    }
    const r = Math.round(Math.min(400, Math.max(25, v)));
    if (r !== v) this.adjusted(`${path}.zoom`, MSG.number, { old: short(v), new: r });
    return { zoom: r };
  }

  presentation(v: unknown, path: string): PresentationSettings {
    const def = defaultPresentation();
    const o = asObj(v);
    if (!o) {
      if (v !== undefined) this.adjusted(path, MSG.value);
      return def;
    }
    return {
      scale: this.enumOf(o, 'scale', path, ['fit-screen', 'fit-width', '100', '125', '150'] as const, def.scale),
      clock: this.enumOf(o, 'clock', path, ['off', 'time', 'datetime'] as const, def.clock),
      clockPos: this.enumOf(o, 'clockPos', path, ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const, def.clockPos),
    };
  }

  // ---- layouts ----

  /** Raw layout entry → sanitized rectangle, or null. */
  entry(v: unknown): LayoutEntry | null {
    const o = asObj(v);
    if (!o) return null;
    const n = (k: string, min: number, max: number) => {
      const x = own(o, k);
      return typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : null;
    };
    const x = n('x', 0, 10_000);
    const y = n('y', 0, 10_000);
    const w = n('w', 0, 1_000);
    const h = n('h', 0, 1_000);
    if (x === null || y === null || w === null || h === null) return null;
    const e: LayoutEntry = { x, y, w, h };
    if (own(o, 'hidden') === true) e.hidden = true;
    if (own(o, 'isNew') === true) e.isNew = true;
    return e;
  }

  /** Re-key a raw device layout to final ids and apply group dissolutions. */
  layout(v: unknown, path: string, ids: Set<string>): DeviceLayout | null {
    const o = asObj(v);
    if (!o) {
      if (v !== undefined && v !== null) this.adjusted(path, MSG.value);
      return null;
    }
    const out: DeviceLayout = {};
    for (const k of safeKeys(o)) {
      const id = this.keyMap.get(k);
      if (!id || !ids.has(id)) continue;
      const e = this.entry(o[k]);
      if (e) out[id] = e;
    }
    // members lifted out of dissolved groups: add the offsets of the dissolved groups
    for (const lift of this.lifts) {
      const e = out[lift.id];
      if (!e) continue;
      let ok = true;
      for (const key of lift.chain) {
        const g = key ? this.entry(own(o, key)) : null;
        if (!g) {
          ok = false;
          break;
        }
        e.x += g.x;
        e.y += g.y;
      }
      if (!ok) delete out[lift.id];
    }
    return out;
  }
}

const ROLES: ColorRole[] = ['background', 'panel', 'border', 'text', 'primary', 'secondary', 'accent'];
const FONTS: readonly FontId[] = ['theme', 'geist', 'geist-mono', 'system-ui', 'system-serif', 'system-mono'];
const POSITIONS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;

/** Copy of a registry default (plain data; anything uncloneable is used as is). */
function cloneDefault(d: unknown): unknown {
  try {
    return structuredClone(d);
  } catch {
    return d;
  }
}

function isGroupLike(o: JsonObject): boolean {
  const kind = own(o, 'kind');
  return kind === 'group' || (kind !== 'widget' && Array.isArray(own(o, 'members')));
}

/** Widget count of raw sections without normalising them (cheap pre-check against huge files). */
function countRaw(sections: unknown[]): number {
  let n = 0;
  const countMembers = (v: unknown, depth: number): number => {
    if (!Array.isArray(v) || depth > MAX_GROUP_DEPTH) return 0;
    let c = 0;
    for (const m of v) {
      const o = asObj(m);
      if (o && isGroupLike(o)) c += countMembers(own(o, 'members'), depth + 1);
      else c++;
    }
    return c;
  };
  for (const s of sections) {
    const so = asObj(s);
    const items = so ? own(so, 'items') : undefined;
    if (Array.isArray(items)) n += countMembers(items, 0);
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------
// Layout fixing (clamps, completion, overlaps)

function fixLayouts(doc: DashboardDoc, nz: Normalizer, ctx: NormalizeContext): void {
  const sizeOf = (type: string) => ctx.typeDefaults?.(type)?.size;
  const lookup: LayoutLookup = (type) => {
    const s = sizeOf(type);
    return s ? { ...s, mobileH: s.h } : undefined;
  };
  const minW12 = (w: WidgetItem) => sizeOf(w.type)?.minW ?? 1;
  const minH = (w: WidgetItem) => Math.max(1, sizeOf(w.type)?.minH ?? 1);

  for (const device of DEVICES) {
    const layout = doc.layouts[device];
    if (!layout) continue;
    const cols = doc.cols[device];
    const p = (id: string, k: string) => `layouts.${device}.${id}.${k}`;
    const clamp = (id: string, e: LayoutEntry, gridCols: number, minW: number, mh: number) => {
      const min = Math.min(minW, gridCols);
      if (e.w > gridCols) {
        nz.adjusted(p(id, 'w'), MSG.wMax, { old: e.w, new: gridCols });
        e.w = gridCols;
      }
      if (e.w < min) {
        nz.adjusted(p(id, 'w'), MSG.wMin, { old: e.w, new: min });
        e.w = min;
      }
      if (e.h < mh) {
        nz.adjusted(p(id, 'h'), MSG.hMin, { old: e.h, new: mh });
        e.h = mh;
      }
      if (e.x + e.w > gridCols) {
        nz.adjusted(p(id, 'x'), MSG.position);
        e.x = gridCols - e.w;
      }
    };
    for (const s of doc.sections) {
      for (const it of s.items) {
        const e = layout[it.id];
        if (it.kind === 'widget') {
          if (e) clamp(it.id, e, cols, scaledMin(minW12(it), cols), minH(it));
          continue;
        }
        const gMin = Math.max(1, ...it.members.map((m) => scaledMin(minW12(m), cols)));
        const gMinH = Math.max(1, ...it.members.map(minH));
        if (e) clamp(it.id, e, cols, gMin, gMinH);
        const gw = e ? e.w : cols;
        for (const m of it.members) {
          const me = layout[m.id];
          if (me) clamp(m.id, me, gw, scaledMin(minW12(m), cols), minH(m));
        }
      }
    }
  }

  // desktop must hold every item: missing entries are appended at the end of their section
  const before = doc.layouts.desktop;
  const full = completeLayout(doc, 'desktop', before, lookup);
  for (const id of Object.keys(full)) if (!before[id]) nz.adjusted(`layouts.desktop.${id}`, MSG.positionMissing);
  doc.layouts.desktop = full;

  // no overlaps among visible items (free placement keeps empty cells, never overlaps)
  for (const device of DEVICES) {
    const layout = doc.layouts[device];
    if (!layout) continue;
    const cols = doc.cols[device];
    for (const s of doc.sections) {
      let moved = false;
      const resolve = (ids: string[], gridCols: number) => {
        const vis: Placed[] = ids.filter((id) => layout[id] && !layout[id].hidden).map((id) => ({ id, ...layout[id] }));
        for (const r of resolveCollisions(vis, gridCols)) {
          const e = layout[r.id];
          if (e.x !== r.x || e.y !== r.y) {
            moved = true;
            layout[r.id] = { ...e, x: r.x, y: r.y };
          }
        }
      };
      for (const it of s.items) {
        if (it.kind !== 'group') continue;
        const g = layout[it.id];
        if (!g) continue;
        resolve(it.members.map((m) => m.id), g.w);
        const contentH = Math.max(0, ...it.members.map((m) => (layout[m.id] && !layout[m.id].hidden ? layout[m.id].y + layout[m.id].h : 0)));
        if (contentH > g.h) layout[it.id] = { ...g, h: contentH };
      }
      resolve(s.items.map((i) => i.id), cols);
      if (moved) nz.adjusted(`layouts.${device}`, MSG.overlap);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Entry points

/** Validate and normalise a dashboard document (any version; migrated first). */
export function normalizeDoc(raw: unknown, ctx: NormalizeContext): NormalizeResult {
  const nz = new Normalizer(ctx);
  const fail = (path: string, message: string, args?: Record<string, string | number>): NormalizeResult => {
    nz.issue('error', path, message, args);
    return { doc: null, issues: nz.issues };
  };

  const m = migrate(raw);
  if (!m.ok) {
    if (m.reason === 'not-object') return fail('', MSG.notObject);
    if (m.reason === 'no-format') return fail('format', MSG.noFormat);
    if (m.reason === 'newer') return fail('v', MSG.newer, { v: m.version ?? 0, max: DASHBOARD_FORMAT_VERSION });
    return fail('v', MSG.badVersion);
  }
  const o = m.raw;

  const sectionsRaw = own(o, 'sections');
  if (!Array.isArray(sectionsRaw)) return fail('sections', MSG.sectionsMissing);
  if (sectionsRaw.length > LIMITS.sectionsPerDashboard) return fail('sections', MSG.tooManySections, { n: sectionsRaw.length, max: LIMITS.sectionsPerDashboard });
  // an items list longer than the widget limit cannot be valid (groups need two members); stop before reading it
  const longest = sectionsRaw.reduce<number>((mx, s) => {
    const items = asObj(s) ? own(s as JsonObject, 'items') : undefined;
    return Array.isArray(items) ? Math.max(mx, items.length) : mx;
  }, 0);
  if (longest > LIMITS.widgetsPerDashboard) return fail('sections', MSG.tooManyWidgets, { n: longest, max: LIMITS.widgetsPerDashboard });
  const rawCount = countRaw(sectionsRaw);
  if (rawCount > LIMITS.widgetsPerDashboard) return fail('sections', MSG.tooManyWidgets, { n: rawCount, max: LIMITS.widgetsPerDashboard });

  const colsRaw = asObj(own(o, 'cols'));
  const cols = {
    desktop: colsRaw ? nz.enumOf(colsRaw, 'desktop', 'cols', DESKTOP_COLS, DEFAULT_COLS.desktop) : DEFAULT_COLS.desktop,
    tablet: colsRaw ? nz.enumOf(colsRaw, 'tablet', 'cols', TABLET_COLS, DEFAULT_COLS.tablet) : DEFAULT_COLS.tablet,
    mobile: colsRaw ? nz.enumOf(colsRaw, 'mobile', 'cols', MOBILE_COLS, DEFAULT_COLS.mobile) : DEFAULT_COLS.mobile,
  };
  if (!colsRaw && own(o, 'cols') !== undefined) nz.adjusted('cols', MSG.value);

  const sections: Section[] = [];
  for (let i = 0; i < sectionsRaw.length; i++) {
    const so = asObj(sectionsRaw[i]);
    if (!so) {
      nz.adjusted(`sections[${i}]`, MSG.value);
      continue;
    }
    sections.push(nz.section(so, `sections[${i}]`));
  }
  if (!sections.length) {
    nz.adjusted('sections', MSG.sectionAdded);
    const sid = newId('s');
    nz.usedIds.add(sid);
    sections.push({ id: sid, title: null, headerStyle: 'hidden', items: [] });
  }

  const doc: DashboardDoc = {
    format: DASHBOARD_FORMAT,
    v: DASHBOARD_FORMAT_VERSION,
    range: nz.enumOf<Range>(o, 'range', '', RANGES, DEFAULT_RANGE),
    autoArrange: nz.bool(o, 'autoArrange', '', true),
    cols,
    design: nz.design(own(o, 'design'), 'design'),
    presentation: nz.presentation(own(o, 'presentation'), 'presentation'),
    sections,
    layouts: { desktop: {}, tablet: null, mobile: null },
  };
  // paths of top-level scalars were built with an empty prefix
  for (const i of nz.issues) if (i.path.startsWith('.')) i.path = i.path.slice(1);

  const count = countWidgets(doc);
  if (count > LIMITS.widgetsPerDashboard) return fail('sections', MSG.tooManyWidgets, { n: count, max: LIMITS.widgetsPerDashboard });

  const ids = new Set<string>();
  for (const s of sections) for (const it of s.items) {
    ids.add(it.id);
    if (it.kind === 'group') for (const mm of it.members) ids.add(mm.id);
  }
  const layoutsRaw = asObj(own(o, 'layouts'));
  if (!layoutsRaw && own(o, 'layouts') !== undefined) nz.adjusted('layouts', MSG.value);
  doc.layouts = {
    desktop: (layoutsRaw && nz.layout(own(layoutsRaw, 'desktop'), 'layouts.desktop', ids)) || {},
    tablet: layoutsRaw ? nz.layout(own(layoutsRaw, 'tablet'), 'layouts.tablet', ids) : null,
    mobile: layoutsRaw ? nz.layout(own(layoutsRaw, 'mobile'), 'layouts.mobile', ids) : null,
  };
  fixLayouts(doc, nz, ctx);

  const bytes = docBytes(doc);
  if (bytes > LIMITS.docBytes) return fail('', MSG.docSize, { size: kib(bytes), max: kib(LIMITS.docBytes) });
  return { doc: hasErrors(nz.issues) ? null : doc, issues: nz.issues };
}

// ---------------------------------------------------------------------------------------------------------------
// Export files (§12)

const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** Validate an embedded image data URL: type, size and file signature. Returns the issue message or null. */
export function checkImageDataUrl(v: unknown): string | null {
  if (typeof v !== 'string') return MSG.imageType;
  const s = v.trim();
  if (!s.startsWith('data:')) return URLISH_RE.test(s) ? MSG.imageExternal : MSG.imageType;
  if (s.length > LIMITS.imageDataUrlBytes) return MSG.imageSize;
  const m = IMAGE_RE.exec(s);
  if (!m) return MSG.imageType;
  let head: string;
  try {
    head = atob(m[2].slice(0, 24));
  } catch {
    return MSG.imageType;
  }
  const b = (i: number) => head.charCodeAt(i);
  const sig =
    b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff
      ? 'jpeg'
      : b(0) === 0x89 && head.slice(1, 4) === 'PNG' && b(4) === 0x0d && b(5) === 0x0a
        ? 'png'
        : head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP'
          ? 'webp'
          : null;
  if (!sig || sig !== m[1]) return MSG.imageType;
  // the declared canvas size must be sane before anything decodes the image (decompression bomb, SEC-1)
  let size: { w: number; h: number } | null;
  try {
    size = imageHeaderSize(base64Bytes(m[2]), sig);
  } catch {
    return MSG.imageType;
  }
  if (!size) return MSG.imageType;
  return imageSizeAccepted(size) ? null : MSG.imageDimensions;
}

function jsonErrorIssue(text: string, err: unknown): ValidationIssue {
  const msg = err instanceof Error ? err.message : '';
  let line: number | null = null;
  const lm = /line (\d+)/i.exec(msg);
  if (lm) line = Number(lm[1]);
  else {
    const pm = /position (\d+)/i.exec(msg);
    if (pm) line = text.slice(0, Number(pm[1])).split('\n').length;
  }
  const end = /end of (json )?input|unterminated|end of data/i.test(msg);
  if (end && line === null) line = text.split('\n').length;
  if (line === null) return { severity: 'error', path: '', message: MSG.notJson };
  return { severity: 'error', path: '', message: end ? MSG.notJsonEnd : MSG.notJsonChar, args: { line } };
}

/**
 * Read an export file (§12.2): size check, JSON parse, format marker, version, name, document and embedded image.
 * The returned document has new ids for every section, widget and group (ids from a file never reach the
 * database). `bytes` is the file size reported by the browser.
 */
export function parseExportFile(text: string, bytes: number, ctx: NormalizeContext): ParseExportResult {
  const res = (issues: ValidationIssue[], extra: Partial<ParseExportResult> = {}): ParseExportResult => ({
    doc: null,
    issues,
    name: null,
    image: null,
    version: null,
    ...extra,
  });
  const size = Math.max(bytes, typeof text === 'string' ? text.length : 0);
  if (size > LIMITS.fileBytes) return res([{ severity: 'error', path: '', message: MSG.fileSize, args: { size: kib(size), max: kib(LIMITS.fileBytes) } }]);

  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch (e) {
    return res([jsonErrorIssue(String(text), e)]);
  }
  const o = asObj(root);
  if (!o || own(o, 'format') !== DASHBOARD_FORMAT) return res([{ severity: 'error', path: 'format', message: MSG.noFormat }]);
  const v = own(o, 'v');
  const version = typeof v === 'number' && Number.isInteger(v) ? v : null;
  if (version === null || version < 1) return res([{ severity: 'error', path: 'v', message: MSG.badVersion }]);
  if (version > DASHBOARD_FORMAT_VERSION) return res([{ severity: 'error', path: 'v', message: MSG.newer, args: { v: version, max: DASHBOARD_FORMAT_VERSION } }], { version });

  const issues: ValidationIssue[] = [];
  let name: string | null = null;
  const rawName = own(o, 'name');
  if (typeof rawName === 'string') {
    name = cleanText(rawName, false).trim();
    if (name.length > LIMITS.nameChars) {
      name = name.slice(0, LIMITS.nameChars).trim();
      issues.push({ severity: 'adjusted', path: 'name', message: MSG.text, args: { n: LIMITS.nameChars } });
    }
    if (!name) name = null;
  }

  const docRaw = asObj(own(o, 'doc'));
  if (!docRaw) return res([...issues, { severity: 'error', path: 'doc', message: MSG.docMissing }], { name, version });
  const result = normalizeDoc(docRaw, ctx);
  for (const i of result.issues) issues.push({ ...i, path: i.path ? `doc.${i.path}` : 'doc' });
  if (!result.doc) return res(issues, { name, version });
  let doc = result.doc;

  let image: { dataUrl: string } | null = null;
  if (doc.design.background.kind === 'image') {
    const img = asObj(own(o, 'image'));
    const dataUrl = img ? own(img, 'dataUrl') : undefined;
    const problem = dataUrl === undefined ? MSG.imageMissing : checkImageDataUrl(dataUrl);
    if (problem) {
      issues.push(
        problem === MSG.imageSize
          ? { severity: 'adjusted', path: 'image', message: problem, args: { max: sizeLabel(LIMITS.imageDataUrlBytes) } }
          : { severity: 'adjusted', path: 'image', message: problem },
      );
      doc = { ...doc, design: { ...doc.design, background: { kind: 'solid' } } };
    } else image = { dataUrl: (dataUrl as string).trim() };
  }

  // a link to the exported dashboard itself points to the imported copy (§2.3): its id is chosen here
  const src = own(o, 'sourceId');
  const id = newId('d');
  const selfId = typeof src === 'string' && ID_RE.test(src) && src.startsWith('d_') ? src : undefined;
  const remapped = remapIds(doc, { dashboardExists: ctx.dashboardExists, selfId, newSelfId: selfId ? id : undefined });
  return { doc: remapped.doc, issues, name, image, version, id };
}

/** Export file content (§12.1). The image is embedded only for an image background. */
export function buildExport(name: string, doc: DashboardDoc, opts: { appVersion: string; imageDataUrl?: string | null; now?: Date; sourceId?: string }): DashboardExport {
  const out: DashboardExport = {
    format: DASHBOARD_FORMAT,
    v: DASHBOARD_FORMAT_VERSION,
    exportedAt: (opts.now ?? new Date()).toISOString(),
    app: { name: 'Unraid Command Center', version: opts.appVersion },
    name,
    ...(opts.sourceId ? { sourceId: opts.sourceId } : {}),
    doc,
  };
  if (doc.design.background.kind === 'image' && opts.imageDataUrl) out.image = { dataUrl: opts.imageDataUrl };
  return out;
}

/** 'ucc-dashboard-<name-slug>-<yyyy-mm-dd>.json' (§12.1). */
export function exportFileName(name: string, date = new Date()): string {
  const slug =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'dashboard';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `ucc-dashboard-${slug}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

/** Convenience for callers that need a colour check outside the normaliser. */
export { isColorValue };
