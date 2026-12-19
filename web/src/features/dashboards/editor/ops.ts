// High-level editor operations as pure document transforms (spec §5.4.4, §5.5, §8.1, §8.6, §9.2, §9.3).
//
// Rules shared by every operation:
// - Immutable updates with structural sharing: only the changed branches are new objects; an operation that
//   changes nothing returns the input document itself (so the store records no undo step).
// - Layout edits apply to the device being edited (ctx.device) only. Desktop edits never change custom Tablet /
//   Mobile layouts, except adding (appended at the end of the section, marked isNew) and removing (§9.3).
// - The first manual change on Tablet / Mobile (move, resize, reorder, hide) copies the derived Auto layout into
//   a custom layout first (§9.2); that copy is part of the same undo step.
// - Sizes never go below the scaled minimum of the device's column count (§5.4.1, §9.3).
// - Auto-arrange on: colliding items are pushed down and the container is compacted vertically.
//   Off (free placement): an operation that would overlap another item is refused (no change), except where the
//   spec asks to push items away (group creation, duplicate below, align).
// - Group members are positioned relative to their group; a group cannot become lower than its content.

import { DEVICES, LIMITS, type DashboardDoc, type Design, type Device, type DeviceLayout, type GroupItem, type ItemId, type LayoutEntry, type PresetId, type Rect, type Section, type SectionId, type SectionItem, type WidgetItem } from '../model/types';
import { findItem, countWidgets, walkItems } from '../model/traverse';
import { newId } from '../model/ids';
import { newSection, newWidget } from '../model/defaults';
import { applyPreset } from '../model/presets';
import { cloneItemsWithLayouts, type IdMap } from '../model/remap';
import { completeLayout, defaultSize, detachLayout, effectiveLayout, itemMinH, itemMinW, type LayoutLookup } from '../layout/derive';
import { bottom, canPlace, collides, compactVertical, firstFreeSpot, resolveCollisions, type Placed } from '../layout/compact';
import { scaleGroupMembers, scaleRectTo, scaledMin } from '../layout/scale';
import type { DashboardPrefs } from '../model/types';
import type { EditorState } from './store-types';

export interface OpsCtx {
  /** registry sizes; undefined = placeholder sizes for every type */
  lookup?: LayoutLookup;
  /** device whose layout is being edited */
  device: Device;
}

export type Clipboard = NonNullable<EditorState['clipboard']>;

export interface StyleClip {
  appearance?: WidgetItem['appearance'];
  /** Visualization settings (applied to widgets of the same type only) */
  viz?: Record<string, unknown>;
  /** source widget type and variant */
  type?: string;
  variant?: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Small helpers

const byReading = (a: Rect, b: Rect) => a.y - b.y || a.x - b.x;

function bbox(rs: readonly Rect[]): Rect {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  const r = Math.max(...rs.map((r) => r.x + r.w));
  const b = Math.max(...rs.map((r) => r.y + r.h));
  return { x, y, w: r - x, h: b - y };
}

function sameEntry(a: LayoutEntry, b: LayoutEntry): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && !!a.hidden === !!b.hidden && !!a.isNew === !!b.isNew;
}

/** Layout entry with a new rectangle; flags (hidden, isNew) of `base` are kept. */
function withRect(base: LayoutEntry | undefined, r: Rect): LayoutEntry {
  const e: LayoutEntry = { ...(base ?? {}), x: r.x, y: r.y, w: r.w, h: r.h };
  if (!e.hidden) delete e.hidden;
  if (!e.isNew) delete e.isNew;
  return e;
}

/** The stored layout of a device (null = Auto). */
export function storedLayout(doc: DashboardDoc, device: Device): DeviceLayout | null {
  return device === 'desktop' ? doc.layouts.desktop : doc.layouts[device];
}

/** Devices whose layout is stored (Desktop always; Tablet / Mobile when custom). */
function storedDevices(doc: DashboardDoc): Device[] {
  return DEVICES.filter((d) => storedLayout(doc, d) !== null);
}

/** Turn an Auto Tablet / Mobile layout into a custom one (first manual change, §9.2). Desktop: unchanged. */
export function ensureCustom(doc: DashboardDoc, device: Device, lookup?: LayoutLookup): DashboardDoc {
  if (device === 'desktop' || doc.layouts[device]) return doc;
  return detachLayout(doc, device, lookup);
}

/**
 * Write entries into the stored layout of `device` (which must be stored). Entries equal to the stored ones are
 * skipped; returns the same document when nothing changed.
 */
export function writeEntries(doc: DashboardDoc, device: Device, entries: Readonly<Record<ItemId, LayoutEntry>>): DashboardDoc {
  const stored = storedLayout(doc, device);
  if (!stored) return doc;
  let out: DeviceLayout | null = null;
  for (const [id, e] of Object.entries(entries)) {
    const cur = stored[id];
    if (cur && sameEntry(cur, e)) continue;
    out ??= { ...stored };
    out[id] = e;
  }
  if (!out) return doc;
  return { ...doc, layouts: { ...doc.layouts, [device]: out } };
}

/** Remove entries from every stored layout. */
function removeEntries(doc: DashboardDoc, ids: ReadonlySet<ItemId>): DashboardDoc {
  let layouts: DashboardDoc['layouts'] | null = null;
  for (const d of DEVICES) {
    const l = storedLayout(doc, d);
    if (!l || !Object.keys(l).some((k) => ids.has(k))) continue;
    const next: DeviceLayout = {};
    for (const [k, e] of Object.entries(l)) if (!ids.has(k)) next[k] = e;
    layouts ??= { ...doc.layouts };
    (layouts as Record<Device, DeviceLayout | null>)[d] = next;
  }
  return layouts ? { ...doc, layouts } : doc;
}

/** Replace one section (by index) keeping every other section object. */
function withSection(doc: DashboardDoc, index: number, section: Section): DashboardDoc {
  if (doc.sections[index] === section) return doc;
  const sections = doc.sections.slice();
  sections[index] = section;
  return { ...doc, sections };
}

/** Map one item (widget, group or member) by id; unchanged branches are kept. */
export function mapItem(doc: DashboardDoc, id: ItemId, fn: (item: SectionItem) => SectionItem): DashboardDoc {
  const f = findItem(doc, id);
  if (!f) return doc;
  const section = f.section;
  if (f.group) {
    const g = f.group;
    const m = fn(g.members[f.index]);
    if (m === g.members[f.index] || m.kind !== 'widget') return doc;
    const members = g.members.slice();
    members[f.index] = m;
    const items = section.items.slice();
    items[items.indexOf(g)] = { ...g, members };
    return withSection(doc, f.sectionIndex, { ...section, items });
  }
  const next = fn(section.items[f.index]);
  if (next === section.items[f.index]) return doc;
  const items = section.items.slice();
  items[f.index] = next;
  return withSection(doc, f.sectionIndex, { ...section, items });
}

// ---------------------------------------------------------------------------------------------------------------
// Containers: a section grid or a group's nested grid

interface Container {
  sectionIndex: number;
  section: Section;
  group: GroupItem | null;
  items: readonly SectionItem[];
  cols: number;
}

function containerOf(doc: DashboardDoc, id: ItemId, layout: DeviceLayout, device: Device): Container | null {
  const f = findItem(doc, id);
  if (!f) return null;
  if (f.group) return { sectionIndex: f.sectionIndex, section: f.section, group: f.group, items: f.group.members, cols: Math.max(1, layout[f.group.id]?.w ?? doc.cols[device]) };
  return { sectionIndex: f.sectionIndex, section: f.section, group: null, items: f.section.items, cols: doc.cols[device] };
}

/** Selected ids grouped by their container (in document order). */
function byContainer(doc: DashboardDoc, ids: readonly ItemId[], layout: DeviceLayout, device: Device): { c: Container; ids: Set<ItemId> }[] {
  const map = new Map<string, { c: Container; ids: Set<ItemId> }>();
  for (const id of ids) {
    const c = containerOf(doc, id, layout, device);
    if (!c) continue;
    const key = c.group ? c.group.id : c.section.id;
    let e = map.get(key);
    if (!e) map.set(key, (e = { c, ids: new Set() }));
    e.ids.add(id);
  }
  return [...map.values()];
}

/** Visible items of a container as rectangles. */
function placedOf(items: readonly SectionItem[], layout: DeviceLayout): Placed[] {
  const out: Placed[] = [];
  for (const it of items) {
    const e = layout[it.id];
    if (e && !e.hidden) out.push({ id: it.id, x: e.x, y: e.y, w: e.w, h: e.h });
  }
  return out;
}

/**
 * Place `fixed` items where they are (overlaps among them resolved in reading order) and push every other item
 * that collides with them below; with auto-arrange the result is compacted vertically.
 */
export function settle(all: readonly Placed[], fixed: ReadonlySet<string>, cols: number, auto: boolean): Placed[] {
  const out: Placed[] = resolveCollisions(
    all.filter((p) => fixed.has(p.id)),
    cols,
  );
  for (const it of all.filter((p) => !fixed.has(p.id)).sort(byReading)) {
    const w = Math.min(Math.max(1, it.w), cols);
    const r: Placed = { ...it, w, x: Math.max(0, Math.min(it.x, cols - w)) };
    let guard = 0;
    while (guard++ < 10_000) {
      const hit = out.filter((p) => collides(p, r));
      if (!hit.length) break;
      r.y = Math.max(...hit.map((p) => p.y + p.h));
    }
    out.push(r);
  }
  return auto ? compactVertical(out, cols) : out;
}

/** Entries of `placed` merged onto `layout` (flags kept). */
function entriesOf(placed: readonly Placed[], layout: DeviceLayout): Record<ItemId, LayoutEntry> {
  const out: Record<ItemId, LayoutEntry> = {};
  for (const p of placed) out[p.id] = withRect(layout[p.id], p);
  return out;
}

function minWOf(item: SectionItem, c: Container, doc: DashboardDoc, device: Device, lookup?: LayoutLookup): number {
  // group members: the member minimum in the section's columns (cells line up with the section, §5.5)
  if (c.group) return Math.min(c.cols, itemMinW(item, doc.cols[device], lookup));
  return itemMinW(item, c.cols, lookup);
}

function minHOf(item: SectionItem, layout: DeviceLayout, lookup?: LayoutLookup): number {
  const base = itemMinH(item, lookup);
  if (item.kind !== 'group') return base;
  return Math.max(base, bottom(placedOf(item.members, layout)));
}

/**
 * Grow groups that became lower than their content on `device`, pushing section items below them.
 */
function fitGroups(doc: DashboardDoc, device: Device, groupIds: Iterable<ItemId>, ctx: OpsCtx): DashboardDoc {
  let out = doc;
  for (const gid of groupIds) {
    const layout = effectiveLayout(out, device, ctx.lookup);
    const f = findItem(out, gid);
    if (!f || f.item.kind !== 'group') continue;
    const g = layout[gid];
    if (!g) continue;
    const need = Math.max(itemMinH(f.item, ctx.lookup), bottom(placedOf(f.item.members, layout)));
    // the completed layout already stretches a group to its content; compare with what is stored
    const storedH = storedLayout(out, device)?.[gid]?.h ?? 0;
    if (need <= storedH) continue;
    const cols = out.cols[device];
    const all = placedOf(f.section.items, layout).map((p) => (p.id === gid ? { ...p, h: need } : p));
    const placed = settle(all, new Set([gid]), cols, out.autoArrange);
    const entries = entriesOf(placed, layout);
    if (g.hidden) entries[gid] = { ...g, h: need };
    out = writeEntries(out, device, entries);
  }
  return out;
}

/** Member rectangles of a group scaled from the old to the new group width (§5.5) and de-overlapped. */
function scaledMembers(group: GroupItem, layout: DeviceLayout, oldW: number, newW: number, sectionCols: number, lookup?: LayoutLookup): Record<ItemId, LayoutEntry> {
  const rects: Record<string, Rect> = {};
  for (const m of group.members) if (layout[m.id]) rects[m.id] = layout[m.id];
  const scaled = scaleGroupMembers(rects, oldW, newW, (id) => {
    const m = group.members.find((x) => x.id === id);
    return m ? Math.min(newW, itemMinW(m, sectionCols, lookup)) : 1;
  });
  const visible = Object.entries(scaled)
    .filter(([id]) => !layout[id]?.hidden)
    .map(([id, r]) => ({ id, ...r }));
  const resolved = resolveCollisions(visible, newW);
  const out: Record<ItemId, LayoutEntry> = {};
  for (const [id, r] of Object.entries(scaled)) out[id] = withRect(layout[id], r);
  for (const p of resolved) out[p.id] = withRect(layout[p.id], p);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Move / resize / layout commit

function jumpDown(all: readonly Placed[], sel: ReadonlySet<string>, cols: number): Placed[] | null {
  const moving = all.filter((p) => sel.has(p.id));
  const bb = bbox(moving);
  const below = all
    .filter((o) => !sel.has(o.id) && o.x < bb.x + bb.w && bb.x < o.x + o.w && o.y >= bb.y && o.y + o.h > bb.y + bb.h)
    .sort((a, b) => a.y - b.y || a.y + a.h - (b.y + b.h));
  const next = below[0];
  if (!next) return null;
  const delta = next.y + next.h - bb.y;
  const shifted = all.map((p) => (sel.has(p.id) ? { ...p, y: p.y + delta } : p));
  return settle(shifted, sel, cols, true);
}

/** Move items by whole cells on the edited device (arrow keys, §5.4.4). Locked widgets do not move. */
export function moveBy(doc: DashboardDoc, ids: readonly ItemId[], dx: number, dy: number, ctx: OpsCtx): DashboardDoc {
  if ((!dx && !dy) || !ids.length) return doc;
  const { device, lookup } = ctx;
  const d = ensureCustom(doc, device, lookup);
  const layout = effectiveLayout(d, device, lookup);
  let entries: Record<ItemId, LayoutEntry> = {};
  const groups = new Set<ItemId>();
  for (const { c, ids: set } of byContainer(d, ids, layout, device)) {
    const sel = new Set([...set].filter((id) => {
      const it = c.items.find((x) => x.id === id);
      return it && !(it.kind === 'widget' && it.locked);
    }));
    const all = placedOf(c.items, layout);
    const moving = all.filter((p) => sel.has(p.id));
    if (!moving.length) continue;
    const bb = bbox(moving);
    const ddx = Math.max(-bb.x, Math.min(dx, c.cols - (bb.x + bb.w)));
    const ddy = Math.max(-bb.y, dy);
    if (!ddx && !ddy) continue;
    let result: Placed[] | null;
    if (d.autoArrange && ddy > 0 && !ddx) {
      result = all.slice();
      for (let i = 0; i < ddy && result; i++) result = jumpDown(result, sel, c.cols) ?? (i === 0 ? null : result);
    } else {
      const shifted = all.map((p) => (sel.has(p.id) ? { ...p, x: p.x + ddx, y: p.y + ddy } : p));
      if (d.autoArrange) result = settle(shifted, sel, c.cols, true);
      else {
        const others = shifted.filter((p) => !sel.has(p.id));
        result = shifted.filter((p) => sel.has(p.id)).every((p) => canPlace(others, p, c.cols)) ? shifted : null;
      }
    }
    if (!result) continue;
    entries = { ...entries, ...entriesOf(result, layout) };
    if (c.group) groups.add(c.group.id);
  }
  let out = writeEntries(d, device, entries);
  out = fitGroups(out, device, groups, ctx);
  return out === d ? doc : out;
}

/** Resize items by whole cells (Shift + arrows). Clamped to the scaled minimum and the grid edge. */
export function resizeBy(doc: DashboardDoc, ids: readonly ItemId[], dw: number, dh: number, ctx: OpsCtx): DashboardDoc {
  if ((!dw && !dh) || !ids.length) return doc;
  const { device, lookup } = ctx;
  const d = ensureCustom(doc, device, lookup);
  const layout = effectiveLayout(d, device, lookup);
  let entries: Record<ItemId, LayoutEntry> = {};
  const groups = new Set<ItemId>();
  for (const { c, ids: set } of byContainer(d, ids, layout, device)) {
    const all = placedOf(c.items, layout);
    const changed = new Set<string>();
    const next = all.map((p) => {
      if (!set.has(p.id)) return p;
      const it = c.items.find((x) => x.id === p.id)!;
      if (it.kind === 'widget' && it.locked) return p;
      const minW = minWOf(it, c, d, device, lookup);
      const w = Math.max(Math.min(minW, c.cols - p.x), Math.min(p.w + dw, c.cols - p.x));
      const h = Math.max(minHOf(it, layout, lookup), p.h + dh);
      if (w === p.w && h === p.h) return p;
      changed.add(p.id);
      return { ...p, w, h };
    });
    if (!changed.size) continue;
    let result: Placed[] | null;
    if (d.autoArrange) result = settle(next, changed, c.cols, true);
    else result = next.filter((p) => changed.has(p.id)).every((p) => canPlace(next, p, c.cols, p.id)) ? next : null;
    if (!result) continue;
    entries = { ...entries, ...entriesOf(result, layout) };
    for (const id of changed) {
      const it = c.items.find((x) => x.id === id);
      const before = layout[id];
      const after = entries[id];
      if (it?.kind === 'group' && before && after && before.w !== after.w) entries = { ...entries, ...scaledMembers(it, layout, before.w, after.w, d.cols[device], lookup) };
    }
    if (c.group) groups.add(c.group.id);
  }
  let out = writeEntries(d, device, entries);
  out = fitGroups(out, device, groups, ctx);
  return out === d ? doc : out;
}

/**
 * Commit the layout of one grid after a drag / resize / drop (EditBindings.onLayoutCommit). Entries are cells
 * of `ctx.device`; sizes are clamped to minimums and the grid width; a group whose width changed scales its
 * members (§5.5); a group grows to fit its members.
 */
export function commitLayout(doc: DashboardDoc, sectionId: SectionId, groupId: ItemId | null, entries: Readonly<Record<ItemId, Rect>>, ctx: OpsCtx): DashboardDoc {
  const { device, lookup } = ctx;
  const d = ensureCustom(doc, device, lookup);
  const layout = effectiveLayout(d, device, lookup);
  const si = d.sections.findIndex((s) => s.id === sectionId);
  if (si < 0) return doc;
  const section = d.sections[si];
  let items: readonly SectionItem[] = section.items;
  let cols: number = d.cols[device];
  let group: GroupItem | null = null;
  if (groupId) {
    const g = section.items.find((x) => x.id === groupId);
    if (!g || g.kind !== 'group' || !layout[groupId]) return doc;
    group = g;
    items = g.members;
    cols = Math.max(1, layout[groupId].w);
  }
  const c: Container = { sectionIndex: si, section, group, items, cols };
  let out: Record<ItemId, LayoutEntry> = {};
  for (const it of items) {
    const r = entries[it.id];
    const base = layout[it.id];
    if (!r || !base) continue;
    const minW = minWOf(it, c, d, device, lookup);
    const w = Math.min(cols, Math.max(minW, Math.round(r.w)));
    const x = Math.max(0, Math.min(Math.round(r.x), cols - w));
    const h = Math.max(it.kind === 'group' ? itemMinH(it, lookup) : minHOf(it, layout, lookup), Math.round(r.h));
    const e = withRect(base, { x, y: Math.max(0, Math.round(r.y)), w, h });
    out[it.id] = e;
    if (it.kind === 'group' && base.w !== w) out = { ...out, ...scaledMembers(it, layout, base.w, w, d.cols[device], lookup) };
  }
  let next = writeEntries(d, device, out);
  // a group cannot be lower than its content: section-level groups and the edited group
  const fit = new Set<ItemId>();
  if (groupId) fit.add(groupId);
  for (const it of items) if (it.kind === 'group') fit.add(it.id);
  next = fitGroups(next, device, fit, ctx);
  return next === d ? doc : next;
}

// ---------------------------------------------------------------------------------------------------------------
// Add / remove / duplicate / copy / paste

/** Layout entries of `ids` (and of their members) taken from the completed layout of every stored device. */
function appendByCompletion(doc: DashboardDoc, device: Device, ids: ReadonlySet<ItemId>, markNew: boolean, lookup?: LayoutLookup): DashboardDoc {
  const stored = storedLayout(doc, device);
  if (!stored) return doc;
  const full = completeLayout(doc, device, stored, lookup, markNew);
  const entries: Record<ItemId, LayoutEntry> = {};
  for (const id of ids) {
    if (full[id] && !stored[id]) entries[id] = full[id];
    const f = findItem(doc, id);
    if (f?.item.kind === 'group') for (const m of f.item.members) if (full[m.id] && !stored[m.id]) entries[m.id] = full[m.id];
  }
  return writeEntries(doc, device, entries);
}

/**
 * Place a block of new items (rectangles relative to each other) into a container on `device` with a policy:
 * 'at' = given rectangles (pushing others in auto mode; free placement falls back to the first free spot),
 * 'right-or-below' = to the right of `origin` when there is room, otherwise directly below it,
 * 'bottom' = below all items, 'free-spot' = original position if free, else the first spot where the block fits.
 */
function placeBlock(others: readonly Placed[], block: readonly Placed[], cols: number, auto: boolean, policy: 'at' | 'right-or-below' | 'bottom' | 'free-spot', origin?: Rect): Placed[] {
  if (!block.length) return others.slice();
  const ids = new Set(block.map((b) => b.id));
  const clampBlock = (bs: readonly Placed[]): Placed[] => {
    const bb = bbox(bs);
    const sx = bb.x + bb.w > cols ? cols - (bb.x + bb.w) : 0;
    return bs.map((b) => {
      const w = Math.min(b.w, cols);
      return { ...b, w, x: Math.max(0, Math.min(b.x + sx, cols - w)), y: Math.max(0, b.y) };
    });
  };
  const fits = (bs: readonly Placed[]) => bs.every((b) => canPlace(others, b, cols));
  const shift = (bs: readonly Placed[], dx: number, dy: number) => bs.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
  let placed: Placed[];
  if (policy === 'right-or-below') {
    const o = origin ?? bbox(block);
    const right = shift(block, o.w, 0);
    if (o.x + 2 * o.w <= cols && fits(right)) placed = right;
    else placed = clampBlock(shift(block, 0, o.h));
    return settle([...others, ...placed], ids, cols, auto);
  }
  if (policy === 'bottom') {
    const bb = bbox(block);
    placed = clampBlock(shift(block, 0, bottom(others) - bb.y));
    return auto ? compactVertical([...others, ...placed], cols) : [...others, ...placed];
  }
  if (policy === 'at') {
    placed = clampBlock(block);
    if (auto) return settle([...others, ...placed], ids, cols, true);
    if (fits(placed)) return [...others, ...placed];
    // free placement without room: first free spot for the block
  } else {
    placed = clampBlock(block);
    if (fits(placed)) return auto ? compactVertical([...others, ...placed], cols) : [...others, ...placed];
  }
  const bb = bbox(placed);
  const rel = placed.map((b) => ({ ...b, x: b.x - bb.x, y: b.y - bb.y }));
  const maxY = bottom(others);
  for (let y = 0; y <= maxY; y++) {
    for (let x = 0; x + bb.w <= cols; x++) {
      const at = shift(rel, x, y);
      if (fits(at)) return auto ? compactVertical([...others, ...at], cols) : [...others, ...at];
    }
  }
  const atBottom = shift(rel, 0, maxY);
  return auto ? compactVertical([...others, ...atBottom], cols) : [...others, ...atBottom];
}

/** Section-level item ids and member ids of `items` (flattened). */
function idsWithMembers(items: readonly SectionItem[]): Set<ItemId> {
  const s = new Set<ItemId>();
  for (const it of items) {
    s.add(it.id);
    if (it.kind === 'group') for (const m of it.members) s.add(m.id);
  }
  return s;
}

function widgetCount(items: readonly SectionItem[]): number {
  return items.reduce((n, it) => n + (it.kind === 'group' ? it.members.length : 1), 0);
}

/**
 * Insert new items into a container and lay them out on every stored device:
 * the edited device gets `place(...)`, Desktop (when another device is edited) gets them at the bottom, other
 * custom devices get them appended at the end of the section, marked isNew (§9.3).
 */
function insertItems(
  doc: DashboardDoc,
  target: { sectionId: SectionId; groupId: ItemId | null; index?: number },
  items: SectionItem[],
  layouts: Partial<Record<Device, DeviceLayout>>,
  ctx: OpsCtx,
  place: (others: Placed[], block: Placed[], cols: number) => Placed[],
): DashboardDoc {
  const { device, lookup } = ctx;
  const si = doc.sections.findIndex((s) => s.id === target.sectionId);
  if (si < 0 || !items.length) return doc;
  const section = doc.sections[si];
  let out: DashboardDoc;
  let groupEntryBefore: Partial<Record<Device, LayoutEntry>> = {};
  if (target.groupId) {
    const gi = section.items.findIndex((x) => x.id === target.groupId);
    const g = section.items[gi];
    if (!g || g.kind !== 'group') return doc;
    const widgets = items.filter((x): x is WidgetItem => x.kind === 'widget');
    const members = g.members.slice();
    members.splice(target.index ?? members.length, 0, ...widgets);
    const sitems = section.items.slice();
    sitems[gi] = { ...g, members };
    out = withSection(doc, si, { ...section, items: sitems });
    for (const d of storedDevices(doc)) groupEntryBefore[d] = effectiveLayout(doc, d, lookup)[g.id];
  } else {
    const sitems = section.items.slice();
    sitems.splice(target.index ?? sitems.length, 0, ...items);
    out = withSection(doc, si, { ...section, items: sitems });
  }
  const newIds = new Set(items.map((x) => x.id));
  const all = idsWithMembers(items);
  // members of new groups keep their (remapped) group-relative entries on every stored device
  for (const d of storedDevices(out)) {
    const src = layouts[d];
    if (!src) continue;
    const memberEntries: Record<ItemId, LayoutEntry> = {};
    for (const id of all) if (!newIds.has(id) && src[id]) memberEntries[id] = withRect(src[id], src[id]);
    out = writeEntries(out, d, memberEntries);
  }
  // an Auto device is derived: its edits land on Desktop
  const placeDevice: Device = storedLayout(doc, device) ? device : 'desktop';
  for (const d of storedDevices(out)) {
    if (d === placeDevice) {
      const layout = effectiveLayout(out, d, lookup);
      const container = target.groupId ? (out.sections[si].items.find((x) => x.id === target.groupId) as GroupItem).members : out.sections[si].items;
      const cols = target.groupId ? Math.max(1, groupEntryBefore[d]?.w ?? layout[target.groupId]?.w ?? out.cols[d]) : out.cols[d];
      const others = placedOf(container.filter((x) => !newIds.has(x.id)), layout);
      const src = layouts[d];
      const block: Placed[] = items.map((it, i) => {
        const e = src?.[it.id];
        if (e) return { id: it.id, x: e.x, y: e.y, w: Math.min(cols, e.w), h: e.h };
        const sz = it.kind === 'widget' ? defaultSize(it, d, cols, lookup) : { w: Math.min(cols, layout[it.id]?.w ?? cols), h: layout[it.id]?.h ?? 2 };
        return { id: it.id, x: 0, y: 1000 + i, w: Math.min(cols, sz.w), h: sz.h };
      });
      // default-sized items without a source rectangle are stacked in order
      let y = 0;
      for (const b of block) if (b.y >= 1000) ((b.y = y), (y += b.h));
      const placed = place(others, block, cols);
      const entries: Record<ItemId, LayoutEntry> = {};
      for (const p of placed) entries[p.id] = newIds.has(p.id) ? withRect(src?.[p.id] ? { ...src[p.id], isNew: false } : undefined, p) : withRect(layout[p.id], p);
      out = writeEntries(out, d, entries);
    } else {
      out = appendByCompletion(out, d, newIds, d !== 'desktop', lookup);
      // a copy keeps "hidden on this device" from its source entry (§9.3 "Hide per device affects only the chosen
      // devices", S8); it is not marked "New on <device>" there
      const src = layouts[d];
      const stored = src ? storedLayout(out, d) : null;
      if (src && stored) {
        const keep: Record<ItemId, LayoutEntry> = {};
        for (const id of newIds) if (src[id]?.hidden && stored[id]) keep[id] = { ...stored[id], hidden: true, isNew: false };
        if (Object.keys(keep).length) out = writeEntries(out, d, keep);
      }
    }
  }
  if (target.groupId) for (const d of storedDevices(out)) out = fitGroups(out, d, [target.groupId], ctx);
  return out;
}

/** Add a widget of `type` (library click / drop, §5.3). Returns null at the widget limit or without a section. */
export function addWidget(doc: DashboardDoc, type: string, opts: { section?: SectionId; cell?: { x: number; y: number } }, ctx: OpsCtx): { doc: DashboardDoc; id: ItemId } | null {
  if (countWidgets(doc) >= LIMITS.widgetsPerDashboard) return null;
  const sectionId = opts.section ?? doc.sections[0]?.id;
  if (!sectionId || !doc.sections.some((s) => s.id === sectionId)) return null;
  const w = newWidget(type);
  // a cell refers to the edited device; on an Auto device the widget is placed on Desktop at the first free spot
  const cell = ctx.device === 'desktop' || storedLayout(doc, ctx.device) ? opts.cell : undefined;
  const auto = doc.autoArrange;
  const next = insertItems(doc, { sectionId, groupId: null }, [w], {}, ctx, (others, block, cols) => {
    const b = block[0];
    if (cell) return placeBlock(others, [{ ...b, x: Math.max(0, Math.round(cell.x)), y: Math.max(0, Math.round(cell.y)) }], cols, auto, 'at');
    const spot = firstFreeSpot(others, b.w, b.h, cols);
    return placeBlock(others, [{ ...b, ...spot }], cols, auto, 'at');
  });
  return next === doc ? null : { doc: next, id: w.id };
}

/** Make a group with fewer than 2 members a plain set of section items again (remove / remove from group). */
function dissolveSmallGroups(doc: DashboardDoc, ctx: OpsCtx): DashboardDoc {
  let out = doc;
  for (const s of doc.sections) for (const it of s.items) if (it.kind === 'group' && it.members.length < 2) out = ungroup(out, it.id, ctx);
  return out;
}

/** Compact the given sections on every stored device (auto-arrange only). */
function compactSections(doc: DashboardDoc, sectionIds: Iterable<SectionId>, lookup?: LayoutLookup): DashboardDoc {
  if (!doc.autoArrange) return doc;
  let out = doc;
  for (const sid of sectionIds) {
    const s = out.sections.find((x) => x.id === sid);
    if (!s) continue;
    for (const d of storedDevices(out)) {
      const layout = effectiveLayout(out, d, lookup);
      out = writeEntries(out, d, entriesOf(compactVertical(placedOf(s.items, layout), out.cols[d]), layout));
    }
  }
  return out;
}

/** Remove items everywhere (it is the same widget on every device, §9.3). Groups left with one member dissolve. */
export function removeItems(doc: DashboardDoc, ids: readonly ItemId[], ctx: OpsCtx): DashboardDoc {
  const set = new Set(ids);
  if (!set.size) return doc;
  const removed = new Set<ItemId>();
  const touched = new Set<SectionId>();
  let sections: Section[] | null = null;
  doc.sections.forEach((s, si) => {
    let changed = false;
    const items: SectionItem[] = [];
    for (const it of s.items) {
      if (set.has(it.id)) {
        changed = true;
        removed.add(it.id);
        if (it.kind === 'group') for (const m of it.members) removed.add(m.id);
        continue;
      }
      if (it.kind === 'group' && it.members.some((m) => set.has(m.id))) {
        changed = true;
        for (const m of it.members) if (set.has(m.id)) removed.add(m.id);
        items.push({ ...it, members: it.members.filter((m) => !set.has(m.id)) });
        continue;
      }
      items.push(it);
    }
    if (changed) {
      sections ??= doc.sections.slice();
      sections[si] = { ...s, items };
      touched.add(s.id);
    }
  });
  if (!sections) return doc;
  let out: DashboardDoc = { ...doc, sections };
  // dissolve groups below two members before their member entries are needed for absolute positions
  out = dissolveSmallGroups(out, ctx);
  out = removeEntries(out, removed);
  return compactSections(out, touched, ctx.lookup);
}

/** Copy of the selection for the internal clipboard (G2): items plus their entries on every stored device. */
export function copyItems(doc: DashboardDoc, ids: readonly ItemId[], lookup?: LayoutLookup): Clipboard | null {
  const items = topSelection(doc, ids);
  if (!items.length) return null;
  const all = idsWithMembers(items);
  const layouts: Clipboard['layouts'] = {};
  for (const d of storedDevices(doc)) {
    const l = effectiveLayout(doc, d, lookup);
    const out: Record<ItemId, LayoutEntry> = {};
    for (const id of all) if (l[id]) out[id] = { ...l[id] };
    layouts[d] = out;
  }
  return { items: structuredClone(items), layouts };
}

/** Items of the selection in document order; members whose group is selected too are left out. */
function topSelection(doc: DashboardDoc, ids: readonly ItemId[]): SectionItem[] {
  const set = new Set(ids);
  const out: SectionItem[] = [];
  walkItems(doc, (item, ctx) => {
    if (!set.has(item.id)) return;
    if (ctx.group && set.has(ctx.group.id)) return;
    out.push(item);
  });
  return out;
}

/**
 * Duplicate items (Ctrl+D): new ids (§2.3), placed to the right of the originals if there is room, otherwise
 * below (§5.4.4). Members are duplicated inside their group. Returns null at the widget limit.
 */
export function duplicateItems(doc: DashboardDoc, ids: readonly ItemId[], ctx: OpsCtx): { doc: DashboardDoc; ids: ItemId[] } | null {
  const sel = topSelection(doc, ids);
  if (!sel.length) return null;
  if (countWidgets(doc) + widgetCount(sel) > LIMITS.widgetsPerDashboard) return null;
  const { device, lookup } = ctx;
  let out = doc;
  const created: ItemId[] = [];
  const editLayout = effectiveLayout(doc, device, lookup);
  for (const { c, ids: set } of byContainer(doc, sel.map((x) => x.id), editLayout, device)) {
    const originals = c.items.filter((x) => set.has(x.id));
    const srcLayouts: Partial<Record<Device, DeviceLayout>> = {};
    for (const d of storedDevices(out)) srcLayouts[d] = effectiveLayout(out, d, lookup);
    const { items, layouts } = cloneItemsWithLayouts(originals, srcLayouts);
    const lastIndex = Math.max(...originals.map((o) => c.items.indexOf(o)));
    const origin = (() => {
      const l = effectiveLayout(out, storedLayout(out, device) ? device : 'desktop', lookup);
      const rs = originals.map((o) => l[o.id]).filter((e): e is LayoutEntry => !!e && !e.hidden);
      return rs.length ? bbox(rs) : undefined;
    })();
    const auto = out.autoArrange;
    out = insertItems(out, { sectionId: c.section.id, groupId: c.group?.id ?? null, index: lastIndex + 1 }, items, layouts, ctx, (others, block, cols) => placeBlock(others, block, cols, auto, 'right-or-below', origin));
    created.push(...items.map((x) => x.id));
  }
  return out === doc ? null : { doc: out, ids: created };
}

/**
 * Paste clipboard items into a section with new ids (§5.4.4). Arrangement is kept; free placement keeps the
 * original position when it is free, otherwise the first spot where the block fits. Returns null at the limit.
 */
export function pasteItems(doc: DashboardDoc, clip: Clipboard, sectionId: SectionId, ctx: OpsCtx): { doc: DashboardDoc; ids: ItemId[] } | null {
  if (!clip.items.length || !doc.sections.some((s) => s.id === sectionId)) return null;
  if (countWidgets(doc) + widgetCount(clip.items) > LIMITS.widgetsPerDashboard) return null;
  const { items, layouts } = cloneItemsWithLayouts(clip.items, clip.layouts);
  const auto = doc.autoArrange;
  const out = insertItems(doc, { sectionId, groupId: null }, items, layouts, ctx, (others, block, cols) => placeBlock(others, block, cols, auto, auto ? 'bottom' : 'free-spot'));
  return out === doc ? null : { doc: out, ids: items.map((x) => x.id) };
}

/** Clipboard after copying a whole document's items is independent of later edits (deep copy). */
export function cloneClipboard(clip: Clipboard): Clipboard {
  return structuredClone(clip);
}

/** Paste Appearance (and Visualization for widgets of the same type) onto widgets / groups. */
export function pasteStyle(doc: DashboardDoc, ids: readonly ItemId[], style: StyleClip): DashboardDoc {
  let out = doc;
  for (const id of ids) {
    out = mapItem(out, id, (it) => {
      const next = { ...it } as SectionItem;
      if (style.appearance && Object.keys(style.appearance).length) next.appearance = structuredClone(style.appearance);
      else delete next.appearance;
      if (next.kind === 'widget' && style.type && next.type === style.type) {
        if (style.viz) next.settings = { ...next.settings, ...structuredClone(style.viz) };
        if (style.variant) next.variant = style.variant;
        else delete next.variant;
      }
      return deepEq(next, it) ? it : next;
    });
  }
  return out;
}

function deepEq(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ---------------------------------------------------------------------------------------------------------------
// Group / ungroup (§5.5)

/**
 * Group widgets of one section (Ctrl+G): the bounding box of the selection becomes the group item, members keep
 * their absolute cells, unselected widgets inside the box are pushed below the group. Applied to every stored
 * device layout. Returns null when fewer than two top-level widgets of one section are selected.
 */
export function groupItems(doc: DashboardDoc, ids: readonly ItemId[], ctx: OpsCtx): { doc: DashboardDoc; id: ItemId } | null {
  const set = new Set(ids);
  const si = doc.sections.findIndex((s) => s.items.some((it) => set.has(it.id)));
  if (si < 0) return null;
  const section = doc.sections[si];
  const members = section.items.filter((it): it is WidgetItem => set.has(it.id) && it.kind === 'widget');
  // every selected id must be a top-level widget of this section (groups do not nest)
  if (members.length < 2 || members.length !== set.size) return null;
  const gid = newId('g');
  const group: GroupItem = { kind: 'group', id: gid, members };
  const firstIndex = section.items.findIndex((it) => set.has(it.id));
  const items = section.items.filter((it) => !set.has(it.id));
  items.splice(firstIndex, 0, group);
  let out = withSection(doc, si, { ...section, items });
  for (const d of storedDevices(doc)) {
    const layout = effectiveLayout(doc, d, ctx.lookup);
    const cols = doc.cols[d];
    const rects = members.map((m) => layout[m.id]).filter((e): e is LayoutEntry => !!e);
    if (!rects.length) continue;
    const visible = rects.filter((r) => !r.hidden);
    const bb = bbox(visible.length ? visible : rects);
    const entries: Record<ItemId, LayoutEntry> = {};
    for (const m of members) {
      const e = layout[m.id];
      if (!e) continue;
      const w = Math.min(e.w, bb.w);
      entries[m.id] = withRect(e, { x: Math.max(0, Math.min(e.x - bb.x, bb.w - w)), y: Math.max(0, e.y - bb.y), w, h: e.h });
    }
    const groupEntry: LayoutEntry = { ...bb };
    if (!visible.length) groupEntry.hidden = true;
    entries[gid] = groupEntry;
    if (visible.length) {
      const others = placedOf(section.items.filter((it) => !set.has(it.id)), layout);
      const placed = settle([...others, { id: gid, ...bb }], new Set([gid]), cols, doc.autoArrange);
      for (const p of placed) entries[p.id] = p.id === gid ? withRect(groupEntry, p) : withRect(layout[p.id], p);
    }
    out = writeEntries(out, d, entries);
  }
  return { doc: out, id: gid };
}

/** Ungroup (Ctrl+Shift+G): members return to the section at their absolute cells; compaction applies. */
export function ungroup(doc: DashboardDoc, id: ItemId, ctx: OpsCtx): DashboardDoc {
  const si = doc.sections.findIndex((s) => s.items.some((it) => it.id === id));
  if (si < 0) return doc;
  const section = doc.sections[si];
  const gi = section.items.findIndex((it) => it.id === id);
  const g = section.items[gi];
  if (g.kind !== 'group') return doc;
  const items = section.items.slice();
  items.splice(gi, 1, ...g.members);
  let out = withSection(doc, si, { ...section, items });
  for (const d of storedDevices(doc)) {
    const layout = effectiveLayout(doc, d, ctx.lookup);
    const ge = layout[g.id];
    if (!ge) continue;
    const cols = doc.cols[d];
    const entries: Record<ItemId, LayoutEntry> = {};
    const fixed = new Set<string>();
    for (const m of g.members) {
      const e = layout[m.id];
      if (!e) continue;
      const w = Math.min(e.w, cols);
      const abs = withRect(e, { x: Math.max(0, Math.min(ge.x + e.x, cols - w)), y: ge.y + e.y, w, h: e.h });
      if (ge.hidden) abs.hidden = true;
      entries[m.id] = abs;
      if (!abs.hidden) fixed.add(m.id);
    }
    const others = placedOf(section.items.filter((it) => it.id !== g.id), layout);
    const mine = Object.entries(entries)
      .filter(([, e]) => !e.hidden)
      .map(([mid, e]) => ({ id: mid, x: e.x, y: e.y, w: e.w, h: e.h }));
    const placed = settle([...others, ...mine], fixed, cols, doc.autoArrange);
    for (const p of placed) entries[p.id] = withRect(entries[p.id] ?? layout[p.id], p);
    out = writeEntries(out, d, entries);
  }
  return removeEntries(out, new Set([g.id]));
}

/** Take members out of their group: they return to the section at their absolute cells (§5.5 membership). */
export function removeFromGroup(doc: DashboardDoc, ids: readonly ItemId[], ctx: OpsCtx): DashboardDoc {
  let out = doc;
  for (const id of ids) {
    const f = findItem(out, id);
    if (!f || !f.group) continue;
    const g = f.group;
    if (g.members.length <= 2) {
      out = ungroup(out, g.id, ctx);
      continue;
    }
    const member = f.item as WidgetItem;
    const si = f.sectionIndex;
    const section = out.sections[si];
    const gi = section.items.indexOf(g);
    const items = section.items.slice();
    items[gi] = { ...g, members: g.members.filter((m) => m.id !== id) };
    items.splice(gi + 1, 0, member);
    const before = out;
    out = withSection(out, si, { ...section, items });
    for (const d of storedDevices(before)) {
      const layout = effectiveLayout(before, d, ctx.lookup);
      const ge = layout[g.id];
      const e = layout[id];
      if (!ge || !e) continue;
      const cols = before.cols[d];
      const w = Math.min(e.w, cols);
      const abs = withRect(e, { x: Math.max(0, Math.min(ge.x + e.x, cols - w)), y: ge.y + ge.h, w, h: e.h });
      const entries: Record<ItemId, LayoutEntry> = { [id]: abs };
      if (!abs.hidden) {
        const others = placedOf(section.items, layout);
        for (const p of settle([...others, { id, x: abs.x, y: abs.y, w: abs.w, h: abs.h }], new Set([id]), cols, before.autoArrange)) entries[p.id] = withRect(p.id === id ? abs : layout[p.id], p);
      }
      out = writeEntries(out, d, entries);
    }
  }
  return out;
}

/**
 * "Replace with …" (§7.2 properties panel, Availability.action.replaceWith / instead): the widget becomes a widget
 * of `type` with the same id, place, title, description, header, link, lock and appearance; variant and settings
 * start from the new type's defaults. Where the new type's minimum size is larger, the widget grows on every
 * stored device and its neighbours make room.
 */
export function replaceWidgetType(doc: DashboardDoc, id: ItemId, type: string, ctx: OpsCtx): DashboardDoc {
  const f = findItem(doc, id);
  if (!f || f.item.kind !== 'widget' || f.item.type === type) return doc;
  const next: WidgetItem = { ...f.item, type, settings: {} };
  delete next.variant;
  let out = mapItem(doc, id, () => next);
  for (const d of storedDevices(out)) {
    const layout = effectiveLayout(out, d, ctx.lookup);
    const e = layout[id];
    const c = containerOf(out, id, layout, d);
    if (!e || !c) continue;
    const minW = minWOf(next, c, out, d, ctx.lookup);
    const minH = itemMinH(next, ctx.lookup);
    if (e.w >= minW && e.h >= minH) continue;
    const w = Math.min(c.cols, Math.max(e.w, minW));
    const r: Rect = { x: Math.max(0, Math.min(e.x, c.cols - w)), y: e.y, w, h: Math.max(e.h, minH) };
    const entries: Record<ItemId, LayoutEntry> = { [id]: withRect(e, r) };
    if (!e.hidden) {
      const all = placedOf(c.items, layout).map((p) => (p.id === id ? { id, ...r } : p));
      for (const p of settle(all, new Set([id]), c.cols, out.autoArrange)) entries[p.id] = withRect(p.id === id ? entries[id] : layout[p.id], p);
    }
    out = writeEntries(out, d, entries);
    if (c.group) out = fitGroups(out, d, [c.group.id], ctx);
  }
  return out;
}

/** Groups a widget can be moved into ("Move to group ▸"): every group of the dashboard except its own. */
export function groupTargets(doc: DashboardDoc, id: ItemId): GroupItem[] {
  const f = findItem(doc, id);
  if (!f || f.item.kind !== 'widget') return [];
  const out: GroupItem[] = [];
  for (const s of doc.sections) for (const it of s.items) if (it.kind === 'group' && it.id !== f.group?.id) out.push(it);
  return out;
}

/**
 * Move widgets into a group ("Move to group ▸", §5.5 membership). Members of another group leave it first (a
 * group left with one member dissolves), widgets of another section move to the group's section first. On every
 * stored device the widgets land below the group's members in their reading order, with their size kept (width
 * clamped to the group); the group grows to its content and the section is compacted (auto-arrange). Groups do
 * not nest: group ids are ignored. Returns the same document when nothing moves.
 */
export function moveToGroup(doc: DashboardDoc, ids: readonly ItemId[], groupId: ItemId, ctx: OpsCtx): DashboardDoc {
  const gf = findItem(doc, groupId);
  if (!gf || gf.item.kind !== 'group') return doc;
  const want = ids.filter((id, i) => {
    const f = findItem(doc, id);
    return ids.indexOf(id) === i && !!f && f.item.kind === 'widget' && f.group?.id !== groupId;
  });
  if (!want.length) return doc;
  let out = doc;
  const inOther = want.filter((id) => !!findItem(out, id)?.group);
  if (inOther.length) out = removeFromGroup(out, inOther, ctx);
  const sec = findItem(out, groupId)?.section.id;
  if (!sec) return doc;
  const elsewhere = want.filter((id) => findItem(out, id)?.section.id !== sec);
  if (elsewhere.length) out = moveToSection(out, elsewhere, sec, ctx);
  const si = out.sections.findIndex((s) => s.id === sec);
  const section = out.sections[si];
  const set = new Set(want);
  const moving = section.items.filter((it): it is WidgetItem => set.has(it.id) && it.kind === 'widget');
  const g = section.items.find((it) => it.id === groupId);
  if (!moving.length || !g || g.kind !== 'group') return doc;
  const before = out;
  const items = section.items.filter((it) => !set.has(it.id)).map((it) => (it.id === groupId ? { ...g, members: [...g.members, ...moving] } : it));
  out = withSection(out, si, { ...section, items });
  for (const d of storedDevices(before)) {
    const layout = effectiveLayout(before, d, ctx.lookup);
    const ge = layout[groupId];
    if (!ge) continue;
    const gw = Math.max(1, ge.w);
    const rects = moving.map((m) => ({ m, e: layout[m.id] })).filter((x): x is { m: WidgetItem; e: LayoutEntry } => !!x.e);
    if (!rects.length) continue;
    const top = Math.min(...rects.map((x) => x.e.y));
    const others = placedOf(g.members, layout);
    const base = bottom(others);
    const entries: Record<ItemId, LayoutEntry> = {};
    const block: Placed[] = [];
    for (const { m, e } of rects.sort((a, b) => byReading(a.e, b.e))) {
      const w = Math.min(gw, e.w);
      const rel: Rect = { x: Math.max(0, Math.min(e.x - ge.x, gw - w)), y: base + e.y - top, w, h: e.h };
      entries[m.id] = withRect(e, rel);
      if (!e.hidden) block.push({ id: m.id, ...rel });
    }
    const fixed = new Set(others.map((p) => p.id));
    for (const p of settle([...others, ...block], fixed, gw, before.autoArrange)) entries[p.id] = withRect(entries[p.id] ?? layout[p.id], p);
    out = writeEntries(out, d, entries);
  }
  for (const d of storedDevices(out)) out = fitGroups(out, d, [groupId], ctx);
  return compactSections(out, [sec], ctx.lookup);
}

// ---------------------------------------------------------------------------------------------------------------
// Visibility, alignment

/** Show or hide items on one device (§9.3: affects only the chosen device). */
export function setVisibility(doc: DashboardDoc, ids: readonly ItemId[], device: Device, visible: boolean, ctx: Pick<OpsCtx, 'lookup'>): DashboardDoc {
  const before = effectiveLayout(doc, device, ctx.lookup);
  const change = ids.filter((id) => before[id] && !!before[id].hidden === visible);
  if (!change.length) return doc;
  const d = ensureCustom(doc, device, ctx.lookup);
  const layout = effectiveLayout(d, device, ctx.lookup);
  let entries: Record<ItemId, LayoutEntry> = {};
  for (const id of change) {
    const e = { ...layout[id] };
    if (visible) delete e.hidden;
    else e.hidden = true;
    entries[id] = e;
  }
  if (visible) {
    // a shown item takes its old place; colliding items give way (auto) or it moves to a free spot (free)
    const opsCtx: OpsCtx = { lookup: ctx.lookup, device };
    const tmp = writeEntries(d, device, entries);
    const tl = effectiveLayout(tmp, device, ctx.lookup);
    entries = {};
    for (const { c, ids: set } of byContainer(tmp, change, tl, device)) {
      const all = placedOf(c.items, tl);
      let placed: Placed[];
      if (tmp.autoArrange) placed = settle(all, set, c.cols, true);
      else {
        const fixed = all.filter((p) => !set.has(p.id));
        placed = fixed.slice();
        for (const p of all.filter((x) => set.has(x.id))) placed.push(canPlace(placed, p, c.cols) ? p : { ...p, ...firstFreeSpot(placed, p.w, p.h, c.cols) });
      }
      entries = { ...entries, ...entriesOf(placed, tl) };
    }
    let out = writeEntries(tmp, device, entries);
    const groups = new Set<ItemId>();
    for (const id of change) {
      const f = findItem(out, id);
      if (f?.group) groups.add(f.group.id);
    }
    out = fitGroups(out, device, groups, opsCtx);
    return out;
  }
  return writeEntries(d, device, entries);
}

/** Clear the "New on <device>" marks of a device (the user has seen it). */
export function clearNewMarks(doc: DashboardDoc, device: Device): DashboardDoc {
  const l = storedLayout(doc, device);
  if (!l || !Object.values(l).some((e) => e.isNew)) return doc;
  const next: DeviceLayout = {};
  for (const [id, e] of Object.entries(l)) {
    if (e.isNew) {
      const { isNew: _drop, ...rest } = e;
      next[id] = rest;
    } else next[id] = e;
  }
  return { ...doc, layouts: { ...doc.layouts, [device]: next } };
}

export type AlignHow = 'top' | 'left' | 'same-width' | 'same-height' | 'distribute';

/**
 * Align items of one container on the edited device. The first id is the reference for Same width / height.
 * Distribute needs three items and spreads them evenly along the axis with the larger extent.
 */
export function align(doc: DashboardDoc, ids: readonly ItemId[], how: AlignHow, ctx: OpsCtx): DashboardDoc {
  const { device, lookup } = ctx;
  const d = ensureCustom(doc, device, lookup);
  const layout = effectiveLayout(d, device, lookup);
  let entries: Record<ItemId, LayoutEntry> = {};
  const groups = new Set<ItemId>();
  for (const { c, ids: set } of byContainer(d, ids, layout, device)) {
    const all = placedOf(c.items, layout);
    const sel = all.filter((p) => set.has(p.id));
    if (sel.length < (how === 'distribute' ? 3 : 2)) continue;
    const ref = sel.find((p) => p.id === ids.find((x) => set.has(x))) ?? sel[0];
    const next = new Map<string, Placed>();
    if (how === 'top') {
      const y = Math.min(...sel.map((p) => p.y));
      for (const p of sel) next.set(p.id, { ...p, y });
    } else if (how === 'left') {
      const x = Math.min(...sel.map((p) => p.x));
      for (const p of sel) next.set(p.id, { ...p, x });
    } else if (how === 'same-width' || how === 'same-height') {
      for (const p of sel) {
        const it = c.items.find((x) => x.id === p.id)!;
        if (how === 'same-width') {
          const w = Math.min(c.cols, Math.max(minWOf(it, c, d, device, lookup), ref.w));
          next.set(p.id, { ...p, w, x: Math.min(p.x, c.cols - w) });
        } else next.set(p.id, { ...p, h: Math.max(minHOf(it, layout, lookup), ref.h) });
      }
    } else {
      const bb = bbox(sel);
      const horizontal = bb.w >= bb.h;
      const sorted = [...sel].sort((a, b) => (horizontal ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
      const total = sorted.reduce((s, p) => s + (horizontal ? p.w : p.h), 0);
      const span = horizontal ? bb.w : bb.h;
      const gap = Math.max(0, (span - total) / (sorted.length - 1));
      let pos = horizontal ? bb.x : bb.y;
      sorted.forEach((p, i) => {
        const at = i === sorted.length - 1 && gap > 0 ? (horizontal ? bb.x + bb.w - p.w : bb.y + bb.h - p.h) : Math.round(pos);
        next.set(p.id, horizontal ? { ...p, x: Math.min(at, c.cols - p.w) } : { ...p, y: at });
        pos += (horizontal ? p.w : p.h) + gap;
      });
    }
    const changed = new Set([...next.entries()].filter(([id, p]) => {
      const o = sel.find((s) => s.id === id)!;
      return o.x !== p.x || o.y !== p.y || o.w !== p.w || o.h !== p.h;
    }).map(([id]) => id));
    if (!changed.size) continue;
    const merged = all.map((p) => next.get(p.id) ?? p);
    const placed = settle(merged, new Set(sel.map((p) => p.id)), c.cols, d.autoArrange);
    entries = { ...entries, ...entriesOf(placed, layout) };
    for (const id of changed) {
      const it = c.items.find((x) => x.id === id);
      const b = layout[id];
      const a = entries[id];
      if (it?.kind === 'group' && b && a && b.w !== a.w) entries = { ...entries, ...scaledMembers(it, layout, b.w, a.w, d.cols[device], lookup) };
    }
    if (c.group) groups.add(c.group.id);
  }
  let out = writeEntries(d, device, entries);
  out = fitGroups(out, device, groups, ctx);
  return out === d ? doc : out;
}

// ---------------------------------------------------------------------------------------------------------------
// Sections

/** Add a section after `after` (default: at the end). Null at the section limit. */
export function addSection(doc: DashboardDoc, after?: SectionId): { doc: DashboardDoc; id: SectionId } | null {
  if (doc.sections.length >= LIMITS.sectionsPerDashboard) return null;
  const s = newSection({ headerStyle: 'rule' });
  const i = after ? doc.sections.findIndex((x) => x.id === after) : -1;
  const sections = doc.sections.slice();
  sections.splice(i < 0 ? sections.length : i + 1, 0, s);
  return { doc: { ...doc, sections }, id: s.id };
}

/**
 * Delete a section. keepWidgets: its items move up into the previous section (the next one for the first
 * section), appended below the existing items on every stored device. The last section cannot be deleted.
 */
export function removeSection(doc: DashboardDoc, id: SectionId, keepWidgets: boolean, ctx: Pick<OpsCtx, 'lookup'>): DashboardDoc {
  const si = doc.sections.findIndex((s) => s.id === id);
  if (si < 0 || doc.sections.length <= 1) return doc;
  const section = doc.sections[si];
  const sections = doc.sections.slice();
  sections.splice(si, 1);
  if (!keepWidgets || !section.items.length) {
    const out: DashboardDoc = { ...doc, sections };
    return removeEntries(out, idsWithMembers(section.items));
  }
  const ti = si > 0 ? si - 1 : 0;
  const target = sections[ti];
  sections[ti] = { ...target, items: [...target.items, ...section.items] };
  let out: DashboardDoc = { ...doc, sections };
  for (const d of storedDevices(doc)) {
    const layout = effectiveLayout(doc, d, ctx.lookup);
    const offset = bottom(placedOf(target.items, layout));
    const entries: Record<ItemId, LayoutEntry> = {};
    for (const it of section.items) if (layout[it.id]) entries[it.id] = { ...layout[it.id], y: layout[it.id].y + offset };
    out = writeEntries(out, d, entries);
  }
  return out;
}

/** Reorder sections (the order is shared by every device, §9.3). */
export function moveSection(doc: DashboardDoc, id: SectionId, toIndex: number): DashboardDoc {
  const from = doc.sections.findIndex((s) => s.id === id);
  if (from < 0) return doc;
  const to = Math.max(0, Math.min(doc.sections.length - 1, Math.round(toIndex)));
  if (from === to) return doc;
  const sections = doc.sections.slice();
  const [s] = sections.splice(from, 1);
  sections.splice(to, 0, s);
  return { ...doc, sections };
}

export function updateSection(doc: DashboardDoc, id: SectionId, patch: Partial<Section>): DashboardDoc {
  const si = doc.sections.findIndex((s) => s.id === id);
  if (si < 0) return doc;
  const { id: _id, items: _items, ...rest } = patch;
  const cur = doc.sections[si];
  const next = { ...cur } as Section & Record<string, unknown>;
  let changed = false;
  for (const [k, v] of Object.entries(rest)) {
    if (deepEq((cur as unknown as Record<string, unknown>)[k], v)) continue;
    changed = true;
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return changed ? withSection(doc, si, next) : doc;
}

/**
 * Move top-level items to another section (action bar "Move to section ▸", cross-section drag). On the edited
 * device they land at `cell` if given, otherwise below the section's items; on other stored devices below the
 * section's items.
 */
export function moveToSection(doc: DashboardDoc, ids: readonly ItemId[], sectionId: SectionId, ctx: OpsCtx, cell?: { x: number; y: number }): DashboardDoc {
  const ti = doc.sections.findIndex((s) => s.id === sectionId);
  if (ti < 0) return doc;
  const set = new Set(ids);
  const moving: SectionItem[] = [];
  for (const s of doc.sections) if (s.id !== sectionId) for (const it of s.items) if (set.has(it.id)) moving.push(it);
  if (!moving.length) return doc;
  const movingIds = new Set(moving.map((m) => m.id));
  const d0 = ensureCustom(doc, ctx.device, ctx.lookup);
  const sections = d0.sections.map((s, i) => {
    if (i === ti) return { ...s, items: [...s.items, ...moving] };
    return s.items.some((it) => movingIds.has(it.id)) ? { ...s, items: s.items.filter((it) => !movingIds.has(it.id)) } : s;
  });
  let out: DashboardDoc = { ...d0, sections };
  const target = d0.sections[ti];
  for (const d of storedDevices(d0)) {
    const layout = effectiveLayout(d0, d, ctx.lookup);
    const cols = d0.cols[d];
    const others = placedOf(target.items, layout);
    const block: Placed[] = [];
    for (const m of moving) {
      const e = layout[m.id];
      if (e) block.push({ id: m.id, x: e.x, y: e.y, w: Math.min(cols, e.w), h: e.h });
    }
    let placed: Placed[];
    if (d === ctx.device && cell && block.length) {
      const bb = bbox(block);
      placed = placeBlock(others, block.map((b) => ({ ...b, x: b.x - bb.x + cell.x, y: b.y - bb.y + cell.y })), cols, d0.autoArrange, 'at');
    } else placed = placeBlock(others, block, cols, d0.autoArrange, 'bottom');
    const entries: Record<ItemId, LayoutEntry> = {};
    for (const p of placed) entries[p.id] = withRect(layout[p.id], p);
    out = writeEntries(out, d, entries);
  }
  const sources = new Set(doc.sections.filter((s) => s.items.some((it) => movingIds.has(it.id))).map((s) => s.id));
  return compactSections(out, sources, ctx.lookup);
}

// ---------------------------------------------------------------------------------------------------------------
// Columns, device reset

/**
 * Change the column count of a device (§8.6): that device's layout is re-flowed with the width scaling rule
 * (widths and minimums scale, heights stay); nothing is removed. Auto layouts only change the count.
 * Desktop column changes never touch custom Tablet / Mobile layouts (§9.3).
 */
export function setColumns(doc: DashboardDoc, device: Device, cols: number, ctx: Pick<OpsCtx, 'lookup'>): DashboardDoc {
  const from = doc.cols[device];
  if (from === cols) return doc;
  const next = { ...doc, cols: { ...doc.cols, [device]: cols } } as DashboardDoc;
  const stored = storedLayout(doc, device);
  if (!stored) return next;
  const layout = effectiveLayout(doc, device, ctx.lookup);
  const out: DeviceLayout = {};
  for (const s of doc.sections) {
    for (const it of s.items) {
      const e = layout[it.id];
      if (!e) continue;
      const r = scaleRectTo(e, from, cols, itemMinW(it, cols, ctx.lookup), itemMinH(it, ctx.lookup));
      out[it.id] = withRect(e, r);
      if (it.kind === 'group') {
        const members = scaledMembers(it, layout, e.w, r.w, cols, ctx.lookup);
        Object.assign(out, members);
        const h = bottom(placedOf(it.members, members));
        if (h > out[it.id].h) out[it.id] = { ...out[it.id], h };
      }
    }
    const visible = placedOf(s.items, out);
    const placed = doc.autoArrange ? compactVertical(visible, cols) : resolveCollisions(visible, cols);
    for (const p of placed) out[p.id] = withRect(out[p.id], p);
  }
  return { ...next, layouts: { ...next.layouts, [device]: out } };
}

/** Discard a custom Tablet / Mobile layout (it is derived from Desktop again, §9.2). */
export function resetDeviceToAuto(doc: DashboardDoc, device: Device): DashboardDoc {
  if (device === 'desktop' || doc.layouts[device] === null) return doc;
  return { ...doc, layouts: { ...doc.layouts, [device]: null } };
}

// ---------------------------------------------------------------------------------------------------------------
// Items, design, presets

/** Shallow patch of a widget or group (undefined values remove the key). id / kind / members are protected. */
export function updateItem(doc: DashboardDoc, id: ItemId, patch: Record<string, unknown>): DashboardDoc {
  return mapItem(doc, id, (it) => {
    const next = { ...it } as unknown as Record<string, unknown>;
    let changed = false;
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'id' || k === 'kind' || k === 'members') continue;
      if (deepEq(next[k], v)) continue;
      changed = true;
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    return changed ? (next as unknown as SectionItem) : it;
  });
}

/** Merge widget settings (undefined removes a key = back to the type default). */
export function updateSettings(doc: DashboardDoc, id: ItemId, patch: Record<string, unknown>): DashboardDoc {
  return mapItem(doc, id, (it) => {
    if (it.kind !== 'widget') return it;
    const settings = { ...it.settings };
    let changed = false;
    for (const [k, v] of Object.entries(patch)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (deepEq(settings[k], v)) continue;
      changed = true;
      if (v === undefined) delete settings[k];
      else settings[k] = v;
    }
    return changed ? { ...it, settings } : it;
  });
}

export function updateDesign(doc: DashboardDoc, patch: Partial<Design>): DashboardDoc {
  let design: Design | null = null;
  for (const [k, v] of Object.entries(patch) as [keyof Design, unknown][]) {
    if (deepEq(doc.design[k], v)) continue;
    design ??= { ...doc.design };
    if (v === undefined) delete (design as Partial<Design>)[k];
    else (design as unknown as Record<string, unknown>)[k] = v;
  }
  return design ? { ...doc, design } : doc;
}

/** Apply a theme preset (§8.1): Theme and Style values are replaced, Layout and per-widget overrides stay. */
export function applyPresetToDoc(doc: DashboardDoc, id: PresetId | string, custom?: DashboardPrefs['customPresets']): DashboardDoc {
  const design = applyPreset(doc.design, id, custom);
  if (design === doc.design || deepEq(design, doc.design)) return doc;
  return { ...doc, design };
}

const COLOR_KEYS = ['background', 'borderColor', 'textColor', 'accent'] as const;

function hasOwnColours(w: WidgetItem): boolean {
  const a = w.appearance;
  if (!a) return false;
  return COLOR_KEYS.some((k) => a[k] !== undefined && !(k === 'background' && a.background === 'transparent'));
}

/** Number of widgets that keep their own colours after a preset ("4 widgets keep their own colours"). */
export function colorOverrideCount(doc: DashboardDoc): number {
  let n = 0;
  walkItems(doc, (it) => {
    if (it.kind === 'widget' && hasOwnColours(it)) n++;
  });
  return n;
}

/** Remove widget colour overrides ("Reset them", §8.1). */
export function resetColorOverrides(doc: DashboardDoc): DashboardDoc {
  let out = doc;
  const ids: ItemId[] = [];
  walkItems(doc, (it) => {
    if (it.kind === 'widget' && hasOwnColours(it)) ids.push(it.id);
  });
  for (const id of ids) {
    out = mapItem(out, id, (it) => {
      if (it.kind !== 'widget' || !it.appearance) return it;
      const appearance = { ...it.appearance };
      for (const k of COLOR_KEYS) if (!(k === 'background' && appearance.background === 'transparent')) delete appearance[k];
      const next: WidgetItem = { ...it, appearance };
      if (!Object.keys(appearance).length) delete next.appearance;
      return next;
    });
  }
  return out;
}

/** Ids map type re-export for callers that remap selections. */
export type { IdMap };

/** Minimum width of an item on a device (for size tags / clamps in the canvas). */
export function minWidthOn(doc: DashboardDoc, id: ItemId, device: Device, lookup?: LayoutLookup): number {
  const f = findItem(doc, id);
  if (!f) return scaledMin(1, doc.cols[device]);
  // group members: the member minimum in the section's columns (§5.5)
  return itemMinW(f.item, doc.cols[device], lookup);
}
