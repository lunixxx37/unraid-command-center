import { afterEach, describe, expect, it, vi } from 'vitest';
import { hex } from '../../__tests__/fixtures';
import { contrast, formatColor, isColorValue, isValidColor, mix, normalizeColor, parseColor, resolveColorValue } from '../color';
import { ID_RE, isId, newId } from '../ids';

describe('newId', () => {
  afterEach(() => vi.restoreAllMocks());

  it('creates prefixed 24-hex ids', () => {
    for (const p of ['d', 's', 'w', 'g'] as const) {
      const id = newId(p);
      expect(id).toMatch(new RegExp(`^${p}_[0-9a-f]{24}$`));
      expect(ID_RE.test(id)).toBe(true);
      expect(isId(id, p)).toBe(true);
    }
    expect(newId('w_')).toMatch(/^w_[0-9a-f]{24}$/);
  });

  it('uses crypto.getRandomValues and never randomUUID', () => {
    const grv = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const uuid = vi.spyOn(globalThis.crypto, 'randomUUID');
    newId('d');
    expect(grv).toHaveBeenCalledTimes(1);
    expect(uuid).not.toHaveBeenCalled();
  });

  it('does not repeat', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => newId('w')));
    expect(ids.size).toBe(2000);
  });

  it('rejects malformed ids', () => {
    expect(isId('w_123')).toBe(false);
    expect(isId('x_' + '0'.repeat(24))).toBe(false);
    expect(isId('w_' + 'A'.repeat(24))).toBe(false);
    expect(isId(42)).toBe(false);
    expect(isId('w_' + '0'.repeat(24), 'd')).toBe(false);
  });
});

describe('colour', () => {
  it('parses hex and rgb()', () => {
    expect(parseColor(hex('fff'))).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor(hex('4FD8EB'))).toEqual({ r: 79, g: 216, b: 235, a: 1 });
    expect(parseColor('rgb(1 2 3 / 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseColor('rgb(1, 2, 3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    expect(parseColor('rgba(1, 2, 3, 50%)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
  });

  it('rejects everything else', () => {
    for (const bad of ['blue', 'var(--cc-accent)', 'color-mix(in srgb, red, blue)', hex('ffff'), hex('12345678'), 'rgb(300 0 0)', 'rgb(1 2 3 / 2)', '', ' ', null, 5, {}, 'x'.repeat(10_000)]) {
      expect(isValidColor(bad)).toBe(false);
    }
  });

  it('normalises to lowercase hex or rgb()', () => {
    expect(normalizeColor(hex('ABC'))).toBe(hex('aabbcc'));
    expect(normalizeColor('rgb(10, 20, 30)')).toBe(hex('0a141e'));
    expect(normalizeColor('rgb(10 20 30 / 0.25)')).toBe('rgb(10 20 30 / 0.25)');
    expect(formatColor({ r: 0, g: 0, b: 0, a: 0.5 })).toBe('rgb(0 0 0 / 0.5)');
  });

  it('accepts theme references as ColorValue', () => {
    expect(isColorValue('role:primary')).toBe(true);
    expect(isColorValue('series:3')).toBe(true);
    expect(isColorValue('series:10')).toBe(true);
    expect(isColorValue('series:1')).toBe(false);
    expect(isColorValue('series:11')).toBe(false);
    expect(isColorValue('role:hatch')).toBe(false);
  });

  it('resolves references', () => {
    const roles = { primary: hex('4fd8eb'), text: hex('e9eef5') };
    expect(resolveColorValue('role:primary', roles)).toBe(hex('4fd8eb'));
    expect(resolveColorValue('role:panel', roles)).toBeNull();
    expect(resolveColorValue('series:4', roles, (n) => `series-${n}`)).toBe('series-4');
    expect(resolveColorValue('series:4', roles, { 4: hex('6ee7a8') })).toBe(hex('6ee7a8'));
    expect(resolveColorValue('series:4', roles)).toBeNull();
    expect(resolveColorValue(hex('ABC'), roles)).toBe(hex('aabbcc'));
    expect(resolveColorValue('javascript:alert(1)', roles)).toBeNull();
  });

  it('computes WCAG contrast', () => {
    expect(contrast(hex('000'), hex('fff'))).toBeCloseTo(21, 5);
    expect(contrast(hex('fff'), hex('fff'))).toBeCloseTo(1, 5);
    // app tokens: text-1 on surface-1 ≈ 15.6 : 1 (tokens.css comment)
    expect(contrast(hex('e9eef5'), hex('0f151d'))).toBeGreaterThan(15);
    expect(contrast('nope', hex('fff'))).toBe(1);
  });

  it('mixes in sRGB', () => {
    const a = parseColor(hex('000'))!;
    const b = parseColor(hex('fff'))!;
    expect(formatColor(mix(a, b, 0.5))).toBe(hex('808080'));
    expect(formatColor(mix(a, b, -0.5))).toBe(hex('000000'));
  });
});
