// Outline (spec §5.3, §13): the dashboard as a tree sections › groups › widgets in reading order of the edited
// device. The precise way to select, the only way to reach hidden widgets and the keyboard alternative to
// dragging: click selects (Ctrl / Shift for multi-selection), rows reorder by drag or Alt + ↑ / ↓, every row
// has device visibility, lock and a ⋯ menu. ARIA tree with a roving tab stop and type-ahead.
// Prop-less: reads and drives the editor store.

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ChevronRight, CircleHelp, CircleSlash, Ellipsis, Eye, EyeOff, Group as GroupIcon, Lock, LockOpen, Plus, Rows3 } from 'lucide-react';
import { t, tn } from '@/i18n';
import { useMedia } from '@/lib/hooks';
import { Button, Kbd, Menu, isPrintableKey, useTypeahead, type MenuEntry } from '@/components/ui';
import type { DashboardDoc, Device, ItemId, Rect, SectionId, WidgetItem } from '../../model/types';
import { effectiveLayout } from '../../layout/derive';
import { useAvailability, countsAsUnavailable } from '../../widgets/availability';
import { getWidgetType, widgetTypeDefaults } from '../../widgets/registry';
import { itemName, registryLookup, useEditor } from '../store';
import { groupTargets } from '../ops';
import { buildOutline, containerOf, flattenOutline, indexOutline, readingIndex, reorderLayout, type OutlineNode } from './outlineModel';
import { announce, revealOnCanvas, useSlashToSearch } from './panelState';
import { ESC_PRIORITY, hasEscapeLayerAbove } from '../keyboard';
import { LiveRegion } from './LiveRegion';
import './library.css';

const OUTLINE_MIME = 'application/x-ucc-outline';
const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
const deviceName = (d: Device) => t(DEVICE_LABEL[d]);

type DropWhere = 'before' | 'after' | 'into';

type DropAction =
  | { kind: 'section'; id: SectionId; toIndex: number }
  | { kind: 'reorder'; id: ItemId; toIndex: number }
  | { kind: 'to-section'; ids: ItemId[]; section: SectionId; cell?: { x: number; y: number } }
  | { kind: 'ungroup-member'; id: ItemId; section: SectionId; target: ItemId | null; where: DropWhere };

function sectionTitle(node: OutlineNode): string {
  return node.section.title?.trim() || t('Untitled section');
}

function nodeLabel(node: OutlineNode): string {
  return node.kind === 'section' ? sectionTitle(node) : itemName(node.item);
}

// ---------------------------------------------------------------------------------------------------------------
// Operations shared by keyboard, drag and the row menu

function rectOf(doc: DashboardDoc, device: Device, id: ItemId): Rect | undefined {
  return effectiveLayout(doc, device, registryLookup)[id];
}

/** Move an item to position `toIndex` of its container's reading order (one undo step). */
function reorderTo(id: ItemId, toIndex: number): boolean {
  const s = useEditor.getState();
  if (!s.doc) return false;
  const c = containerOf(s.doc, s.device, id, registryLookup);
  if (!c) return false;
  const entries = reorderLayout(c.items, id, toIndex, c.cols, s.doc.autoArrange);
  if (!entries) return false;
  s.commitLayout(c.section, c.group, entries, 'drag');
  const after = useEditor.getState();
  if (after.doc === s.doc || !after.doc) return false;
  const c2 = containerOf(after.doc, after.device, id, registryLookup);
  if (c2) announce(t('Moved to position {n} of {total}.', { n: readingIndex(c2.items, id) + 1, total: c2.items.length }));
  return true;
}

function moveItemsToSection(ids: ItemId[], section: SectionId, cell?: { x: number; y: number }): void {
  const s = useEditor.getState();
  if (!s.doc) return;
  const before = s.doc;
  s.moveToSection(ids, section, cell);
  const after = useEditor.getState().doc;
  if (after && after !== before) {
    const sec = after.sections.find((x) => x.id === section);
    announce(t('Moved to section ‘{name}’.', { name: sec?.title?.trim() || t('Untitled section') }));
  }
}

/** Alt + ↑ / ↓ on a row. */
function stepMove(node: OutlineNode, dir: -1 | 1, tree: readonly OutlineNode[]): void {
  const s = useEditor.getState();
  if (!s.doc || s.versionPreview) return;
  if (node.kind === 'section') {
    const i = s.doc.sections.findIndex((x) => x.id === node.id);
    const to = i + dir;
    if (to < 0 || to >= s.doc.sections.length) return;
    s.moveSection(node.id, to);
    announce(t('Moved to position {n} of {total}.', { n: to + 1, total: s.doc.sections.length }));
    return;
  }
  if (node.hidden) {
    announce(t('Hidden on {device}. Show it to change its order.', { device: deviceName(s.device) }));
    return;
  }
  const c = containerOf(s.doc, s.device, node.id, registryLookup);
  if (!c) return;
  const i = readingIndex(c.items, node.id);
  const to = i + dir;
  if (to >= 0 && to < c.items.length) {
    reorderTo(node.id, to);
    return;
  }
  if (node.kind === 'member') {
    announce(dir < 0 ? t('First in the group.') : t('Last in the group.'));
    return;
  }
  // past the ends of a section: into the neighbouring section (bottom of the previous, top of the next)
  const si = tree.findIndex((x) => x.id === node.section.id);
  const target = tree[si + dir];
  if (!target) return;
  moveItemsToSection([node.id], target.id, dir > 0 ? { x: 0, y: 0 } : undefined);
}

function performDrop(a: DropAction): void {
  const s = useEditor.getState();
  if (!s.doc || s.versionPreview) return;
  switch (a.kind) {
    case 'section':
      s.moveSection(a.id, a.toIndex);
      announce(t('Moved to position {n} of {total}.', { n: a.toIndex + 1, total: s.doc.sections.length }));
      return;
    case 'reorder':
      reorderTo(a.id, a.toIndex);
      return;
    case 'to-section':
      moveItemsToSection(a.ids, a.section, a.cell);
      return;
    case 'ungroup-member': {
      // two steps: out of the group (absolute cell), then to the drop position
      const src = s.doc.sections.find((x) => x.items.some((it) => it.kind === 'group' && it.members.some((m) => m.id === a.id)));
      s.removeFromGroup([a.id]);
      const d = useEditor.getState().doc;
      if (!d || d === s.doc) return;
      if (src && src.id !== a.section) {
        const r = a.target ? rectOf(d, s.device, a.target) : undefined;
        moveItemsToSection([a.id], a.section, r ? (a.where === 'after' ? { x: r.x, y: r.y + r.h } : { x: r.x, y: r.y }) : undefined);
      } else if (a.target) {
        const c = containerOf(d, s.device, a.id, registryLookup);
        if (!c) return;
        const ti = readingIndex(c.items, a.target);
        const from = readingIndex(c.items, a.id);
        if (ti < 0 || from < 0) return;
        let to = a.where === 'after' ? ti + 1 : ti;
        if (from < to) to -= 1;
        reorderTo(a.id, to);
      } else announce(t('Removed from the group.'));
      return;
    }
  }
}

/** What dropping `src` on `target` at `where` would do (null = not allowed). */
function resolveDrop(doc: DashboardDoc, device: Device, src: OutlineNode, target: OutlineNode, where: DropWhere, selected: ReadonlySet<string>): DropAction | null {
  if (src.id === target.id) return null;
  if (src.kind === 'section') {
    if (target.kind !== 'section' || where === 'into') return null;
    const from = doc.sections.findIndex((x) => x.id === src.id);
    const ti = doc.sections.findIndex((x) => x.id === target.id);
    let to = where === 'after' ? ti + 1 : ti;
    if (from < to) to -= 1;
    return to === from ? null : { kind: 'section', id: src.id, toIndex: to };
  }
  if (src.kind === 'member') {
    if (target.kind === 'member' && target.group?.id === src.group?.id) {
      if (where === 'into' || src.hidden || target.hidden) return null;
      return reorderAction(doc, device, src.id, target.id, where);
    }
    if (target.kind === 'member') return null;
    if (target.kind === 'section') return where === 'into' ? { kind: 'ungroup-member', id: src.id, section: target.id, target: null, where } : null;
    if (where === 'into') return null;
    return { kind: 'ungroup-member', id: src.id, section: target.section.id, target: target.id, where };
  }
  // a widget or a group of a section
  const ids = selected.has(src.id) ? [...selected].filter((id) => doc.sections.some((s) => s.items.some((it) => it.id === id))) : [src.id];
  if (target.kind === 'section') {
    if (where !== 'into') return null;
    const moving = ids.filter((id) => !target.section.items.some((it) => it.id === id));
    return moving.length ? { kind: 'to-section', ids: moving, section: target.id } : null;
  }
  if (target.kind === 'member' || where === 'into') return null;
  if (target.section.id !== src.section.id) {
    const r = rectOf(doc, device, target.id);
    if (!r) return { kind: 'to-section', ids, section: target.section.id };
    return { kind: 'to-section', ids, section: target.section.id, cell: where === 'after' ? { x: r.x, y: r.y + r.h } : { x: r.x, y: r.y } };
  }
  if (src.hidden || target.hidden) return null;
  return reorderAction(doc, device, src.id, target.id, where);
}

function reorderAction(doc: DashboardDoc, device: Device, id: ItemId, target: ItemId, where: DropWhere): DropAction | null {
  const c = containerOf(doc, device, id, registryLookup);
  if (!c) return null;
  const from = readingIndex(c.items, id);
  const ti = readingIndex(c.items, target);
  if (from < 0 || ti < 0) return null;
  let to = where === 'after' ? ti + 1 : ti;
  if (from < to) to -= 1;
  return to === from ? null : { kind: 'reorder', id, toIndex: to };
}

// ---------------------------------------------------------------------------------------------------------------

export function Outline() {
  useSlashToSearch();
  const doc = useEditor((s) => s.doc);
  const device = useEditor((s) => s.device);
  const selection = useEditor((s) => s.selection);
  const flash = useEditor((s) => s.flash);
  const readOnly = useEditor((s) => !!s.versionPreview);
  const coarse = useMedia('(pointer: coarse)');

  const tree = useMemo(() => (doc ? buildOutline(doc, device, registryLookup) : []), [doc, device]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => flattenOutline(tree, collapsed), [tree, collapsed]);
  const index = useMemo(() => indexOutline(tree), [tree]);
  const selected = useMemo(() => new Set(selection.items), [selection.items]);

  const [focusId, setFocusId] = useState<string | null>(null);
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; el: HTMLElement } | null>(null);
  const [drop, setDrop] = useState<{ id: string; where: DropWhere } | null>(null);
  const dragSrc = useRef<OutlineNode | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLElement>());
  const refocus = useRef(false);

  const labels = useMemo(() => rows.map(nodeLabel), [rows]);
  const typeahead = useTypeahead(labels);

  const firstSelected = rows.find((r) => (r.kind === 'section' ? selection.section === r.id && !selection.items.length : selected.has(r.id)));
  const tabStop = focusId && index.has(focusId) && rows.some((r) => r.id === focusId) ? focusId : (firstSelected?.id ?? rows[0]?.id ?? null);

  // a selection made on the canvas: expand its parents and bring the row into view (not while typing here)
  useEffect(() => {
    const id = selection.items[0];
    if (!id) return;
    const hit = index.get(id);
    if (!hit) return;
    const parents: string[] = [];
    let p = hit.parent;
    while (p) {
      parents.push(p.id);
      p = index.get(p.id)?.parent ?? null;
    }
    if (parents.some((x) => collapsed.has(x))) {
      setCollapsed((c) => {
        const n = new Set(c);
        for (const x of parents) n.delete(x);
        return n;
      });
    }
    if (!treeRef.current?.contains(document.activeElement)) requestAnimationFrame(() => rowEls.current.get(id)?.scrollIntoView({ block: 'nearest' }));
  }, [selection.items, index]); // eslint-disable-line react-hooks/exhaustive-deps

  // after a keyboard move the row node may have been re-inserted: keep the focus on it
  useEffect(() => {
    if (!refocus.current || !focusId) return;
    refocus.current = false;
    const el = rowEls.current.get(focusId);
    if (el && document.activeElement !== el) el.focus({ preventScroll: false });
    el?.scrollIntoView({ block: 'nearest' });
  });

  const focusRow = useCallback((id: string | undefined) => {
    if (!id) return;
    setFocusId(id);
    const el = rowEls.current.get(id);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest' });
  }, []);

  const setRowEl = useCallback((id: string, el: HTMLElement | null) => {
    if (el) rowEls.current.set(id, el);
    else rowEls.current.delete(id);
  }, []);

  const toggleCollapsed = useCallback((id: string, open?: boolean) => {
    setCollapsed((c) => {
      const n = new Set(c);
      const isOpen = !n.has(id);
      if (open === undefined ? isOpen : !open) n.add(id);
      else n.delete(id);
      return n;
    });
  }, []);

  // ---- selection
  const selectNode = useCallback(
    (node: OutlineNode, mode: 'replace' | 'toggle' | 'range') => {
      const s = useEditor.getState();
      if (!s.doc) return;
      setAnchorId(mode === 'range' ? anchorId : node.id);
      if (node.kind === 'section') {
        s.select([], { section: node.id });
        revealOnCanvas(node.id);
        return;
      }
      if (mode === 'range' && anchorId) {
        const a = rows.findIndex((r) => r.id === anchorId);
        const b = rows.findIndex((r) => r.id === node.id);
        if (a >= 0 && b >= 0) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          const ids = rows.slice(lo, hi + 1).filter((r) => r.kind !== 'section' && (r.kind === 'member') === (node.kind === 'member')).map((r) => r.id);
          s.select(ids, { add: true });
          return;
        }
      }
      if (node.kind === 'member' && node.group) {
        // members are edited inside their group (§5.5)
        if (s.selection.enteredGroup !== node.group.id) s.enterGroup(node.group.id);
        s.select([node.id], mode === 'toggle' ? { toggle: true } : undefined);
      } else s.select([node.id], mode === 'toggle' ? { toggle: true } : undefined);
      if (mode === 'replace') revealOnCanvas(node.id);
    },
    [anchorId, rows],
  );

  const onRowClick = useCallback(
    (node: OutlineNode, e: MouseEvent) => {
      setFocusId(node.id);
      selectNode(node, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'replace');
    },
    [selectNode],
  );

  const onRowDoubleClick = useCallback((node: OutlineNode) => {
    const s = useEditor.getState();
    if (node.kind === 'group') s.enterGroup(node.id);
    else if (node.kind !== 'section' && !s.propertiesOpen) s.toggle('propertiesOpen');
  }, []);

  // ---- row actions (visibility, lock, menu)
  const toggleVisible = useCallback((node: OutlineNode) => {
    const s = useEditor.getState();
    if (!s.doc || s.versionPreview) return;
    if (node.kind === 'section') {
      const hiddenOn = node.section.hiddenOn ?? [];
      const next = node.hidden ? hiddenOn.filter((d) => d !== s.device) : [...hiddenOn, s.device];
      s.updateSection(node.id, { hiddenOn: next });
    } else if (node.kind === 'member' && node.group && node.hidden && !node.selfHidden) {
      // hidden because its group is hidden: show the group
      s.setVisibility([node.group.id], s.device, true);
    } else s.setVisibility([node.id], s.device, node.hidden);
    announce(node.hidden ? t('Shown on {device}.', { device: deviceName(s.device) }) : t('Hidden on {device}.', { device: deviceName(s.device) }));
  }, []);

  const toggleLock = useCallback((node: OutlineNode) => {
    const s = useEditor.getState();
    const it = node.item;
    if (!it || it.kind !== 'widget' || s.versionPreview) return;
    const name = itemName(it);
    s.updateWidget(it.id, { locked: !it.locked }, { name: it.locked ? t('Unlock ‘{name}’', { name }) : t('Lock ‘{name}’', { name }) });
    announce(it.locked ? t('Unlocked.') : t('Locked.'));
  }, []);

  const openMenu = useCallback((node: OutlineNode, el: HTMLElement) => setMenu({ id: node.id, el }), []);

  const menuItems = useMemo((): MenuEntry[] => {
    if (!menu || !doc) return [];
    const hit = index.get(menu.id);
    if (!hit) return [];
    const node = hit.node;
    const dev = deviceName(device);
    const items: MenuEntry[] = [];
    items.push({
      id: 'vis',
      label: node.hidden ? t('Show on {device}', { device: dev }) : t('Hide on {device}', { device: dev }),
      icon: node.hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />,
      disabled: readOnly,
      onSelect: () => toggleVisible(node),
    });
    if (node.item?.kind === 'widget') {
      const locked = !!(node.item as WidgetItem).locked;
      items.push({ id: 'lock', label: locked ? t('Unlock') : t('Lock'), icon: locked ? <LockOpen className="size-3.5" /> : <Lock className="size-3.5" />, disabled: readOnly, onSelect: () => toggleLock(node) });
    }
    items.push({ kind: 'separator', id: 's1' });
    items.push({ id: 'up', label: t('Move up'), hint: 'Alt+↑', disabled: readOnly, onSelect: () => stepMove(node, -1, tree) });
    items.push({ id: 'down', label: t('Move down'), hint: 'Alt+↓', disabled: readOnly, onSelect: () => stepMove(node, 1, tree) });
    if (node.kind === 'widget' || node.kind === 'group') {
      const others = doc.sections.filter((x) => x.id !== node.section.id);
      if (others.length) {
        items.push({ kind: 'heading', id: 'h-sec', label: t('Move to section') });
        for (const sec of others) items.push({ id: `sec-${sec.id}`, label: sec.title?.trim() || t('Untitled section'), disabled: readOnly, onSelect: () => moveItemsToSection(selected.has(node.id) ? [...selected] : [node.id], sec.id) });
      }
    }
    if (node.kind === 'widget' || node.kind === 'member') {
      // "Move to group ▸" (§5.5 membership): the selected widgets when this row is part of the selection
      const targets = groupTargets(doc, node.id);
      if (targets.length) {
        items.push({ kind: 'heading', id: 'h-grp', label: t('Move to group') });
        const ids = selected.has(node.id) ? [...selected] : [node.id];
        for (const g of targets) {
          const where = doc.sections.length > 1 ? doc.sections.find((x) => x.items.includes(g))?.title?.trim() || undefined : undefined;
          items.push({ id: `grp-${g.id}`, label: itemName(g), hint: where, disabled: readOnly, onSelect: () => useEditor.getState().moveToGroup(ids, g.id) });
        }
      }
    }
    if (node.kind === 'member') items.push({ id: 'out', label: t('Remove from group'), disabled: readOnly, onSelect: () => useEditor.getState().removeFromGroup([node.id]) });
    if (node.kind === 'group') items.push({ id: 'enter', label: t('Edit members'), hint: 'Enter', onSelect: () => useEditor.getState().enterGroup(node.id) });
    if (node.kind === 'section') {
      items.push({ kind: 'separator', id: 's2' });
      items.push({ id: 'add-sec', label: t('Add section below'), icon: <Plus className="size-3.5" />, disabled: readOnly, onSelect: () => useEditor.getState().addSection(node.id) });
    } else {
      items.push({ kind: 'separator', id: 's2' });
      items.push({ id: 'dup', label: t('Duplicate'), hint: 'Ctrl+D', disabled: readOnly, onSelect: () => useEditor.getState().duplicateItems([node.id]) });
      items.push({ id: 'del', label: t('Remove'), hint: 'Del', tone: 'danger', disabled: readOnly, onSelect: () => useEditor.getState().removeItems([node.id]) });
    }
    return items;
  }, [menu, doc, index, device, readOnly, tree, selected, toggleVisible, toggleLock]);

  // ---- keyboard (the tree owns its keys: data-cc-keys; editor commands are repeated here)
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = rows.findIndex((r) => r.id === tabStop);
    const node = rows[i];
    if (!node || e.nativeEvent.isComposing) return;
    if (e.ctrlKey && e.altKey && e.nativeEvent.getModifierState?.('AltGraph')) return;
    const s = useEditor.getState();
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    const consume = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const itemIds = () => (selected.has(node.id) ? [...selected] : node.kind === 'section' ? [] : [node.id]);

    if (e.altKey && !mod && (key === 'ArrowUp' || key === 'ArrowDown')) {
      consume();
      refocus.current = true;
      stepMove(node, key === 'ArrowUp' ? -1 : 1, tree);
      return;
    }
    if (mod) {
      // the editor's commands, repeated here because the tree owns its keys (data-cc-keys)
      const k = key.toLowerCase();
      const ids = itemIds();
      const run: (() => void) | null =
        k === 'z' && !e.shiftKey ? () => s.undo()
        : (k === 'z' && e.shiftKey) || k === 'y' ? () => s.redo()
        : k === 's' ? () => void s.saveNow()
        : k === 'd' && ids.length ? () => s.duplicateItems(ids)
        : k === 'c' && ids.length ? () => s.copy(ids)
        : k === 'x' && ids.length ? () => s.cut(ids)
        : k === 'v' ? () => s.paste(node.section.id)
        : k === 'a' ? () => s.selectAll(node.section.id)
        : k === 'g' && !e.shiftKey && ids.length > 1 ? () => s.group(ids)
        : k === 'g' && e.shiftKey && node.kind === 'group' ? () => s.ungroup(node.id)
        : null;
      if (run) {
        consume();
        run();
      }
      return;
    }
    switch (key) {
      case 'ArrowDown':
        consume();
        focusRow(rows[i + 1]?.id);
        return;
      case 'ArrowUp':
        consume();
        focusRow(rows[i - 1]?.id);
        return;
      case 'Home':
        consume();
        focusRow(rows[0]?.id);
        return;
      case 'End':
        consume();
        focusRow(rows[rows.length - 1]?.id);
        return;
      case 'ArrowRight':
        consume();
        if (node.children.length) {
          if (collapsed.has(node.id)) toggleCollapsed(node.id, true);
          else focusRow(node.children[0].id);
        }
        return;
      case 'ArrowLeft': {
        consume();
        if (node.children.length && !collapsed.has(node.id)) toggleCollapsed(node.id, false);
        else focusRow(index.get(node.id)?.parent?.id);
        return;
      }
      case 'Enter':
        consume();
        if (node.kind === 'group' && selected.has(node.id) && selection.items.length === 1) s.enterGroup(node.id);
        else selectNode(node, 'replace');
        return;
      case ' ':
        if (typeahead.pending()) break;
        consume();
        selectNode(node, e.shiftKey ? 'range' : 'toggle');
        return;
      case 'Delete':
      case 'Backspace':
        if (node.kind === 'section' || readOnly) return;
        consume();
        s.removeItems(itemIds());
        focusRow(rows[i + 1]?.id ?? rows[i - 1]?.id);
        return;
      case 'Escape':
        // a floating panel closes first (Esc order §5.7 rule 4): leave the key to the editor's Esc handler
        if (hasEscapeLayerAbove(ESC_PRIORITY.selection)) return;
        if (!selection.items.length && !selection.section) return;
        consume();
        s.select([], { section: null });
        return;
      case 'ContextMenu':
        consume();
        openMenu(node, rowEls.current.get(node.id) ?? (e.target as HTMLElement));
        return;
      case 'F10':
        if (!e.shiftKey) return;
        consume();
        openMenu(node, rowEls.current.get(node.id) ?? (e.target as HTMLElement));
        return;
      case '*': {
        consume();
        const parent = index.get(node.id)?.parent;
        const sibs = parent ? parent.children : tree;
        setCollapsed((c) => {
          const n = new Set(c);
          for (const x of sibs) n.delete(x.id);
          return n;
        });
        return;
      }
    }
    if (isPrintableKey(e)) {
      const j = typeahead.handle(key, i);
      if (j >= 0) {
        consume();
        focusRow(rows[j].id);
      }
    }
  };

  // ---- drag and drop of rows (fine pointer)
  const onDragStartRow = useCallback((node: OutlineNode, e: DragEvent<HTMLElement>) => {
    if (useEditor.getState().versionPreview) {
      e.preventDefault();
      return;
    }
    dragSrc.current = node;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(OUTLINE_MIME, node.id);
  }, []);

  const whereFor = (node: OutlineNode, e: DragEvent<HTMLElement>): DropWhere => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = (e.clientY - r.top) / Math.max(1, r.height);
    const src = dragSrc.current;
    if (node.kind === 'section' && src && src.kind !== 'section') return 'into';
    return f < 0.5 ? 'before' : 'after';
  };

  const onDragOverRow = useCallback(
    (node: OutlineNode, e: DragEvent<HTMLElement>) => {
      const src = dragSrc.current;
      const s = useEditor.getState();
      if (!src || !s.doc) return;
      const where = whereFor(node, e);
      const action = resolveDrop(s.doc, s.device, src, node, where, selected);
      if (!action) {
        if (drop) setDrop(null);
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (!drop || drop.id !== node.id || drop.where !== where) setDrop({ id: node.id, where });
    },
    [drop, selected],
  );

  const onDropRow = useCallback(
    (node: OutlineNode, e: DragEvent<HTMLElement>) => {
      const src = dragSrc.current;
      const s = useEditor.getState();
      setDrop(null);
      dragSrc.current = null;
      if (!src || !s.doc) return;
      e.preventDefault();
      const action = resolveDrop(s.doc, s.device, src, node, whereFor(node, e), selected);
      if (action) performDrop(action);
    },
    [selected],
  );

  const onDragEnd = useCallback(() => {
    dragSrc.current = null;
    setDrop(null);
  }, []);

  if (!doc) return <div className="cd-ol" />;

  const flashing = flash && Date.now() - flash.at < 1500 ? new Set(flash.ids) : null;
  const widgetCount = (n: OutlineNode) => n.section.items.reduce((k, it) => k + (it.kind === 'group' ? it.members.length : 1), 0);

  return (
    <div className="cd-ol" data-cd-panel="outline">
      <div
        ref={treeRef}
        className="cd-ol-tree"
        role="tree"
        aria-label={t('Outline')}
        aria-multiselectable="true"
        data-cc-keys
        onKeyDown={onKeyDown}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
        }}
      >
        {rows.map((node) => (
          <OutlineRow
            key={node.id}
            node={node}
            label={nodeLabel(node)}
            meta={node.kind === 'section' ? tn(widgetCount(node), '{n} widget', '{n} widgets') : node.kind === 'group' ? String((node.item as { members: unknown[] }).members.length) : null}
            expanded={node.children.length ? !collapsed.has(node.id) : undefined}
            selected={node.kind === 'section' ? selection.section === node.id && !selection.items.length : selected.has(node.id)}
            entered={node.kind === 'group' && selection.enteredGroup === node.id}
            tabbable={node.id === tabStop}
            flashKey={flashing?.has(node.id) ? flash!.at : null}
            drop={drop?.id === node.id ? drop.where : null}
            draggable={!coarse && !readOnly}
            readOnly={readOnly}
            device={device}
            menuOpen={menu?.id === node.id}
            setEl={setRowEl}
            onClick={onRowClick}
            onDoubleClick={onRowDoubleClick}
            onFocusRow={setFocusId}
            onToggle={toggleCollapsed}
            onVisible={toggleVisible}
            onLock={toggleLock}
            onMenu={openMenu}
            onDragStart={onDragStartRow}
            onDragOver={onDragOverRow}
            onDrop={onDropRow}
            onDragEnd={onDragEnd}
          />
        ))}
      </div>

      <div className="cd-ol-add">
        <Button variant="tertiary" size="sm" icon={<Plus className="size-3.5" />} disabled={readOnly} onClick={() => useEditor.getState().addSection(doc.sections[doc.sections.length - 1]?.id)}>
          {t('Add section')}
        </Button>
      </div>

      <div className="cd-lib-foot">
        <span className="truncate">
          {coarse ? t('Use ⋯ to move rows') : withKeys(t('Drag rows or press {keys} to reorder'), <Kbd>Alt+↑↓</Kbd>)}
        </span>
      </div>

      <Menu open={!!menu} onClose={() => setMenu(null)} anchor={menu?.el ?? null} items={menuItems} label={t('Item actions')} placement="bottom-end" width="13rem" />
      <LiveRegion />
    </div>
  );
}

function withKeys(text: string, keys: ReactNode): ReactNode {
  const i = text.indexOf('{keys}');
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      {keys}
      {text.slice(i + 6)}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------

interface RowProps {
  node: OutlineNode;
  label: string;
  meta: string | null;
  expanded: boolean | undefined;
  selected: boolean;
  entered: boolean;
  tabbable: boolean;
  flashKey: number | null;
  drop: DropWhere | null;
  draggable: boolean;
  readOnly: boolean;
  device: Device;
  menuOpen: boolean;
  setEl: (id: string, el: HTMLElement | null) => void;
  onClick: (n: OutlineNode, e: MouseEvent) => void;
  onDoubleClick: (n: OutlineNode) => void;
  onFocusRow: (id: string) => void;
  onToggle: (id: string, open?: boolean) => void;
  onVisible: (n: OutlineNode) => void;
  onLock: (n: OutlineNode) => void;
  onMenu: (n: OutlineNode, el: HTMLElement) => void;
  onDragStart: (n: OutlineNode, e: DragEvent<HTMLElement>) => void;
  onDragOver: (n: OutlineNode, e: DragEvent<HTMLElement>) => void;
  onDrop: (n: OutlineNode, e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}

const OutlineRow = memo(function OutlineRow(p: RowProps) {
  const { node } = p;
  const widget = node.item?.kind === 'widget' ? node.item : null;
  const def = widget ? getWidgetType(widget.type) : undefined;
  const Icon = node.kind === 'section' ? Rows3 : node.kind === 'group' ? GroupIcon : (def?.icon ?? CircleHelp);
  const locked = !!widget?.locked;
  const dev = deviceName(p.device);
  const stop = (e: MouseEvent) => e.stopPropagation();
  const ref = useCallback((el: HTMLDivElement | null) => p.setEl(node.id, el), [p.setEl, node.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const uid = useId();

  return (
    <div
      ref={ref}
      role="treeitem"
      aria-level={node.level}
      aria-posinset={node.pos}
      aria-setsize={node.size}
      aria-expanded={p.expanded}
      aria-selected={p.selected}
      aria-labelledby={`${uid}-l ${uid}-s`}
      tabIndex={p.tabbable ? 0 : -1}
      className="cd-ol-row"
      data-kind={node.kind}
      data-hidden={node.hidden ? '1' : undefined}
      data-entered={p.entered ? '1' : undefined}
      data-drop={p.drop ?? undefined}
      data-menu={p.menuOpen ? '1' : undefined}
      style={{ paddingLeft: `${0.375 + (node.level - 1) * 1}rem` }}
      draggable={p.draggable}
      onClick={(e) => p.onClick(node, e)}
      onDoubleClick={() => p.onDoubleClick(node)}
      onFocus={(e) => {
        if (e.target === e.currentTarget) p.onFocusRow(node.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        p.onMenu(node, e.currentTarget);
      }}
      onDragStart={(e) => p.onDragStart(node, e)}
      onDragOver={(e) => p.onDragOver(node, e)}
      onDrop={(e) => p.onDrop(node, e)}
      onDragEnd={p.onDragEnd}
    >
      {p.flashKey !== null && <span key={p.flashKey} className="cd-ol-flash" aria-hidden />}
      <span
        className="cd-ol-chev"
        data-open={p.expanded ? '1' : undefined}
        aria-hidden
        onClick={(e) => {
          if (p.expanded === undefined) return;
          e.stopPropagation();
          p.onToggle(node.id);
        }}
      >
        {p.expanded !== undefined && <ChevronRight className="size-3" />}
      </span>
      <Icon className="cd-ol-icon" aria-hidden />
      <span className="cd-ol-label" id={`${uid}-l`}>
        {p.label}
      </span>
      {p.meta && (
        <span className="cd-ol-meta" aria-hidden>
          {p.meta}
        </span>
      )}
      <span className="cd-ol-marks" id={`${uid}-s`}>
        {p.entered && <span className="sr-only">, {t('editing members')}</span>}
        {widget && def && <Unavailable widget={widget} />}
        {locked && (
          <>
            <Lock className="cd-ol-mark" aria-hidden />
            <span className="sr-only">, {t('Locked')}</span>
          </>
        )}
        {node.hidden && (
          <>
            <EyeOff className="cd-ol-mark" aria-hidden />
            <span className="sr-only">, {t('Hidden on {device}', { device: dev })}</span>
          </>
        )}
      </span>
      <span className="cd-ol-actions" onClick={stop} onDoubleClick={stop}>
        <button type="button" tabIndex={-1} className="cd-ol-btn" disabled={p.readOnly} aria-label={node.hidden ? t('Show on {device}', { device: dev }) : t('Hide on {device}', { device: dev })} title={node.hidden ? t('Show on {device}', { device: dev }) : t('Hide on {device}', { device: dev })} onClick={() => p.onVisible(node)}>
          {node.hidden ? <EyeOff /> : <Eye />}
        </button>
        {widget && (
          <button type="button" tabIndex={-1} className="cd-ol-btn" disabled={p.readOnly} aria-label={locked ? t('Unlock') : t('Lock')} title={locked ? t('Unlock') : t('Lock')} onClick={() => p.onLock(node)}>
            {locked ? <Lock /> : <LockOpen />}
          </button>
        )}
        <button type="button" tabIndex={-1} className="cd-ol-btn" aria-label={t('More')} title={t('More')} aria-haspopup="menu" aria-expanded={p.menuOpen} onClick={(e) => p.onMenu(node, e.currentTarget)}>
          <Ellipsis />
        </button>
      </span>
    </div>
  );
});

/** circle-slash for widgets whose source is unavailable on this server (§5.3). */
function Unavailable({ widget }: { widget: WidgetItem }) {
  const def = getWidgetType(widget.type);
  const settings = useMemo(() => ({ ...(widgetTypeDefaults(widget.type)?.settings ?? {}), ...widget.settings }), [widget.type, widget.settings]);
  const a = useAvailability(def, settings, widget.variant ?? def?.variants[0]?.value ?? '');
  if (!countsAsUnavailable(a)) return null;
  return (
    <>
      <CircleSlash className="cd-ol-mark" aria-hidden />
      <span className="sr-only">, {t('Unavailable on this server')}</span>
    </>
  );
}
