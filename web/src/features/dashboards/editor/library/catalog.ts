// Pure helpers of the widget library (spec §5.3): category labels, search matching, the second tile line and
// the library state of a widget type. No React, no store: unit-tested in __tests__/catalog.test.ts.

import { t } from '@/i18n';
import type { Availability, AvailabilityState, WidgetCategory, WidgetType } from '../../widgets/types';

/** English category names (translated where shown). Order = WIDGET_CATEGORIES. */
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

export const categoryLabel = (c: WidgetCategory): string => t(CATEGORY_LABEL[c]);

/** Library state of a type (§5.3 table): the five resolver states collapse to four presentations. */
export type TileState = 'checking' | 'available' | 'limited' | 'unavailable' | 'not-collected' | 'error';

export function tileState(a: Availability | undefined): TileState {
  return (a?.state ?? 'checking') as AvailabilityState;
}

/** "Not available on this server" in the library: hatched and collected at the end of the category. */
export function isUnavailableTile(s: TileState): boolean {
  return s === 'unavailable' || s === 'not-collected';
}

/** Lower-case, accent-free text for matching. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Words a type is found by: name, category, keywords, data source, type id (English and translated). */
export function searchText(def: Pick<WidgetType, 'type' | 'name' | 'category' | 'keywords' | 'sourceLabel'>): string {
  const parts = [def.name, t(def.name), CATEGORY_LABEL[def.category], categoryLabel(def.category), def.sourceLabel, t(def.sourceLabel), def.type, ...(def.keywords ?? [])];
  return fold(parts.filter(Boolean).join(' \u0001 '));
}

/** Every word of the query must occur somewhere in the type's search text. Empty query matches everything. */
export function matchesQuery(haystack: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.every((w) => haystack.includes(w));
}

/**
 * Limitations that are not expressed as an availability pill (spec §5.3 "Library tile notes").
 * 'always' notes describe what the widget can show on any server; they replace the size line.
 */
const ALWAYS_NOTES: Record<string, string> = {
  'net.errors': 'counters only',
};

export interface TileNote {
  text: string;
  /** size line (mono) or a limitation sentence */
  kind: 'size' | 'note' | 'na';
}

/**
 * Second line of a tile: the default size, or the limitation / unavailability note.
 * `igpuOnly`: the host reports only an integrated GPU (GPU widgets read "integrated GPU only").
 */
export function tileNote(def: Pick<WidgetType, 'type' | 'category'>, a: Availability | undefined, size: { w: number; h: number }, igpuOnly = false): TileNote {
  const s = tileState(a);
  if (s === 'unavailable') return { text: t('No data source'), kind: 'na' };
  if (s === 'not-collected') return { text: t('Not collected yet'), kind: 'na' };
  if (s === 'error') return { text: t('Source not responding'), kind: 'note' };
  if (s === 'limited') {
    if (a?.pill) return { text: t(a.pill), kind: 'note' };
    return { text: t(ALWAYS_NOTES[def.type] ?? (def.category === 'gpu' && igpuOnly ? 'integrated GPU only' : 'Limited source')), kind: 'note' };
  }
  if (ALWAYS_NOTES[def.type]) return { text: t(ALWAYS_NOTES[def.type]), kind: 'note' };
  if (def.category === 'gpu' && igpuOnly && s === 'available') return { text: t('integrated GPU only'), kind: 'note' };
  return { text: `${size.w} × ${size.h}`, kind: 'size' };
}

/** "2 of 5" / "… of 5" (available of total; '…' while the source list is loading). */
export function categoryCount(states: readonly TileState[]): string {
  const total = states.length;
  if (states.some((s) => s === 'checking')) return t('… of {total}', { total });
  const avail = states.filter((s) => !isUnavailableTile(s)).length;
  return avail === total ? String(total) : t('{n} of {total}', { n: avail, total });
}

/** Translated reason sentence of an availability (English source with {placeholders}). */
export function reasonText(a: Availability | undefined): string | null {
  if (!a?.reason) return null;
  const args: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(a.reasonArgs ?? {})) args[k] = v;
  return t(a.reason, args);
}

/** State word of the data source line (§15 "Source footer"). */
export function sourceStateText(state: string | undefined): string {
  switch (state) {
    case 'ok':
    case 'degraded':
    case 'stale':
      return t('active');
    case 'unavailable':
      return t('not provided');
    case 'error':
      return t('not responding');
    case 'pending':
    case undefined:
      return t('checking …');
    default:
      return state;
  }
}

/** "2 s", "1 min" for a source interval. */
export function intervalText(ms: number | undefined): string | null {
  if (!ms || ms <= 0) return null;
  if (ms < 60_000) return `${Math.round(ms / 100) / 10} s`;
  return `${Math.round(ms / 6000) / 10} min`;
}
