// Shared helpers of the properties panel (spec §5.6, §5.5, §8.4–8.7): value merging for multi-selections,
// theme swatches for colour fields, per-type panel memory, recent colours and focus hand-over to the canvas.
// No colour literal lives in this file (repository check): every concrete colour is read from the design or
// from the base token set of the dashboard.
import { useCallback, useSyncExternalStore } from 'react';
import { Monitor, Smartphone, Tablet, type LucideIcon } from 'lucide-react';
import type { ColorSwatch } from '@/components/ui';
import { t } from '@/i18n';
import { useAuth } from '@/lib/api';
import { deepEqual } from '../history';
import { registryLookup } from '../store';
import { deriveTheme } from '../../model/theme';
import { contrast, parseColor, resolveColorValue } from '../../model/color';
import type { Appearance, ColorRole, Design, Device, WidgetItem } from '../../model/types';
import type { OpsCtx } from '../ops';
import type { WidgetCategory, WidgetType } from '../../widgets/types';

// ---------------------------------------------------------------------------------------------------------------
// Mixed values (multi-selection, §5.6.6)

export const MIXED: unique symbol = Symbol('mixed');
export type Mixed<T> = T | typeof MIXED;

/** The common value of all entries, or MIXED when they differ. */
export function shared<T>(values: readonly T[]): Mixed<T> {
  if (!values.length) return MIXED;
  const first = values[0];
  for (let i = 1; i < values.length; i++) if (!deepEqual(values[i], first)) return MIXED;
  return first;
}

export const isMixed = <T>(v: Mixed<T>): v is typeof MIXED => v === MIXED;

// ---------------------------------------------------------------------------------------------------------------
// Labels (English sources, translated where shown)

export const CATEGORY_LABEL: Record<WidgetCategory, string> = {
  system: 'System',
  gpu: 'GPU',
  storage: 'Storage',
  network: 'Network',
  'geo-security': 'Geo & Security',
  docker: 'Docker',
  logs: 'Logs & Events',
  general: 'General',
};

export const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
export const DEVICE_ICON: Record<Device, LucideIcon> = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };
export const deviceName = (d: Device): string => t(DEVICE_LABEL[d]);

// ---------------------------------------------------------------------------------------------------------------
// Widget settings

/** Settings merged with the type defaults (as the frame renders them). */
export function mergedSettings(def: WidgetType | undefined, item: WidgetItem): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  if (def) for (const d of def.settings) s[d.key] = d.default;
  for (const [k, v] of Object.entries(item.settings ?? {})) if (v !== undefined) s[k] = v;
  return s;
}

/** Effective variant id (absent or unknown = first variant). */
export function variantOf(def: WidgetType | undefined, item: WidgetItem): string {
  const v = item.variant;
  if (!def) return v ?? '';
  return v && def.variants.some((x) => x.value === v) ? v : (def.variants[0]?.value ?? '');
}

/** Operation context of the device being edited. */
export const opsCtx = (device: Device): OpsCtx => ({ lookup: registryLookup, device });

/** Patch an appearance; undefined removes a key; an empty result is undefined (= follow the theme). */
/**
 * Whether a widget renders without a panel surface and header in its current variant. `WidgetType.bare` may be a
 * boolean or a function of the variant (Text / Markdown: "On panel" has a surface, the other variants do not).
 */
export function isBareItem(def: Pick<WidgetType, 'bare' | 'variants'> | undefined, item: Pick<WidgetItem, 'variant'>): boolean {
  if (!def?.bare) return false;
  if (typeof def.bare !== 'function') return true;
  const v = item.variant && def.variants.some((x) => x.value === item.variant) ? item.variant : (def.variants[0]?.value ?? '');
  return !!def.bare(v);
}

export function patchAppearance(a: Appearance | undefined, patch: Partial<Record<keyof Appearance, unknown>>): Appearance | undefined {
  const next: Record<string, unknown> = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return Object.keys(next).length ? (next as Appearance) : undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Theme colours for colour fields

const seriesCache = new Map<string, Record<number, string>>();

/**
 * Series colours 1–10 of a base token set ('dark' / 'light'). Series 3–10 are never themed (§8.2), so they are
 * read from a hidden probe element that carries the base set, independent of the app theme.
 */
export function baseSeriesColors(base: Design['base']): Record<number, string> {
  const hit = seriesCache.get(base);
  if (hit) return hit;
  const out: Record<number, string> = {};
  if (typeof document === 'undefined') return out;
  const probe = document.createElement('div');
  probe.setAttribute('data-theme', base === 'light' ? 'light' : 'dark');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  try {
    const cs = getComputedStyle(probe);
    for (let n = 1; n <= 10; n++) {
      const v = cs.getPropertyValue(`--cc-series-${n}`).trim();
      if (parseColor(v)) out[n] = v;
    }
  } finally {
    probe.remove();
  }
  if (Object.keys(out).length) seriesCache.set(base, out);
  return out;
}

const ROLE_NAME: Record<ColorRole, string> = {
  background: 'Background',
  panel: 'Panel',
  border: 'Border',
  text: 'Text',
  primary: 'Primary',
  secondary: 'Secondary',
  accent: 'Accent',
};
export const roleName = (r: ColorRole): string => t(ROLE_NAME[r]);

/** Concrete colour of a stored colour value in this design ('role:x', 'series:n' or a fixed colour), or null. */
export function concreteColor(value: unknown, design: Design): string | null {
  const series = baseSeriesColors(design.base);
  return resolveColorValue(value, design.roles, (n) => (n === 1 ? design.roles.primary : n === 2 ? design.roles.secondary : series[n]));
}

/**
 * Swatches of the colour popover (§5.6.2): the roles Primary, Secondary, Accent, Text and series 3–10, stored as
 * references. Status colours are never offered. `extraRoles` adds roles a setting uses as its default
 * (e.g. Border for a divider) so the field can name them.
 */
export function themeSwatches(design: Design, extraRoles: readonly ColorRole[] = []): ColorSwatch[] {
  const roles: ColorRole[] = ['primary', 'secondary', 'accent', 'text'];
  for (const r of extraRoles) if (!roles.includes(r)) roles.push(r);
  const series = baseSeriesColors(design.base);
  const out: ColorSwatch[] = roles.map((r) => ({ id: `role:${r}`, label: roleName(r), color: design.roles[r] }));
  for (let n = 3; n <= 10; n++) if (series[n]) out.push({ id: `series:${n}`, label: t('Series {n}', { n }), color: series[n] });
  return out;
}

/** Roles referenced by a value ('role:border' → ['border']), for themeSwatches' extraRoles. */
export function rolesOf(...values: unknown[]): ColorRole[] {
  const out: ColorRole[] = [];
  for (const v of values) {
    const m = typeof v === 'string' ? /^role:(background|panel|border|text|primary|secondary|accent)$/.exec(v) : null;
    if (m) out.push(m[1] as ColorRole);
  }
  return out;
}

const themeCache = new WeakMap<Design, Record<string, string>>();
/** Derived theme values of a design (memoised per design object). */
export function themeOf(design: Design): Record<string, string> {
  let v = themeCache.get(design);
  if (!v) {
    v = deriveTheme(design);
    themeCache.set(design, v);
  }
  return v;
}

/** Contrast check for colour fields: text or chart marks on the dashboard's panel colour. */
export function panelContrast(design: Design, kind: 'text' | 'marks') {
  return (color: string) => {
    const panel = themeOf(design)['--cc-surface-1'];
    if (!parseColor(color) || !parseColor(panel)) return null;
    return { ratio: Math.round(contrast(color, panel) * 10) / 10, kind };
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Recent colours of a dashboard (§5.6.2 "the last 8 custom colours of this dashboard"), kept in this browser

const RECENT_MAX = 8;
// per user, so two accounts of one browser never see each other's colours (SEC-7)
const recentKey = (id: string) => `ucc.cd.recent.${encodeURIComponent(useAuth.getState().user ?? '')}.${id}`;
const recentListeners = new Set<() => void>();
const recentMem = new Map<string, string[]>();

function readRecent(id: string): string[] {
  const hit = recentMem.get(recentKey(id));
  if (hit) return hit;
  let list: string[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(recentKey(id)) ?? '[]');
    if (Array.isArray(raw)) list = raw.filter((c): c is string => typeof c === 'string' && !!parseColor(c)).slice(0, RECENT_MAX);
  } catch {
    list = [];
  }
  recentMem.set(recentKey(id), list);
  return list;
}

const EMPTY: string[] = [];

/** Recent custom colours of the dashboard `id` and a function that adds one. */
export function useRecentColors(id: string | null): [string[], (color: string) => void] {
  const list = useSyncExternalStore(
    (fn) => {
      recentListeners.add(fn);
      return () => recentListeners.delete(fn);
    },
    () => (id ? readRecent(id) : EMPTY),
  );
  const push = useCallback(
    (color: string) => {
      if (!id || !parseColor(color)) return;
      const next = [color, ...readRecent(id).filter((c) => c.toLowerCase() !== color.toLowerCase())].slice(0, RECENT_MAX);
      recentMem.set(recentKey(id), next);
      try {
        localStorage.setItem(recentKey(id), JSON.stringify(next));
      } catch {
        /* storage full or blocked: keep the in-memory list */
      }
      recentListeners.forEach((f) => f());
    },
    [id],
  );
  return [list, push];
}

// ---------------------------------------------------------------------------------------------------------------
// Panel memory: open tab, collapsed sections and scroll position per widget type (§5.6.1)

export interface PanelMemory {
  tab?: string;
  collapsed: Record<string, boolean>;
  scroll: number;
}

const memory = new Map<string, PanelMemory>();

export function panelMemory(key: string): PanelMemory {
  let m = memory.get(key);
  if (!m) {
    m = { collapsed: {}, scroll: 0 };
    memory.set(key, m);
  }
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Focus hand-over (§5.4.4: Enter moves focus into the panel, Esc returns to the widget)

export const PROPERTIES_PANEL_ID = 'cd-properties-panel';

/** Focus the first control of the properties panel. Returns false when the panel is not mounted. */
export function focusPropertiesPanel(): boolean {
  const root = typeof document !== 'undefined' ? document.getElementById(PROPERTIES_PANEL_ID) : null;
  if (!root) return false;
  // the open tab first (arrows switch tabs, Tab walks into the settings), else the first control
  const order = ['[data-cd-autofocus]:not([disabled])', '[role="tab"][aria-selected="true"]', 'input:not([disabled]), textarea:not([disabled])', 'button:not([disabled]), [tabindex="0"]'];
  let first: HTMLElement | null = null;
  for (const sel of order) if ((first = root.querySelector<HTMLElement>(sel))) break;
  (first ?? root).focus();
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Formatting

/** "84 KiB" (1 KiB = 1,024 bytes, §2.3). */
export function formatKiB(bytes: number): string {
  return t('{n} KiB', { n: Math.max(1, Math.round(bytes / 1024)) });
}

/** Source interval: "2 s", "1 min". */
export function formatInterval(ms: number): string {
  if (ms < 60_000) return t('{n} s', { n: Math.max(1, Math.round(ms / 1000)) });
  return t('{n} min', { n: Math.round(ms / 60_000) });
}
