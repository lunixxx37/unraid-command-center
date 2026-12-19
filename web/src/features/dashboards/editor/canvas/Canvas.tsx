// The editor stage (spec §5.1, §5.4, §5.5, §6.3, §9, §13, §14). A scrolling stage with two children: the sheet
// (DashboardRenderer in mode 'edit' / 'preview' at the selected device width and zoom) and the chrome layer.
// Zoom (§6.3 V1 fallback): z = editor zoom, passed to the renderer (sheet scaled with transform: scale(z)) and to
// EditBindings.scale for createScaledStrategy; "Fit" computes the editor zoom from the stage width. The size
// scale takes effect in presentation only; here it only moves the fold guide (logical width 1280 ÷ size scale).
//
// Pointer model: click / Ctrl / Shift selection (through EditBindings.onItemPointerDown), marquee on empty
// canvas, double click enters a group or renames a section title, right click opens the ⋯ menu, Ctrl + wheel
// zooms around the pointer. Drag and resize are the grid library's; the canvas records which item and handle
// started them and shows live feedback from onLayoutPreview. Library drops: the grid's dropConfig is active
// while store.dragType is set (RENDER); between sections the canvas offers "New section".
//
// Mount: <Canvas /> fills the canvas area of the editor page (EditorPage, SHELL-ED). Keyboard keys are handled
// by the editor's key hook through the functions in ./keyboard.ts.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Activity, Clock, Cpu, Eye, EyeOff, History, Info, LayoutTemplate, Monitor, Smartphone, Tablet, TriangleAlert, X } from 'lucide-react';
import { t, tn } from '@/i18n';
import { dateTime } from '@/lib/format';
import { Button, Kbd } from '@/components/ui/controls';
import { MenuButton } from '@/components/ui/Menu';
import { useSources, sourceUsable } from '../../data/sources';
import { effectiveLayout, itemMinH } from '../../layout/derive';
import { countWidgets, walkItems } from '../../model/traverse';
import { DEVICE_EDITOR_WIDTH, LIMITS, type DashboardDoc, type Device, type ItemId, type LayoutEntry, type SectionId } from '../../model/types';
import { DashboardRenderer } from '../../render/DashboardRenderer';
import { GRIP_DRAG_ATTR } from '../../render/ItemsGrid';
import { designPx, useRemMetrics } from '../../render/metrics';
import type { EditBindings } from '../../render/types';
import { getWidgetType } from '../../widgets/registry';
import { itemName, registryLookup, useEditor } from '../store';
import { ChromeLayer, resizeLimitText } from './ChromeLayer';
import { anchoredScroll, clamp, deviceSheetWidth, fitZoom, gridMetrics, marqueeHits, rectFromPoints, wheelZoom, type R } from './geometry';
import { buildIndex, hiddenCount, hiddenTopLevel, itemAccessibleName, nothingVisible, type IndexEntry } from './items';
import { cancelGrab, focusCanvas, focusCanvasItem, noteFocusedItem, openSelectionMenu, rovingItem, scrollItemIntoView } from './keyboard';
import { CanvasMeasure } from './measure';
import { BackgroundPositioner } from './BackgroundPositioner';
import { Ruler } from './Ruler';
import { addWidgetInNewSection } from './SectionChrome';
import { announce, setCanvasItemEl, setCanvasStageEl, useCanvasView, type CanvasOp } from './view';
import './canvas.css';
import { isKeyboardModality } from '../keyboard';

const SIZE_SCALE_MIN = 0.5;
const SIZE_SCALE_MAX = 2;
const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
const DEVICE_ICON = { desktop: Monitor, tablet: Tablet, mobile: Smartphone } as const;
const FOLD_RATIO = { '16:9': 9 / 16, '16:10': 10 / 16, '21:9': 9 / 21 } as const;
/** quick buttons of the empty canvas (§5.4.2) */
const QUICK_TYPES = [
  { type: 'sys.cpu', icon: Cpu },
  { type: 'net.throughput', icon: Activity },
  { type: 'gen.clock', icon: Clock },
] as const;

export interface CanvasProps {
  /** inline bars above the stage owned by the editor page (conflict, local draft, …) */
  notices?: ReactNode;
  /** "Start from a template instead" on a new blank dashboard */
  onStartFromTemplate?: () => void;
  /** "press / and pick one from the library": focus the library search */
  onOpenLibrary?: () => void;
  /** render the canvas's own version-preview banner (off when the page shows its VersionPreviewBar) */
  versionBanner?: boolean;
  className?: string;
}

interface PendingOp {
  kind: CanvasOp['kind'];
  id: ItemId;
  handle?: string;
  origin: R | null;
}

interface Marquee {
  x0: number;
  y0: number;
  additive: boolean;
  base: ItemId[];
  active: boolean;
  pointer: number;
  /** touch: no marquee (one-finger scrolling of the canvas, §5.1); a tap still clears the selection */
  touch: boolean;
}

function clampScale(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? clamp(n, SIZE_SCALE_MIN, SIZE_SCALE_MAX) : 1;
}

/** The grid item a pointer target belongs to: the innermost one whose grid is editable (else its group). */
function draggableItemOf(target: Element): HTMLElement | null {
  let gi = target.closest<HTMLElement>('.react-grid-item');
  while (gi) {
    const wrap = gi.closest<HTMLElement>('.cd-grid-wrap');
    if (wrap?.hasAttribute('data-cd-editable')) return gi;
    gi = gi.parentElement?.closest<HTMLElement>('.react-grid-item') ?? null;
  }
  return null;
}

function innerId(gi: HTMLElement | null): ItemId | null {
  return gi?.querySelector<HTMLElement>(':scope > .cd-item-inner')?.dataset.cdId ?? null;
}

function handleDir(el: Element): string | undefined {
  const m = /react-resizable-handle-(nw|ne|sw|se|n|s|e|w)\b/.exec(el.className);
  return m?.[1];
}

function reducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  const d = getComputedStyle(document.documentElement).getPropertyValue('--cc-dur-3').trim();
  return d === '0ms' || d === '0s' || d === '0';
}

function durMs(name: string, fallback: number): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return fallback;
  return v.endsWith('ms') ? n : n * 1000;
}

export function Canvas(props: CanvasProps) {
  const doc = useEditor((s) => s.doc);
  const device = useEditor((s) => s.device);
  const zoom = useEditor((s) => s.zoom);
  const preview = useEditor((s) => s.preview);
  const previewRange = useEditor((s) => s.previewRange);
  const mode = useEditor((s) => s.mode);
  const selection = useEditor((s) => s.selection);
  const showHidden = useEditor((s) => s.showHidden);
  const dragType = useEditor((s) => s.dragType);
  const versionPreview = useEditor((s) => s.versionPreview);
  const storeFlash = useEditor((s) => s.flash);
  const grab = useCanvasView((s) => s.grab);
  const previewWidth = useCanvasView((s) => s.previewWidth);
  const localFlash = useCanvasView((s) => s.localFlash);

  const measure = useMemo(() => new CanvasMeasure(), []);
  useEffect(() => () => measure.dispose(), [measure]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const deviceRef = useRef<HTMLDivElement | null>(null);

  const shown: DashboardDoc | null = versionPreview?.doc ?? grab?.doc ?? doc;
  const build = mode === 'build' && !preview && !versionPreview;
  const editable = build && !!doc;

  // ---- size and zoom (§6.3) ---------------------------------------------------------------------------------
  const [stageW, setStageW] = useState(0);
  const deviceW = deviceSheetWidth(device, previewWidth, DEVICE_EDITOR_WIDTH);
  const fit = fitZoom(stageW, deviceW, device);
  const editorZoom = zoom === 'fit' ? fit : clamp(zoom, 0.1, 4);
  const sizeScale = clampScale(shown?.design.sizeScale);
  // the size scale is presentation-only (§6.3 V1 fallback): the sheet is displayed at the editor zoom
  const z = editorZoom;
  useEffect(() => {
    useCanvasView.setState({ fitZoom: fit, editorZoom });
  }, [fit, editorZoom]);

  const metrics = useRemMetrics();
  const rowPx = metrics.rowRem * metrics.rem;
  const gapPx = designPx(shown?.design.gap ?? 12, metrics);
  const outerPx = designPx(shown?.design.outer ?? 20, metrics);
  const bracketPx = designPx(20, metrics);

  const layout = useMemo(() => (shown ? effectiveLayout(shown, device, registryLookup) : {}), [shown, device]);
  const index = useMemo(() => (shown ? buildIndex(shown) : new Map<ItemId, IndexEntry>()), [shown]);
  const widgets = shown ? countWidgets(shown) : 0;
  const blank = build && !!shown && widgets === 0 && shown.sections.length === 1;
  const allHidden = build && !!shown && !blank && nothingVisible(shown, layout, device);

  // latest values for the native listeners and stable callbacks
  const latest = useRef({ build, editable, shown, layout, index, device, editorZoom, z, rowPx, gapPx });
  latest.current = { build, editable, shown, layout, index, device, editorZoom, z, rowPx, gapPx };

  // ---- element registration ------------------------------------------------------------------------------------
  const registerItemEl = useCallback(
    (id: ItemId, el: HTMLElement | null) => {
      measure.setItem(id, el);
      setCanvasItemEl(id, el);
    },
    [measure],
  );
  const registerSectionEl = useCallback((id: SectionId, el: HTMLElement | null) => measure.setSection(id, el), [measure]);
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const stageCb = useCallback(
    (el: HTMLDivElement | null) => {
      stageRef.current = el;
      measure.stage = el;
      setCanvasStageEl(el);
      setStageEl(el);
    },
    [measure],
  );
  const contentCb = useCallback(
    (el: HTMLDivElement | null) => {
      contentRef.current = el;
      measure.content = el;
      measure.observe(el);
    },
    [measure],
  );
  const contentEl = useCallback(() => contentRef.current, []);

  useLayoutEffect(() => {
    const el = stageEl;
    if (!el) return;
    setStageW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setStageW(el.clientWidth);
      measure.schedule();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, stageEl]);

  // re-measure after every change that can move things; the grid library animates give-way for ~200 ms
  useLayoutEffect(() => {
    measure.schedule();
    measure.run(320);
  }, [measure, shown, z, deviceW, selection, showHidden, stageW, build]);
  useLayoutEffect(() => {
    measure.run(800);
  }, [measure, device]);
  // the grid library and the editor animate positions with CSS transitions: re-measure when one ends
  useEffect(() => {
    const c = contentRef.current;
    if (!c) return;
    const on = () => measure.schedule();
    c.addEventListener('transitionend', on);
    c.addEventListener('animationend', on);
    return () => {
      c.removeEventListener('transitionend', on);
      c.removeEventListener('animationend', on);
    };
  }, [measure, stageEl]);

  // ---- zoom anchoring: Ctrl + wheel around the pointer, other changes around the viewport centre ----------------
  const zoomAnchor = useRef<{ x: number; y: number } | null>(null);
  const lastZoom = useRef<{ z: number; device: Device }>({ z: editorZoom, device });
  useLayoutEffect(() => {
    const prev = lastZoom.current;
    lastZoom.current = { z: editorZoom, device };
    const st = stageRef.current;
    if (!st || prev.device !== device || Math.abs(prev.z - editorZoom) < 1e-4) {
      zoomAnchor.current = null;
      return;
    }
    const before = measure.getSnapshot().sheet;
    measure.flush();
    const after = measure.getSnapshot().sheet;
    if (before && after) {
      const pointer = zoomAnchor.current ?? { x: st.clientWidth / 2, y: st.clientHeight / 2 };
      const s = anchoredScroll({ left: st.scrollLeft, top: st.scrollTop }, pointer, before, after, prev.z, editorZoom);
      st.scrollLeft = s.left;
      st.scrollTop = s.top;
    }
    zoomAnchor.current = null;
  }, [editorZoom, device, measure]);

  // ---- device switch: the sheet cross-fades (opacity only, §14) -----------------------------------------------
  const firstDevice = useRef(true);
  useEffect(() => {
    if (firstDevice.current) {
      firstDevice.current = false;
      return;
    }
    const el = deviceRef.current;
    if (!el || reducedMotion() || typeof el.animate !== 'function') return;
    el.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: durMs('--cc-dur-3', 240), easing: 'ease-out' });
  }, [device]);

  // ---- added / duplicated / pasted: fade + scale in, outline flash, bring into view (§14) -----------------------
  const flashSeen = useRef(0);
  useEffect(() => {
    const f = [storeFlash, localFlash].filter((x): x is { ids: ItemId[]; at: number } => !!x).sort((a, b) => b.at - a.at)[0];
    if (!f || f.at <= flashSeen.current || Date.now() - f.at > 1500) return;
    flashSeen.current = f.at;
    const id = requestAnimationFrame(() => {
      if (!reducedMotion())
        for (const i of f.ids) {
          const el = measure.item(i);
          if (el && typeof el.animate === 'function') el.animate([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: durMs('--cc-dur-3', 240), easing: 'ease-out' });
        }
      if (f.ids[0]) scrollItemIntoView(f.ids[0]);
      measure.run(400);
    });
    return () => cancelAnimationFrame(id);
  }, [storeFlash, localFlash, measure]);

  // ---- edit bindings -----------------------------------------------------------------------------------------------
  const pending = useRef<PendingOp | null>(null);
  const deferredSingle = useRef<{ id: ItemId; x: number; y: number } | null>(null);
  const press = useRef<{ id: ItemId; x: number; y: number; locked: boolean; flashed: boolean } | null>(null);

  const onLayoutPreview = useCallback(
    (section: SectionId, group: ItemId | null, entries: Record<ItemId, LayoutEntry>) => {
      const v = useCanvasView.getState();
      const p = pending.current;
      const base: CanvasOp = v.op ?? { kind: p?.kind ?? 'drag', id: p?.id ?? null, section, group, handle: p?.handle, origin: p?.origin ?? null, live: null, limit: null };
      let limit = base.limit;
      const L = latest.current;
      if (base.kind === 'resize' && base.id && entries[base.id] && L.shown) {
        const e = entries[base.id];
        const ie = L.index.get(base.id);
        const gridCols = group ? (L.layout[group]?.w ?? L.shown.cols[L.device]) : L.shown.cols[L.device];
        const text = ie ? resizeLimitText(L.shown, base.id, L.device, e.w, e.h, gridCols, base.handle, itemMinH(ie.item, registryLookup)) : null;
        limit = text ? (base.limit?.text === text ? base.limit : { text, at: Date.now() }) : null;
      }
      useCanvasView.setState({ op: { ...base, section, group, live: entries, limit }, hover: null });
      measure.run(250);
    },
    [measure],
  );

  const endOp = useCallback(() => {
    pending.current = null;
    if (useCanvasView.getState().op) useCanvasView.setState({ op: null });
    measure.run(400);
  }, [measure]);

  const onLayoutCommit = useCallback<EditBindings['onLayoutCommit']>(
    (section, group, entries, cause) => {
      const st = useEditor.getState();
      const op = useCanvasView.getState().op;
      st.commitLayout(section, group, entries, cause);
      st.flushMirror();
      const id = op?.id;
      const after = useEditor.getState().doc;
      if (id && after) {
        const e = effectiveLayout(after, st.device, registryLookup)[id];
        if (e) announce(cause === 'resize' ? t('Resized to {w} by {h}.', { w: e.w, h: e.h }) : t('Moved to column {x}, row {y}.', { x: e.x + 1, y: e.y + 1 }));
      }
      endOp();
    },
    [endOp],
  );

  const onDropNew = useCallback<NonNullable<EditBindings['onDropNew']>>(
    (section, type, cell) => {
      const st = useEditor.getState();
      const id = st.addWidget(type, section, cell);
      st.setDragType(null);
      endOp();
      if (id) {
        const def = getWidgetType(type);
        announce(t('Added {name}.', { name: def ? t(def.name) : type }));
        requestAnimationFrame(() => focusCanvasItem(id));
      }
    },
    [endOp],
  );

  const onItemPointerDown = useCallback(
    (id: ItemId, e: React.PointerEvent) => {
      const st = useEditor.getState();
      const sel = st.selection.items;
      if (e.button === 2) {
        if (!sel.includes(id)) st.select([id]);
        return;
      }
      if (e.button !== 0) return;
      if (e.ctrlKey || e.metaKey) st.select([id], { toggle: true });
      else if (e.shiftKey) st.select([id], { add: true });
      else if (sel.includes(id) && sel.length > 1) deferredSingle.current = { id, x: e.clientX, y: e.clientY };
      else if (!(sel.length === 1 && sel[0] === id)) st.select([id]);
      const el = measure.item(id);
      if (el && document.activeElement !== el) {
        noteFocusedItem(id);
        el.focus({ preventScroll: true });
      }
    },
    [measure],
  );

  const locked = useMemo(() => {
    const out = new Set<ItemId>();
    if (shown) walkItems(shown, (it) => it.kind === 'widget' && it.locked && out.add(it.id));
    return out;
  }, [shown]);

  const bindings = useMemo<EditBindings | undefined>(
    () =>
      editable
        ? {
            onLayoutPreview,
            onLayoutCommit,
            onDropNew,
            droppingType: dragType,
            enteredGroup: selection.enteredGroup,
            locked,
            onItemPointerDown,
            scale: z,
          }
        : undefined,
    [editable, onLayoutPreview, onLayoutCommit, onDropNew, dragType, selection.enteredGroup, locked, onItemPointerDown, z],
  );

  // ---- marquee, hover, section hover ------------------------------------------------------------------------------
  const [marquee, setMarquee] = useState<R | null>(null);
  const marq = useRef<Marquee | null>(null);
  const [focus, setFocus] = useState<{ id: ItemId; visible: boolean } | null>(null);
  const [libInsert, setLibInsert] = useState<{ index: number; y: number; after: SectionId | null } | null>(null);
  const libInsertRef = useRef(libInsert);
  libInsertRef.current = libInsert;
  const [secInsert, setSecInsert] = useState<{ y: number } | null>(null);

  useEffect(() => {
    const stage = stageEl;
    if (!stage) return;
    let frame = 0;
    let lastMove: PointerEvent | null = null;
    let longPress: ReturnType<typeof setTimeout> | undefined;

    const contentPoint = (clientX: number, clientY: number) => {
      const c = contentRef.current?.getBoundingClientRect();
      return c ? { x: clientX - c.left, y: clientY - c.top } : { x: clientX, y: clientY };
    };

    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest('[data-cdc-ui]')) return;
      if (useCanvasView.getState().grab) cancelGrab();
      if (!latest.current.editable) return;
      const st = useEditor.getState();
      const snap = measure.getSnapshot();
      const handle = target.closest('.react-resizable-handle');
      if (handle) {
        const id = innerId(handle.closest<HTMLElement>('.react-grid-item'));
        if (id) {
          pending.current = { kind: 'resize', id, handle: handleDir(handle), origin: snap.items.get(id) ?? null };
          if (!(st.selection.items.length === 1 && st.selection.items[0] === id)) st.select([id]);
        }
        return;
      }
      const gi = draggableItemOf(target);
      if (gi) {
        const id = innerId(gi);
        if (id) {
          pending.current = { kind: 'drag', id, origin: snap.items.get(id) ?? null };
          const lockedItem = gi.classList.contains('static');
          press.current = { id, x: e.clientX, y: e.clientY, locked: lockedItem, flashed: false };
          // touch: a long press (500 ms) opens the context menu (§5.1)
          if (e.pointerType !== 'mouse') {
            clearTimeout(longPress);
            const pt = { x: e.clientX, y: e.clientY };
            longPress = setTimeout(() => {
              const pr = press.current;
              if (!pr || pr.id !== id || useCanvasView.getState().op) return;
              const st2 = useEditor.getState();
              if (!st2.selection.items.includes(id)) st2.select([id]);
              openSelectionMenu(pt);
            }, 500);
          }
        }
        return;
      }
      if (e.button !== 0) return;
      const head = target.closest('.cd-sec-head');
      if (head) {
        const sid = head.closest<HTMLElement>('.cd-section')?.dataset.cdSection;
        if (sid) {
          if (st.selection.enteredGroup) st.enterGroup(null);
          useEditor.getState().select([], { section: sid });
        }
        return;
      }
      // empty canvas: marquee (a click without movement clears the selection)
      const p = contentPoint(e.clientX, e.clientY);
      marq.current = { x0: p.x, y0: p.y, additive: e.ctrlKey || e.metaKey || e.shiftKey, base: st.selection.items, active: false, pointer: e.pointerId, touch: e.pointerType === 'touch' };
    };

    const applyMarquee = () => {
      frame = 0;
      const m = marq.current;
      const ev = lastMove;
      if (!m || !ev) return;
      const p = contentPoint(ev.clientX, ev.clientY);
      if (!m.active && Math.hypot(p.x - m.x0, p.y - m.y0) < 4) return;
      m.active = true;
      const rect = rectFromPoints(m.x0, m.y0, p.x, p.y);
      setMarquee(rect);
      const st = useEditor.getState();
      const L = latest.current;
      if (!L.shown) return;
      const eg = st.selection.enteredGroup;
      let candidates: ItemId[] = [];
      if (eg) {
        const g = L.index.get(eg)?.item;
        if (g?.kind === 'group') candidates = g.members.map((x) => x.id);
      } else for (const s of L.shown.sections) for (const it of s.items) candidates.push(it.id);
      const hits = marqueeHits(rect, measure.getSnapshot().items, candidates);
      const next = m.additive ? [...new Set([...m.base, ...hits])] : hits;
      const cur = st.selection.items;
      if (next.length !== cur.length || next.some((id, i) => cur[i] !== id)) st.select(next);
    };

    const onMove = (e: PointerEvent) => {
      const pr = press.current;
      if (pr && longPress && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > 8) {
        clearTimeout(longPress);
        longPress = undefined;
      }
      if (pr && pr.locked && !pr.flashed && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > 4) {
        pr.flashed = true;
        useCanvasView.setState({ lockFlash: { id: pr.id, at: Date.now() } });
        const L = latest.current;
        const it = L.index.get(pr.id)?.item;
        announce(t('‘{name}’ is locked.', { name: itemName(it) }));
      }
      if (marq.current && e.pointerId === marq.current.pointer && !marq.current.touch) {
        lastMove = e;
        if (!frame) frame = requestAnimationFrame(applyMarquee);
      }
    };

    const onUp = (e: PointerEvent) => {
      clearTimeout(longPress);
      longPress = undefined;
      const d = deferredSingle.current;
      deferredSingle.current = null;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4 && !useCanvasView.getState().op) useEditor.getState().select([d.id]);
      press.current = null;
      const m = marq.current;
      if (m && e.pointerId === m.pointer) {
        marq.current = null;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        setMarquee(null);
        // a cancelled touch is a scroll gesture, not a tap: keep the selection
        if (!m.active && !(m.touch && e.type === 'pointercancel')) {
          const st = useEditor.getState();
          if (st.selection.enteredGroup) st.enterGroup(null);
          if (!m.additive) useEditor.getState().select([], { section: null });
        }
      }
    };

    // the grid library ends drags on mouseup / touchend; clear the operation after its stop callbacks ran
    const onRelease = () => {
      setTimeout(() => {
        pending.current = null;
        if (useCanvasView.getState().op) {
          useCanvasView.setState({ op: null });
          measure.run(400);
        }
      }, 0);
    };

    const onHover = (e: PointerEvent) => {
      if (e.buttons) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const v = useCanvasView.getState();
      if (target.closest('.cdc-abar')) return;
      const L = latest.current;
      const gi = L.build ? draggableItemOf(target) : null;
      const id = gi ? innerId(gi) : null;
      const secEl = target.closest<HTMLElement>('[data-cd-section], [data-cdc-section]');
      const sid = secEl?.dataset.cdSection ?? secEl?.dataset.cdcSection ?? null;
      if (v.hover !== id || v.hoverSection !== sid) useCanvasView.setState({ hover: id, hoverSection: sid });
    };
    const onLeave = () => {
      const v = useCanvasView.getState();
      if (v.hover || v.hoverSection) useCanvasView.setState({ hover: null, hoverSection: null });
    };

    const onDbl = (e: MouseEvent) => {
      if (!latest.current.editable) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest('[data-cdc-ui]')) return;
      const title = target.closest('.cd-sec-title');
      if (title) {
        const sid = title.closest<HTMLElement>('.cd-section')?.dataset.cdSection;
        if (sid) useCanvasView.setState({ renaming: sid });
        return;
      }
      const g = target.closest<HTMLElement>('.cd-item-inner[data-cd-kind="group"]');
      const gid = g?.dataset.cdId;
      const st = useEditor.getState();
      if (gid && st.selection.enteredGroup !== gid) {
        st.enterGroup(gid);
        const member = target.closest<HTMLElement>('[data-cd-kind="member"]')?.dataset.cdId;
        if (member) useEditor.getState().select([member]);
        announce(t('Entered group ‘{name}’. Escape leaves it.', { name: itemName(latest.current.index.get(gid)?.item) }));
      }
    };

    const onContext = (e: MouseEvent) => {
      if (!latest.current.editable) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest('[data-cdc-ui]')) return;
      const id = innerId(draggableItemOf(target));
      if (!id) return;
      e.preventDefault();
      const st = useEditor.getState();
      if (!st.selection.items.includes(id)) st.select([id]);
      openSelectionMenu({ x: e.clientX, y: e.clientY });
    };

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      zoomAnchor.current = { x: e.clientX - r.left, y: e.clientY - r.top };
      const next = wheelZoom(latest.current.editorZoom, e.deltaY, e.deltaMode);
      if (Math.abs(next - latest.current.editorZoom) > 1e-3) useEditor.getState().setZoom(next);
    };

    const onScroll = () => measure.schedule();

    // library drag between sections: insertion line "New section"
    const gapAt = (y: number): { index: number; y: number; after: SectionId | null } | null => {
      const snap = measure.getSnapshot();
      const secs = snap.sections;
      if (!secs.length || !snap.sheet) return null;
      for (let i = 0; i <= secs.length; i++) {
        const top = i === 0 ? snap.sheet.y : secs[i - 1].section.y + secs[i - 1].section.h;
        const bot = i === secs.length ? snap.sheet.y + snap.sheet.h + 48 : secs[i].section.y;
        if (y >= top && y <= bot) {
          const lineY = i === 0 ? Math.max(top + 4, bot - 8) : i === secs.length ? top + Math.min(12, (bot - top) / 2) : (top + bot) / 2;
          return { index: i, y: lineY, after: i === 0 ? null : secs[i - 1].id };
        }
      }
      return null;
    };
    const onDragOver = (e: DragEvent) => {
      if (!useEditor.getState().dragType || !latest.current.editable) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest('.cd-grid') || target.closest('.cdc-empty')) {
        if (libInsertRef.current) setLibInsert(null);
        return;
      }
      const ins = gapAt(contentPoint(e.clientX, e.clientY).y);
      if (!ins) {
        if (libInsertRef.current) setLibInsert(null);
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const cur = libInsertRef.current;
      if (!cur || cur.index !== ins.index || Math.abs(cur.y - ins.y) > 0.5) setLibInsert(ins);
    };
    const onDrop = (e: DragEvent) => {
      const ins = libInsertRef.current;
      const type = useEditor.getState().dragType;
      const target = e.target instanceof Element ? e.target : null;
      if (!ins || !type || (target && target.closest('.cd-grid, .cdc-empty'))) return;
      e.preventDefault();
      setLibInsert(null);
      addWidgetInNewSection(type, ins.after);
      useEditor.getState().setDragType(null);
      const def = getWidgetType(type);
      announce(t('Added {name} in a new section.', { name: def ? t(def.name) : type }));
    };
    const onDragLeave = (e: DragEvent) => {
      const rel = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (!rel || !stage.contains(rel)) setLibInsert(null);
    };
    const onDragEnd = () => setLibInsert(null);

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const id = target?.dataset.cdId;
      if (target && id && target.classList.contains('cd-item-inner')) {
        noteFocusedItem(id);
        // the ring shows for keyboard focus only (focus moved by a click is shown by the selection)
        setFocus({ id, visible: isKeyboardModality() });
      } else setFocus(null);
    };
    const onFocusOut = (e: FocusEvent) => {
      const rel = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (!rel || !stage.contains(rel)) setFocus(null);
    };

    stage.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('mouseup', onRelease);
    window.addEventListener('touchend', onRelease);
    window.addEventListener('pointercancel', onRelease);
    stage.addEventListener('pointermove', onHover);
    stage.addEventListener('pointerleave', onLeave);
    stage.addEventListener('dblclick', onDbl);
    stage.addEventListener('contextmenu', onContext);
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('scroll', onScroll, { passive: true });
    stage.addEventListener('dragover', onDragOver);
    stage.addEventListener('drop', onDrop);
    stage.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragend', onDragEnd);
    window.addEventListener('drop', onDragEnd);
    stage.addEventListener('focusin', onFocusIn);
    stage.addEventListener('focusout', onFocusOut);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(longPress);
      stage.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('mouseup', onRelease);
      window.removeEventListener('touchend', onRelease);
      window.removeEventListener('pointercancel', onRelease);
      stage.removeEventListener('pointermove', onHover);
      stage.removeEventListener('pointerleave', onLeave);
      stage.removeEventListener('dblclick', onDbl);
      stage.removeEventListener('contextmenu', onContext);
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('scroll', onScroll);
      stage.removeEventListener('dragover', onDragOver);
      stage.removeEventListener('drop', onDrop);
      stage.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragend', onDragEnd);
      window.removeEventListener('drop', onDragEnd);
      stage.removeEventListener('focusin', onFocusIn);
      stage.removeEventListener('focusout', onFocusOut);
    };
  }, [measure, stageEl]);

  // the library drag ended elsewhere: drop the insertion line
  useEffect(() => {
    if (!dragType) setLibInsert(null);
  }, [dragType]);

  // ---- Move grip of the action bar: mouse = the grid library's own drag; touch / pen = cell steps ----------------
  const onGripPointerDown = useCallback(
    (id: ItemId, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const st = useEditor.getState();
      if (!st.selection.items.includes(id)) st.select([id]);
      const snap = measure.getSnapshot();
      if (e.pointerType === 'mouse') {
        const el = measure.item(id);
        if (!el) return;
        pending.current = { kind: 'drag', id, origin: snap.items.get(id) ?? null };
        // react-grid-layout starts a drag on mousedown inside the grid item; the real mouse moves continue it.
        // With a coarse primary pointer the grid only accepts drags from this marker (GRIP_DRAG_ATTR, §5.1).
        el.setAttribute(GRIP_DRAG_ATTR, '');
        try {
          el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, button: 0, buttons: 1, view: window }));
        } finally {
          el.removeAttribute(GRIP_DRAG_ATTR);
        }
        return;
      }
      const L = latest.current;
      const ie = L.index.get(id);
      if (!ie || !L.shown) return;
      const gridRect = ie.group ? snap.groupGrids.get(ie.group.id) : snap.sections.find((s) => s.id === ie.section.id)?.grid;
      if (!gridRect) return;
      const cols = ie.group ? (L.layout[ie.group.id]?.w ?? 1) : L.shown.cols[L.device];
      const m = gridMetrics(gridRect, cols, L.rowPx, L.gapPx, L.z);
      const px = m.colW + m.gap || 1;
      const py = m.rowH + m.gap || 1;
      const btn = e.currentTarget;
      btn.setPointerCapture(e.pointerId);
      e.preventDefault();
      const start = { x: e.clientX, y: e.clientY };
      let applied = { dx: 0, dy: 0 };
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        const dx = Math.round((ev.clientX - start.x) / px);
        const dy = Math.round((ev.clientY - start.y) / py);
        if (dx === applied.dx && dy === applied.dy) return;
        useEditor.getState().moveBy([id], dx - applied.dx, dy - applied.dy);
        applied = { dx, dy };
        measure.run(300);
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        btn.removeEventListener('pointermove', move);
        btn.removeEventListener('pointerup', up);
        btn.removeEventListener('pointercancel', up);
        useEditor.getState().flushMirror();
        const d = useEditor.getState().doc;
        const en = d ? effectiveLayout(d, useEditor.getState().device, registryLookup)[id] : undefined;
        if (en && (applied.dx || applied.dy)) announce(t('Moved to column {x}, row {y}.', { x: en.x + 1, y: en.y + 1 }));
      };
      btn.addEventListener('pointermove', move);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
    },
    [measure],
  );

  // ---- accessibility of the items: focusable groups with a descriptive name, roving tab stop (§13) -------------
  useLayoutEffect(() => {
    const roving = build ? rovingItem() : null;
    measure.forEachItem((id, el) => {
      const e = index.get(id);
      if (!build || !e) {
        el.removeAttribute('role');
        el.removeAttribute('aria-roledescription');
        el.removeAttribute('aria-label');
        el.removeAttribute('aria-selected');
        el.removeAttribute('tabindex');
        return;
      }
      const memberOutside = !!e.group && selection.enteredGroup !== e.group.id;
      el.setAttribute('role', 'group');
      el.setAttribute('aria-roledescription', e.item.kind === 'group' ? t('group') : t('widget'));
      // role="group" cannot carry aria-selected (A11Y-9): the selection state is part of the name instead
      const name = itemAccessibleName(itemName(e.item), e, layout);
      el.setAttribute('aria-label', selection.items.includes(id) ? t('{name}, selected', { name }) : name);
      el.removeAttribute('aria-selected');
      el.tabIndex = !memberOutside && id === roving ? 0 : -1;
    });
  });

  // ---- footer data --------------------------------------------------------------------------------------------------
  const sources = useSources();
  const unavailable = useMemo(() => {
    if (!shown || !sources.sources) return 0;
    const bad = new Set<string>();
    walkItems(shown, (it) => {
      if (it.kind !== 'widget') return;
      const def = getWidgetType(it.type);
      const sid = def?.sources[0];
      if (!sid) return;
      const s = sources.byId.get(sid);
      if (s && s.state !== 'pending' && !sourceUsable(s)) bad.add(sid);
    });
    return bad.size;
  }, [shown, sources]);
  const hidden = shown ? hiddenCount(shown, layout, device) : 0;

  const foldRow = useMemo(() => {
    if (!shown || device !== 'desktop' || shown.design.foldGuide === 'off') return null;
    const first = shown.sections.find((s) => !s.hiddenOn?.includes('desktop'));
    const headerPx = first && first.headerStyle !== 'hidden' ? 28 : 0;
    const foldPx = (deviceW / sizeScale) * FOLD_RATIO[shown.design.foldGuide];
    const rows = Math.floor((foldPx - outerPx - headerPx + gapPx) / (rowPx + gapPx));
    return Math.max(1, rows + 1);
  }, [shown, device, deviceW, sizeScale, outerPx, gapPx, rowPx]);

  // ---- device notice (§9.2) ------------------------------------------------------------------------------------------
  const [dismissed, setDismissed] = useState<Partial<Record<Device, boolean>>>({});
  const [confirmReset, setConfirmReset] = useState(false);
  // focus inside the layout notice after its buttons swap (A11Y-6)
  const noticeRef = useRef<HTMLDivElement>(null);
  const focusNotice = (sel: string) => requestAnimationFrame(() => noticeRef.current?.querySelector<HTMLElement>(sel)?.focus());
  useEffect(() => setConfirmReset(false), [device]);
  const custom = !!shown && device !== 'desktop' && shown.layouts[device] !== null;

  if (!shown) {
    return (
      <div className={`cdc ${props.className ?? ''}`}>
        {props.notices}
        <div ref={stageCb} className="cdc-stage" role="application" aria-label={t('Dashboard canvas')} aria-busy="true" />
      </div>
    );
  }

  const DevIcon = DEVICE_ICON[device];
  const devName = t(DEVICE_LABEL[device]);
  const showChrome = !preview;

  // ---- empty states inside the sheet (content placeholders, dashboard tokens) -----------------------------------------
  let emptyState: ReactNode = null;
  if (blank) emptyState = <BlankBlock onStartFromTemplate={props.onStartFromTemplate} onOpenLibrary={props.onOpenLibrary} />;
  else if (allHidden)
    emptyState = (
      <div className="cdc-empty" data-kind="hidden" data-cdc-ui="">
        <span className="cdc-empty-icon">
          <EyeOff aria-hidden />
        </span>
        <div className="cdc-empty-title">{t('Nothing is visible on {device}', { device: devName })}</div>
        <Button size="sm" variant="primary" icon={<Eye aria-hidden />} onClick={() => useEditor.getState().setVisibility(hiddenTopLevel(shown, layout), device, true)}>
          {t('Show all on {device}', { device: devName })}
        </Button>
      </div>
    );

  const stageAttrs: Record<string, string | undefined> = {
    'data-entered': build && selection.enteredGroup ? selection.enteredGroup : undefined,
    'data-blank': blank ? '1' : undefined,
    'data-grab': grab ? '1' : undefined,
  };

  return (
    <div className={`cdc ${props.className ?? ''}`} data-device={device}>
      {props.notices}
      {props.versionBanner && versionPreview && (
        <div className="cdc-notice" data-tone="accent" role="status" data-cdc-ui="">
          <History aria-hidden />
          <span className="cdc-notice-text">{t('Preview of the version from {time}', { time: dateTime(versionPreview.savedAt) })}</span>
          <Button size="sm" variant="primary" onClick={() => useEditor.getState().loadVersionAsDraft(versionPreview.doc, versionPreview.savedAt)}>
            {t('Restore')}
          </Button>
          <Button size="sm" variant="tertiary" onClick={() => useEditor.getState().closeVersionPreview()}>
            {t('Close')}
          </Button>
        </div>
      )}
      {build && custom && !dismissed[device] && (
        <div ref={noticeRef} className="cdc-notice" role="status" data-cdc-ui="">
          {confirmReset ? <TriangleAlert aria-hidden /> : <Info aria-hidden />}
          {confirmReset ? (
            <>
              <span className="cdc-notice-text">{t('Reset {device} to the automatic layout?', { device: devName })}</span>
              <Button
                size="sm"
                variant="danger"
                data-cdc-focus="reset"
                onClick={() => {
                  setConfirmReset(false);
                  useEditor.getState().resetDeviceToAuto(device);
                  announce(t('{device} layout reset to auto.', { device: devName }));
                  // the notice goes away with the custom layout: back to the canvas (A11Y-6)
                  requestAnimationFrame(() => focusCanvas());
                }}
              >
                {t('Reset')}
              </Button>
              <Button
                size="sm"
                variant="tertiary"
                onClick={() => {
                  setConfirmReset(false);
                  focusNotice('[data-cdc-focus="reset-auto"]');
                }}
              >
                {t('Cancel')}
              </Button>
            </>
          ) : (
            <>
              <span className="cdc-notice-text">{t('{device} layout is now custom. Desktop edits no longer rearrange it.', { device: devName })}</span>
              <Button
                size="sm"
                variant="tertiary"
                data-cdc-focus="reset-auto"
                onClick={() => {
                  setConfirmReset(true);
                  focusNotice('[data-cdc-focus="reset"]');
                }}
              >
                {t('Reset to auto')}
              </Button>
              <button
                type="button"
                className="cc-iconbtn"
                aria-label={t('Dismiss')}
                title={t('Dismiss')}
                onClick={() => {
                  setDismissed((d) => ({ ...d, [device]: true }));
                  requestAnimationFrame(() => focusCanvas());
                }}
              >
                <X aria-hidden />
              </button>
            </>
          )}
        </div>
      )}
      {showChrome && <Ruler measure={measure} index={index} layout={layout} cols={shown.cols[device]} rowPx={rowPx} gapPx={gapPx} outerPx={outerPx} z={z} />}
      <div
        ref={stageCb}
        className="cdc-stage"
        role="application"
        aria-label={t('Dashboard canvas')}
        aria-roledescription={t('layout editor')}
        tabIndex={build && widgets > 0 ? -1 : 0}
        {...stageAttrs}
      >
        <div ref={contentCb} className="cdc-content">
          <div ref={deviceRef} className="cdc-device" data-device={device}>
            <DashboardRenderer
              doc={shown}
              mode={preview ? 'preview' : 'edit'}
              device={device}
              range={preview ? (previewRange ?? undefined) : undefined}
              width={deviceW}
              zoom={z}
              edit={bindings}
              showHidden={build && showHidden}
              registerItemEl={registerItemEl}
              registerSectionEl={registerSectionEl}
              emptyState={emptyState}
              className="cdc-sheet"
            />
            <BackgroundPositioner deviceRef={deviceRef} />
          </div>
          {showChrome && (
            <ChromeLayer
              measure={measure}
              doc={shown}
              layout={layout}
              index={index}
              device={device}
              z={z}
              deviceWidth={deviceW}
              editorZoom={editorZoom}
              rowPx={rowPx}
              gapPx={gapPx}
              outerPx={outerPx}
              bracketPx={bracketPx}
              build={build}
              blank={blank}
              marquee={marquee}
              focus={focus}
              insertion={libInsert ? { y: libInsert.y, label: true } : secInsert ? { y: secInsert.y, label: false } : null}
              onSectionInsertion={setSecInsert}
              contentEl={contentEl}
              onGripPointerDown={onGripPointerDown}
            />
          )}
        </div>
      </div>
      {showChrome && (
        <footer className="cdc-foot" aria-label={t('Canvas status')}>
          <span className="cdc-foot-item">
            <DevIcon aria-hidden />
            <span>
              {t('{device} · {cols} columns · {width} px · row {row} px · gap {gap} px', {
                device: devName,
                cols: shown.cols[device],
                width: deviceW,
                row: Math.round(metrics.rowRem * 16),
                gap: shown.design.gap,
              })}
            </span>
          </span>
          <span className="cdc-foot-grow" />
          {foldRow !== null && <span className="cdc-foot-item">{t('{ratio} fold at row {n}', { ratio: shown.design.foldGuide, n: foldRow })}</span>}
          {widgets >= LIMITS.widgetsNotice && (
            <span className="cdc-foot-item cdc-foot-warn" title={t('Many live widgets can slow down older devices.')}>
              <TriangleAlert aria-hidden />
              {t('{n} of {max} widgets', { n: widgets, max: LIMITS.widgetsPerDashboard })}
            </span>
          )}
          {(hidden > 0 || showHidden) && build && (
            <MenuButton
              className="cdc-foot-btn"
              label={t('Hidden widgets')}
              placement="top-end"
              width="14rem"
              items={[{ id: 'outlines', label: t('Show hidden as outlines'), checked: showHidden, onSelect: () => useEditor.getState().toggle('showHidden') }]}
            >
              <EyeOff aria-hidden />
              {tn(hidden, '{n} hidden on {device}', '{n} hidden on {device}', { device: devName })}
            </MenuButton>
          )}
          <span className="cdc-foot-item">
            {tn(widgets, '{n} widget', '{n} widgets')} · {tn(shown.sections.length, '{n} section', '{n} sections')}
          </span>
          {unavailable > 0 && (
            <span className="cc-pill" data-tone="na">
              {tn(unavailable, '{n} unavailable source', '{n} unavailable sources')}
            </span>
          )}
          {build && selection.items.length > 0 && (
            <span className="cdc-foot-item">
              {tn(selection.items.length, '{n} selected', '{n} selected')} · <Kbd>Esc</Kbd> {t('clears')}
            </span>
          )}
        </footer>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// New blank dashboard (§5.4.2): permanent grid overlay, one centred block, three quick buttons, template link.

function BlankBlock({ onStartFromTemplate, onOpenLibrary }: { onStartFromTemplate?: () => void; onOpenLibrary?: () => void }) {
  const dragType = useEditor((s) => s.dragType);
  const [over, setOver] = useState(false);
  const add = (type: string) => {
    const st = useEditor.getState();
    const id = st.addWidget(type, st.doc?.sections[0]?.id);
    if (id) {
      const def = getWidgetType(type);
      announce(t('Added {name}.', { name: def ? t(def.name) : type }));
      requestAnimationFrame(() => focusCanvasItem(id));
    }
  };
  const press = t('or press {key} and pick one from the library');
  const [before, after] = press.split('{key}');
  return (
    <div
      className="cdc-empty"
      data-kind="blank"
      data-cdc-ui=""
      data-over={over ? '1' : undefined}
      onDragOver={(e) => {
        if (!dragType) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        if (!over) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!dragType) return;
        e.preventDefault();
        add(dragType);
        useEditor.getState().setDragType(null);
      }}
    >
      <span className="cdc-empty-icon">
        <LayoutTemplate aria-hidden />
      </span>
      <div className="cdc-empty-title">{t('Drag a widget here')}</div>
      <div className="cdc-empty-sub">
        {before}
        {onOpenLibrary ? (
          <button type="button" className="cdc-empty-link" onClick={onOpenLibrary} aria-label={t('Open the widget library')}>
            <Kbd>/</Kbd>
          </button>
        ) : (
          <Kbd>/</Kbd>
        )}
        {after ?? ''}
      </div>
      <div className="cdc-empty-quick">
        {QUICK_TYPES.map(({ type, icon: Icon }) => {
          const def = getWidgetType(type);
          if (!def) return null;
          return (
            <Button key={type} size="sm" icon={<Icon aria-hidden />} onClick={() => add(type)}>
              {t(def.name)}
            </Button>
          );
        })}
      </div>
      {onStartFromTemplate && (
        <button type="button" className="cdc-empty-link" onClick={onStartFromTemplate}>
          {t('Start from a template instead')}
        </button>
      )}
    </div>
  );
}
