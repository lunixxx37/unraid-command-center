import { describe, expect, it } from 'vitest';
import { formatParts, formatterFor, readDecimals } from '../format';
import * as f from '@/lib/format';

describe('formatParts', () => {
  it('auto matches lib/format', () => {
    expect(formatParts(77.4, 'percent')).toEqual(f.pctParts(77.4));
    expect(formatParts(6_000_000, 'rate')).toEqual(f.rateParts(6_000_000));
    expect(formatParts(3 * 1024 ** 3, 'ram')).toEqual(f.ramParts(3 * 1024 ** 3));
    expect(formatParts(null, 'temp')).toEqual({ value: f.DASH, unit: '' });
  });
  it('applies decimals', () => {
    expect(formatParts(77.46, 'percent', { decimals: 2 })).toEqual({ value: '77.46', unit: '%' });
    expect(formatParts(1.5e9, 'size', { decimals: 1 })).toEqual({ value: '1.5', unit: 'GB' });
  });
  it('applies units', () => {
    expect(formatParts(100, 'temp', { unit: 'f' })).toEqual({ value: '212', unit: '°F' });
    expect(formatParts(1_500_000, 'rate', { unit: 'bytes' })).toEqual({ value: '1.5', unit: 'MB/s' });
    expect(formatParts(2 * 1024 ** 3, 'ram', { unit: 'gib' }).unit).toBe('GiB');
  });
  it('reads settings', () => {
    expect(readDecimals('1')).toBe(1);
    expect(readDecimals('auto')).toBe('auto');
    expect(formatterFor('percent', { decimals: '0' }).text(12.6)).toBe('13%');
  });
});
