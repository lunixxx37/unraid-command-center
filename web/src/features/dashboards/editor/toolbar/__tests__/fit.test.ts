import { describe, expect, it } from 'vitest';
import { nextStep, SQUEEZE_MAX } from '../useToolbarFit';

/** Natural toolbar width per squeeze step (what the measurement would report). */
const WIDTHS = [1900, 1800, 1760, 1650, 1560, 1520, 1480, 1300, 1150];

function settle(available: number, start: number, need: Map<number, number>, widths = WIDTHS): number {
  let s = start;
  for (let i = 0; i < 40; i++) {
    const n = nextStep(s, widths[s], available, need);
    if (n === s) return s;
    s = n;
  }
  throw new Error('no stable step');
}

describe('toolbar fit (QA Q2)', () => {
  it('collapses until the content fits and stops there', () => {
    const need = new Map<number, number>();
    expect(settle(1536, 0, need)).toBe(5);
    expect(settle(1216, 5, need)).toBe(8);
  });

  it('expands again only when the less collapsed form fits (no oscillation)', () => {
    const need = new Map<number, number>();
    expect(settle(1216, 0, need)).toBe(8);
    expect(settle(1290, 8, need)).toBe(8);
    expect(settle(1310, 8, need)).toBe(7);
    expect(settle(2000, 7, need)).toBe(0);
  });

  it('never goes beyond the last step and forgets widths when the content changes', () => {
    const need = new Map<number, number>();
    expect(settle(900, 0, need)).toBe(SQUEEZE_MAX);
    // the name became shorter: every step is 100 px narrower now
    const shorter = WIDTHS.map((w) => w - 100);
    expect(settle(1450, SQUEEZE_MAX, need, shorter)).toBe(5);
  });
});
