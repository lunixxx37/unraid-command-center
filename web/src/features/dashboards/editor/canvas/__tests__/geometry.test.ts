// Pure geometry of the editor canvas: zoom (fit, wheel, anchoring), grid cells at a display factor, smart guides,
// marquee hits, action bar placement, section insertion and the library-drop math at zoom ≠ 1.
import { describe, expect, it } from 'vitest';
import {
  actionBarPlacement,
  anchoredScroll,
  cellOf,
  columnBands,
  deviceSheetWidth,
  fitZoom,
  gridMetrics,
  marqueeHits,
  rectFromPoints,
  sectionInsertIndex,
  smartGuides,
  spanOf,
  union,
  wheelZoom,
  ZOOM_MAX,
  ZOOM_MIN,
  type R,
} from '../geometry';

const WIDTHS = { desktop: 1280, tablet: 820, mobile: 390 } as const;

describe('zoom', () => {
  it('fits the device width into the stage minus its padding, never above 100 %', () => {
    // 1280 px sheet in a 1000 px stage: (1000 − 48) / 1280
    expect(fitZoom(1000, 1280, 'desktop')).toBeCloseTo(0.743, 3);
    expect(fitZoom(3000, 1280, 'desktop')).toBe(1);
    // mobile subtracts the device outline
    expect(fitZoom(400, 390, 'mobile')).toBeCloseTo((400 - 48 - 26) / 390, 2);
    expect(fitZoom(0, 1280, 'desktop')).toBe(1);
  });

  it('uses the Desktop preview width when set', () => {
    expect(deviceSheetWidth('desktop', 1920, WIDTHS)).toBe(1920);
    expect(deviceSheetWidth('tablet', 1920, WIDTHS)).toBe(820);
    expect(deviceSheetWidth('desktop', null, WIDTHS)).toBe(1280);
  });

  it('zooms exponentially with the wheel and clamps', () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1);
    expect(wheelZoom(1, 100)).toBeLessThan(1);
    expect(wheelZoom(ZOOM_MAX, -1000)).toBe(ZOOM_MAX);
    expect(wheelZoom(ZOOM_MIN, 1000)).toBe(ZOOM_MIN);
    // line mode deltas are scaled to pixels
    expect(wheelZoom(1, 3, 1)).toBeCloseTo(wheelZoom(1, 48), 5);
  });

  it('keeps the sheet point under the pointer in place', () => {
    // pointer at (300, 200) of the viewport, no scroll, sheet at (24, 20); zoom 0.5 → 1
    const s = anchoredScroll({ left: 0, top: 0 }, { x: 300, y: 200 }, { x: 24, y: 20 }, { x: 24, y: 20 }, 0.5, 1);
    // logical point (300 − 24) / 0.5 = 552 → at zoom 1 it sits at 24 + 552 = 576; scroll so it is at 300 again
    expect(s.left).toBeCloseTo(276, 5);
    expect(s.top).toBeCloseTo(180, 5);
    // never negative
    expect(anchoredScroll({ left: 0, top: 0 }, { x: 10, y: 10 }, { x: 24, y: 20 }, { x: 0, y: 20 }, 1, 0.5).left).toBe(0);
  });
});

describe('grid cells at a display factor', () => {
  // 12 columns, sheet grid width 1240 px, gap 12, row 56 at z = 0.5 → visual 620 px
  const grid: R = { x: 100, y: 50, w: 620, h: 400 };
  const m = gridMetrics(grid, 12, 56, 12, 0.5);

  it('derives visual column width, gap and row height', () => {
    expect(m.gap).toBe(6);
    expect(m.rowH).toBe(28);
    expect(m.colW).toBeCloseTo((620 - 6 * 11) / 12, 6);
    expect(columnBands(m)).toHaveLength(12);
    expect(columnBands(m)[1].x).toBeCloseTo(m.colW + m.gap, 6);
  });

  it('maps a rectangle to its cell and span', () => {
    const r: R = { x: grid.x + 3 * (m.colW + m.gap), y: grid.y + 2 * (m.rowH + m.gap), w: 4 * m.colW + 3 * m.gap, h: 3 * m.rowH + 2 * m.gap };
    expect(cellOf(r, grid, m)).toEqual({ x: 3, y: 2 });
    expect(spanOf(r, m)).toEqual({ w: 4, h: 3 });
  });

  it('matches the grid library drop math at zoom ≠ 1', () => {
    // react-grid-layout computeDropPosition: left = (clientX − gridRect.left) / scale − itemWidth / 2, then calcXY.
    // With CSS zoom the grid rect is visual, so dividing by z gives sheet px; the cell must equal ours.
    const z = 0.5;
    const sheetCol = (1240 - 12 * 11) / 12; // sheet px column width
    const itemW = 3 * sheetCol + 2 * 12;
    const clientX = grid.x + 5 * (m.colW + m.gap) + (itemW * z) / 2; // pointer at the centre of a 3-wide item at col 5
    const left = (clientX - grid.x) / z - itemW / 2;
    const x = Math.round(left / (sheetCol + 12));
    expect(x).toBe(5);
    expect(cellOf({ x: grid.x + left * z, y: grid.y, w: itemW * z, h: 10 }, grid, m).x).toBe(5);
  });
});

describe('smart guides', () => {
  it('reports edges that line up, merged per line', () => {
    const moving: R = { x: 100, y: 100, w: 100, h: 50 };
    const a: R = { x: 100, y: 10, w: 40, h: 40 }; // left edges align
    const b: R = { x: 300, y: 150, w: 40, h: 40 }; // b.top = moving.bottom
    const c: R = { x: 500, y: 500, w: 10, h: 10 }; // nothing
    const g = smartGuides(moving, [a, b, c]);
    expect(g).toContainEqual({ axis: 'x', at: 100, from: 10, to: 150 });
    expect(g.find((x) => x.axis === 'y' && x.at === 150)).toMatchObject({ from: 100, to: 340 });
    expect(g.some((x) => x.at === 500 || x.at === 510)).toBe(false);
  });
});

describe('marquee and placement', () => {
  it('selects every rectangle the marquee touches', () => {
    const rects = new Map<string, R>([
      ['a', { x: 0, y: 0, w: 10, h: 10 }],
      ['b', { x: 50, y: 50, w: 10, h: 10 }],
      ['c', { x: 5, y: 5, w: 0, h: 0 }],
    ]);
    expect(marqueeHits(rectFromPoints(20, 20, 8, 8), rects, ['a', 'b', 'c'])).toEqual(['a']);
    expect(marqueeHits(rectFromPoints(0, 0, 100, 100), rects, ['b', 'a'])).toEqual(['b', 'a']);
    expect(marqueeHits(rectFromPoints(0, 0, 0, 0), rects, ['a'])).toEqual([]);
  });

  it('unions rectangles', () => {
    expect(union([{ x: 0, y: 5, w: 10, h: 10 }, { x: 20, y: 0, w: 5, h: 5 }])).toEqual({ x: 0, y: 0, w: 25, h: 15 });
    expect(union([])).toBeNull();
  });

  it('places the action bar above the top right corner and flips it at the top of the view', () => {
    const item: R = { x: 300, y: 200, w: 200, h: 100 };
    expect(actionBarPlacement(item, 180, 30, 0)).toEqual({ x: 323, y: 164, flipped: false });
    const top = actionBarPlacement(item, 180, 30, 180);
    expect(top.flipped).toBe(true);
    expect(top.y).toBe(306);
    // never left of the content
    expect(actionBarPlacement({ x: 0, y: 200, w: 20, h: 20 }, 180, 30, 0).x).toBe(4);
  });

  it('finds the insertion index of a dragged section', () => {
    const secs: R[] = [
      { x: 0, y: 0, w: 10, h: 100 },
      { x: 0, y: 120, w: 10, h: 100 },
      { x: 0, y: 240, w: 10, h: 100 },
    ];
    expect(sectionInsertIndex(10, secs)).toBe(0);
    expect(sectionInsertIndex(60, secs)).toBe(1);
    expect(sectionInsertIndex(200, secs)).toBe(2);
    expect(sectionInsertIndex(999, secs)).toBe(3);
  });
});
