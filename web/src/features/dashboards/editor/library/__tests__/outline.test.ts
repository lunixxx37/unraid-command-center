import { describe, expect, it } from 'vitest';
import { lookup } from '../../../__tests__/fixtures';
import { newDoc, newWidget } from '../../../model/defaults';
import type { DashboardDoc, GroupItem } from '../../../model/types';
import { buildOutline, containerOf, flattenOutline, indexOutline, readingIndex, reorderLayout } from '../outlineModel';

function docWith(): DashboardDoc {
  const d = newDoc();
  const a = { ...newWidget('sys.cpu'), id: 'w_a' };
  const b = { ...newWidget('sys.ram'), id: 'w_b' };
  const c = { ...newWidget('sys.load'), id: 'w_c' };
  const m1 = { ...newWidget('gpu.usage'), id: 'w_m1' };
  const m2 = { ...newWidget('gpu.temp'), id: 'w_m2' };
  const g: GroupItem = { kind: 'group', id: 'g_g', label: 'GPU', members: [m2, m1] };
  d.sections[0].items = [c, b, a, g];
  d.sections.push({ id: 's_two', title: 'Two', headerStyle: 'rule', items: [] });
  d.layouts.desktop = {
    w_a: { x: 0, y: 0, w: 3, h: 2 },
    w_b: { x: 3, y: 0, w: 3, h: 2 },
    w_c: { x: 0, y: 2, w: 6, h: 4 },
    g_g: { x: 6, y: 0, w: 6, h: 2 },
    w_m1: { x: 0, y: 0, w: 3, h: 2 },
    w_m2: { x: 3, y: 0, w: 3, h: 2, hidden: true },
  };
  return d;
}

describe('outline tree', () => {
  it('lists sections › items › members in reading order of the device', () => {
    const tree = buildOutline(docWith(), 'desktop', lookup);
    expect(tree.map((n) => n.id)).toEqual([expect.any(String), 's_two']);
    expect(tree[0].children.map((n) => n.id)).toEqual(['w_a', 'w_b', 'g_g', 'w_c']);
    const g = tree[0].children[2];
    expect(g.kind).toBe('group');
    expect(g.children.map((n) => n.id)).toEqual(['w_m1', 'w_m2']);
    expect(g.children[1].hidden).toBe(true);
    expect(g.children[1].level).toBe(3);
    expect(tree[0].children[0]).toMatchObject({ level: 2, pos: 1, size: 4 });
  });

  it('skips children of collapsed nodes and indexes parents', () => {
    const tree = buildOutline(docWith(), 'desktop', lookup);
    const rows = flattenOutline(tree, new Set(['g_g']));
    expect(rows.map((r) => r.id)).not.toContain('w_m1');
    expect(rows.map((r) => r.id)).toContain('g_g');
    const idx = indexOutline(tree);
    expect(idx.get('w_m1')?.parent?.id).toBe('g_g');
    expect(idx.get('g_g')?.parent?.id).toBe(tree[0].id);
  });

  it('finds the container of an item (section grid or group grid, visible items only)', () => {
    const d = docWith();
    const sec = containerOf(d, 'desktop', 'w_a', lookup)!;
    expect(sec.group).toBeNull();
    expect(sec.cols).toBe(12);
    expect(sec.items.map((p) => p.id).sort()).toEqual(['g_g', 'w_a', 'w_b', 'w_c']);
    const grp = containerOf(d, 'desktop', 'w_m1', lookup)!;
    expect(grp.group).toBe('g_g');
    expect(grp.cols).toBe(6);
    expect(grp.items.map((p) => p.id)).toEqual(['w_m1']);
  });
});

describe('reorder as a layout change', () => {
  const items = [
    { id: 'a', x: 0, y: 0, w: 3, h: 2 },
    { id: 'b', x: 3, y: 0, w: 3, h: 2 },
    { id: 'c', x: 6, y: 0, w: 3, h: 2 },
  ];

  it('swaps equal-sized neighbours', () => {
    const r = reorderLayout(items, 'c', 0, 12, true)!;
    expect(r.c).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(r.a).toEqual({ x: 3, y: 0, w: 3, h: 2 });
    expect(r.b).toEqual({ x: 6, y: 0, w: 3, h: 2 });
    expect(readingIndex(Object.entries(r).map(([id, p]) => ({ id, ...p })), 'c')).toBe(0);
  });

  it('returns null when the position does not change', () => {
    expect(reorderLayout(items, 'a', 0, 12, true)).toBeNull();
    expect(reorderLayout(items, 'x', 1, 12, true)).toBeNull();
  });

  it('keeps sizes and resolves overlaps of different sizes', () => {
    const mixed = [
      { id: 'big', x: 0, y: 0, w: 8, h: 4 },
      { id: 'small', x: 8, y: 0, w: 4, h: 2 },
    ];
    const r = reorderLayout(mixed, 'small', 0, 12, false)!;
    expect(r.small).toMatchObject({ x: 0, y: 0, w: 4, h: 2 });
    expect(r.big.w).toBe(8);
    expect(r.big.h).toBe(4);
    // no overlap
    const overlap = r.big.x < r.small.x + r.small.w && r.small.x < r.big.x + r.big.w && r.big.y < r.small.y + r.small.h && r.small.y < r.big.y + r.big.h;
    expect(overlap).toBe(false);
  });

  it('moves down a stacked column', () => {
    const col = [
      { id: 'a', x: 0, y: 0, w: 12, h: 2 },
      { id: 'b', x: 0, y: 2, w: 12, h: 3 },
    ];
    const r = reorderLayout(col, 'a', 1, 12, true)!;
    expect(r.b.y).toBe(0);
    expect(r.a.y).toBe(3);
  });
});
