import { describe, expect, it } from 'vitest';
import { categoryCount, fold, intervalText, isUnavailableTile, matchesQuery, searchText, tileNote } from '../catalog';
import { glyphKind } from '../glyphs';
import { CATALOGUE_TYPES } from '../../../__tests__/fixtures';

const cpu = { type: 'sys.cpu', name: 'CPU Usage', category: 'system' as const, keywords: ['processor', 'load'], sourceLabel: 'CPU utilisation' };

describe('library search', () => {
  it('matches name, category, keywords, data source and type id, every word', () => {
    const h = searchText(cpu);
    expect(matchesQuery(h, '')).toBe(true);
    expect(matchesQuery(h, 'cpu')).toBe(true);
    expect(matchesQuery(h, 'SYSTEM')).toBe(true);
    expect(matchesQuery(h, 'processor')).toBe(true);
    expect(matchesQuery(h, 'utilisation')).toBe(true);
    expect(matchesQuery(h, 'sys.cpu')).toBe(true);
    expect(matchesQuery(h, 'cpu load')).toBe(true);
    expect(matchesQuery(h, 'cpu temp')).toBe(false);
  });

  it('ignores case and accents', () => {
    expect(fold('Crème Café')).toBe('creme cafe');
    expect(matchesQuery(fold('cafe'), 'CAFÉ')).toBe(true);
  });
});

describe('tile note', () => {
  const size = { w: 3, h: 2 };
  it('shows the default size when available or checking', () => {
    expect(tileNote(cpu, { state: 'available' }, size)).toEqual({ text: '3 × 2', kind: 'size' });
    expect(tileNote(cpu, undefined, size).kind).toBe('size');
  });
  it('shows the limitation pill or note for limited types', () => {
    expect(tileNote({ type: 'gpu.temp', category: 'gpu' }, { state: 'limited', pill: '= CPU package' }, size)).toEqual({ text: '= CPU package', kind: 'note' });
    expect(tileNote({ type: 'gpu.usage', category: 'gpu' }, { state: 'available' }, size, true).text).toBe('integrated GPU only');
    expect(tileNote({ type: 'net.errors', category: 'network' }, { state: 'available' }, size).text).toBe('counters only');
  });
  it('marks unavailable and not collected types', () => {
    expect(tileNote(cpu, { state: 'unavailable' }, size)).toEqual({ text: 'No data source', kind: 'na' });
    expect(tileNote(cpu, { state: 'not-collected' }, size)).toEqual({ text: 'Not collected yet', kind: 'na' });
    expect(isUnavailableTile('unavailable')).toBe(true);
    expect(isUnavailableTile('not-collected')).toBe(true);
    expect(isUnavailableTile('limited')).toBe(false);
    expect(isUnavailableTile('error')).toBe(false);
  });
});

describe('category count', () => {
  it('reads "available of total", "… of total" while checking, or the total when all are available', () => {
    expect(categoryCount(['available', 'limited', 'unavailable', 'not-collected', 'available'])).toBe('3 of 5');
    expect(categoryCount(['available', 'checking'])).toBe('… of 2');
    expect(categoryCount(['available', 'limited'])).toBe('2');
  });
});

describe('glyphs and intervals', () => {
  it('has a glyph for every catalogue type and guesses unknown ones from the variant', () => {
    for (const type of CATALOGUE_TYPES) expect(glyphKind({ type, variants: [] })).toBeTruthy();
    expect(glyphKind({ type: 'x.new', variants: [{ value: 'gauge', label: 'Gauge' }] })).toBe('gauge');
    expect(glyphKind({ type: 'x.new', variants: [{ value: 'top-list', label: 'Top list' }] })).toBe('list');
    expect(glyphKind({ type: 'x.new', variants: [] })).toBe('stat');
  });
  it('formats source intervals', () => {
    expect(intervalText(2000)).toBe('2 s');
    expect(intervalText(1500)).toBe('1.5 s');
    expect(intervalText(60_000)).toBe('1 min');
    expect(intervalText(undefined)).toBeNull();
  });
});
