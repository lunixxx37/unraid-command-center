// Grid geometry helpers: collision checks for free placement, vertical compaction (auto-arrange),
// first free spot, overlap resolution and reading-order reflow. Pure functions over { id, rect } lists.

import type { Rect } from '../model/types';

export interface Placed { id: string; x: number; y: number; w: number; h: number }

/** True when two rectangles overlap (touching edges do not overlap). */
export function collides(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Pairs of overlapping items. */
export function findCollisions(items: readonly Placed[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (collides(items[i], items[j])) out.push([items[i].id, items[j].id]);
  return out;
}

/** Lowest row below all items (0 for none). */
export function bottom(items: readonly Rect[]): number {
  return items.reduce((m, r) => Math.max(m, r.y + r.h), 0);
}

/**
 * Free-placement check (§5.4.1 "no overlap", §5.4.2 invalid drop): can `rect` be placed without leaving the grid
 * and without overlapping another item? `ignore` excludes the item being moved.
 */
export function canPlace(items: readonly Placed[], rect: Rect, cols: number, ignore?: string | ReadonlySet<string>): boolean {
  if (rect.x < 0 || rect.y < 0 || rect.w < 1 || rect.h < 1 || rect.x + rect.w > cols) return false;
  const skip = (id: string) => (typeof ignore === 'string' ? id === ignore : !!ignore?.has(id));
  return !items.some((it) => !skip(it.id) && collides(it, rect));
}

/** First free cell (top to bottom, left to right) where a w × h item fits. */
export function firstFreeSpot(items: readonly Placed[], w: number, h: number, cols: number): { x: number; y: number } {
  const ww = Math.min(Math.max(1, w), cols);
  const maxY = bottom(items);
  for (let y = 0; y <= maxY; y++) {
    for (let x = 0; x + ww <= cols; x++) if (canPlace(items, { x, y, w: ww, h }, cols)) return { x, y };
  }
  return { x: 0, y: maxY };
}

const byReading = (a: Placed, b: Placed) => a.y - b.y || a.x - b.x;

/** Vertical compaction (auto-arrange): every item floats up as far as it can without overlapping. */
export function compactVertical(items: readonly Placed[], cols: number): Placed[] {
  const placed: Placed[] = [];
  for (const it of [...items].sort(byReading)) {
    const r: Placed = { ...it, x: Math.max(0, Math.min(it.x, cols - Math.min(it.w, cols))), w: Math.min(it.w, cols) };
    r.y = 0;
    while (placed.some((p) => collides(p, r))) {
      // jump below the lowest collider in one step
      r.y = Math.max(...placed.filter((p) => collides(p, r)).map((p) => p.y + p.h));
    }
    // never move an item further down than it was
    if (r.y > it.y && !placed.some((p) => collides(p, { ...r, y: it.y }))) r.y = it.y;
    placed.push(r);
  }
  return placed;
}

/**
 * Overlap resolution for free placement: items keep their place in reading order; an item that overlaps an
 * earlier one is pushed down just below it. Nothing moves up.
 */
export function resolveCollisions(items: readonly Placed[], cols: number): Placed[] {
  const placed: Placed[] = [];
  for (const it of [...items].sort(byReading)) {
    const w = Math.min(Math.max(1, it.w), cols);
    const r: Placed = { ...it, w, x: Math.max(0, Math.min(it.x, cols - w)) };
    let guard = 0;
    while (guard++ < 10_000) {
      const hit = placed.filter((p) => collides(p, r));
      if (!hit.length) break;
      r.y = Math.max(...hit.map((p) => p.y + p.h));
    }
    placed.push(r);
  }
  return placed;
}

/**
 * Reflow in reading order onto a grid of `cols` columns (Tablet Auto, §9.2). Each item keeps its preferred x if
 * possible; it takes the position with the lowest top edge (ties: nearest to the preferred x) and never above
 * the previous item, so the reading order is preserved.
 */
export function reflow(items: readonly (Placed & { prefX?: number })[], cols: number): Placed[] {
  const sky = new Array<number>(cols).fill(0);
  const out: Placed[] = [];
  let lastY = 0;
  for (const it of [...items].sort(byReading)) {
    const w = Math.min(Math.max(1, it.w), cols);
    const pref = Math.max(0, Math.min(it.prefX ?? it.x, cols - w));
    let best = { x: pref, y: Number.POSITIVE_INFINITY, d: Number.POSITIVE_INFINITY };
    for (let x = 0; x + w <= cols; x++) {
      let y = lastY;
      for (let c = x; c < x + w; c++) y = Math.max(y, sky[c]);
      const d = Math.abs(x - pref);
      if (y < best.y || (y === best.y && d < best.d)) best = { x, y, d };
    }
    const r: Placed = { ...it, x: best.x, y: best.y, w };
    delete (r as { prefX?: number }).prefX;
    for (let c = r.x; c < r.x + w; c++) sky[c] = r.y + r.h;
    lastY = r.y;
    out.push(r);
  }
  return out;
}
