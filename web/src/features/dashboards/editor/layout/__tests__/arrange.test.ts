// Phone Arrange view helpers (editor/layout/arrange.ts).
import { describe, expect, it } from 'vitest';
import { flowLayout, moveInOrder, presetOf } from '../arrange';

describe('moveInOrder', () => {
  it('swaps with the neighbour and refuses at the ends', () => {
    const o = ['a', 'b', 'c'];
    expect(moveInOrder(o, 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveInOrder(o, 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(moveInOrder(o, 'a', -1)).toBe(o);
    expect(moveInOrder(o, 'c', 1)).toBe(o);
    expect(moveInOrder(o, 'x', 1)).toBe(o);
  });
});

describe('flowLayout', () => {
  it('stacks full-width items and keeps half-width pairs', () => {
    const sizes = { a: { w: 4, h: 2 }, b: { w: 2, h: 4 }, c: { w: 2, h: 3 }, d: { w: 4, h: 2 } };
    expect(flowLayout(['a', 'b', 'c', 'd'], sizes, 4)).toEqual({
      a: { x: 0, y: 0, w: 4, h: 2 },
      b: { x: 0, y: 2, w: 2, h: 4 },
      c: { x: 2, y: 2, w: 2, h: 3 },
      d: { x: 0, y: 6, w: 4, h: 2 },
    });
  });

  it('clamps widths and lets hidden items take no space', () => {
    const r = flowLayout(['a', 'h', 'b'], { a: { w: 9, h: 2 }, h: { w: 4, h: 5, hidden: true }, b: { w: 4, h: 1 } }, 4);
    expect(r.a).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    expect(r.b).toEqual({ x: 0, y: 2, w: 4, h: 1 });
    expect(r.h.w).toBe(4);
  });
});

describe('presetOf', () => {
  it('names the S · M · L heights', () => {
    expect(presetOf(2)).toBe('S');
    expect(presetOf(4)).toBe('M');
    expect(presetOf(6)).toBe('L');
    expect(presetOf(3)).toBeNull();
  });
});
