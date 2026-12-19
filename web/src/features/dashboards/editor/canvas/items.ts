// Read-only document helpers of the canvas: an index of every item (section, group), per-device visibility,
// grouping rules and accessible names (spec §5.4, §5.5, §13). Pure; unit-tested.

import { t, tn } from '@/i18n';
import { effectiveLayout, type LayoutLookup } from '../../layout/derive';
import { walkItems } from '../../model/traverse';
import { DEVICES, type DashboardDoc, type Device, type DeviceLayout, type GroupItem, type ItemId, type Section, type SectionItem } from '../../model/types';
import { getWidgetType } from '../../widgets/registry';

export interface IndexEntry {
  item: SectionItem;
  section: Section;
  /** group of a member, else null */
  group: GroupItem | null;
}

/** Every item of the document by id. */
export function buildIndex(doc: Pick<DashboardDoc, 'sections'>): Map<ItemId, IndexEntry> {
  const out = new Map<ItemId, IndexEntry>();
  walkItems(doc, (item, ctx) => out.set(item.id, { item, section: ctx.section, group: ctx.group }));
  return out;
}

/** Visible-on flags of an item per device. */
export function visibleOn(doc: DashboardDoc, id: ItemId, lookup?: LayoutLookup): Record<Device, boolean> {
  const out = {} as Record<Device, boolean>;
  for (const d of DEVICES) {
    const e = effectiveLayout(doc, d, lookup)[id];
    out[d] = !!e && !e.hidden;
  }
  return out;
}

/** The selection can be grouped (Ctrl+G): ≥ 2 top-level widgets of one section; groups do not nest. */
export function canGroup(index: ReadonlyMap<ItemId, IndexEntry>, ids: readonly ItemId[]): boolean {
  if (ids.length < 2) return false;
  let section: string | null = null;
  for (const id of ids) {
    const e = index.get(id);
    if (!e || e.group || e.item.kind !== 'widget') return false;
    if (section !== null && e.section.id !== section) return false;
    section = e.section.id;
  }
  return true;
}

/** The selection lies in one grid (one section's top level or one group's members). */
export function sameGrid(index: ReadonlyMap<ItemId, IndexEntry>, ids: readonly ItemId[]): boolean {
  let key: string | null = null;
  for (const id of ids) {
    const e = index.get(id);
    if (!e) return false;
    const k = e.group ? `g:${e.group.id}` : `s:${e.section.id}`;
    if (key !== null && key !== k) return false;
    key = k;
  }
  return key !== null;
}

/** Translated type name of an item ("Network Throughput"; groups: "Group · 4 widgets"). */
export function typeLabel(item: SectionItem): string {
  if (item.kind === 'group') return tn(item.members.length, 'Group · {n} widget', 'Group · {n} widgets');
  const def = getWidgetType(item.type);
  return def ? t(def.name) : t('Unknown widget ‘{type}’', { type: item.type });
}

/** Absolute column span of an item in its section grid (members: offset by their group). */
export function sectionColumns(layout: DeviceLayout, e: IndexEntry): { from: number; to: number } | null {
  const r = layout[e.item.id];
  if (!r) return null;
  const off = e.group ? (layout[e.group.id]?.x ?? 0) : 0;
  return { from: off + r.x, to: off + r.x + r.w };
}

/**
 * Accessible name of an item on the canvas (§13): "<title>, <type>, column 1 to 7, row 1 to 5, section Network".
 */
export function itemAccessibleName(name: string, e: IndexEntry, layout: DeviceLayout): string {
  const r = layout[e.item.id];
  const section = e.section.title?.trim() || t('Untitled section');
  const type = typeLabel(e.item);
  if (!r) return t('{title}, {type}, section {section}', { title: name, type, section });
  return t('{title}, {type}, column {x1} to {x2}, row {y1} to {y2}, section {section}', {
    title: name,
    type,
    x1: r.x + 1,
    x2: r.x + r.w,
    y1: r.y + 1,
    y2: r.y + r.h,
    section,
  });
}

/** Widgets hidden on a device (top-level items and members of visible groups count individually). */
export function hiddenCount(doc: DashboardDoc, layout: DeviceLayout, device: Device): number {
  let n = 0;
  for (const s of doc.sections) {
    const secHidden = !!s.hiddenOn?.includes(device);
    for (const it of s.items) {
      const e = layout[it.id];
      const hidden = secHidden || !e || !!e.hidden;
      if (it.kind === 'group') {
        if (hidden) n += it.members.length;
        else for (const m of it.members) if (layout[m.id]?.hidden) n++;
      } else if (hidden) n++;
    }
  }
  return n;
}

/** Top-level items that are hidden on the device (for "Show all on <device>"). */
export function hiddenTopLevel(doc: DashboardDoc, layout: DeviceLayout): ItemId[] {
  const out: ItemId[] = [];
  for (const s of doc.sections) for (const it of s.items) if (layout[it.id]?.hidden) out.push(it.id);
  return out;
}

/** True when nothing of the document is visible on the device although it has widgets. */
export function nothingVisible(doc: DashboardDoc, layout: DeviceLayout, device: Device): boolean {
  let any = false;
  for (const s of doc.sections) {
    for (const it of s.items) {
      any = true;
      if (!s.hiddenOn?.includes(device) && layout[it.id] && !layout[it.id].hidden) return false;
    }
  }
  return any;
}
