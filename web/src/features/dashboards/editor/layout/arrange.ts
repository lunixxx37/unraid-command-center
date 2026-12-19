// Pure helpers of the phone Arrange view (spec §5.1 "< 640 px"): the mobile layout as an ordered list.
// Reordering and height presets re-flow one section of the mobile layout in list order, keeping each item's
// width (a half-width pair stays a pair when it still fits a row).

import type { ItemId, Rect } from '../../model/types';

/** Height presets of the Arrange view in grid rows. */
export const HEIGHT_PRESETS = { S: 2, M: 4, L: 6 } as const;
export type HeightPreset = keyof typeof HEIGHT_PRESETS;

/** Preset that matches a height exactly, or null (a custom height). */
export function presetOf(h: number): HeightPreset | null {
  for (const k of Object.keys(HEIGHT_PRESETS) as HeightPreset[]) if (HEIGHT_PRESETS[k] === h) return k;
  return null;
}

/** Move `id` one place up (-1) or down (+1) in `order`; returns the same array when it cannot move. */
export function moveInOrder(order: readonly ItemId[], id: ItemId, dir: -1 | 1): readonly ItemId[] {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = order.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/**
 * Lay out items row by row in the given order: each item keeps its width (clamped to the columns) and starts
 * at the next free x of the current row; it opens a new row when it does not fit. Rows are as tall as their
 * tallest item. Hidden items keep their entry but take no space.
 */
export function flowLayout(order: readonly ItemId[], sizes: Readonly<Record<ItemId, { w: number; h: number; hidden?: boolean }>>, cols: number): Record<ItemId, Rect> {
  const out: Record<ItemId, Rect> = {};
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const id of order) {
    const s = sizes[id];
    if (!s) continue;
    const w = Math.max(1, Math.min(cols, Math.round(s.w)));
    const h = Math.max(1, Math.round(s.h));
    if (s.hidden) {
      out[id] = { x: 0, y: y + rowH, w, h };
      continue;
    }
    if (x + w > cols) {
      y += rowH;
      x = 0;
      rowH = 0;
    }
    out[id] = { x, y, w, h };
    x += w;
    rowH = Math.max(rowH, h);
  }
  return out;
}
