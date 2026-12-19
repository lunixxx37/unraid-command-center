// Device layouts (spec §9.2, §9.3). Desktop is the source; Tablet and Mobile are Auto (null in the document)
// and derived on demand, or Custom (stored). Missing entries are completed here so the renderer always gets a
// complete layout for every item:
// - Tablet Auto: widths and minimums scaled with the width scaling rule, re-flowed in reading order, heights kept.
// - Mobile Auto: single-column stack in reading order, full width, heights from the type's mobile default;
//   Spacer and vertical Divider are hidden.
// - Custom Tablet / Mobile: items missing in the stored layout (added on Desktop later) are appended at the end
//   of their section at the device's default size and marked isNew ("New on Mobile").

import { UNKNOWN_TYPE_SIZE } from '../model/defaults';
import { readingOrder } from '../model/traverse';
import type { DashboardDoc, Device, DeviceLayout, GroupItem, LayoutEntry, Rect, Section, SectionItem, WidgetItem } from '../model/types';
import { bottom, reflow, resolveCollisions, type Placed } from './compact';
import { scaleGroupMembers, scaleRectTo, scaledMin } from './scale';

/** Sizes of a widget type from the registry (12-column units, rows). */
export interface TypeSize { w: number; h: number; minW: number; minH: number; mobileH: number }
/** Injected registry lookup; undefined for unknown types (placeholder sizes are used). */
export type LayoutLookup = (type: string) => TypeSize | undefined;

/** Types dropped from Mobile Auto (§9.2). The Divider only in its vertical variant. */
export function isMobileDropped(w: WidgetItem): boolean {
  return w.type === 'gen.spacer' || (w.type === 'gen.divider' && w.variant === 'vertical');
}

export function colsFor(doc: Pick<DashboardDoc, 'cols'>, device: Device): number {
  return doc.cols[device];
}

/** True when the device layout is derived from Desktop (stored as null). */
export function isAutoLayout(doc: Pick<DashboardDoc, 'layouts'>, device: Device): boolean {
  return device !== 'desktop' && doc.layouts[device] === null;
}

function sizeOf(lookup: LayoutLookup | undefined, type: string): TypeSize {
  const s = lookup?.(type);
  return s ? s : { ...UNKNOWN_TYPE_SIZE };
}

/** Minimum width of an item in a grid of `cols` columns; a group's minimum is its widest member minimum. */
export function itemMinW(item: SectionItem, cols: number, lookup?: LayoutLookup): number {
  if (item.kind === 'widget') return scaledMin(sizeOf(lookup, item.type).minW, cols);
  return Math.min(cols, Math.max(1, ...item.members.map((m) => scaledMin(sizeOf(lookup, m.type).minW, cols))));
}

/** Minimum height in rows (a group: the tallest member minimum). */
export function itemMinH(item: SectionItem, lookup?: LayoutLookup): number {
  if (item.kind === 'widget') return Math.max(1, sizeOf(lookup, item.type).minH);
  return Math.max(1, ...item.members.map((m) => sizeOf(lookup, m.type).minH));
}

/** Default rectangle size of a widget on a device grid (§9.3 "default size for that device"). */
export function defaultSize(item: WidgetItem, device: Device, cols: number, lookup?: LayoutLookup): { w: number; h: number } {
  const s = sizeOf(lookup, item.type);
  if (device === 'mobile') return { w: cols, h: Math.max(s.minH, s.mobileH) };
  const min = scaledMin(s.minW, cols);
  return { w: Math.min(cols, Math.max(min, Math.round((s.w * cols) / 12))), h: Math.max(s.minH, s.h) };
}

const toEntry = (r: Rect, extra?: Partial<LayoutEntry>): LayoutEntry => ({ x: r.x, y: r.y, w: r.w, h: r.h, ...extra });
const copyEntry = (e: LayoutEntry): LayoutEntry => ({ ...e });

// ---------------------------------------------------------------------------------------------------------------
// Completing a stored layout

/** Append missing members of a group inside the group grid (width = group width). Mutates `out`. */
function completeGroup(group: GroupItem, groupW: number, device: Device, source: DeviceLayout, out: DeviceLayout, lookup: LayoutLookup | undefined, markNew: boolean): void {
  const present: Placed[] = [];
  for (const m of group.members) {
    const e = source[m.id];
    if (e) {
      out[m.id] = copyEntry(e);
      // hidden entries do not take space: new items are appended after the visible content
      if (!e.hidden) present.push({ id: m.id, ...e });
    }
  }
  for (const m of group.members) {
    if (out[m.id]) continue;
    const sz = defaultSize(m, device, groupW, lookup);
    const w = device === 'mobile' ? groupW : Math.min(groupW, sz.w);
    const r = { x: 0, y: bottom(present), w, h: sz.h };
    out[m.id] = toEntry(r, markNew ? { isNew: true } : undefined);
    present.push({ id: m.id, ...r });
  }
}

function groupContentSize(group: GroupItem, layout: DeviceLayout): { w: number; h: number } {
  let w = 0;
  let h = 0;
  for (const m of group.members) {
    const e = layout[m.id];
    if (e) {
      w = Math.max(w, e.x + e.w);
      h = Math.max(h, e.y + e.h);
    }
  }
  return { w, h };
}

function completeSection(section: Section, device: Device, cols: number, source: DeviceLayout, out: DeviceLayout, lookup: LayoutLookup | undefined, markNew: boolean): void {
  const present: Placed[] = [];
  for (const it of section.items) {
    const e = source[it.id];
    if (e) {
      out[it.id] = copyEntry(e);
      if (!e.hidden) present.push({ id: it.id, ...e });
    }
  }
  for (const it of section.items) {
    if (!out[it.id]) {
      let w: number;
      let h: number;
      if (it.kind === 'widget') ({ w, h } = defaultSize(it, device, cols, lookup));
      else {
        const content = groupContentSize(it, source);
        w = device === 'mobile' ? cols : Math.min(cols, Math.max(itemMinW(it, cols, lookup), content.w || cols));
        h = Math.max(itemMinH(it, lookup), content.h || it.members.reduce((s, m) => s + defaultSize(m, device, w, lookup).h, 0));
      }
      const r = { x: 0, y: bottom(present), w, h };
      out[it.id] = toEntry(r, markNew ? { isNew: true } : undefined);
      present.push({ id: it.id, ...r });
    }
    if (it.kind === 'group') {
      const g = out[it.id];
      completeGroup(it, g.w, device, source, out, lookup, markNew);
      // the group cannot be lower than its content (§5.5)
      const content = groupContentSize(it, out);
      if (content.h > g.h) out[it.id] = { ...g, h: content.h };
    }
  }
}

/** Copy of `layout` restricted to existing items, with missing items appended (see file comment). */
export function completeLayout(doc: Pick<DashboardDoc, 'sections' | 'cols'>, device: Device, layout: DeviceLayout, lookup?: LayoutLookup, markNew = false): DeviceLayout {
  const out: DeviceLayout = {};
  const cols = doc.cols[device];
  for (const s of doc.sections) completeSection(s, device, cols, layout, out, lookup, markNew);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Auto derivation

/** Tablet Auto (§9.2): scaled from the Desktop column count to the Tablet column count and re-flowed. */
export function deriveTablet(doc: Pick<DashboardDoc, 'sections' | 'cols' | 'layouts'>, lookup?: LayoutLookup): DeviceLayout {
  const desktop = completeLayout(doc, 'desktop', doc.layouts.desktop, lookup);
  const from = doc.cols.desktop;
  const to = doc.cols.tablet;
  const out: DeviceLayout = {};
  for (const s of doc.sections) {
    const scaled = s.items.map((it) => {
      const d = desktop[it.id];
      const r = scaleRectTo(d, from, to, itemMinW(it, to, lookup), itemMinH(it, lookup));
      return { id: it.id, ...r, y: d.y, x: d.x, prefX: r.x };
    });
    const flowed = reflow(scaled, to);
    for (const p of flowed) out[p.id] = { x: p.x, y: p.y, w: p.w, h: p.h };
    for (const it of s.items) {
      if (it.kind !== 'group') continue;
      const dg = desktop[it.id];
      const tg = out[it.id];
      const members: Record<string, Rect> = {};
      for (const m of it.members) members[m.id] = desktop[m.id];
      const scaledMembers = scaleGroupMembers(members, dg.w, tg.w, (id) => {
        const m = it.members.find((x) => x.id === id);
        return m ? scaledMin(sizeOf(lookup, m.type).minW, to) : 1;
      });
      const resolved = resolveCollisions(Object.entries(scaledMembers).map(([id, r]) => ({ id, ...r })), tg.w);
      for (const p of resolved) out[p.id] = { x: p.x, y: p.y, w: p.w, h: p.h };
      const h = bottom(resolved);
      if (h > tg.h) out[it.id] = { ...tg, h };
    }
  }
  return out;
}

/** Mobile Auto (§9.2): a single-column stack in reading order; groups full width with stacked members. */
export function deriveMobile(doc: Pick<DashboardDoc, 'sections' | 'cols' | 'layouts'>, lookup?: LayoutLookup): DeviceLayout {
  const desktop = completeLayout(doc, 'desktop', doc.layouts.desktop, lookup);
  const cols = doc.cols.mobile;
  const out: DeviceLayout = {};
  for (const s of doc.sections) {
    let y = 0;
    const dropped: string[] = [];
    for (const it of readingOrder(s.items, desktop)) {
      if (it.kind === 'widget') {
        if (isMobileDropped(it)) {
          dropped.push(it.id);
          continue;
        }
        const h = defaultSize(it, 'mobile', cols, lookup).h;
        out[it.id] = { x: 0, y, w: cols, h };
        y += h;
        continue;
      }
      let my = 0;
      const hiddenMembers: string[] = [];
      for (const m of readingOrder(it.members, desktop)) {
        if (isMobileDropped(m)) {
          hiddenMembers.push(m.id);
          continue;
        }
        const h = defaultSize(m, 'mobile', cols, lookup).h;
        out[m.id] = { x: 0, y: my, w: cols, h };
        my += h;
      }
      for (const id of hiddenMembers) out[id] = { x: 0, y: my, w: cols, h: 1, hidden: true };
      const h = Math.max(1, my);
      out[it.id] = { x: 0, y, w: cols, h };
      y += h;
    }
    // dropped items stay in the layout as hidden entries below the stack
    for (const id of dropped) out[id] = { x: 0, y: y++, w: cols, h: 1, hidden: true };
  }
  return out;
}

/**
 * The layout a device actually renders: Desktop as stored (completed), Tablet / Mobile derived when Auto,
 * otherwise the custom layout completed with isNew entries for items added on Desktop later.
 */
export function effectiveLayout(doc: Pick<DashboardDoc, 'sections' | 'cols' | 'layouts'>, device: Device, lookup?: LayoutLookup): DeviceLayout {
  if (device === 'desktop') return completeLayout(doc, 'desktop', doc.layouts.desktop, lookup);
  const stored = doc.layouts[device];
  if (stored === null || stored === undefined) return device === 'tablet' ? deriveTablet(doc, lookup) : deriveMobile(doc, lookup);
  return completeLayout(doc, device, stored, lookup, true);
}

/**
 * Persist the guardrail of §9.3: return a document whose custom Tablet / Mobile layouts contain an entry for
 * every item (missing ones appended and marked isNew). Auto layouts stay null. Returns the same object when
 * nothing was missing.
 */
export function withCompleteCustomLayouts(doc: DashboardDoc, lookup?: LayoutLookup): DashboardDoc {
  let changed = false;
  const layouts = { ...doc.layouts };
  for (const device of ['tablet', 'mobile'] as const) {
    const stored = doc.layouts[device];
    if (!stored) continue;
    const full = completeLayout(doc, device, stored, lookup, true);
    if (Object.keys(full).some((id) => !stored[id]) || Object.keys(stored).some((id) => !full[id])) {
      layouts[device] = full;
      changed = true;
    }
  }
  return changed ? { ...doc, layouts } : doc;
}

/** Detach a device from Auto: store its current derived layout as custom (first manual change, §9.2). */
export function detachLayout(doc: DashboardDoc, device: 'tablet' | 'mobile', lookup?: LayoutLookup): DashboardDoc {
  if (doc.layouts[device]) return doc;
  return { ...doc, layouts: { ...doc.layouts, [device]: effectiveLayout(doc, device, lookup) } };
}
