// Copying with new ids (spec §2.3). Every operation that copies content creates new ids and remaps every
// reference: the keys of all three device layouts, a member's group (members live inside their group), a
// widget's link-target dashboard, and the rotation list. Used by import, Duplicate dashboard / section,
// duplicate and paste of widgets and groups, and "Save mine as a copy".

import { newId } from './ids';
import type { DashboardDoc, DashboardId, Device, DeviceLayout, ItemId, LayoutEntry, LinkTarget, Section, SectionItem, WidgetItem } from './types';

/** old id → new id */
export type IdMap = Map<string, string>;

export interface RemapOptions {
  /** id of the dashboard being copied; a link target pointing to it is remapped to `newSelfId` */
  selfId?: DashboardId;
  newSelfId?: DashboardId;
  /** returns false for dashboards that do not exist; such link targets fall back to 'default' */
  dashboardExists?: (id: DashboardId) => boolean;
}

function remapLink(link: LinkTarget | undefined, opts: RemapOptions): LinkTarget | undefined {
  if (!link || typeof link === 'string') return link;
  if (opts.selfId && opts.newSelfId && link.dashboard === opts.selfId) return { dashboard: opts.newSelfId };
  if (opts.dashboardExists && !opts.dashboardExists(link.dashboard)) return 'default';
  return { dashboard: link.dashboard };
}

function cloneWidget(w: WidgetItem, ids: IdMap, opts: RemapOptions): WidgetItem {
  const id = newId('w');
  ids.set(w.id, id);
  const out: WidgetItem = structuredClone(w);
  out.id = id;
  const link = remapLink(w.link, opts);
  if (link === undefined) delete out.link;
  else out.link = link;
  return out;
}

/** Deep copy of items with new ids (members included). `ids` receives old → new. */
export function cloneItems(items: readonly SectionItem[], ids: IdMap = new Map(), opts: RemapOptions = {}): SectionItem[] {
  return items.map((it) => {
    if (it.kind === 'widget') return cloneWidget(it, ids, opts);
    const id = newId('g');
    ids.set(it.id, id);
    const { members, ...rest } = it;
    return { ...structuredClone(rest), id, members: members.map((m) => cloneWidget(m, ids, opts)) };
  });
}

/** Layout entries re-keyed through `ids`; entries of unknown ids are dropped. */
export function remapLayout(layout: Readonly<Record<string, LayoutEntry>>, ids: IdMap): DeviceLayout {
  const out: DeviceLayout = {};
  for (const [old, e] of Object.entries(layout)) {
    const id = ids.get(old);
    if (id) out[id] = { ...e };
  }
  return out;
}

/** Copy of items together with their layouts on every device (duplicate, paste). */
export function cloneItemsWithLayouts(
  items: readonly SectionItem[],
  layouts: Partial<Record<Device, Readonly<Record<ItemId, LayoutEntry>> | null>>,
  opts: RemapOptions = {},
): { items: SectionItem[]; layouts: Partial<Record<Device, DeviceLayout>>; ids: IdMap } {
  const ids: IdMap = new Map();
  const copy = cloneItems(items, ids, opts);
  const out: Partial<Record<Device, DeviceLayout>> = {};
  for (const d of ['desktop', 'tablet', 'mobile'] as const) {
    const l = layouts[d];
    if (l) out[d] = remapLayout(l, ids);
  }
  return { items: copy, layouts: out, ids };
}

/** Copy of a section with a new id, new item ids and the matching layout entries (Duplicate section). */
export function cloneSection(section: Section, layouts: DashboardDoc['layouts'], opts: RemapOptions = {}): { section: Section; layouts: Partial<Record<Device, DeviceLayout>>; ids: IdMap } {
  const ids: IdMap = new Map();
  const sid = newId('s');
  ids.set(section.id, sid);
  const { items, ...rest } = section;
  const copy: Section = { ...structuredClone(rest), id: sid, items: cloneItems(items, ids, opts) };
  const out: Partial<Record<Device, DeviceLayout>> = {};
  for (const d of ['desktop', 'tablet', 'mobile'] as const) {
    const l = layouts[d];
    if (l) out[d] = remapLayout(l, ids);
  }
  return { section: copy, layouts: out, ids };
}

/**
 * Whole document with new ids for every section, widget and group; layouts re-keyed (Auto layouts stay null).
 * The input is not modified.
 */
export function remapIds(doc: DashboardDoc, opts: RemapOptions = {}): { doc: DashboardDoc; ids: IdMap } {
  const ids: IdMap = new Map();
  const sections = doc.sections.map((s) => {
    const sid = newId('s');
    ids.set(s.id, sid);
    const { items, ...rest } = s;
    return { ...structuredClone(rest), id: sid, items: cloneItems(items, ids, opts) };
  });
  const layouts: DashboardDoc['layouts'] = {
    desktop: remapLayout(doc.layouts.desktop, ids),
    tablet: doc.layouts.tablet ? remapLayout(doc.layouts.tablet, ids) : null,
    mobile: doc.layouts.mobile ? remapLayout(doc.layouts.mobile, ids) : null,
  };
  return { doc: { ...structuredClone({ ...doc, sections: [], layouts: { desktop: {}, tablet: null, mobile: null } }), sections, layouts }, ids };
}

/** Rotation list after copying dashboards: ids in `map` are replaced, others kept. */
export function remapRotation(rotation: readonly DashboardId[], map: ReadonlyMap<DashboardId, DashboardId>): DashboardId[] {
  return rotation.map((id) => map.get(id) ?? id);
}
