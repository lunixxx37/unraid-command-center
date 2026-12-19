// Background image positioning (spec §8.7 focal point and zoom): the pure pointer → focal-point mapping shared by
// the placement preview in Design › Background and the on-canvas overlay, and the overlay's on / off state.
//
// CSS semantics the mapping is derived from (render/style.ts imageLayerStyle):
//   - background-position "x% y%" puts the image's point x% onto the box's point x%, so the image's left edge lies
//     at  L = x/100 · (Bw − Rw)  where Bw is the box width and Rw the rendered image width;
//   - cover / contain: the fitted size  k · I  with  k = max(Bw/Iw, Bh/Ih)  (cover) or  min(…)  (contain), scaled by
//     the zoom about the focal point (transform-origin "x% y%"), which keeps the point in place, so with the zoom
//     Rw = k · Iw · zoom/100  and the formula above still holds;
//   - tile: the tile is  Iw · zoom/100  CSS px wide (no transform).
// Dragging by dx moves the image edge by dx when  x' = x + dx · 100 / (Bw − Rw).  An overflowing axis (Rw > Bw) moves
// the focal point against the pointer; an axis with free space (contain, small zoom) moves the image within that
// space; an axis that fits exactly cannot move (the focal point stays). The result is clamped to 0–100 and kept with
// two decimals (the precision the model stores).
import { create } from 'zustand';
import type { Background } from '../../model/types';
import { BG_SCALE_VAR, nearestAnchor } from '../../render/style';
import { GESTURE_MARK } from '../history';
import type { EditorState } from '../store-types';

type ImageBg = Extract<Background, { kind: 'image' }>;

export interface Focus {
  x: number;
  y: number;
}

export interface PanGeometry {
  /** clipping box on screen (px) */
  box: { w: number; h: number };
  /** natural size of the stored image (px) */
  image: { w: number; h: number };
  fit: ImageBg['fit'];
  /** effective zoom in % (render/style.ts effectiveZoom) */
  zoom: number;
  /**
   * Screen px per CSS px of the box (an ancestor `transform: scale`, e.g. the editor zoom, when the box is inside the
   * scaled sheet; 1 otherwise). Only the tile size depends on it: cover / contain sizes follow from the box itself.
   */
  scale?: number;
}

/** Below this slack (screen px) an axis counts as an exact fit and cannot pan. */
const EXACT = 0.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Rendered image (cover / contain) or tile size on screen, zoom included. */
export function renderedSize(g: PanGeometry): { w: number; h: number } {
  const iw = Math.max(1, g.image.w);
  const ih = Math.max(1, g.image.h);
  const z = (Number.isFinite(g.zoom) && g.zoom > 0 ? g.zoom : 100) / 100;
  if (g.fit === 'tile') {
    const s = g.scale && g.scale > 0 ? g.scale : 1;
    return { w: iw * z * s, h: ih * z * s };
  }
  const kx = g.box.w / iw;
  const ky = g.box.h / ih;
  const k = g.fit === 'contain' ? Math.min(kx, ky) : Math.max(kx, ky);
  return { w: iw * k * z, h: ih * k * z };
}

function axis(start: number, d: number, box: number, rendered: number): number {
  const slack = box - rendered;
  if (!Number.isFinite(slack) || Math.abs(slack) < EXACT || !Number.isFinite(d)) return start;
  return round2(clamp(start + (d * 100) / slack, 0, 100));
}

/**
 * Focal point after the pointer moved by (dx, dy) screen px since `start`, so the image follows the pointer.
 * Pure: pass the start of the gesture and the total delta (not per-move increments).
 */
export function panFocus(start: Focus, dx: number, dy: number, g: PanGeometry): Focus {
  const r = renderedSize(g);
  return { x: axis(start.x, dx, g.box.w, r.w), y: axis(start.y, dy, g.box.h, r.h) };
}

/** True when dragging can move the image on at least one axis. */
export function canPan(g: PanGeometry): boolean {
  const r = renderedSize(g);
  return Math.abs(g.box.w - r.w) >= EXACT || Math.abs(g.box.h - r.h) >= EXACT;
}

/** Arrow-key nudge of a focal point: 1 %, with Shift 10 %; clamped. Null for keys that are not arrows. */
export function nudgeFocus(f: Focus, key: string, big: boolean): Focus | null {
  const s = big ? 10 : 1;
  const d: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
  const v = d[key];
  if (!v) return null;
  return { x: round2(clamp(f.x + v[0], 0, 100)), y: round2(clamp(f.y + v[1], 0, 100)) };
}

/** Zoom range in % per fit (cover never reveals gaps). */
export function zoomRange(fit: ImageBg['fit']): { min: number; max: number } {
  return { min: fit === 'cover' ? 100 : 25, max: 400 };
}

/** One wheel notch zooms by 10 %, rounded to an integer and clamped to the fit's range. */
export function wheelZoom(zoom: number, deltaY: number, fit: ImageBg['fit']): number {
  const { min, max } = zoomRange(fit);
  if (!deltaY) return clamp(Math.round(zoom), min, max);
  const next = deltaY < 0 ? zoom * 1.1 : zoom / 1.1;
  const r = Math.round(next);
  // always move at least one step, so small zoom values do not get stuck by rounding
  const stepped = r === Math.round(zoom) ? Math.round(zoom) + (deltaY < 0 ? 1 : -1) : r;
  return clamp(stepped, min, max);
}

/**
 * Display factor of an image box (render/style.ts BG_SCALE_VAR, inherited from the editor root or set by the
 * placement preview): the tile size is multiplied by it. 1 when unset or invalid.
 */
export function bgScaleOf(el: Element): number {
  const v = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(el).getPropertyValue(BG_SCALE_VAR)) : NaN;
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/** "X 34 % · Y 60 %" style text of a focal point (integers). */
export function focusText(f: Focus): { x: string; y: string } {
  return { x: String(Math.round(f.x)), y: String(Math.round(f.y)) };
}

// ---------------------------------------------------------------------------------------------------------------
// Document patches (the anchor is always written as the nearest one, so older readers degrade gracefully)

/** The image background with a free focal point (and its nearest 3×3 anchor). */
export function withFocus(bg: ImageBg, f: Focus): ImageBg {
  return { ...bg, focusX: round2(clamp(f.x, 0, 100)), focusY: round2(clamp(f.y, 0, 100)), position: nearestAnchor(f.x, f.y) };
}

/** The image background with a zoom (integer %, clamped to the fit's range; 100 removes the key). */
export function withZoom(bg: ImageBg, zoom: number): ImageBg {
  const { min, max } = zoomRange(bg.fit);
  const z = clamp(Math.round(zoom), min, max);
  const { zoom: _old, ...rest } = bg;
  void _old;
  return z === 100 ? rest : { ...rest, zoom: z };
}

/** "Reset position": centre anchor, no free focal point, zoom 100. */
export function withoutPlacement(bg: ImageBg): ImageBg {
  const { focusX: _x, focusY: _y, zoom: _z, ...rest } = bg;
  void _x;
  void _y;
  void _z;
  return { ...rest, position: 'center' };
}

let gestureSeq = 0;
/**
 * A fresh coalesce suffix per pointer gesture: one drag = one undo step however long it pauses (GESTURE_MARK merges
 * without the time limit), two quick drags stay two steps.
 */
export function nextGesture(): string {
  return `${++gestureSeq}${GESTURE_MARK}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Overlay state: switched on from Design › Background ("Position on canvas"), shown by the canvas while the editor
// is in Design mode with an image background (not in Preview or a version preview).

interface BgPositionerState {
  active: boolean;
}

export const useBgPositioner = create<BgPositionerState>(() => ({ active: false }));

export function startBgPositioning(): void {
  useBgPositioner.setState({ active: true });
}

export function stopBgPositioning(): void {
  if (useBgPositioner.getState().active) useBgPositioner.setState({ active: false });
}

/** True when the editor state allows positioning the background image on the canvas. */
export function bgPositioningAvailable(s: Pick<EditorState, 'mode' | 'preview' | 'versionPreview' | 'doc'>): boolean {
  return s.mode === 'design' && !s.preview && !s.versionPreview && s.doc?.design.background.kind === 'image';
}
