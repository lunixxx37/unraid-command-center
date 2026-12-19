// The chrome layer of the editor canvas (spec §5.4.3). An absolutely positioned sibling of the sheet inside the
// scrolling stage, outside the element that carries the dashboard theme and outside the zoomed element: it uses
// app tokens and stays at 100 % size at every zoom level (an 11 px tag is 11 px at 55 %). Positions come from
// measured rectangles (measure.ts). It ignores pointer events except on the action bar, the tags that are
// buttons and the section additions (.cdc-ui).
//
// Drawn here: sheet outline and shadow, grid overlay, fold guide, hover outline + type tag, selection outline +
// glow + 8 visible handles (the real hit areas are the grid library's invisible handles), size tag, action bar,
// multi-selection box with its shared bar, drop-target block from the invisible placeholder with its position
// tag and invalid state, origin ghost, smart guides, section header additions, insertion lines, marquee,
// outline flashes, lock and "New on <device>" tags, focus ring.

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Ban, Lock } from 'lucide-react';
import { t, tn } from '@/i18n';
import type { DashboardDoc, Device, DeviceLayout, ItemId } from '../../model/types';
import { LIMITS } from '../../model/types';
import { minWidthOn } from '../ops';
import { registryLookup, useEditor } from '../store';
import { ActionBar, MultiBar, type GripHandlers } from './ActionBar';
import { bottom, cellOf, columnBands, gridMetrics, right, smartGuides, union, type R } from './geometry';
import type { IndexEntry } from './items';
import { typeLabel } from './items';
import type { CanvasMeasure, MeasureSnapshot } from './measure';
import { AddSectionButton, SectionChrome } from './SectionChrome';
import { useCanvasView } from './view';

const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
const ALL_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
const MOBILE_HANDLES = ['s', 'e', 'w'] as const;
const FOLD_RATIO = { '16:9': 9 / 16, '16:10': 10 / 16, '21:9': 9 / 21 } as const;

export interface ChromeLayerProps {
  measure: CanvasMeasure;
  /** document shown on the canvas (keyboard-drag preview included) */
  doc: DashboardDoc;
  /** effective layout of the edited device */
  layout: DeviceLayout;
  index: ReadonlyMap<ItemId, IndexEntry>;
  device: Device;
  /** display factor z of the sheet (= editor zoom; the size scale is presentation-only, §6.3) */
  z: number;
  /** sheet width of the device in the editor (fold guide) */
  deviceWidth: number;
  editorZoom: number;
  /** grid metrics in sheet px */
  rowPx: number;
  gapPx: number;
  outerPx: number;
  /** height of a group's owner bracket in sheet px */
  bracketPx: number;
  /** selection chrome (Build mode, not in Preview / version preview) */
  build: boolean;
  blank: boolean;
  marquee: R | null;
  focus: { id: ItemId; visible: boolean } | null;
  /** insertion line between sections (section reorder or library drop into a new section) */
  insertion: { y: number; label: boolean } | null;
  onSectionInsertion: (line: { y: number } | null) => void;
  contentEl: () => HTMLElement | null;
  onGripPointerDown: GripHandlers['onGripPointerDown'];
}

function grow(r: R, d: number): R {
  return { x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d };
}

const box = (r: R) => ({ left: r.x, top: r.y, width: r.w, height: r.h });

/** Re-render once when a timed hint (size limit, lock flash) expires. */
function useExpiry(at: number | null | undefined, ms: number) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!at) return;
    const left = at + ms - Date.now();
    if (left <= 0) return;
    const id = setTimeout(() => force((n) => n + 1), left + 16);
    return () => clearTimeout(id);
  }, [at, ms]);
}

export function ChromeLayer(p: ChromeLayerProps) {
  const snap: MeasureSnapshot = useSyncExternalStore(p.measure.subscribe, p.measure.getSnapshot, p.measure.getSnapshot);
  const selection = useEditor((s) => s.selection);
  const gridPinned = useEditor((s) => s.gridOverlay);
  const dragType = useEditor((s) => s.dragType);
  const storeFlash = useEditor((s) => s.flash);
  const hover = useCanvasView((s) => s.hover);
  const hoverSection = useCanvasView((s) => s.hoverSection);
  const op = useCanvasView((s) => s.op);
  const lockFlash = useCanvasView((s) => s.lockFlash);
  const localFlash = useCanvasView((s) => s.localFlash);
  const grab = useCanvasView((s) => s.grab);
  useExpiry(op?.limit?.at, 1200);
  useExpiry(lockFlash?.at, 700);

  const { doc, layout, index, device, z, build } = p;
  const now = Date.now();
  const nodes: React.ReactNode[] = [];
  const sectionById = new Map(snap.sections.map((s) => [s.id, s]));

  /** grid rect and metrics of a grid id (section or group) */
  const gridOf = (gridId: string): { rect: R; cols: number; rowPx: number } | null => {
    const sec = sectionById.get(gridId);
    if (sec) return { rect: sec.grid, cols: doc.cols[device], rowPx: p.rowPx };
    const g = snap.groupGrids.get(gridId);
    const ge = layout[gridId];
    const gi = index.get(gridId)?.item;
    if (!g || !ge || gi?.kind !== 'group') return null;
    // nested rows share the group height minus the bracket (same rule as render/GroupView)
    const bracket = gi.bracket !== false ? p.bracketPx : 0;
    const heightPx = ge.h * p.rowPx + Math.max(0, ge.h - 1) * p.gapPx;
    const rowPx = Math.max(4, (heightPx - bracket - p.gapPx * Math.max(0, ge.h - 1)) / Math.max(1, ge.h));
    return { rect: g, cols: ge.w, rowPx };
  };
  const containerKey = (id: ItemId): string | null => {
    const e = index.get(id);
    return e ? (e.group ? e.group.id : e.section.id) : null;
  };

  // ---- sheet outline and shadow ------------------------------------------------------------------------
  if (snap.sheet) nodes.push(<div key="sheet" className="cdc-sheetframe" style={box(snap.sheet)} aria-hidden />);

  // ---- grid overlay (while dragging / resizing / dropping, or pinned with G) -------------------------------
  const overlay = build && (gridPinned || !!op || !!dragType || p.blank);
  if (overlay) {
    const grids: { key: string; rect: R; cols: number; rowPx: number }[] = [];
    if (p.blank && snap.sheet) {
      const o = p.outerPx * z;
      grids.push({ key: 'blank', rect: { x: snap.sheet.x + o, y: snap.sheet.y + o, w: snap.sheet.w - 2 * o, h: snap.sheet.h - 2 * o }, cols: doc.cols[device], rowPx: p.rowPx });
    } else for (const s of snap.sections) if (s.grid.h > 0) grids.push({ key: s.id, rect: s.grid, cols: doc.cols[device], rowPx: p.rowPx });
    const eg = selection.enteredGroup;
    if (eg) {
      const g = gridOf(eg);
      if (g) grids.push({ key: eg, ...g });
    }
    for (const g of grids) {
      const m = gridMetrics(g.rect, g.cols, g.rowPx, p.gapPx, z);
      const pitch = m.rowH + m.gap;
      const lineAt = Math.max(0, pitch - m.gap / 2);
      nodes.push(
        <div key={`ov-${g.key}`} className="cdc-gridov" style={box(g.rect)} aria-hidden>
          {columnBands(m).map((b, i) => (
            <i key={i} className="cdc-gridov-col" style={{ left: b.x, width: b.w }} />
          ))}
          <i
            className="cdc-gridov-rows"
            style={{
              backgroundImage: `linear-gradient(to bottom, transparent ${lineAt - 0.5}px, var(--cc-line-1) ${lineAt - 0.5}px, var(--cc-line-1) ${lineAt + 0.5}px, transparent ${lineAt + 0.5}px)`,
              backgroundSize: `100% ${pitch}px`,
            }}
          />
        </div>,
      );
    }
  }

  // ---- fold guide (§6.3: logical Desktop width ÷ size scale × aspect ratio) ---------------------------------
  const fold = doc.design.foldGuide;
  if (fold !== 'off' && device === 'desktop' && snap.sheet) {
    // presentation lays the sheet out at the logical width 1280 ÷ size scale; rows are rem, so the fold sits at
    // that width × ratio in sheet px, displayed at the editor zoom
    const scale = Number(doc.design.sizeScale) > 0 ? Number(doc.design.sizeScale) : 1;
    const y = snap.sheet.y + (p.deviceWidth / scale) * FOLD_RATIO[fold] * p.editorZoom;
    if (y < bottom(snap.sheet))
      nodes.push(
        <div key="fold" className="cdc-fold" style={{ left: snap.sheet.x, top: y, width: snap.sheet.w }} title={t('{ratio} fold: everything above fits one screen in presentation mode', { ratio: fold })} aria-hidden>
          <span className="cdc-fold-label">{t('{ratio} fold', { ratio: fold })}</span>
        </div>,
      );
  }

  if (build) {
    // ---- section selection / library drop section ---------------------------------------------------------
    if (selection.section && !selection.items.length) {
      const s = sectionById.get(selection.section);
      if (s) nodes.push(<div key="secsel" className="cdc-secsel" style={box(grow(s.section, 6))} aria-hidden />);
    }
    const ph = snap.placeholder;
    if (dragType && ph && !op) {
      const s = sectionById.get(ph.grid);
      if (s) nodes.push(<div key="dropsec" className="cdc-dropsec" style={box(grow(s.grid, 4))} aria-hidden />);
    }

    // ---- drag / resize / drop feedback ------------------------------------------------------------------
    if (op?.kind === 'drag' && op.origin) nodes.push(<div key="ghost" className="cdc-ghost" style={{ ...box(op.origin), borderRadius: doc.design.radius * z }} aria-hidden />);
    if (ph && (op || dragType)) {
      const g = gridOf(ph.grid);
      let cell: { x: number; y: number } | null = null;
      let invalid = false;
      // the tag reads the snapped target (the placeholder), which already includes auto-arrange compaction
      const live = op?.id ? op.live?.[op.id] : undefined;
      const gm = g ? gridMetrics(g.rect, g.cols, g.rowPx, p.gapPx, z) : null;
      if (g && gm) cell = cellOf(ph.rect, g.rect, gm);
      else if (live) cell = { x: live.x, y: live.y };
      // free placement: the pointer is over occupied cells when the target stays elsewhere
      if (op?.kind === 'drag' && !doc.autoArrange && g && gm && snap.dragging && cell) {
        const under = cellOf(snap.dragging.rect, g.rect, gm);
        invalid = under.x !== cell.x || under.y !== cell.y;
      }
      if (op?.kind !== 'resize') {
        nodes.push(
          <div key="drop" className="cdc-drop" data-invalid={invalid ? '1' : undefined} style={{ ...box(ph.rect), borderRadius: doc.design.radius * z }} aria-hidden>
            {invalid && <Ban />}
          </div>,
        );
        if (cell)
          nodes.push(
            <span key="droptag" className="cdc-tag cdc-tag-drop" data-invalid={invalid ? '1' : undefined} style={{ left: ph.rect.x + 6, top: ph.rect.y + 6 }} aria-hidden>
              {invalid ? t('No room here') : t('col {x} · row {y}', { x: cell.x + 1, y: cell.y + 1 })}
            </span>,
          );
      }
      // smart guides: edges of the snapped rectangle that line up with siblings in the same grid
      const siblings: R[] = [];
      for (const [id, r] of snap.items) {
        if (id === op?.id) continue;
        const k = containerKey(id);
        if (k === ph.grid) siblings.push(r);
      }
      smartGuides(ph.rect, siblings).forEach((gd, i) =>
        nodes.push(
          <i
            key={`guide-${i}`}
            className="cdc-guide"
            data-axis={gd.axis}
            style={gd.axis === 'x' ? { left: gd.at - 0.5, top: gd.from, width: 1, height: gd.to - gd.from } : { left: gd.from, top: gd.at - 0.5, width: gd.to - gd.from, height: 1 }}
            aria-hidden
          />,
        ),
      );
    }

    // ---- hover outline + type tag -------------------------------------------------------------------------
    const selected = selection.items.filter((id) => snap.items.has(id));
    const hoverEntry = hover ? index.get(hover) : undefined;
    const hoverRect = hover ? snap.items.get(hover) : undefined;
    if (hover && hoverEntry && hoverRect && !op && !p.marquee && !selection.items.includes(hover)) {
      nodes.push(<div key="hover" className="cdc-hover" style={box(grow(hoverRect, 2))} aria-hidden />);
      nodes.push(
        <span key="typetag" className="cdc-tag cdc-tag-type" style={{ left: right(hoverRect) + 3, top: hoverRect.y - 23, transform: 'translateX(-100%)' }} aria-hidden>
          {typeLabel(hoverEntry.item)}
        </span>,
      );
    }

    // ---- selection ---------------------------------------------------------------------------------------
    const multi = selected.length > 1;
    for (const id of selected) {
      const r = snap.items.get(id)!;
      nodes.push(<div key={`sel-${id}`} className="cdc-sel" data-multi={multi ? '1' : undefined} style={box(grow(r, 2))} aria-hidden />);
    }
    if (multi) {
      const bb = union(selected.map((id) => snap.items.get(id)!));
      if (bb) {
        const b = grow(bb, 8);
        nodes.push(<div key="multibox" className="cdc-multibox" style={box(b)} aria-hidden />);
        nodes.push(
          <span key="multicount" className="cdc-tag cdc-tag-count" style={{ left: b.x, top: b.y - 23 }} aria-hidden>
            {tn(selected.length, '{n} selected', '{n} selected')}
          </span>,
        );
        if (!op && !p.marquee) nodes.push(<MultiBar key="multibar" rect={b} viewTop={snap.view.top} ids={selected} index={index} />);
      }
    }

    // ---- flashes (just added / duplicated / pasted, §5.4.2: 600 ms) ---------------------------------------
    for (const f of [storeFlash, localFlash]) {
      if (!f || now - f.at > 1500) continue;
      for (const id of f.ids) {
        const r = snap.items.get(id);
        if (r) nodes.push(<div key={`flash-${id}-${f.at}`} className="cdc-flash" style={box(grow(r, 2))} aria-hidden />);
      }
    }

    // ---- focus ring (focus and selection can sit on different widgets) ------------------------------------
    if (p.focus?.visible) {
      const r = snap.items.get(p.focus.id);
      if (r) nodes.push(<div key="focus" className="cdc-focus" style={box(grow(r, selection.items.includes(p.focus.id) ? 5 : 2))} aria-hidden />);
    }

    // ---- lock and "New on <device>" tags -------------------------------------------------------------------
    for (const [id, r] of snap.items) {
      const e = index.get(id);
      if (!e) continue;
      let y = r.y + 6;
      const locked = e.item.kind === 'widget' && !!e.item.locked;
      const flashing = lockFlash?.id === id && now - lockFlash.at < 700;
      if (locked && (selection.items.includes(id) || hover === id || flashing)) {
        nodes.push(
          <span key={`lock-${id}`} className="cdc-tag cdc-tag-lock" data-flash={flashing ? '1' : undefined} style={{ left: r.x + 6, top: y }} aria-hidden>
            <Lock />
            {t('Locked')}
          </span>,
        );
        y += 22;
      }
      if (device !== 'desktop' && layout[id]?.isNew) {
        nodes.push(
          <span key={`new-${id}`} className="cdc-tag cdc-tag-new" style={{ left: r.x + 6, top: y }} aria-hidden>
            {t('New on {device}', { device: t(DEVICE_LABEL[device]) })}
          </span>,
        );
      }
    }

    // ---- handles, size tag and action bar of a single selection -------------------------------------------
    if (selected.length === 1) {
      const id = selected[0];
      const r = snap.items.get(id)!;
      const e = index.get(id);
      const locked = e?.item.kind === 'widget' && !!e.item.locked;
      const entered = selection.enteredGroup === id;
      const dragging = op?.kind === 'drag';
      if (e && !locked && !entered && !dragging && !grab) {
        const o = grow(r, 2);
        const pos: Record<string, [number, number]> = {
          nw: [o.x, o.y],
          n: [o.x + o.w / 2, o.y],
          ne: [right(o), o.y],
          e: [right(o), o.y + o.h / 2],
          se: [right(o), bottom(o)],
          s: [o.x + o.w / 2, bottom(o)],
          sw: [o.x, bottom(o)],
          w: [o.x, o.y + o.h / 2],
        };
        for (const h of device === 'mobile' ? MOBILE_HANDLES : ALL_HANDLES) {
          const [cx, cy] = pos[h];
          nodes.push(<i key={`h-${h}`} className="cdc-handle" data-on={op?.kind === 'resize' && op.handle === h ? '1' : undefined} style={{ left: cx - 4.5, top: cy - 4.5 }} aria-hidden />);
        }
      }
      // size tag (live while resizing; min / max hint for 1.2 s)
      const entry = (op?.id === id ? op.live?.[id] : undefined) ?? layout[id];
      if (e && entry && !dragging) {
        const warn = op?.id === id && op.limit && now - op.limit.at < 1200 ? op.limit.text : null;
        nodes.push(
          <span key="size" className="cdc-tag cdc-tag-size" data-warn={warn ? '1' : undefined} style={{ left: right(r) + 3, top: bottom(r) + 7, transform: 'translateX(-100%)' }} aria-hidden>
            {warn ?? `${entry.w} × ${entry.h}`}
          </span>,
        );
      }
      if (e && !op && !p.marquee && !entered) nodes.push(<ActionBar key={`bar-${id}`} rect={grow(r, 2)} viewTop={snap.view.top} entry={e} doc={doc} onGripPointerDown={p.onGripPointerDown} />);
    }

    // ---- section additions ------------------------------------------------------------------------------------
    if (!op && !grab) {
      snap.sections.forEach((s) => {
        const i = doc.sections.findIndex((x) => x.id === s.id);
        if (i < 0) return;
        const sec = doc.sections[i];
        if (p.blank && sec.headerStyle === 'hidden') return;
        nodes.push(
          <SectionChrome
            key={`sec-${s.id}`}
            rects={s}
            all={snap.sections}
            section={sec}
            doc={doc}
            index={i}
            hovered={hoverSection === s.id}
            selected={selection.section === s.id}
            contentEl={p.contentEl}
            onInsertion={p.onSectionInsertion}
          />,
        );
      });
      if (snap.sheet && doc.sections.length < LIMITS.sectionsPerDashboard && !p.blank)
        nodes.push(<AddSectionButton key="addsec" x={snap.sheet.x + snap.sheet.w / 2} y={bottom(snap.sheet) + 12} />);
    }

    // ---- insertion line between sections ---------------------------------------------------------------------
    if (p.insertion && snap.sheet) {
      const o = p.outerPx * z;
      nodes.push(
        <div key="ins" className="cdc-sins" style={{ left: snap.sheet.x + o, top: p.insertion.y - 1, width: snap.sheet.w - 2 * o }} aria-hidden>
          {p.insertion.label && <span className="cdc-tag cdc-tag-drop">{t('New section')}</span>}
        </div>,
      );
    }

    // ---- marquee -------------------------------------------------------------------------------------------
    if (p.marquee) nodes.push(<div key="marquee" className="cdc-marquee" style={box(p.marquee)} aria-hidden />);
  }

  return (
    <div className="cdc-chrome" aria-hidden={build ? undefined : true}>
      {nodes}
    </div>
  );
}

/** Size limit hint while resizing (§5.4.2): "min 3 × 2" at the minimum, "12 columns max" at the grid edge. */
export function resizeLimitText(doc: DashboardDoc, id: ItemId, device: Device, w: number, h: number, gridCols: number, handle: string | undefined, minH: number): string | null {
  const horizontal = !!handle && /[ew]/.test(handle);
  const vertical = !!handle && /[ns]/.test(handle);
  const minW = Math.min(gridCols, minWidthOn(doc, id, device, registryLookup));
  if ((horizontal && w <= minW) || (vertical && h <= minH)) return t('min {w} × {h}', { w: minW, h: minH });
  if (horizontal && w >= gridCols) return t('{n} columns max', { n: gridCols });
  return null;
}
