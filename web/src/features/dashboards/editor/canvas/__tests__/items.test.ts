// @vitest-environment jsdom
// Document helpers of the canvas: index, grouping rules, visibility, hidden counts, accessible names.
import { describe, expect, it } from 'vitest';
import { newDoc } from '../../../model/defaults';
import type { DashboardDoc, GroupItem, WidgetItem } from '../../../model/types';
import { buildIndex, canGroup, hiddenCount, hiddenTopLevel, itemAccessibleName, nothingVisible, sameGrid, sectionColumns, visibleOn } from '../items';

const w = (id: string, extra: Partial<WidgetItem> = {}): WidgetItem => ({ kind: 'widget', id, type: 'test.unknown', title: null, settings: {}, ...extra });

function fixture(): DashboardDoc {
  const doc = newDoc();
  const g: GroupItem = { kind: 'group', id: 'g_1', label: 'GPU', members: [w('w_m1'), w('w_m2')] };
  doc.sections = [
    { id: 's_1', title: 'Network', headerStyle: 'rule', items: [w('w_1', { title: 'Traffic' }), g, w('w_h')] },
    { id: 's_2', title: null, headerStyle: 'hidden', items: [w('w_2')] },
  ];
  doc.layouts.desktop = {
    w_1: { x: 0, y: 0, w: 4, h: 2 },
    g_1: { x: 4, y: 0, w: 6, h: 3 },
    w_m1: { x: 0, y: 0, w: 3, h: 2 },
    w_m2: { x: 3, y: 0, w: 3, h: 2, hidden: true },
    w_h: { x: 0, y: 4, w: 2, h: 2, hidden: true },
    w_2: { x: 0, y: 0, w: 3, h: 2 },
  };
  return doc;
}

describe('canvas items', () => {
  it('indexes items with their section and group', () => {
    const idx = buildIndex(fixture());
    expect(idx.get('w_m1')?.group?.id).toBe('g_1');
    expect(idx.get('w_m1')?.section.id).toBe('s_1');
    expect(idx.get('w_2')?.group).toBeNull();
    expect(idx.size).toBe(6);
  });

  it('groups only top-level widgets of one section', () => {
    const idx = buildIndex(fixture());
    expect(canGroup(idx, ['w_1', 'w_h'])).toBe(true);
    expect(canGroup(idx, ['w_1'])).toBe(false);
    expect(canGroup(idx, ['w_1', 'w_2'])).toBe(false); // two sections
    expect(canGroup(idx, ['w_1', 'g_1'])).toBe(false); // groups do not nest
    expect(canGroup(idx, ['w_m1', 'w_1'])).toBe(false); // a member
    expect(sameGrid(idx, ['w_m1', 'w_m2'])).toBe(true);
    expect(sameGrid(idx, ['w_m1', 'w_1'])).toBe(false);
  });

  it('reports visibility per device and hidden counts', () => {
    const doc = fixture();
    expect(visibleOn(doc, 'w_h')).toMatchObject({ desktop: false });
    expect(visibleOn(doc, 'w_1')).toMatchObject({ desktop: true });
    // w_h hidden + member w_m2 hidden
    expect(hiddenCount(doc, doc.layouts.desktop, 'desktop')).toBe(2);
    expect(hiddenTopLevel(doc, doc.layouts.desktop)).toEqual(['w_h']);
    expect(nothingVisible(doc, doc.layouts.desktop, 'desktop')).toBe(false);
    const all = fixture();
    for (const k of Object.keys(all.layouts.desktop)) all.layouts.desktop[k] = { ...all.layouts.desktop[k], hidden: true };
    expect(nothingVisible(all, all.layouts.desktop, 'desktop')).toBe(true);
    expect(nothingVisible(newDoc(), {}, 'desktop')).toBe(false);
  });

  it('names items for assistive technology with columns, rows and section', () => {
    const doc = fixture();
    const idx = buildIndex(doc);
    const name = itemAccessibleName('Traffic', idx.get('w_1')!, doc.layouts.desktop);
    expect(name).toContain('Traffic');
    expect(name).toContain('column 1 to 4');
    expect(name).toContain('row 1 to 2');
    expect(name).toContain('section Network');
    expect(itemAccessibleName('x', idx.get('w_2')!, doc.layouts.desktop)).toContain('Untitled section');
  });

  it('maps members to absolute section columns', () => {
    const doc = fixture();
    const idx = buildIndex(doc);
    expect(sectionColumns(doc.layouts.desktop, idx.get('w_m1')!)).toEqual({ from: 4, to: 7 });
    expect(sectionColumns(doc.layouts.desktop, idx.get('w_1')!)).toEqual({ from: 0, to: 4 });
  });
});
