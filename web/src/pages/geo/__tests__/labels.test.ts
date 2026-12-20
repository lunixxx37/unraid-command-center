// Geo Map labels (product video, 30 d "Both"): "2 locations 8", "5 locations 8" and "4 locations 39" were drawn on
// top of each other at the US east coast, and cluster labels covered the server label in Europe. Labels now go to the
// largest clusters first and one that would overlap the server or a label already shown stays hidden.
import { describe, expect, it } from 'vitest';
import { bottomLabelBox, boxesOverlap, pickLabels, rightLabelBox, type Box } from '../labels';

const W = 90; // width of a "5 locations 8" label at 10 px mono
const H = 12;

describe('label boxes', () => {
  it('places a right label next to the symbol edge, vertically centred, with the symbol offset', () => {
    expect(rightLabelBox([100, 50], 14, 6, W, H)).toEqual({ x: 113, y: 44, w: W, h: H });
    expect(rightLabelBox([100, 50], 14, 6, W, H, 8)).toEqual({ x: 121, y: 44, w: W, h: H });
  });
  it('places a bottom label centred below the symbol', () => {
    expect(bottomLabelBox([200, 100], 12, 10, 80, H)).toEqual({ x: 160, y: 116, w: 80, h: H });
  });
  it('detects overlap, touching boxes and the gap', () => {
    const a: Box = { x: 0, y: 0, w: 10, h: 10 };
    expect(boxesOverlap(a, { x: 5, y: 5, w: 10, h: 10 })).toBe(true);
    expect(boxesOverlap(a, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(boxesOverlap(a, { x: 11, y: 0, w: 10, h: 10 }, 2)).toBe(true);
    expect(boxesOverlap(a, { x: 0, y: 13, w: 10, h: 10 }, 2)).toBe(false);
  });
});

describe('pickLabels', () => {
  // US east coast in the video frame: four clusters within a few px, sorted by size (largest first)
  const coast = [
    { key: '4 locations 39', box: rightLabelBox([490, 340], 17, 6, W, H) },
    { key: '5 locations 8 (in)', box: rightLabelBox([463, 337], 9, 6, W, H) },
    { key: '5 locations 8 (out)', box: rightLabelBox([488, 330], 12, 6, W, H, 8) },
    { key: '2 locations 8', box: rightLabelBox([492, 320], 10, 6, W, H) },
    { key: 'Denver 3', box: rightLabelBox([380, 330], 8, 6, 60, H) },
  ];
  it('keeps the largest of overlapping labels and every label that is clear', () => {
    const shown = pickLabels(coast);
    expect([...shown]).toEqual(['4 locations 39', '2 locations 8', 'Denver 3']);
  });
  it('leaves no two shown labels overlapping', () => {
    const shown = pickLabels(coast);
    const boxes = coast.filter((c) => shown.has(c.key)).map((c) => c.box);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(boxesOverlap(boxes[i], boxes[j])).toBe(false);
  });
  it('never covers the server marker or the server label', () => {
    const srv: [number, number] = [760, 285];
    const reserved = [{ x: 754, y: 279, w: 12, h: 12 }, bottomLabelBox(srv, 12, 10, 110, H)];
    const europe = [
      { key: '6 locations 44', box: rightLabelBox([772, 292], 17, 6, W, H) }, // clear, right of the server
      { key: 'Dublin 2', box: rightLabelBox([738, 283], 9, 6, 50, H) }, // runs over the server ring
      { key: '2 locations 15', box: rightLabelBox([700, 310], 12, 6, W, H) }, // runs over "tower Europe/Berlin"
    ];
    expect([...pickLabels(europe, reserved)]).toEqual(['6 locations 44']);
  });
  it('shows nothing for no candidates', () => {
    expect(pickLabels([]).size).toBe(0);
  });
});
