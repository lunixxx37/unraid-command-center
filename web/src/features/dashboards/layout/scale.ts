// Width scaling rule (spec §5.4.1). Catalogue sizes are given for 12 columns. For another column count both the
// width and the minimum scale, so a widget's minimum keeps its physical width:
//   min' = min(columns, ceil(min × columns / 12))
//   w'   = clamp(round(w × columns / 12), min', columns)
// Heights never scale. Between two arbitrary column counts the rule goes through 12 (w × to / from).

import type { Rect } from '../model/types';

/** Minimum width (given in 12-column units) on a grid with `cols` columns. */
export function scaledMin(min12: number, cols: number): number {
  const m = Math.max(1, Math.floor(min12) || 1);
  return Math.max(1, Math.min(cols, Math.ceil((m * cols) / 12)));
}

/** Width `w` of a `fromCols` grid converted to `toCols`, clamped to [minTo, toCols]. */
export function scaleWidth(w: number, fromCols: number, toCols: number, minTo: number): number {
  const raw = Math.round((w * toCols) / fromCols);
  return Math.min(toCols, Math.max(Math.min(minTo, toCols), raw, 1));
}

export interface MinSize {
  /** minimum width in 12-column units (catalogue value) */
  minW: number;
  /** minimum height in rows */
  minH: number;
}

/**
 * Scale a rectangle from `fromCols` to `toCols`. `min` is the catalogue minimum in 12-column units (default 1×1).
 * x is scaled proportionally and moved left if the scaled widget would cross the right edge; y and h are kept
 * (h is raised to the minimum height).
 */
export function scaleRect(rect: Rect, fromCols: number, toCols: number, min?: MinSize): Rect {
  return scaleRectTo(rect, fromCols, toCols, scaledMin(min?.minW ?? 1, toCols), min?.minH ?? 1);
}

/** Like scaleRect, with the minimum width already given in target columns (used for group members, §5.5). */
export function scaleRectTo(rect: Rect, fromCols: number, toCols: number, minWTarget: number, minH = 1): Rect {
  const w = scaleWidth(rect.w, fromCols, toCols, minWTarget);
  const x = Math.max(0, Math.min(Math.round((rect.x * toCols) / fromCols), toCols - w));
  return { x, y: Math.max(0, Math.round(rect.y)), w, h: Math.max(Math.max(1, minH), Math.round(rect.h)) };
}

/**
 * Resize of a group (§5.5): member x and w are scaled from the old to the new group width (as column counts);
 * `minOf` returns each member's minimum width in grid columns (already scaled to the section's column count).
 */
export function scaleGroupMembers<K extends string>(members: Record<K, Rect>, oldW: number, newW: number, minOf: (id: K) => number): Record<K, Rect> {
  const out = {} as Record<K, Rect>;
  for (const id of Object.keys(members) as K[]) {
    const r = members[id];
    out[id] = { ...r, ...scaleRectTo(r, oldW, newW, Math.min(minOf(id), newW), 1), y: r.y, h: r.h };
  }
  return out;
}
