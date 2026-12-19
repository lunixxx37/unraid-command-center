import { describe, expect, it } from 'vitest';
import { historyRange, resolveRange, SOURCE_RANGES } from '../range';

describe('resolveRange', () => {
  it('follows the dashboard range when supported', () => {
    expect(resolveRange(SOURCE_RANGES.history, '6h')).toEqual({ range: '6h', adjusted: false, cause: 'dashboard' });
  });
  it('uses the next longer supported range', () => {
    expect(resolveRange(SOURCE_RANGES.geo, '6h')).toEqual({ range: '24h', adjusted: true, cause: 'nearest' });
    expect(resolveRange(SOURCE_RANGES.traffic, '1h')).toEqual({ range: '6h', adjusted: true, cause: 'nearest' });
  });
  it('falls back to the longest when none is longer', () => {
    expect(resolveRange(SOURCE_RANGES.security, '30d')).toEqual({ range: '7d', adjusted: true, cause: 'nearest' });
  });
  it('never substitutes live', () => {
    expect(resolveRange(['live', '24h'], '1h').range).toBe('24h');
    expect(resolveRange(['live'], '1h').range).toBe('live');
  });
  it('honours a fixed, supported widget choice', () => {
    expect(resolveRange(SOURCE_RANGES.geo, '24h', 'live')).toEqual({ range: 'live', adjusted: true, cause: 'fixed' });
    expect(resolveRange(SOURCE_RANGES.geo, '24h', '24h')).toEqual({ range: '24h', adjusted: false, cause: 'fixed' });
    // unsupported or unknown choice → dashboard rule
    expect(resolveRange(SOURCE_RANGES.security, '24h', '30d').cause).toBe('dashboard');
    expect(resolveRange(SOURCE_RANGES.security, '24h', 'bogus').cause).toBe('dashboard');
  });
  it('widgets without ranges keep the dashboard range', () => {
    expect(resolveRange(undefined, '7d')).toEqual({ range: '7d', adjusted: false, cause: 'dashboard' });
  });
  it('maps live to 1 h for history', () => {
    expect(historyRange('live')).toBe('1h');
    expect(historyRange('30d')).toBe('30d');
  });
});
