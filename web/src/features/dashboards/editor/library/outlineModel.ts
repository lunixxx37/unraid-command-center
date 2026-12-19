// Outline model (spec §5.3 "Outline", §13): the dashboard as a tree sections › groups › widgets in reading order
// of the edited device, plus the layout arithmetic of "reorder in the list". Pure functions, unit-tested.

import { compactVertical, resolveCollisions, type Placed } from '../../layout/compact';
import { effectiveLayout, type LayoutLookup } from '../../layout/derive';
import { readingOrder } from '../../model/traverse';
import type { DashboardDoc, Device, DeviceLayout, GroupItem, ItemId, Rect, Section, SectionId, SectionItem, WidgetItem } from '../../model/types';

export type OutlineKind = 'section' | 'widget' | 'group' | 'member';

export interface OutlineNode {
  kind: OutlineKind;
  /** section id or item id (unique across the document) */
  id: string;
  /** aria-level: section 1, section item 2, group member 3 */
  level: 1 | 2 | 3;
  section: Section;
  /** group of a member, else null */
  group: GroupItem | null;
  /** the widget / group (undefined for sections) */
  item?: SectionItem;
  /** hidden on the edited device (own layout entry, its group's entry, or the section's hiddenOn) */
  hidden: boolean;
  /** hidden by its own layout entry / hiddenOn (a member of a hidden group is hidden without being so itself) */
  selfHidden: boolean;
  /** 1-based position among its siblings and the sibling count (aria-posinset / aria-setsize) */
  pos: number;
  size: number;
  children: OutlineNode[];
}

/** The outline tree of a document on a device. Items are listed in reading order (top-to-bottom, left-to-right). */
export function buildOutline(doc: DashboardDoc, device: Device, lookup?: LayoutLookup): OutlineNode[] {
  const layout = effectiveLayout(doc, device, lookup);
  return doc.sections.map((section, si) => {
    const items = readingOrder(section.items, layout);
    const node: OutlineNode = {
      kind: 'section',
      id: section.id,
      level: 1,
      section,
      group: null,
      hidden: !!section.hiddenOn?.includes(device),
      selfHidden: !!section.hiddenOn?.includes(device),
      pos: si + 1,
      size: doc.sections.length,
      children: [],
    };
    node.children = items.map((item, ii) => {
      const child: OutlineNode = {
        kind: item.kind === 'group' ? 'group' : 'widget',
        id: item.id,
        level: 2,
        section,
        group: null,
        item,
        hidden: !!layout[item.id]?.hidden,
        selfHidden: !!layout[item.id]?.hidden,
        pos: ii + 1,
        size: items.length,
        children: [],
      };
      if (item.kind === 'group') {
        const members = readingOrder(item.members, layout);
        child.children = members.map((m, mi) => ({
          kind: 'member' as const,
          id: m.id,
          level: 3 as const,
          section,
          group: item,
          item: m,
          hidden: !!layout[m.id]?.hidden || child.hidden,
          selfHidden: !!layout[m.id]?.hidden,
          pos: mi + 1,
          size: members.length,
          children: [],
        }));
      }
      return child;
    });
    return node;
  });
}

/** Rows in display order; children of collapsed nodes are skipped. */
export function flattenOutline(nodes: readonly OutlineNode[], collapsed: ReadonlySet<string>): OutlineNode[] {
  const out: OutlineNode[] = [];
  const walk = (list: readonly OutlineNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children.length && !collapsed.has(n.id)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** All item nodes (widgets, groups, members) with their parent, for lookups. */
export function indexOutline(nodes: readonly OutlineNode[]): Map<string, { node: OutlineNode; parent: OutlineNode | null }> {
  const map = new Map<string, { node: OutlineNode; parent: OutlineNode | null }>();
  const walk = (list: readonly OutlineNode[], parent: OutlineNode | null) => {
    for (const n of list) {
      map.set(n.id, { node: n, parent });
      walk(n.children, n);
    }
  };
  walk(nodes, null);
  return map;
}

/** Container of an item: the section grid or the group grid, with its column count on the device. */
export interface OutlineContainer {
  section: SectionId;
  group: ItemId | null;
  cols: number;
  /** visible items of the container with their rectangles */
  items: Placed[];
}

export function containerOf(doc: DashboardDoc, device: Device, id: ItemId, lookup?: LayoutLookup): OutlineContainer | null {
  const layout: DeviceLayout = effectiveLayout(doc, device, lookup);
  for (const section of doc.sections) {
    const top = section.items.find((x) => x.id === id);
    if (top) return { section: section.id, group: null, cols: doc.cols[device], items: placed(section.items, layout) };
    for (const it of section.items) {
      if (it.kind !== 'group' || !it.members.some((m) => m.id === id)) continue;
      const g = layout[it.id];
      return { section: section.id, group: it.id, cols: Math.max(1, g?.w ?? 1), items: placed(it.members, layout) };
    }
  }
  return null;
}

function placed(items: readonly (SectionItem | WidgetItem)[], layout: DeviceLayout): Placed[] {
  const out: Placed[] = [];
  for (const it of items) {
    const e = layout[it.id];
    if (e && !e.hidden) out.push({ id: it.id, x: e.x, y: e.y, w: e.w, h: e.h });
  }
  return out;
}

const byReading = (a: Rect, b: Rect) => a.y - b.y || a.x - b.x;

/**
 * "Reorder in the list" as a layout change: the item moves to position `toIndex` of the reading order. The
 * places (anchors) of the items stay where they are and are handed out in the new order; each item keeps its
 * size, overlaps are pushed down and, with auto-arrange, the grid is compacted. Equal-sized neighbours simply
 * swap places. Returns the new rectangles of all items of the container, or null when nothing changes.
 */
export function reorderLayout(items: readonly Placed[], id: string, toIndex: number, cols: number, autoArrange: boolean): Record<string, Rect> | null {
  const order = [...items].sort(byReading);
  const from = order.findIndex((p) => p.id === id);
  if (from < 0) return null;
  const to = Math.max(0, Math.min(order.length - 1, toIndex));
  if (to === from) return null;
  const next = order.slice();
  const [moving] = next.splice(from, 1);
  next.splice(to, 0, moving);
  const anchors = order.map((p) => ({ x: p.x, y: p.y }));
  let out: Placed[] = next.map((p, k) => {
    const w = Math.min(Math.max(1, p.w), cols);
    return { ...p, w, x: Math.max(0, Math.min(anchors[k].x, cols - w)), y: anchors[k].y };
  });
  out = resolveCollisions(out, cols);
  if (autoArrange) out = compactVertical(out, cols);
  const before = new Map(items.map((p) => [p.id, p]));
  let changed = false;
  const res: Record<string, Rect> = {};
  for (const p of out) {
    const b = before.get(p.id);
    if (!b || b.x !== p.x || b.y !== p.y || b.w !== p.w || b.h !== p.h) changed = true;
    res[p.id] = { x: p.x, y: p.y, w: p.w, h: p.h };
  }
  return changed ? res : null;
}

/** Index of an item in the reading order of its container (visible items only), or -1. */
export function readingIndex(items: readonly Placed[], id: string): number {
  return [...items].sort(byReading).findIndex((p) => p.id === id);
}
