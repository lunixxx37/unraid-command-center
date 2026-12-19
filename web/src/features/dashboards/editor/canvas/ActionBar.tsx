// Action bars of the chrome layer (spec §5.4.2): the bar of a single selection (name · Move · Duplicate ·
// Visible on · ⋯ · Remove) and the shared bar of a multi-selection (Duplicate · Group · Align top / left ·
// Same height / width · Remove). Above the top right corner; flips below when the item touches the top of the
// visible stage. App tokens only (outside the dashboard theme and zoom).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlignStartHorizontal,
  AlignStartVertical,
  ClipboardPaste,
  Copy,
  Ellipsis,
  FolderInput,
  GripVertical,
  Group,
  Lock,
  Monitor,
  Paintbrush,
  ScanEye,
  Smartphone,
  StretchHorizontal,
  StretchVertical,
  Tablet,
  Trash2,
  Ungroup,
} from 'lucide-react';
import { t } from '@/i18n';
import { IconButton } from '@/components/ui/controls';
import { Menu, type MenuEntry } from '@/components/ui/Menu';
import { Popover } from '@/components/ui/Popover';
import { DEVICES, type DashboardDoc, type Device, type ItemId } from '../../model/types';
import * as ops from '../ops';
import { itemName, registryLookup, useEditor } from '../store';
import { actionBarPlacement, type R } from './geometry';
import { canGroup, sameGrid, visibleOn, type IndexEntry } from './items';
import { moveSelection, removeSelection, toggleGrab, cancelGrab, isGrabbing } from './keyboard';
import { useCanvasView } from './view';

const DEVICE_ICON = { desktop: Monitor, tablet: Tablet, mobile: Smartphone } as const;
const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };

/** Pointer handling of the Move grip (mouse: real grid drag; touch / pen: cell steps). Provided by the canvas. */
export interface GripHandlers {
  onGripPointerDown: (id: ItemId, e: ReactPointerEvent<HTMLElement>) => void;
}

function useBarPlacement(rect: R, viewTop: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 220, h: 30 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (Math.abs(w - size.w) > 0.5 || Math.abs(h - size.h) > 0.5) setSize({ w, h });
  });
  const place = actionBarPlacement(rect, size.w, size.h, viewTop);
  return { ref, place };
}

/** Opens the bar's ⋯ menu when the canvas asks for it (Shift+F10, right click). */
function useMenuRequest(open: (point: { x: number; y: number } | null) => void) {
  const req = useCanvasView((s) => s.menuRequest);
  const seen = useRef(-1);
  useEffect(() => {
    if (!req || req.n === seen.current) return;
    // a request made just before this bar mounted (right click on an unselected item) still opens it
    const stale = seen.current === -1 && Date.now() - req.at > 400;
    seen.current = req.n;
    if (!stale) open(req.point);
  }, [req, open]);
}

// ---------------------------------------------------------------------------------------------------------------
// Single selection

export interface ActionBarProps extends GripHandlers {
  rect: R;
  viewTop: number;
  entry: IndexEntry;
  doc: DashboardDoc;
}

export function ActionBar({ rect, viewTop, entry, doc, onGripPointerDown }: ActionBarProps) {
  const { ref, place } = useBarPlacement(rect, viewTop);
  const item = entry.item;
  const id = item.id;
  const name = itemName(item);
  const moreRef = useRef<HTMLButtonElement>(null);
  const visRef = useRef<HTMLButtonElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<'more' | 'sections' | 'groups' | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [visOpen, setVisOpen] = useState(false);
  const styleClip = useEditor((s) => s.styleClipboard);
  const grabbing = useCanvasView((s) => !!s.grab);

  const openAt = useMemo(
    () => (point: { x: number; y: number } | null) => {
      setMenuPoint(point);
      setMenu('more');
    },
    [],
  );
  useMenuRequest(openAt);

  const vis = useMemo(() => visibleOn(doc, id, registryLookup), [doc, id]);
  const allVisible = DEVICES.every((d) => vis[d]);
  const isWidget = item.kind === 'widget';
  const locked = isWidget && !!item.locked;

  const items = useMemo<MenuEntry[]>(() => {
    const s = useEditor.getState();
    const out: MenuEntry[] = [];
    out.push({ id: 'copy-style', label: t('Copy style'), icon: <Paintbrush />, hint: 'Ctrl Alt C', onSelect: () => s.copyStyle(id) });
    out.push({ id: 'paste-style', label: t('Paste style'), icon: <ClipboardPaste />, hint: 'Ctrl Alt V', disabled: !styleClip, onSelect: () => s.pasteStyle([id]) });
    out.push({ kind: 'separator', id: 'sep1' });
    if (!entry.group) out.push({ id: 'move-section', label: t('Move to section…'), icon: <FolderInput />, disabled: doc.sections.length < 2, onSelect: () => setTimeout(() => setMenu('sections'), 0) });
    if (item.kind === 'group') out.push({ id: 'ungroup', label: t('Ungroup'), icon: <Ungroup />, hint: 'Ctrl Shift G', onSelect: () => s.ungroup(id) });
    if (isWidget) out.push({ id: 'move-group', label: t('Move to group…'), icon: <Group />, disabled: !ops.groupTargets(doc, id).length, onSelect: () => setTimeout(() => setMenu('groups'), 0) });
    if (entry.group) out.push({ id: 'remove-from-group', label: t('Remove from group'), icon: <Ungroup />, onSelect: () => s.removeFromGroup([id]) });
    if (isWidget)
      out.push({
        id: 'lock',
        label: t('Lock position'),
        icon: <Lock />,
        checked: locked,
        onSelect: () => s.updateWidget(id, { locked: !locked }, { name: locked ? t('Unlock ‘{name}’', { name }) : t('Lock ‘{name}’', { name }) }),
      });
    out.push({
      id: 'bring',
      label: t('Bring into view on other devices'),
      icon: <ScanEye />,
      disabled: allVisible,
      onSelect: () =>
        s.apply(t('Show ‘{name}’ on every device', { name }), (d) => DEVICES.reduce((acc, dev) => (vis[dev] ? acc : ops.setVisibility(acc, [id], dev, true, { lookup: registryLookup })), d), { select: [id] }),
    });
    out.push({ kind: 'separator', id: 'sep2' });
    out.push({ id: 'remove', label: t('Remove'), icon: <Trash2 />, hint: 'Del', tone: 'danger', onSelect: () => removeSelection() });
    return out;
  }, [styleClip, entry.group, doc, item.kind, id, isWidget, locked, name, allVisible, vis]);

  // "Move to group ▸" (§5.5 membership): every other group of the dashboard; the section is the hint
  const groupItemsMenu = useMemo<MenuEntry[]>(() => {
    const out: MenuEntry[] = [{ kind: 'heading', id: 'h', label: t('Move to group') }];
    if (!isWidget) return out;
    const targets = new Set(ops.groupTargets(doc, id).map((g) => g.id));
    doc.sections.forEach((sec, si) => {
      let n = 0;
      for (const g of sec.items) {
        if (g.kind !== 'group') continue;
        n++;
        if (!targets.has(g.id)) continue;
        const label = g.label?.trim() || t('Group {n}', { n });
        out.push({ id: g.id, label, hint: doc.sections.length > 1 ? sec.title?.trim() || t('Section {n}', { n: si + 1 }) : undefined, onSelect: () => useEditor.getState().moveToGroup([id], g.id) });
      }
    });
    return out;
  }, [doc, id, isWidget]);

  const sectionItems = useMemo<MenuEntry[]>(() => {
    const s = useEditor.getState();
    const out: MenuEntry[] = [{ kind: 'heading', id: 'h', label: t('Move to section') }];
    doc.sections.forEach((sec, i) => {
      const label = sec.title?.trim() || t('Section {n}', { n: i + 1 });
      out.push({ id: sec.id, label, checked: sec.id === entry.section.id, disabled: sec.id === entry.section.id, onSelect: () => s.moveToSection([id], sec.id) });
    });
    return out;
  }, [doc.sections, entry.section.id, id]);

  const menuAnchor = menuPoint ? anchorRef : moreRef;

  return (
    <div ref={ref} className="cdc-abar cdc-ui" style={{ left: place.x, top: place.y }} role="group" aria-label={t('Actions for ‘{name}’', { name })} data-cdc-ui="">
      <span className="cdc-abar-name" title={name}>
        <span>{name}</span>
      </span>
      {!locked && (
        <button
          type="button"
          className="cc-iconbtn cdc-abar-grip"
          aria-label={grabbing ? t('Drop') : t('Move')}
          aria-pressed={grabbing}
          title={t('Move')}
          data-cc-keys=""
          onPointerDown={(e) => onGripPointerDown(id, e)}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              toggleGrab();
            } else if (e.key === 'Escape' && isGrabbing()) {
              e.preventDefault();
              e.stopPropagation();
              cancelGrab();
            } else if (e.key.startsWith('Arrow')) {
              e.preventDefault();
              e.stopPropagation();
              const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
              const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
              moveSelection(dx, dy);
            }
          }}
        >
          <GripVertical aria-hidden />
        </button>
      )}
      <IconButton label={t('Duplicate')} onClick={() => useEditor.getState().duplicateItems([id])}>
        <Copy aria-hidden />
      </IconButton>
      <button ref={visRef} type="button" className="cc-iconbtn" aria-label={t('Visible on')} title={t('Visible on')} aria-haspopup="dialog" aria-expanded={visOpen} data-active={visOpen ? '1' : undefined} onClick={() => setVisOpen((o) => !o)}>
        <Monitor aria-hidden />
      </button>
      <button
        ref={moreRef}
        type="button"
        className="cc-iconbtn"
        aria-label={t('More')}
        title={t('More')}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        data-active={menu ? '1' : undefined}
        onClick={() => {
          setMenuPoint(null);
          setMenu((m) => (m ? null : 'more'));
        }}
      >
        <Ellipsis aria-hidden />
      </button>
      <IconButton label={t('Remove')} className="cdc-abar-remove" tone="danger" onClick={() => removeSelection()}>
        <Trash2 aria-hidden />
      </IconButton>
      <div ref={anchorRef} className="cdc-anchor" style={menuPoint ? { left: menuPoint.x, top: menuPoint.y } : undefined} aria-hidden />
      <Menu open={menu === 'more'} onClose={() => setMenu((m) => (m === 'more' ? null : m))} anchor={menuAnchor} items={items} label={t('More actions for ‘{name}’', { name })} placement="bottom-end" width="14rem" />
      <Menu open={menu === 'sections'} onClose={() => setMenu(null)} anchor={menuAnchor} items={sectionItems} label={t('Move to section')} placement="bottom-end" width="12rem" />
      <Menu open={menu === 'groups'} onClose={() => setMenu(null)} anchor={menuAnchor} items={groupItemsMenu} label={t('Move to group')} placement="bottom-end" width="14rem" />
      <Popover open={visOpen} onClose={() => setVisOpen(false)} anchor={visRef} placement="bottom-end" role="dialog" label={t('Visible on')}>
        <div className="cdc-vis">
          <span className="cdc-vis-title">{t('Visible on')}</span>
          <div className="cdc-vis-row">
            {DEVICES.map((d) => {
              const Icon = DEVICE_ICON[d];
              return (
                <button key={d} type="button" className="cdc-vis-btn" aria-pressed={vis[d]} onClick={() => useEditor.getState().setVisibility([id], d, !vis[d])}>
                  <Icon aria-hidden />
                  {t(DEVICE_LABEL[d])}
                </button>
              );
            })}
          </div>
        </div>
      </Popover>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Multi-selection

export interface MultiBarProps {
  rect: R;
  viewTop: number;
  ids: ItemId[];
  index: ReadonlyMap<ItemId, IndexEntry>;
}

export function MultiBar({ rect, viewTop, ids, index }: MultiBarProps) {
  const { ref, place } = useBarPlacement(rect, viewTop);
  const moreRef = useRef<HTMLButtonElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const groupable = canGroup(index, ids);
  const aligned = sameGrid(index, ids);
  const s = useEditor.getState;

  const openAt = useMemo(
    () => (point: { x: number; y: number } | null) => {
      setMenuPoint(point);
      setMenuOpen(true);
    },
    [],
  );
  useMenuRequest(openAt);

  const items = useMemo<MenuEntry[]>(() => {
    const st = useEditor.getState();
    return [
      { id: 'dup', label: t('Duplicate'), icon: <Copy />, hint: 'Ctrl D', onSelect: () => st.duplicateItems(ids) },
      { id: 'group', label: t('Group'), icon: <Group />, hint: 'Ctrl G', disabled: !groupable, onSelect: () => st.group(ids) },
      { kind: 'separator', id: 's1' },
      { id: 'top', label: t('Align top'), icon: <AlignStartHorizontal />, disabled: !aligned, onSelect: () => st.align(ids, 'top') },
      { id: 'left', label: t('Align left'), icon: <AlignStartVertical />, disabled: !aligned, onSelect: () => st.align(ids, 'left') },
      { id: 'sh', label: t('Same height'), icon: <StretchVertical />, disabled: !aligned, onSelect: () => st.align(ids, 'same-height') },
      { id: 'sw', label: t('Same width'), icon: <StretchHorizontal />, disabled: !aligned, onSelect: () => st.align(ids, 'same-width') },
      { kind: 'separator', id: 's2' },
      { id: 'paste-style', label: t('Paste style'), icon: <ClipboardPaste />, hint: 'Ctrl Alt V', disabled: !st.styleClipboard, onSelect: () => st.pasteStyle(ids) },
      { id: 'remove', label: t('Remove'), icon: <Trash2 />, hint: 'Del', tone: 'danger', onSelect: () => removeSelection() },
    ];
  }, [ids, groupable, aligned]);

  const groupHint = groupable ? t('Group') : t('Only widgets of one section can be grouped');
  const alignHint = (label: string) => (aligned ? label : t('Only items of one grid can be aligned'));

  return (
    <div ref={ref} className="cdc-abar cdc-ui" style={{ left: place.x, top: place.y }} role="group" aria-label={t('Actions for {n} selected items', { n: ids.length })} data-cdc-ui="">
      <IconButton label={t('Duplicate')} onClick={() => s().duplicateItems(ids)}>
        <Copy aria-hidden />
      </IconButton>
      <IconButton label={groupHint} disabled={!groupable} onClick={() => s().group(ids)}>
        <Group aria-hidden />
      </IconButton>
      <span className="cdc-abar-sep" aria-hidden />
      <IconButton label={alignHint(t('Align top'))} disabled={!aligned} onClick={() => s().align(ids, 'top')}>
        <AlignStartHorizontal aria-hidden />
      </IconButton>
      <IconButton label={alignHint(t('Align left'))} disabled={!aligned} onClick={() => s().align(ids, 'left')}>
        <AlignStartVertical aria-hidden />
      </IconButton>
      <IconButton label={alignHint(t('Same height'))} disabled={!aligned} onClick={() => s().align(ids, 'same-height')}>
        <StretchVertical aria-hidden />
      </IconButton>
      <IconButton label={alignHint(t('Same width'))} disabled={!aligned} onClick={() => s().align(ids, 'same-width')}>
        <StretchHorizontal aria-hidden />
      </IconButton>
      <span className="cdc-abar-sep" aria-hidden />
      <button ref={moreRef} type="button" className="cc-iconbtn" aria-label={t('More')} title={t('More')} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => { setMenuPoint(null); setMenuOpen((o) => !o); }}>
        <Ellipsis aria-hidden />
      </button>
      <IconButton label={t('Remove')} className="cdc-abar-remove" tone="danger" onClick={() => removeSelection()}>
        <Trash2 aria-hidden />
      </IconButton>
      <div ref={anchorRef} className="cdc-anchor" style={menuPoint ? { left: menuPoint.x, top: menuPoint.y } : undefined} aria-hidden />
      <Menu open={menuOpen} onClose={() => setMenuOpen(false)} anchor={menuPoint ? anchorRef : moreRef} items={items} label={t('Actions for {n} selected items', { n: ids.length })} placement="bottom-end" width="13rem" />
    </div>
  );
}

