// Availability of a whole dashboard document on this server (spec §3.2 "n unavailable sources", §3.3 template
// availability, §12.2 import warnings). Uses the shared /api/sources list and the widget resolver of §6.5.
import { useMemo } from 'react';
import { getLatest } from '@/lib/live';
import { t } from '@/i18n';
import { useSources, type SourceInfo } from '../data/sources';
import { allWidgets } from '../model/traverse';
import type { DashboardDoc, ItemId } from '../model/types';
import { countsAsUnavailable, resolveAvailability } from '../widgets/availability';
import { getWidgetType } from '../widgets/registry';

export interface DocAvailability {
  /** false while the source list has not answered yet ("checking …") */
  ready: boolean;
  /** widget ids that show the unavailable state */
  unavailable: ReadonlySet<ItemId>;
  /** distinct data sources behind the unavailable widgets */
  sources: number;
  /** translated widget type names of the unavailable widgets (unique, for tooltips) */
  names: string[];
}

const NONE: ReadonlySet<ItemId> = new Set();
export const CHECKING_AVAILABILITY: DocAvailability = { ready: false, unavailable: NONE, sources: 0, names: [] };

/** Pure resolution for one document with a given source list. */
export function docAvailability(doc: DashboardDoc, sources: SourceInfo[] | undefined): DocAvailability {
  if (!sources) return CHECKING_AVAILABILITY;
  const ids = new Set<ItemId>();
  const srcs = new Set<string>();
  const names = new Set<string>();
  for (const w of allWidgets(doc)) {
    const def = getWidgetType(w.type);
    if (!def) continue;
    const variant = w.variant ?? def.variants[0]?.value ?? '';
    const a = resolveAvailability(def, { sources, latest: getLatest, settings: w.settings ?? {}, variant });
    if (!countsAsUnavailable(a)) continue;
    ids.add(w.id);
    srcs.add(def.sources[0] ?? def.type);
    names.add(t(def.name));
  }
  return { ready: true, unavailable: ids.size ? ids : NONE, sources: srcs.size, names: [...names] };
}

/** Availability of several documents keyed by an id (cards, templates); recomputed when the source list changes. */
export function useDocsAvailability(docs: readonly { id: string; doc: DashboardDoc }[]): Record<string, DocAvailability> {
  const { sources } = useSources();
  return useMemo(() => {
    const out: Record<string, DocAvailability> = {};
    for (const d of docs) out[d.id] = docAvailability(d.doc, sources);
    return out;
  }, [docs, sources]);
}
