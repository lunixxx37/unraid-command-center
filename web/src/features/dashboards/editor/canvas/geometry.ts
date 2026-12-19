// Pure geometry of the editor canvas (spec §5.4, §6.3): rectangles in visual px of the canvas content element,
// grid cell math at a display factor z, fit zoom, smart guides and marquee hit-testing. No DOM access here, so
// everything is unit-tested (editor/canvas/__tests__/geometry.test.ts).

import type { Device } from '../../model/types';

/** A rectangle in visual px, relative to the canvas content element (it scrolls with the stage). */
export interface R {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const EMPTY_RECT: R = { x: 0, y: 0, w: 0, h: 0 };

/** Stage padding (§5.1: 20 / 24 px) and the device outline around the Mobile sheet (§9.1). */
export const STAGE_PAD_X = 24;
export const STAGE_PAD_Y = 20;
export const MOBILE_OUTLINE_PAD = 12;

export const ZOOM_MIN = 0.25;
/** largest zoom: the spec offers Fit · 50 · 75 · 100 · 125 % (§5.2), Ctrl+wheel stays within it (R9) */
export const ZOOM_MAX = 1.25;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export const right = (r: R) => r.x + r.w;
export const bottom = (r: R) => r.y + r.h;

export function intersects(a: R, b: R): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function union(rs: readonly R[]): R | null {
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  const r = Math.max(...rs.map(right));
  const b = Math.max(...rs.map(bottom));
  return { x, y, w: r - x, h: b - y };
}

/** Rectangle spanned by two points (marquee). */
export function rectFromPoints(ax: number, ay: number, bx: number, by: number): R {
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

/** `el` rect relative to `base` rect (both from getBoundingClientRect). */
export function relRect(el: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, base: Pick<DOMRect, 'left' | 'top'>): R {
  return { x: el.left - base.left, y: el.top - base.top, w: el.width, h: el.height };
}

export function sameRect(a: R | null | undefined, b: R | null | undefined): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}

// ---------------------------------------------------------------------------------------------------------------
// Zoom

/** Sheet width of the device in the editor (§9.1); Desktop may use a large-screen preview width. */
export function deviceSheetWidth(device: Device, desktopPreview: number | null, editorWidths: Record<Device, number>): number {
  return device === 'desktop' && desktopPreview ? desktopPreview : editorWidths[device];
}

/**
 * "Fit width" zoom (§5.2): the visual sheet width (device width × editor zoom) fills the stage minus its padding
 * (and the device outline on Mobile). Never above 100 %, never below the zoom minimum.
 */
export function fitZoom(stageWidth: number, sheetWidth: number, device: Device): number {
  if (!(stageWidth > 0) || !(sheetWidth > 0)) return 1;
  const avail = stageWidth - 2 * STAGE_PAD_X - (device === 'mobile' ? 2 * (MOBILE_OUTLINE_PAD + 1) : 0);
  return clamp(Math.floor((avail / sheetWidth) * 1000) / 1000, ZOOM_MIN / 2, 1);
}

/** Next zoom factor for Ctrl + wheel (exponential, so trackpad pinches feel even). */
export function wheelZoom(current: number, deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const next = current * Math.exp(-px * 0.0015);
  return Math.round(clamp(next, ZOOM_MIN, ZOOM_MAX) * 100) / 100;
}

/**
 * Scroll offsets that keep the logical sheet point under (px, py) of the stage viewport in place when the zoom
 * changes from `z0` to `z1`. `sheet0` / `sheet1` are the sheet origins (content coords) before and after.
 */
export function anchoredScroll(
  scroll: { left: number; top: number },
  pointer: { x: number; y: number },
  sheet0: { x: number; y: number },
  sheet1: { x: number; y: number },
  z0: number,
  z1: number,
): { left: number; top: number } {
  const lx = (scroll.left + pointer.x - sheet0.x) / z0;
  const ly = (scroll.top + pointer.y - sheet0.y) / z0;
  return { left: Math.max(0, sheet1.x + lx * z1 - pointer.x), top: Math.max(0, sheet1.y + ly * z1 - pointer.y) };
}

// ---------------------------------------------------------------------------------------------------------------
// Grid cells (visual px; z already applied by the caller)

export interface GridMetrics {
  cols: number;
  /** visual px */
  colW: number;
  gap: number;
  rowH: number;
}

/** Grid metrics of a grid whose visual rect is `grid`, with sheet-px row height and gap at display factor z. */
export function gridMetrics(grid: R, cols: number, rowPx: number, gapPx: number, z: number): GridMetrics {
  const gap = gapPx * z;
  const c = Math.max(1, cols);
  return { cols: c, gap, rowH: rowPx * z, colW: Math.max(0, (grid.w - gap * (c - 1)) / c) };
}

/** Cell (0-based) of a rectangle's top-left corner inside a grid. */
export function cellOf(r: R, grid: R, m: GridMetrics): { x: number; y: number } {
  const px = m.colW + m.gap;
  const py = m.rowH + m.gap;
  return {
    x: clamp(Math.round((r.x - grid.x) / (px || 1)), 0, m.cols - 1),
    y: Math.max(0, Math.round((r.y - grid.y) / (py || 1))),
  };
}

/** Size in cells of a rectangle inside a grid. */
export function spanOf(r: R, m: GridMetrics): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round((r.w + m.gap) / (m.colW + m.gap || 1))),
    h: Math.max(1, Math.round((r.h + m.gap) / (m.rowH + m.gap || 1))),
  };
}

/** Column bands of a grid (visual px, relative to the grid's left edge). */
export function columnBands(m: GridMetrics): { x: number; w: number }[] {
  const out: { x: number; w: number }[] = [];
  for (let i = 0; i < m.cols; i++) out.push({ x: i * (m.colW + m.gap), w: m.colW });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Smart guides (§5.4.2): edges of the moving rectangle that line up with edges of siblings. Hints only.

export interface Guide {
  axis: 'x' | 'y';
  /** position of the line (x for vertical lines, y for horizontal ones) */
  at: number;
  /** extent along the other axis */
  from: number;
  to: number;
}

export function smartGuides(moving: R, others: readonly R[], tolerance = 1.5): Guide[] {
  const out: Guide[] = [];
  const seen = new Set<string>();
  const add = (g: Guide) => {
    const k = `${g.axis}:${Math.round(g.at)}`;
    const prev = seen.has(k) ? out.find((o) => `${o.axis}:${Math.round(o.at)}` === k) : undefined;
    if (prev) {
      prev.from = Math.min(prev.from, g.from);
      prev.to = Math.max(prev.to, g.to);
      return;
    }
    seen.add(k);
    out.push(g);
  };
  const mx = [moving.x, right(moving)];
  const my = [moving.y, bottom(moving)];
  for (const o of others) {
    for (const a of mx)
      for (const b of [o.x, right(o)])
        if (Math.abs(a - b) <= tolerance) add({ axis: 'x', at: b, from: Math.min(moving.y, o.y), to: Math.max(bottom(moving), bottom(o)) });
    for (const a of my)
      for (const b of [o.y, bottom(o)])
        if (Math.abs(a - b) <= tolerance) add({ axis: 'y', at: b, from: Math.min(moving.x, o.x), to: Math.max(right(moving), right(o)) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Marquee

/** Ids whose rectangles the marquee touches, in the given order. */
export function marqueeHits(marquee: R, rects: ReadonlyMap<string, R>, candidates: readonly string[]): string[] {
  if (marquee.w < 1 && marquee.h < 1) return [];
  return candidates.filter((id) => {
    const r = rects.get(id);
    return !!r && r.w > 0 && intersects(marquee, r);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Action bar placement (§5.4.2): above the top right corner; flips below when the item touches the top of the
// visible stage; never leaves the content to the left.

export function actionBarPlacement(item: R, barW: number, barH: number, viewTop: number, minLeft = 4): { x: number; y: number; flipped: boolean } {
  const gap = 6;
  const flipped = item.y - gap - barH < viewTop + 4;
  const y = flipped ? bottom(item) + gap : item.y - gap - barH;
  const x = Math.max(minLeft, right(item) + 3 - barW);
  return { x, y, flipped };
}

/** Insertion index for a section dragged by its grip: the gap whose midpoint is nearest above the pointer. */
export function sectionInsertIndex(pointerY: number, sections: readonly R[]): number {
  let i = 0;
  for (const s of sections) {
    if (pointerY > s.y + s.h / 2) i++;
  }
  return i;
}
