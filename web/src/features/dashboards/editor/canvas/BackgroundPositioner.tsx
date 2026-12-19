// On-canvas positioning of the background image (spec §8.7 focal point and zoom). Switched on with "Position on
// canvas" in Design › Background; shown over the sheet while the editor is in Design mode with an image background.
// The overlay covers the sheet, so widgets cannot be selected or dragged while it is on.
//
//   drag            the image follows the pointer (one drag = one undo step)
//   Ctrl + wheel    zoom around the focal point (plain wheel keeps scrolling the canvas; pinch-zoom on touchpads
//                   arrives as Ctrl + wheel too)
//   arrow keys      focal point ±1 %, Shift ±10 %
//   Enter, Esc      done (Esc closes the overlay first: an Esc layer above the panels, never leaves Design mode)
//
// Pointer deltas and the box size are both measured on screen (getBoundingClientRect), so the editor zoom (a CSS
// transform on the sheet) cancels out; the tile size is converted with the box's own screen / CSS px ratio and its
// display factor (BG_SCALE_VAR). With "Fixed while scrolling" the box is the sticky layer (viewport height × editor
// zoom, so it has the real screen's proportions); the crosshair is placed on that measured box.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { Check, Move } from 'lucide-react';
import { t } from '@/i18n';
import { useEditor } from '../store';
import { ESC_PRIORITY, useEscapeLayer } from '../keyboard';
import { announce } from '../announcer';
import { effectiveZoom, imageFocus } from '../../render/style';
import type { Background } from '../../model/types';
import { bgPositioningAvailable, bgScaleOf, focusText, nextGesture, nudgeFocus, panFocus, stopBgPositioning, useBgPositioner, wheelZoom, withFocus, withZoom, type Focus, type PanGeometry } from './bgPosition';

type ImageBg = Extract<Background, { kind: 'image' }>;

/** Esc order: above a floating panel, below Preview (the overlay is never shown in Preview). */
export const ESC_PRIORITY_BG_POSITION = ESC_PRIORITY.panel + 5;

function currentImage(): ImageBg | null {
  const b = useEditor.getState().doc?.design.background;
  return b && b.kind === 'image' ? b : null;
}

function writeBg(bg: ImageBg, name: string, coalesce: string) {
  useEditor.getState().updateDesign({ background: bg }, { name, coalesceKey: `bg:${coalesce}` });
}

/** The image's clipping box inside the sheet root (fixed layer or root), else the root itself. */
function boxElement(sheet: HTMLElement): HTMLElement {
  return sheet.querySelector<HTMLElement>('.cd-bg-img') ?? sheet;
}

/**
 * Geometry of the image box on screen. The tile scale is the box's screen / CSS px ratio times its display factor
 * (the editor zoom on the root, BG_SCALE_VAR), because the tile size is multiplied by that factor.
 */
export function measureGeometry(box: HTMLElement, bg: ImageBg): PanGeometry {
  const r = box.getBoundingClientRect();
  const css = box.offsetWidth;
  const screen = css > 0 && r.width > 0 ? r.width / css : 1;
  return { box: { w: r.width, h: r.height }, image: { w: bg.width, h: bg.height }, fit: bg.fit, zoom: effectiveZoom(bg), scale: screen * bgScaleOf(box) };
}

/**
 * Where the focal point sits, in % of the overlay (which covers the sheet root): the point focus% of the image box.
 * Measured, because a fixed background's box is the sticky layer (viewport height, moves with the stage scroll),
 * not the root. Null when nothing can be measured (the caller falls back to focus% of the overlay).
 */
export function focusMark(overlay: HTMLElement, box: HTMLElement, f: Focus): { x: number; y: number } | null {
  const o = overlay.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  if (!(o.width > 0 && o.height > 0 && b.width > 0 && b.height > 0)) return null;
  const x = ((b.left - o.left + (f.x / 100) * b.width) / o.width) * 100;
  const y = ((b.top - o.top + (f.y / 100) * b.height) / o.height) * 100;
  // the root clips the layer: keep the mark on the sheet
  const fit = (v: number) => Math.round(Math.min(100, Math.max(0, v)) * 100) / 100;
  return { x: fit(x), y: fit(y) };
}

/** "X 34 %, Y 60 %" for assistive technology. */
export function focusValueText(f: Focus): string {
  const v = focusText(f);
  return t('X {x} %, Y {y} %', v);
}

export function BackgroundPositioner({ deviceRef }: { deviceRef: RefObject<HTMLDivElement | null> }) {
  const active = useBgPositioner((s) => s.active);
  const available = useEditor(bgPositioningAvailable);
  const bg = useEditor((s) => (s.doc?.design.background.kind === 'image' ? s.doc.design.background : null));
  const show = active && available && !!bg;

  // leaving Design mode, Preview, removing the image … switch the overlay off
  useEffect(() => {
    if (active && !available) stopBgPositioning();
  }, [active, available]);
  useEffect(() => () => stopBgPositioning(), []);

  const finish = useCallback(() => {
    stopBgPositioning();
    announce(t('Background image positioned.'));
  }, []);
  useEscapeLayer(show, ESC_PRIORITY_BG_POSITION, finish);

  if (!show || !bg) return null;
  return <Overlay deviceRef={deviceRef} bg={bg} onDone={finish} />;
}

function Overlay({ deviceRef, bg, onDone }: { deviceRef: RefObject<HTMLDivElement | null>; bg: ImageBg; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; start: Focus; geo: PanGeometry; key: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const focus = imageFocus(bg);
  const zoom = effectiveZoom(bg);

  // follow the sheet root (offsets inside .cdc-device, which is the positioned parent)
  useLayoutEffect(() => {
    const sheet = deviceRef.current?.querySelector<HTMLElement>('.cdc-sheet');
    if (!sheet) return;
    const update = () => setRect((r) => (r && r.left === sheet.offsetLeft && r.top === sheet.offsetTop && r.width === sheet.offsetWidth && r.height === sheet.offsetHeight ? r : { left: sheet.offsetLeft, top: sheet.offsetTop, width: sheet.offsetWidth, height: sheet.offsetHeight }));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(sheet);
    return () => ro.disconnect();
  }, [deviceRef]);

  // a fixed background's box is the sticky layer, not the root: place the crosshair on the measured box and follow
  // the stage scroll (the layer moves relative to the sheet)
  const fixed = !!bg.fixed;
  const [mark, setMark] = useState<Focus | null>(null);
  useLayoutEffect(() => {
    if (!fixed) {
      setMark(null);
      return;
    }
    const place = () => {
      const sheet = deviceRef.current?.querySelector<HTMLElement>('.cdc-sheet');
      const o = ref.current;
      if (!sheet || !o) return;
      const m = focusMark(o, boxElement(sheet), imageFocus(currentImage() ?? bg));
      setMark((p) => (p === m || (p && m && p.x === m.x && p.y === m.y) ? p : m));
    };
    place();
    document.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [fixed, bg, rect, deviceRef]);
  const at = fixed && mark ? mark : focus;

  // announce and take focus once, so arrows, Enter and Esc work at once
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    announce(t('Positioning the background image. Drag to move it, Ctrl + wheel zooms, arrow keys nudge, Enter or Escape when done.'));
  }, []);

  // Ctrl + wheel zooms the image (non-passive, and kept away from the canvas zoom on the stage)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const cur = currentImage();
      if (!cur) return;
      const next = wheelZoom(effectiveZoom(cur), e.deltaY, cur.fit);
      if (next !== effectiveZoom(cur)) writeBg(withZoom(cur, next), t('Zoom background image'), 'zoom');
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('.cdc-bgpos-hud'))) return;
    const sheet = deviceRef.current?.querySelector<HTMLElement>('.cdc-sheet');
    const cur = currentImage();
    if (!sheet || !cur) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events in tests */
    }
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, start: imageFocus(cur), geo: measureGeometry(boxElement(sheet), cur), key: `focus:${nextGesture()}` };
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const cur = currentImage();
    if (!cur) return;
    const f = panFocus(d.start, e.clientX - d.x, e.clientY - d.y, d.geo);
    const now = imageFocus(cur);
    if (f.x !== now.x || f.y !== now.y) writeBg(withFocus(cur, f), t('Move background image'), d.key);
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDone();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = currentImage();
    if (!cur) return;
    const next = nudgeFocus(imageFocus(cur), e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    const now = imageFocus(cur);
    if (next.x !== now.x || next.y !== now.y) writeBg(withFocus(cur, next), t('Move background image'), 'focus:keys');
  };

  const v = focusText(focus);
  return (
    <div
      ref={ref}
      className="cdc-bgpos"
      data-cdc-ui=""
      data-cc-keys=""
      data-dragging={dragging ? '1' : undefined}
      role="slider"
      tabIndex={0}
      aria-label={t('Background image position')}
      aria-roledescription={t('2D position')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(focus.x)}
      aria-valuetext={focusValueText(focus)}
      style={rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      <span className="cdc-bgpos-focus" style={{ left: `${at.x}%`, top: `${at.y}%` }} aria-hidden />
      <div className="cdc-bgpos-hud" role="group" aria-label={t('Background image')}>
        <Move className="cdc-bgpos-icon" aria-hidden />
        <span className="cdc-bgpos-values num" aria-hidden>
          {t('X {x} % · Y {y} % · {zoom} %', { x: v.x, y: v.y, zoom })}
        </span>
        <span className="cdc-bgpos-hint">{t('Drag to move · Ctrl + wheel to zoom')}</span>
        <button type="button" className="cc-btn" data-size="sm" data-variant="primary" onClick={onDone}>
          <Check className="size-3.5" aria-hidden />
          {t('Done')}
        </button>
      </div>
    </div>
  );
}
