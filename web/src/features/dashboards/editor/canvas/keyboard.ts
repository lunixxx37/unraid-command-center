// Canvas keyboard operations (spec §5.4.4, §5.7, §13). The editor's key hook (SHELL-ED, editor/keyboard.ts)
// decides WHEN a key applies (bail-out rules, scopes); these helpers do WHAT the canvas keys mean: move and
// resize by one cell, the precise keyboard drag (Space grabs, arrows move, Space drops, Esc cancels) with
// announcements in the shared aria-live region, Tab through the widgets in reading order, Esc innermost first,
// Enter into a group, removal with focus on the next widget, and the context menu (Shift+F10).
// Every function returns true when it handled the key (the hook then calls preventDefault / stopPropagation).

import { t, tn } from '@/i18n';
import { effectiveLayout } from '../../layout/derive';
import { findItem, readingOrder } from '../../model/traverse';
import type { DashboardDoc, ItemId } from '../../model/types';
import * as ops from '../ops';
import { itemName, registryLookup, useEditor } from '../store';
import { announce, canvasItemEl, canvasStageEl, useCanvasView } from './view';

let lastFocused: ItemId | null = null;

/** Item that keeps the canvas's single tab stop (roving tabindex): focused, else selected, else first. */
export function rovingItem(): ItemId | null {
  const ids = navigableIds();
  const sel = useEditor.getState().selection.items.find((id) => ids.includes(id));
  if (lastFocused && ids.includes(lastFocused)) return lastFocused;
  return sel ?? ids[0] ?? null;
}

/** Remember the focused item (called by the canvas on focus). */
export function noteFocusedItem(id: ItemId | null): void {
  lastFocused = id;
}

/** Document shown on the canvas: the keyboard-drag preview while grabbed, else the working document. */
export function canvasDoc(): DashboardDoc | null {
  return useCanvasView.getState().grab?.doc ?? useEditor.getState().doc;
}

/** Visible items of the canvas in reading order (members of the entered group while a group is entered). */
export function navigableIds(): ItemId[] {
  const s = useEditor.getState();
  const doc = canvasDoc();
  if (!doc) return [];
  const layout = effectiveLayout(doc, s.device, registryLookup);
  const visible = (id: ItemId) => !!layout[id] && !layout[id].hidden;
  const eg = s.selection.enteredGroup;
  if (eg) {
    const f = findItem(doc, eg);
    if (f?.item.kind === 'group') return readingOrder(f.item.members.filter((m) => visible(m.id)), layout).map((m) => m.id);
  }
  const out: ItemId[] = [];
  for (const sec of doc.sections) {
    if (sec.hiddenOn?.includes(s.device)) continue;
    out.push(...readingOrder(sec.items.filter((it) => visible(it.id)), layout).map((it) => it.id));
  }
  return out;
}

function nameOf(doc: DashboardDoc | null, id: ItemId | undefined): string {
  if (!doc || !id) return '';
  return itemName(findItem(doc, id)?.item);
}

function opsCtx() {
  return { lookup: registryLookup, device: useEditor.getState().device };
}

function lockedIds(doc: DashboardDoc, ids: readonly ItemId[]): ItemId[] {
  return ids.filter((id) => {
    const it = findItem(doc, id)?.item;
    return it?.kind === 'widget' && !!it.locked;
  });
}

function flashLock(id: ItemId): void {
  useCanvasView.setState({ lockFlash: { id, at: Date.now() } });
}

function entryOf(doc: DashboardDoc, id: ItemId) {
  return effectiveLayout(doc, useEditor.getState().device, registryLookup)[id];
}

function announcePosition(doc: DashboardDoc, id: ItemId): void {
  const e = entryOf(doc, id);
  if (e) announce(t('Moved to column {x}, row {y}.', { x: e.x + 1, y: e.y + 1 }));
}

// ---------------------------------------------------------------------------------------------------------------
// Focus and scrolling

/** Scroll the stage so the item is visible (nearest edge). */
export function scrollItemIntoView(id: ItemId): void {
  const el = canvasItemEl(id);
  if (!el) return;
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch {
    /* old engines */
  }
}

/** Move keyboard focus to an item of the canvas. */
export function focusCanvasItem(id: ItemId | null | undefined): boolean {
  if (!id) return false;
  const el = canvasItemEl(id);
  if (!el) return false;
  lastFocused = id;
  if (el.tabIndex < 0) el.tabIndex = 0;
  el.focus({ preventScroll: true });
  scrollItemIntoView(id);
  return true;
}

/** Focus the (first) selected widget, e.g. Esc from the properties panel (§5.4.4). */
export function focusSelection(): boolean {
  return focusCanvasItem(useEditor.getState().selection.items[0]);
}

/** Focus the canvas: the roving item, else the stage. */
export function focusCanvas(): boolean {
  if (focusCanvasItem(rovingItem())) return true;
  const st = canvasStageEl();
  st?.focus({ preventScroll: true });
  return !!st;
}

/** True when keyboard focus is inside the canvas stage. */
export function focusInCanvas(): boolean {
  const st = canvasStageEl();
  return !!st && !!document.activeElement && st.contains(document.activeElement);
}

function focusedItem(): ItemId | null {
  const a = document.activeElement;
  const st = canvasStageEl();
  if (!a || !st || !st.contains(a)) return null;
  return (a as HTMLElement).closest<HTMLElement>('[data-cd-id]')?.dataset.cdId ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// Tab / Shift+Tab (§5.4.4): next / previous widget in reading order; false at the ends so focus leaves the canvas.

export function canvasTab(dir: 1 | -1): boolean {
  const ids = navigableIds();
  if (!ids.length) return false;
  const cur = focusedItem();
  let i: number;
  if (cur === null || !ids.includes(cur)) {
    // focus is on the stage itself (or a chrome control): enter at the first / last widget
    if (cur !== null) return false;
    const a = document.activeElement;
    if (a !== canvasStageEl()) return false;
    i = dir > 0 ? 0 : ids.length - 1;
  } else i = ids.indexOf(cur) + dir;
  if (i < 0 || i >= ids.length) return false;
  const id = ids[i];
  useEditor.getState().select([id]);
  focusCanvasItem(id);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Move / resize by one cell (arrows, Shift + arrows)

export function moveSelection(dx: number, dy: number): boolean {
  const s = useEditor.getState();
  const v = useCanvasView.getState();
  if (v.grab) {
    const next = ops.moveBy(v.grab.doc, v.grab.ids, dx, dy, opsCtx());
    if (next === v.grab.doc) announce(t('No room here.'));
    else {
      useCanvasView.setState({ grab: { ...v.grab, doc: next } });
      announcePosition(next, v.grab.ids[0]);
    }
    scrollItemIntoView(v.grab.ids[0]);
    return true;
  }
  const ids = s.selection.items;
  if (!s.doc || !ids.length || s.versionPreview || s.mode !== 'build') return false;
  const locked = lockedIds(s.doc, ids);
  if (locked.length === ids.length) {
    flashLock(locked[0]);
    announce(t('‘{name}’ is locked.', { name: nameOf(s.doc, locked[0]) }));
    return true;
  }
  const before = s.doc;
  s.moveBy(ids, dx, dy);
  const after = useEditor.getState().doc;
  const lead = ids.find((id) => !locked.includes(id)) ?? ids[0];
  if (!after || after === before) announce(t('No room here.'));
  else announcePosition(after, lead);
  scrollItemIntoView(lead);
  return true;
}

export function resizeSelection(dw: number, dh: number): boolean {
  const s = useEditor.getState();
  if (useCanvasView.getState().grab) return true; // resizing is not part of the precise drag
  const ids = s.selection.items;
  if (!s.doc || !ids.length || s.versionPreview || s.mode !== 'build') return false;
  const locked = lockedIds(s.doc, ids);
  if (locked.length === ids.length) {
    flashLock(locked[0]);
    announce(t('‘{name}’ is locked.', { name: nameOf(s.doc, locked[0]) }));
    return true;
  }
  const lead = ids.find((id) => !locked.includes(id)) ?? ids[0];
  const before = s.doc;
  const e0 = entryOf(before, lead);
  s.resizeBy(ids, dw, dh);
  const after = useEditor.getState().doc;
  if (!after || after === before) {
    if (e0 && (dw < 0 || dh < 0)) announce(t('Minimum size {w} by {h}.', { w: e0.w, h: e0.h }));
    else announce(t('No room here.'));
  } else {
    const e = entryOf(after, lead);
    if (e) announce(t('Resized to {w} by {h}.', { w: e.w, h: e.h }));
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Precise keyboard drag (Space grabs, arrows move, Space drops, Esc cancels)

export function isGrabbing(): boolean {
  return !!useCanvasView.getState().grab;
}

export function grabSelection(): boolean {
  const s = useEditor.getState();
  if (!s.doc || s.versionPreview || s.mode !== 'build' || s.preview) return false;
  const locked = new Set(lockedIds(s.doc, s.selection.items));
  const ids = s.selection.items.filter((id) => !locked.has(id));
  if (!ids.length) {
    const l = s.selection.items[0];
    if (l) {
      flashLock(l);
      announce(t('‘{name}’ is locked.', { name: nameOf(s.doc, l) }));
      return true;
    }
    return false;
  }
  useCanvasView.setState({ grab: { ids, start: s.doc, doc: s.doc } });
  const name = ids.length === 1 ? nameOf(s.doc, ids[0]) : tn(ids.length, '{n} item', '{n} items');
  announce(t('Grabbed {name}. Use arrow keys to move, Space to drop, Escape to cancel.', { name }));
  return true;
}

export function dropGrab(): boolean {
  const g = useCanvasView.getState().grab;
  if (!g) return false;
  useCanvasView.setState({ grab: null });
  const s = useEditor.getState();
  if (g.doc !== g.start && s.doc === g.start) {
    const name = g.ids.length === 1 ? t('Move ‘{name}’', { name: nameOf(g.start, g.ids[0]) }) : tn(g.ids.length, 'Move {n} item', 'Move {n} items');
    s.apply(name, () => g.doc, { select: g.ids });
    s.flushMirror();
  }
  announce(t('Dropped.'));
  return true;
}

export function cancelGrab(): boolean {
  if (!useCanvasView.getState().grab) return false;
  useCanvasView.setState({ grab: null });
  announce(t('Move cancelled.'));
  return true;
}

/** Space: grab the selection, or drop it when grabbed. */
export function toggleGrab(): boolean {
  return isGrabbing() ? dropGrab() : grabSelection();
}

// ---------------------------------------------------------------------------------------------------------------
// Esc, Enter, Delete, context menu

/**
 * Esc on the canvas, innermost first (§5.7 rule 4, after popovers and overlay panels, which the hook handles):
 * keyboard drag → entered group → version preview → selection. False when there was nothing to close.
 */
export function canvasEscape(): boolean {
  if (cancelGrab()) return true;
  const s = useEditor.getState();
  const eg = s.selection.enteredGroup;
  if (eg) {
    s.enterGroup(null);
    announce(t('Left group ‘{name}’.', { name: nameOf(s.doc, eg) }));
    focusCanvasItem(eg);
    return true;
  }
  if (s.versionPreview) {
    s.closeVersionPreview();
    return true;
  }
  if (s.selection.items.length || s.selection.section) {
    s.select([], { section: null });
    announce(t('Selection cleared.'));
    return true;
  }
  return false;
}

/**
 * Enter on the canvas: a selected group is entered (§5.5); for a widget the caller moves focus into the
 * properties panel. Returns what happened.
 */
export function enterSelection(): 'group' | 'properties' | null {
  const s = useEditor.getState();
  if (!s.doc || s.selection.items.length !== 1) return s.selection.items.length ? 'properties' : null;
  const id = s.selection.items[0];
  const it = findItem(s.doc, id)?.item;
  if (it?.kind === 'group' && s.selection.enteredGroup !== id && s.mode === 'build') {
    s.enterGroup(id);
    announce(t('Entered group ‘{name}’. Escape leaves it.', { name: itemName(it) }));
    const first = navigableIds()[0];
    if (first) {
      useEditor.getState().select([first]);
      focusCanvasItem(first);
    }
    return 'group';
  }
  return 'properties';
}

/** Del / Backspace: remove the selection; focus moves to the next widget in reading order (§13). */
export function removeSelection(): boolean {
  return takeSelection('remove');
}

/** Ctrl+X: cut the selection; focus moves to the next widget like Remove (§13, A11Y-13). */
export function cutSelection(): boolean {
  return takeSelection('cut');
}

function takeSelection(kind: 'remove' | 'cut'): boolean {
  const s = useEditor.getState();
  const ids = s.selection.items;
  if (!s.doc || !ids.length || s.versionPreview || s.mode !== 'build') return false;
  const order = navigableIds();
  const last = Math.max(...ids.map((id) => order.indexOf(id)));
  const next = order.slice(last + 1).find((id) => !ids.includes(id)) ?? [...order.slice(0, Math.max(0, last))].reverse().find((id) => !ids.includes(id)) ?? null;
  const name = nameOf(s.doc, ids[0]);
  if (kind === 'cut') s.cut(ids);
  else s.removeItems(ids);
  if (useEditor.getState().doc === s.doc) return true;
  if (kind === 'cut') announce(ids.length === 1 ? t('Cut ‘{name}’.', { name }) : tn(ids.length, 'Cut {n} item.', 'Cut {n} items.'));
  else announce(ids.length === 1 ? t('Removed {name}. Undo available.', { name }) : tn(ids.length, 'Removed {n} item. Undo available.', 'Removed {n} items. Undo available.'));
  if (next) requestAnimationFrame(() => focusCanvasItem(next));
  else canvasStageEl()?.focus({ preventScroll: true });
  return true;
}

/**
 * Group / ungroup re-parent the items, which remounts their elements: focus the new group or the first member
 * once it is in the DOM, and say what happened (A11Y-13).
 */
export function focusAfterRegroup(message: string): void {
  announce(message);
  requestAnimationFrame(() => {
    const id = useEditor.getState().selection.items[0];
    if (!focusCanvasItem(id)) focusCanvas();
  });
}

/** Shift+F10 / context menu key: open the ⋯ menu of the selection (point: client position for a right click). */
export function openSelectionMenu(point?: { x: number; y: number } | null): boolean {
  const s = useEditor.getState();
  if (!s.selection.items.length || s.mode !== 'build' || s.preview || s.versionPreview) return false;
  const prev = useCanvasView.getState().menuRequest;
  useCanvasView.setState({ menuRequest: { n: (prev?.n ?? 0) + 1, at: Date.now(), point: point ?? null } });
  return true;
}
