import { describe, expect, it } from 'vitest';
import type { ChartTheme } from '@/lib/chartTheme';
import { defaultSeriesColor, normalizeFixedColor, resolveColor } from '../colors';
import { readChartStyle, readThresholds } from '../settings';

const theme = {
  series: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'],
  bg2: 'bg2', surface1: 'panel', line1: 'border', text1: 'text', accent: 'accent',
} as unknown as ChartTheme;

describe('colours', () => {
  it('defaults by position', () => {
    expect(defaultSeriesColor(0)).toBe('role:primary');
    expect(defaultSeriesColor(1)).toBe('role:secondary');
    expect(defaultSeriesColor(2)).toBe('series:3');
    expect(defaultSeriesColor(9)).toBe('series:10');
    expect(defaultSeriesColor(10)).toBe('series:3');
  });
  it('resolves references', () => {
    expect(resolveColor('role:primary', theme)).toBe('s1');
    expect(resolveColor('role:accent', theme, 0, { highlight: 'hl' })).toBe('hl');
    expect(resolveColor('series:7', theme)).toBe('s7');
    expect(resolveColor(undefined, theme, 1)).toBe('s2');
    expect(resolveColor('var(--x)', theme, 2)).toBe('s3');
  });
  it('normalises fixed colours', () => {
    expect(normalizeFixedColor('rgb(1 2 3 / 0.5)')).toBe('rgba(1, 2, 3, 0.5)');
    expect(normalizeFixedColor('rgb(1, 2, 3)')).toBe('rgb(1, 2, 3)');
    expect(normalizeFixedColor('red')).toBeNull();
  });
});

describe('settings readers', () => {
  it('chart style with fallbacks', () => {
    const s = readChartStyle({ lineWidth: 9, legend: 'below', yScale: 'fixed', yMax: 50, fill: 'yes' });
    expect(s).toMatchObject({ lineWidth: 4, legend: 'below', yScale: 'fixed', yMin: 0, yMax: 50, fill: true });
    expect(readChartStyle({}).yMax).toBeNull();
  });
  it('thresholds in both shapes', () => {
    expect(readThresholds({ warn: 80, crit: null })).toEqual({ warn: 80, crit: undefined });
    expect(readThresholds([70, 90])).toEqual({ warn: 70, crit: 90 });
    expect(readThresholds(null)).toBeNull();
  });
});
