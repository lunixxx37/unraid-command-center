// Network Throughput key-figure layout (QA Q6): the label row must never overlap the values.
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fitStat } from '../throughput';

describe('fitStat', () => {
  it('keeps the full layout when unmeasured or tall enough', () => {
    expect(fitStat({ w: 0, h: 0 }, 'two', 'M')).toMatchObject({ label: true, subLines: 1 });
    expect(fitStat({ w: 20, h: 4.5 }, 'two', 'M')).toMatchObject({ label: true, subLines: 1, wrap: false });
    expect(fitStat({ w: 20, h: 7 }, 'two', 'M')).toMatchObject({ label: true, subLines: 1, wrap: true });
  });
  it('moves the name into the sub-line at 3×2 (body ≈ 3.4 rem)', () => {
    const fit = fitStat({ w: 20, h: 3.4 }, 'two', 'M');
    expect(fit).toMatchObject({ label: false, subLines: 1, wrap: false, compactPill: true });
  });
  it('drops the label row at a desktop 3×2 body (≈ 3.5–3.75 rem) and on Mobile (QA: ETH0 over the ↓ value)', () => {
    for (const h of [3.5, 3.75, 4, 4.25]) expect(fitStat({ w: 18.5, h }, 'two', 'M')).toMatchObject({ label: false, subLines: 1 });
    expect(fitStat({ w: 19.5, h: 3 }, 'two', 'M')).toMatchObject({ label: false, subLines: 0 });
  });
  it('counts the 20 px link pill in the label row', () => {
    // label row 1.25 (pill) + value 1.94 + sub-line 1.25 = 4.44 rem
    expect(fitStat({ w: 20, h: 4.375 }, 'two', 'M').label).toBe(false);
    expect(fitStat({ w: 20, h: 4.5 }, 'two', 'M').label).toBe(true);
    // without a pill (no link speed) the label row is 16 px
    expect(fitStat({ w: 20, h: 4.25 }, 'two', 'M', false).label).toBe(true);
  });
  it('uses the rendered value heights of the larger value sizes', () => {
    expect(fitStat({ w: 20, h: 4.5 }, 'two', 'L')).toMatchObject({ label: false, subLines: 1 });
    expect(fitStat({ w: 20, h: 5.25 }, 'two', 'L')).toMatchObject({ label: true, subLines: 1 });
    expect(fitStat({ w: 20, h: 4.25 }, 'two', 'XL')).toMatchObject({ label: false, subLines: 0 });
  });
  it('drops sub-lines step by step when even lower', () => {
    expect(fitStat({ w: 12, h: 2 }, 'two', 'M')).toMatchObject({ label: false, subLines: 0, compactPill: false });
    expect(fitStat({ w: 20, h: 3.4 }, 'combined', 'M')).toMatchObject({ label: false, subLines: 0 });
    expect(fitStat({ w: 20, h: 4.6 }, 'combined', 'M')).toMatchObject({ label: false, subLines: 1 });
    expect(fitStat({ w: 20, h: 7 }, 'combined', 'M')).toMatchObject({ label: true, subLines: 2 });
  });
});
