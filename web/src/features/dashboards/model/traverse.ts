// Read-only traversal helpers over a DashboardDoc (sections › items › group members).

import type { DashboardDoc, DeviceLayout, GroupItem, ItemId, Rect, Section, SectionItem, WidgetItem } from './types';

export interface ItemContext {
  section: Section;
  sectionIndex: number;
  /** group the item belongs to (members only), else null */
  group: GroupItem | null;
  /** index inside `section.items` or inside `group.members` */
  index: number;
}

/** Visit every item: section items first, then (for a group) its members. */
export function walkItems(doc: Pick<DashboardDoc, 'sections'>, fn: (item: SectionItem, ctx: ItemContext) => void): void {
  doc.sections.forEach((section, sectionIndex) => {
    section.items.forEach((item, index) => {
      fn(item, { section, sectionIndex, group: null, index });
      if (item.kind === 'group') item.members.forEach((m, mi) => fn(m, { section, sectionIndex, group: item, index: mi }));
    });
  });
}

/** All widgets including group members, in document order. */
export function allWidgets(doc: Pick<DashboardDoc, 'sections'>): WidgetItem[] {
  const out: WidgetItem[] = [];
  walkItems(doc, (item) => {
    if (item.kind === 'widget') out.push(item);
  });
  return out;
}

/** Number of widgets; group members count, groups themselves do not (§2.3 limits). */
export function countWidgets(doc: Pick<DashboardDoc, 'sections'>): number {
  let n = 0;
  for (const s of doc.sections) for (const it of s.items) n += it.kind === 'group' ? it.members.length : 1;
  return n;
}

/** Ids of all items (widgets, groups, members). */
export function itemIds(doc: Pick<DashboardDoc, 'sections'>): Set<ItemId> {
  const ids = new Set<ItemId>();
  walkItems(doc, (item) => ids.add(item.id));
  return ids;
}

export interface FoundItem extends ItemContext {
  item: SectionItem;
}

/** Locate an item (widget, group or member) by id. */
export function findItem(doc: Pick<DashboardDoc, 'sections'>, id: ItemId): FoundItem | null {
  const st: { found: FoundItem | null } = { found: null };
  walkItems(doc, (item, ctx) => {
    if (!st.found && item.id === id) st.found = { item, ...ctx };
  });
  return st.found;
}

/** Section that contains the item (directly or as a group member). */
export function sectionOf(doc: Pick<DashboardDoc, 'sections'>, id: ItemId): Section | null {
  return findItem(doc, id)?.section ?? null;
}

/** Items sorted in reading order (top to bottom, left to right) by a layout; items without an entry go last. */
export function readingOrder<T extends { id: ItemId }>(items: readonly T[], layout: DeviceLayout | Record<string, Rect>): T[] {
  return items
    .map((item, i) => ({ item, i, r: layout[item.id] as Rect | undefined }))
    .sort((a, b) => {
      if (!a.r || !b.r) return (a.r ? 0 : 1) - (b.r ? 0 : 1) || a.i - b.i;
      return a.r.y - b.r.y || a.r.x - b.r.x || a.i - b.i;
    })
    .map((x) => x.item);
}
