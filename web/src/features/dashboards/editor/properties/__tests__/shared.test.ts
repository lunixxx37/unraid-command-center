// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MIXED, patchAppearance, shared, rolesOf, formatKiB } from '../shared';
import { segFits } from '../controls';

describe('shared values of a multi-selection', () => {
  it('returns the common value or MIXED', () => {
    expect(shared([1, 1, 1])).toBe(1);
    expect(shared([{ a: 1 }, { a: 1 }])).toEqual({ a: 1 });
    expect(shared([1, 2])).toBe(MIXED);
    expect(shared([undefined, 'x'])).toBe(MIXED);
    expect(shared([])).toBe(MIXED);
  });
});

describe('patchAppearance', () => {
  it('sets and removes keys; an empty appearance becomes undefined', () => {
    expect(patchAppearance(undefined, { radius: 4 })).toEqual({ radius: 4 });
    expect(patchAppearance({ radius: 4, shadow: 'soft' }, { radius: undefined })).toEqual({ shadow: 'soft' });
    expect(patchAppearance({ radius: 4 }, { radius: undefined })).toBeUndefined();
  });
});

describe('helpers', () => {
  it('finds role references', () => {
    expect(rolesOf('role:border', 'series:3', 'rgb(0 0 0)', undefined, 'role:accent')).toEqual(['border', 'accent']);
  });
  it('formats KiB', () => {
    expect(formatKiB(86_016)).toBe('84 KiB');
  });
  it('decides whether a segmented control fits the row', () => {
    expect(segFits(['S', 'M', 'L'])).toBe(true);
    expect(segFits(['Theme', 'Transparent', 'Custom colour', 'Something'])).toBe(false);
  });
});
