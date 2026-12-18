// Grid, breakpoints and default layouts of the Overview (DESIGN §8.1, §8.3).
import { t } from '@/i18n';

export type Bp = 'wall' | 'xl' | 'md' | 'sm' | 'xs';
export const BPS: Bp[] = ['wall', 'xl', 'md', 'sm', 'xs'];
/** relative to the window width (§8.1) */
export const BREAKPOINTS: Record<Bp, number> = { wall: 2560, xl: 1920, md: 1280, sm: 640, xs: 0 };
export const COLS: Record<Bp, number> = { wall: 24, xl: 16, md: 12, sm: 8, xs: 4 };
/** Short screen-size names (English source strings, translate with t()). */
const BP_NAME: Record<Bp, string> = { wall: 'Wall display', xl: 'Full HD', md: 'Desktop', sm: 'Tablet', xs: 'Smartphone' };
const BP_RANGE: Record<Bp, string> = { wall: '2560 px and up', xl: '1920–2559 px', md: '1280–1919 px', sm: '640–1279 px', xs: 'below 640 px' };
/** Translated short name of a screen size. */
export const bpName = (bp: Bp) => t(BP_NAME[bp]);
/** Translated name of a screen size with its width range. */
export const bpLabel = (bp: Bp) => t('{name} ({range})', { name: bpName(bp), range: t(BP_RANGE[bp]) });

export interface Item { i: string; x: number; y: number; w: number; h: number }
export type BpLayouts = Partial<Record<Bp, Item[]>>;
export type WidgetSettings = Record<string, unknown>;

export interface Profile { name: string; layouts: BpLayouts; settings: Record<string, WidgetSettings> }
export interface Stored { v: 1; active: string; profiles: Record<string, Profile> }

/** Widget type of an instance ("chart.net#2" → "chart.net"). */
export const typeOf = (i: string) => i.split('#')[0];

const L = (rows: [string, number, number, number, number][]): Item[] => rows.map(([i, x, y, w, h]) => ({ i, x, y, w, h }));

export const DEFAULT_LAYOUTS: Record<Bp, Item[]> = {
  xl: L([
    ['kpi.cpu', 0, 0, 3, 2], ['kpi.ram', 3, 0, 3, 2], ['kpi.net', 6, 0, 4, 2], ['kpi.storage', 10, 0, 3, 2], ['kpi.workloads', 13, 0, 3, 2],
    ['chart.load', 0, 2, 9, 6], ['ram.budget', 9, 2, 7, 6],
    ['cpu.threads', 0, 8, 5, 4], ['chart.net', 5, 8, 6, 4], ['geo.summary', 11, 8, 5, 4],
    ['storage.disks', 0, 12, 5, 5], ['docker.top', 5, 12, 4, 5], ['alerts.active', 9, 12, 3, 5], ['events.stream', 12, 12, 4, 5],
  ]),
  wall: L([
    ['kpi.cpu', 0, 0, 4, 2], ['kpi.ram', 4, 0, 4, 2], ['kpi.net', 8, 0, 5, 2], ['kpi.storage', 13, 0, 4, 2], ['kpi.workloads', 17, 0, 4, 2], ['kpi.temps', 21, 0, 3, 2],
    ['chart.load', 0, 2, 9, 6], ['ram.budget', 9, 2, 8, 6], ['cpu.threads', 17, 2, 7, 4],
    ['services.uptime', 17, 6, 7, 4], ['chart.net', 0, 8, 8, 4], ['geo.summary', 8, 8, 5, 4], ['vms.list', 13, 8, 4, 4],
    ['alerts.active', 17, 10, 7, 7], ['storage.disks', 0, 12, 7, 5], ['docker.top', 7, 12, 5, 5], ['events.stream', 12, 12, 5, 5],
  ]),
  md: L([
    ['kpi.cpu', 0, 0, 4, 2], ['kpi.ram', 4, 0, 4, 2], ['kpi.net', 8, 0, 4, 2], ['kpi.storage', 0, 2, 6, 2], ['kpi.workloads', 6, 2, 6, 2],
    ['chart.load', 0, 4, 6, 7], ['ram.budget', 6, 4, 6, 7],
    ['cpu.threads', 0, 11, 5, 4], ['chart.net', 5, 11, 7, 4],
    ['storage.disks', 0, 15, 7, 5], ['geo.summary', 7, 15, 5, 5],
    ['docker.top', 0, 20, 4, 5], ['alerts.active', 4, 20, 4, 5], ['events.stream', 8, 20, 4, 5],
  ]),
  sm: L([
    ['kpi.cpu', 0, 0, 4, 2], ['kpi.ram', 4, 0, 4, 2], ['kpi.net', 0, 2, 4, 2], ['kpi.storage', 4, 2, 4, 2], ['kpi.workloads', 0, 4, 8, 2],
    ['alerts.active', 0, 6, 4, 5], ['docker.top', 4, 6, 4, 5], ['ram.budget', 0, 11, 8, 6], ['chart.load', 0, 17, 8, 6],
    ['events.stream', 0, 23, 8, 5], ['storage.disks', 0, 28, 8, 5], ['cpu.threads', 0, 33, 8, 4], ['chart.net', 0, 37, 8, 4], ['geo.summary', 0, 41, 8, 4],
  ]),
  // Smartphone: simple stack, ordered by urgency (y = position)
  xs: ['kpi.cpu', 'kpi.ram', 'alerts.active', 'kpi.net', 'kpi.workloads', 'kpi.storage', 'ram.budget', 'events.stream', 'chart.load', 'docker.top', 'storage.disks', 'chart.net', 'cpu.threads', 'geo.summary'].map((i, y) => ({ i, x: 0, y, w: 4, h: 1 })),
};

export function defaultProfile(name: string): Profile {
  return { name, layouts: {}, settings: {} };
}

/** Names of the two built-in profiles (stored in English; shown translated, see profileLabel). */
export const DEFAULT_PROFILE_NAME = 'Default';
export const WALL_PROFILE_NAME = 'Wall';
/** Names used by earlier versions for the built-in profiles. */
const LEGACY_NAMES: Record<string, string[]> = { standard: ['Standard'], wall: ['Wand'] };

/** Display name of a profile: the built-in profiles are translated as long as the user has not renamed them. */
export function profileLabel(key: string, name: string): string {
  if (key === 'standard' && (name === DEFAULT_PROFILE_NAME || LEGACY_NAMES.standard.includes(name))) return t(DEFAULT_PROFILE_NAME);
  if (key === 'wall' && (name === WALL_PROFILE_NAME || LEGACY_NAMES.wall.includes(name))) return t(WALL_PROFILE_NAME);
  return name;
}

export function defaultStored(): Stored {
  return { v: 1, active: 'standard', profiles: { standard: defaultProfile(DEFAULT_PROFILE_NAME), wall: defaultProfile(WALL_PROFILE_NAME) } };
}

/** Validate loaded JSON; fall back to the defaults on garbage. */
export function normalizeStored(raw: unknown): Stored {
  const d = defaultStored();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<Stored>;
  if (!r.profiles || typeof r.profiles !== 'object') return d;
  const profiles: Record<string, Profile> = {};
  for (const [k, p] of Object.entries(r.profiles)) {
    if (!p || typeof p !== 'object') continue;
    const layouts: BpLayouts = {};
    for (const bp of BPS) {
      const arr = (p as Profile).layouts?.[bp];
      if (Array.isArray(arr)) layouts[bp] = arr.filter((it) => it && typeof it.i === 'string' && [it.x, it.y, it.w, it.h].every((n) => Number.isFinite(n))).map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));
    }
    profiles[k] = { name: typeof p.name === 'string' ? p.name : k, layouts, settings: p.settings && typeof p.settings === 'object' ? p.settings : {} };
  }
  if (!profiles.standard) profiles.standard = d.profiles.standard;
  if (!profiles.wall) profiles.wall = d.profiles.wall;
  return { v: 1, active: typeof r.active === 'string' && profiles[r.active] ? r.active : 'standard', profiles };
}

export function layoutFor(p: Profile, bp: Bp): Item[] {
  return p.layouts[bp] ?? DEFAULT_LAYOUTS[bp];
}

export const strip = (l: readonly { i: string; x: number; y: number; w: number; h: number }[]): Item[] => l.map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));

export function sameLayout(a: readonly Item[], b: readonly Item[]): boolean {
  if (a.length !== b.length) return false;
  const m = new Map(b.map((it) => [it.i, it]));
  return a.every((it) => {
    const o = m.get(it.i);
    return !!o && o.x === it.x && o.y === it.y && o.w === it.w && o.h === it.h;
  });
}

const collides = (a: Item, b: Item) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** First free position (row by row from the top left). */
export function firstFree(layout: readonly Item[], w: number, h: number, cols: number): { x: number; y: number } {
  const ww = Math.min(w, cols);
  const maxY = layout.reduce((m, it) => Math.max(m, it.y + it.h), 0);
  for (let y = 0; y <= maxY; y++)
    for (let x = 0; x + ww <= cols; x++) {
      const probe = { i: '', x, y, w: ww, h };
      if (!layout.some((it) => collides(probe, it))) return { x, y };
    }
  return { x: 0, y: maxY };
}

/** Reading order of a grid layout (for the stack on a phone). */
export const readingOrder = (l: readonly Item[]) => [...l].sort((a, b) => a.y - b.y || a.x - b.x);

/** Next free instance id of a widget type. */
export function nextInstanceId(type: string, used: Set<string>): string {
  if (!used.has(type)) return type;
  let n = 2;
  while (used.has(`${type}#${n}`)) n++;
  return `${type}#${n}`;
}
