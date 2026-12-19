import { describe, expect, it } from 'vitest';
import { lookup } from '../../__tests__/fixtures';
import { newDoc, newWidget } from '../../model/defaults';
import { findItem, countWidgets } from '../../model/traverse';
import { LIMITS, type DashboardDoc, type GroupItem, type Rect, type WidgetItem } from '../../model/types';
import { effectiveLayout } from '../../layout/derive';
import { findCollisions } from '../../layout/compact';
import {
  addSection,
  addWidget,
  align,
  applyPresetToDoc,
  clearNewMarks,
  colorOverrideCount,
  commitLayout,
  copyItems,
  duplicateItems,
  groupItems,
  moveBy,
  moveSection,
  moveToGroup,
  replaceWidgetType,
  moveToSection,
  groupTargets,
  pasteItems,
  pasteStyle,
  removeFromGroup,
  removeItems,
  removeSection,
  resetColorOverrides,
  resetDeviceToAuto,
  resizeBy,
  setColumns,
  setVisibility,
  ungroup,
  updateDesign,
  updateItem,
  updateSection,
  updateSettings,
} from '../ops';

const D = { lookup, device: 'desktop' as const };
const T = { lookup, device: 'tablet' as const };
const M = { lookup, device: 'mobile' as const };

/** Document with one section and widgets at the given desktop rectangles. */
function mk(items: [string, Rect][], opts: { auto?: boolean } = {}): { doc: DashboardDoc; ids: string[] } {
  const doc = newDoc();
  const widgets = items.map(([type]) => newWidget(type));
  doc.sections[0].items = widgets;
  doc.layouts.desktop = Object.fromEntries(widgets.map((w, i) => [w.id, { ...items[i][1] }]));
  doc.autoArrange = opts.auto ?? false;
  return { doc, ids: widgets.map((w) => w.id) };
}

const rect = (doc: DashboardDoc, id: string, device: 'desktop' | 'tablet' | 'mobile' = 'desktop') => {
  const e = (device === 'desktop' ? doc.layouts.desktop : doc.layouts[device])?.[id];
  return e ? { x: e.x, y: e.y, w: e.w, h: e.h } : undefined;
};

const noOverlap = (doc: DashboardDoc, device: 'desktop' | 'tablet' | 'mobile' = 'desktop') => {
  const l = effectiveLayout(doc, device, lookup);
  for (const s of doc.sections) {
    const placed = s.items.filter((it) => !l[it.id]?.hidden).map((it) => ({ id: it.id, ...l[it.id] }));
    expect(findCollisions(placed)).toEqual([]);
  }
};

describe('addWidget', () => {
  it('places at the first free spot with the default size', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const r = addWidget(doc, 'sys.ram', {}, D)!;
    expect(r).not.toBeNull();
    expect(rect(r.doc, r.id)).toEqual({ x: 3, y: 0, w: 3, h: 2 });
    expect(rect(r.doc, ids[0])).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(r.doc.sections[0].items.at(-1)?.id).toBe(r.id);
  });

  it('drops at a cell; auto-arrange pushes colliding widgets down', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]], { auto: true });
    const r = addWidget(doc, 'sys.ram', { cell: { x: 0, y: 0 } }, D)!;
    expect(rect(r.doc, r.id)).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(rect(r.doc, ids[0])).toEqual({ x: 0, y: 2, w: 3, h: 2 });
  });

  it('free placement falls back to a free spot when the cell is taken', () => {
    const { doc } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const r = addWidget(doc, 'sys.ram', { cell: { x: 1, y: 0 } }, D)!;
    noOverlap(r.doc);
  });

  it('clamps a dropped cell at the right edge', () => {
    const { doc } = mk([]);
    const r = addWidget(doc, 'geo.map', { cell: { x: 11, y: 0 } }, D)!;
    expect(rect(r.doc, r.id)).toEqual({ x: 4, y: 0, w: 8, h: 6 });
  });

  it('keeps Auto layouts Auto and appends to custom layouts marked isNew (§9.3)', () => {
    const { doc } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const custom = { ...doc, layouts: { ...doc.layouts, mobile: effectiveLayout(doc, 'mobile', lookup) } };
    const r = addWidget(custom, 'sys.ram', {}, D)!;
    expect(r.doc.layouts.tablet).toBeNull();
    expect(r.doc.layouts.mobile![r.id]).toMatchObject({ x: 0, y: 2, w: 4, isNew: true });
    // existing mobile entries are untouched (same objects)
    const first = doc.sections[0].items[0].id;
    expect(r.doc.layouts.mobile![first]).toBe(custom.layouts.mobile![first]);
  });

  it('refuses at the widget limit', () => {
    const { doc } = mk(Array.from({ length: LIMITS.widgetsPerDashboard }, (_, i) => ['gen.text', { x: 0, y: i, w: 1, h: 1 }] as [string, Rect]));
    expect(addWidget(doc, 'sys.cpu', {}, D)).toBeNull();
  });

  it('refuses an unknown section', () => {
    const { doc } = mk([]);
    expect(addWidget(doc, 'sys.cpu', { section: 's_000000000000000000000000' }, D)).toBeNull();
  });
});

describe('moveBy', () => {
  it('moves in free placement and refuses overlaps', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const a = moveBy(doc, [ids[0]], 0, 1, D);
    expect(rect(a, ids[0])).toEqual({ x: 0, y: 1, w: 3, h: 2 });
    expect(moveBy(doc, [ids[0]], 1, 0, D)).toBe(doc);
  });

  it('clamps at the grid edges', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    expect(moveBy(doc, [ids[0]], -1, 0, D)).toBe(doc);
    expect(moveBy(doc, [ids[0]], 0, -1, D)).toBe(doc);
    expect(rect(moveBy(doc, [ids[0]], 50, 0, D), ids[0])).toEqual({ x: 9, y: 0, w: 3, h: 2 });
  });

  it('does not move locked widgets', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const locked = updateItem(doc, ids[0], { locked: true });
    expect(moveBy(locked, [ids[0]], 1, 0, D)).toBe(locked);
  });

  it('auto-arrange: moving down swaps with the widget below', () => {
    const { doc, ids } = mk(
      [
        ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
        ['sys.ram', { x: 0, y: 2, w: 3, h: 2 }],
      ],
      { auto: true },
    );
    const a = moveBy(doc, [ids[0]], 0, 1, D);
    expect(rect(a, ids[1])).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(rect(a, ids[0])).toEqual({ x: 0, y: 2, w: 3, h: 2 });
    // and up again
    const b = moveBy(a, [ids[0]], 0, -1, D);
    expect(rect(b, ids[0])).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(rect(b, ids[1])).toEqual({ x: 0, y: 2, w: 3, h: 2 });
  });

  it('auto-arrange: moving down at the bottom does nothing', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]], { auto: true });
    expect(moveBy(doc, [ids[0]], 0, 1, D)).toBe(doc);
  });

  it('moves a multi-selection as a block', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const a = moveBy(doc, ids, 2, 0, D);
    expect(rect(a, ids[0])).toEqual({ x: 2, y: 0, w: 3, h: 2 });
    expect(rect(a, ids[1])).toEqual({ x: 5, y: 0, w: 3, h: 2 });
  });

  it('structural sharing: unchanged branches are the same objects', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const a = moveBy(doc, [ids[0]], 0, 2, D);
    expect(a).not.toBe(doc);
    expect(a.sections).toBe(doc.sections);
    expect(a.design).toBe(doc.design);
    expect(a.presentation).toBe(doc.presentation);
    expect(a.cols).toBe(doc.cols);
    expect(a.layouts.desktop[ids[1]]).toBe(doc.layouts.desktop[ids[1]]);
    expect(a.layouts.tablet).toBe(doc.layouts.tablet);
  });

  it('desktop moves never change a custom tablet layout (§9.3)', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const custom = { ...doc, layouts: { ...doc.layouts, tablet: effectiveLayout(doc, 'tablet', lookup) } };
    const a = moveBy(custom, [ids[0]], 4, 3, D);
    expect(a.layouts.tablet).toBe(custom.layouts.tablet);
    expect(rect(a, ids[0])).toEqual({ x: 4, y: 3, w: 3, h: 2 });
  });

  it('the first manual change on mobile copies the Auto layout to custom; desktop is untouched', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    expect(doc.layouts.mobile).toBeNull();
    const a = moveBy(doc, [ids[1]], 0, -1, { ...M });
    // free placement: the stack has no room above ids[1] without overlap → refused, still Auto
    expect(a).toBe(doc);
    const auto = { ...doc, autoArrange: true };
    const b = moveBy(auto, [ids[1]], 0, -1, M);
    expect(b.layouts.mobile).not.toBeNull();
    expect(b.layouts.desktop).toBe(auto.layouts.desktop);
    expect(rect(b, ids[1], 'mobile')!.y).toBe(0);
    expect(rect(b, ids[0], 'mobile')!.y).toBe(2);
  });
});

describe('resizeBy', () => {
  it('clamps to the minimum and the grid edge', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    expect(rect(resizeBy(doc, ids, -5, -5, D), ids[0])).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    expect(rect(resizeBy(doc, ids, 20, 1, D), ids[0])).toEqual({ x: 0, y: 0, w: 12, h: 3 });
    expect(resizeBy(resizeBy(doc, ids, -1, 0, D), ids, -1, 0, D)).toEqual(resizeBy(doc, ids, -1, 0, D));
  });

  it('uses the scaled minimum for other column counts (24 columns: map min 10)', () => {
    const { doc, ids } = mk([['geo.map', { x: 0, y: 0, w: 8, h: 6 }]]);
    const d24 = setColumns(doc, 'desktop', 24, D);
    expect(rect(d24, ids[0])!.w).toBe(16);
    expect(rect(resizeBy(d24, ids, -20, 0, D), ids[0])!.w).toBe(10);
  });

  it('free placement refuses a resize into another widget', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    expect(resizeBy(doc, [ids[0]], 1, 0, D)).toBe(doc);
  });

  it('auto-arrange pushes neighbours down', () => {
    const { doc, ids } = mk(
      [
        ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
        ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
      ],
      { auto: true },
    );
    const a = resizeBy(doc, [ids[0]], 1, 0, D);
    expect(rect(a, ids[0])).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    expect(rect(a, ids[1])!.y).toBe(2);
    noOverlap(a);
  });

  it('resizing a group scales member widths (§5.5)', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const a = resizeBy(g.doc, [g.id], 6, 0, D);
    expect(rect(a, g.id)).toEqual({ x: 0, y: 0, w: 12, h: 2 });
    expect(rect(a, ids[0])).toEqual({ x: 0, y: 0, w: 6, h: 2 });
    expect(rect(a, ids[1])).toEqual({ x: 6, y: 0, w: 6, h: 2 });
    // a group cannot get narrower than its widest member minimum (2) nor lower than its content
    const b = resizeBy(g.doc, [g.id], -10, -10, D);
    expect(rect(b, g.id)!.w).toBe(2);
    expect(rect(b, g.id)!.h).toBeGreaterThanOrEqual(2);
    noOverlap(b);
  });
});

describe('commitLayout', () => {
  it('writes grid rectangles with minimum clamps', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const a = commitLayout(doc, doc.sections[0].id, null, { [ids[0]]: { x: 2, y: 1, w: 1, h: 1 } }, D);
    expect(rect(a, ids[0])).toEqual({ x: 2, y: 1, w: 2, h: 2 });
  });

  it('returns the same document when nothing changed', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    expect(commitLayout(doc, doc.sections[0].id, null, { [ids[0]]: { x: 0, y: 0, w: 3, h: 2 } }, D)).toBe(doc);
  });

  it('a commit on tablet detaches it from Auto and keeps desktop', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const a = commitLayout(doc, doc.sections[0].id, null, { [ids[0]]: { x: 4, y: 0, w: 2, h: 2 } }, T);
    expect(a.layouts.tablet![ids[0]]).toMatchObject({ x: 4, w: 2 });
    expect(a.layouts.desktop).toBe(doc.layouts.desktop);
  });

  it('member commits grow the group to fit', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
      ['sys.temp', { x: 0, y: 2, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, [ids[0], ids[1]], D)!;
    const a = commitLayout(g.doc, doc.sections[0].id, g.id, { [ids[1]]: { x: 0, y: 2, w: 3, h: 2 } }, D);
    expect(rect(a, g.id)!.h).toBe(4);
    noOverlap(a);
  });
});

describe('removeItems', () => {
  it('removes everywhere, including custom layouts', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const custom = { ...doc, layouts: { ...doc.layouts, mobile: effectiveLayout(doc, 'mobile', lookup) } };
    const a = removeItems(custom, [ids[0]], D);
    expect(findItem(a, ids[0])).toBeNull();
    expect(a.layouts.desktop[ids[0]]).toBeUndefined();
    expect(a.layouts.mobile![ids[0]]).toBeUndefined();
    expect(a.layouts.tablet).toBeNull();
  });

  it('dissolves a group left with one member at its absolute cell', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 2, y: 1, w: 3, h: 2 }],
      ['sys.ram', { x: 5, y: 1, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const a = removeItems(g.doc, [ids[0]], D);
    expect(a.sections[0].items.map((x) => x.id)).toEqual([ids[1]]);
    expect(rect(a, ids[1])).toEqual({ x: 5, y: 1, w: 3, h: 2 });
    expect(a.layouts.desktop[g.id]).toBeUndefined();
  });

  it('auto-arrange compacts after removal', () => {
    const { doc, ids } = mk(
      [
        ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
        ['sys.ram', { x: 0, y: 2, w: 3, h: 2 }],
      ],
      { auto: true },
    );
    expect(rect(removeItems(doc, [ids[0]], D), ids[1])).toEqual({ x: 0, y: 0, w: 3, h: 2 });
  });

  it('returns the same document for unknown ids', () => {
    const { doc } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    expect(removeItems(doc, ['w_000000000000000000000000'], D)).toBe(doc);
  });
});

describe('duplicate, copy and paste', () => {
  it('duplicates to the right when there is room, with new ids', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const r = duplicateItems(doc, ids, D)!;
    expect(r.ids).toHaveLength(1);
    expect(r.ids[0]).not.toBe(ids[0]);
    expect(rect(r.doc, r.ids[0])).toEqual({ x: 3, y: 0, w: 3, h: 2 });
    expect((findItem(r.doc, r.ids[0])!.item as WidgetItem).type).toBe('sys.cpu');
  });

  it('keeps "hidden on Mobile" for a duplicate and a paste made on Desktop (S8)', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    doc.layouts.mobile = { [ids[0]]: { x: 0, y: 0, w: 4, h: 2, hidden: true } };
    const r = duplicateItems(doc, ids, D)!;
    const e = r.doc.layouts.mobile![r.ids[0]];
    expect(e?.hidden).toBe(true);
    expect(e?.isNew).toBeFalsy();
    const clip = copyItems(doc, ids, lookup)!;
    const p = pasteItems(doc, clip, doc.sections[0].id, D)!;
    const pid = p.ids[0];
    expect(p.doc.layouts.mobile![pid]?.hidden).toBe(true);
  });

  it('duplicates below when there is no room to the right', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 9, h: 2 }],
    ]);
    const r = duplicateItems(doc, [ids[0]], D)!;
    expect(rect(r.doc, r.ids[0])).toEqual({ x: 0, y: 2, w: 3, h: 2 });
    noOverlap(r.doc);
  });

  it('duplicating a group remaps member ids and keeps member layout', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const r = duplicateItems(g.doc, [g.id], D)!;
    const copy = findItem(r.doc, r.ids[0])!.item as GroupItem;
    expect(copy.kind).toBe('group');
    expect(copy.members.map((m) => m.id)).not.toContain(ids[0]);
    expect(rect(r.doc, copy.members[1].id)).toEqual({ x: 3, y: 0, w: 3, h: 2 });
    expect(rect(r.doc, copy.id)).toEqual({ x: 6, y: 0, w: 6, h: 2 });
    expect(countWidgets(r.doc)).toBe(4);
  });

  it('duplicating a member stays inside the group and grows it', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const r = duplicateItems(g.doc, [ids[1]], D)!;
    const group = findItem(r.doc, g.id)!.item as GroupItem;
    expect(group.members).toHaveLength(3);
    expect(rect(r.doc, g.id)!.h).toBe(4);
    noOverlap(r.doc);
  });

  it('copy + paste keeps the arrangement and creates new ids', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const clip = copyItems(doc, ids, lookup)!;
    const r = pasteItems(doc, clip, doc.sections[0].id, D)!;
    expect(r.ids).toHaveLength(2);
    const a = rect(r.doc, r.ids[0])!;
    const b = rect(r.doc, r.ids[1])!;
    expect(b.x - a.x).toBe(3);
    expect(b.y).toBe(a.y);
    noOverlap(r.doc);
    // the clipboard is independent of the document
    clip.items[0] = { ...(clip.items[0] as WidgetItem), title: 'changed' };
    expect((findItem(doc, ids[0])!.item as WidgetItem).title).toBeNull();
  });

  it('paste and duplicate refuse at the widget limit', () => {
    const { doc, ids } = mk(Array.from({ length: LIMITS.widgetsPerDashboard }, (_, i) => ['gen.text', { x: 0, y: i, w: 1, h: 1 }] as [string, Rect]));
    expect(duplicateItems(doc, [ids[0]], D)).toBeNull();
    expect(pasteItems(doc, copyItems(doc, [ids[0]], lookup)!, doc.sections[0].id, D)).toBeNull();
  });

  it('pasting appends to custom tablet layouts marked isNew', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const custom = { ...doc, layouts: { ...doc.layouts, tablet: effectiveLayout(doc, 'tablet', lookup) } };
    const r = pasteItems(custom, copyItems(custom, ids, lookup)!, doc.sections[0].id, D)!;
    expect(r.doc.layouts.tablet![r.ids[0]].isNew).toBe(true);
  });

  it('pasteStyle copies appearance and same-type visualization', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.cpu', { x: 3, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 6, y: 0, w: 3, h: 2 }],
    ]);
    const a = pasteStyle(doc, [ids[1], ids[2]], { appearance: { radius: 4 }, viz: { lineWidth: 3 }, type: 'sys.cpu', variant: 'gauge' });
    const w1 = findItem(a, ids[1])!.item as WidgetItem;
    const w2 = findItem(a, ids[2])!.item as WidgetItem;
    expect(w1.appearance).toEqual({ radius: 4 });
    expect(w1.settings.lineWidth).toBe(3);
    expect(w1.variant).toBe('gauge');
    expect(w2.appearance).toEqual({ radius: 4 });
    expect(w2.settings.lineWidth).toBeUndefined();
    expect(a.sections[0].items[0]).toBe(doc.sections[0].items[0]);
  });
});

describe('group and ungroup (§5.5)', () => {
  it('the bounding box becomes the group; members keep absolute cells; others inside are pushed below', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 2, w: 3, h: 2 }],
      ['sys.temp', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, [ids[0], ids[1]], D)!;
    expect(rect(g.doc, g.id)).toEqual({ x: 0, y: 0, w: 6, h: 4 });
    expect(rect(g.doc, ids[0])).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(rect(g.doc, ids[1])).toEqual({ x: 3, y: 2, w: 3, h: 2 });
    expect(rect(g.doc, ids[2])!.y).toBeGreaterThanOrEqual(4);
    expect(g.doc.sections[0].items.map((x) => x.id)).toEqual([g.id, ids[2]]);
    noOverlap(g.doc);
  });

  it('refuses fewer than two widgets, groups in the selection and mixed sections', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
      ['sys.temp', { x: 6, y: 0, w: 3, h: 2 }],
    ]);
    expect(groupItems(doc, [ids[0]], D)).toBeNull();
    const g = groupItems(doc, [ids[0], ids[1]], D)!;
    expect(groupItems(g.doc, [g.id, ids[2]], D)).toBeNull();
    const two = addSection(doc)!;
    const moved = moveToSection(two.doc, [ids[2]], two.id, D);
    expect(groupItems(moved, [ids[0], ids[2]], D)).toBeNull();
  });

  it('ungroup restores the absolute cells (round trip)', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 2, y: 1, w: 3, h: 2 }],
      ['sys.ram', { x: 5, y: 3, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const u = ungroup(g.doc, g.id, D);
    expect(rect(u, ids[0])).toEqual({ x: 2, y: 1, w: 3, h: 2 });
    expect(rect(u, ids[1])).toEqual({ x: 5, y: 3, w: 3, h: 2 });
    expect(u.layouts.desktop[g.id]).toBeUndefined();
    expect(u.sections[0].items.map((x) => x.id)).toEqual(ids);
  });

  it('groups on custom layouts too, and Auto devices stay Auto', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const custom = { ...doc, layouts: { ...doc.layouts, mobile: effectiveLayout(doc, 'mobile', lookup) } };
    const g = groupItems(custom, ids, D)!;
    expect(g.doc.layouts.tablet).toBeNull();
    expect(rect(g.doc, g.id, 'mobile')).toEqual({ x: 0, y: 0, w: 4, h: 4 });
    expect(rect(g.doc, ids[1], 'mobile')).toEqual({ x: 0, y: 2, w: 4, h: 2 });
  });

  it('removeFromGroup takes a member out; a group left with one member dissolves', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
      ['sys.temp', { x: 6, y: 0, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const a = removeFromGroup(g.doc, [ids[2]], D);
    expect((findItem(a, g.id)!.item as GroupItem).members).toHaveLength(2);
    expect(findItem(a, ids[2])!.group).toBeNull();
    noOverlap(a);
    const b = removeFromGroup(a, [ids[0]], D);
    expect(findItem(b, g.id)).toBeNull();
    noOverlap(b);
  });
});

describe('moveToGroup', () => {
  const four = () =>
    mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
      ['sys.temp', { x: 0, y: 4, w: 4, h: 2 }],
      ['sys.uptime', { x: 6, y: 4, w: 2, h: 2 }],
    ]);

  it('moves a section widget below the members; the group grows and nothing overlaps', () => {
    const { doc, ids } = four();
    const g = groupItems(doc, [ids[0], ids[1]], D)!;
    const a = moveToGroup(g.doc, [ids[2]], g.id, D);
    const grp = findItem(a, g.id)!.item as GroupItem;
    expect(grp.members.map((m) => m.id)).toEqual([ids[0], ids[1], ids[2]]);
    expect(findItem(a, ids[2])!.group?.id).toBe(g.id);
    // group-relative: below the first member row, width kept
    expect(rect(a, ids[2])).toEqual({ x: 0, y: 2, w: 4, h: 2 });
    expect(rect(a, g.id)!.h).toBeGreaterThanOrEqual(4);
    noOverlap(a);
    // one step: moving it again changes nothing
    expect(moveToGroup(a, [ids[2]], g.id, D)).toBe(a);
  });

  it('takes a member of another group out first (that group dissolves) and ignores group ids', () => {
    const { doc, ids } = four();
    const g1 = groupItems(doc, [ids[0], ids[1]], D)!;
    const g2 = groupItems(g1.doc, [ids[2], ids[3]], D)!;
    const a = moveToGroup(g2.doc, [ids[2], g2.id], g1.id, D);
    expect(findItem(a, ids[2])!.group?.id).toBe(g1.id);
    expect(findItem(a, g2.id)).toBeNull();
    expect(findItem(a, ids[3])!.group).toBeNull();
    noOverlap(a);
  });

  it('moves a widget from another section into the group', () => {
    const { doc, ids } = four();
    const g = groupItems(doc, [ids[0], ids[1]], D)!;
    const s2 = addSection(g.doc)!;
    const m = moveToSection(s2.doc, [ids[3]], s2.id, D);
    const a = moveToGroup(m, [ids[3]], g.id, D);
    expect(findItem(a, ids[3])!.section.id).toBe(a.sections[0].id);
    expect(findItem(a, ids[3])!.group?.id).toBe(g.id);
    expect(a.sections[1].items).toHaveLength(0);
    noOverlap(a);
  });

  it('groupTargets lists every other group', () => {
    const { doc, ids } = four();
    const g1 = groupItems(doc, [ids[0], ids[1]], D)!;
    expect(groupTargets(g1.doc, ids[2]).map((x) => x.id)).toEqual([g1.id]);
    expect(groupTargets(g1.doc, ids[0])).toEqual([]);
    expect(groupTargets(g1.doc, g1.id)).toEqual([]);
  });
});

describe('replaceWidgetType', () => {
  it('keeps id, place, title and appearance; settings and variant reset; grows to the new minimum', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const d0 = updateItem(doc, ids[0], { title: 'Mine', variant: 'gauge', settings: { a: 1 }, appearance: { radius: 4 } });
    const a = replaceWidgetType(d0, ids[0], 'sys.cores', D);
    const w = findItem(a, ids[0])!.item as WidgetItem;
    expect(w.type).toBe('sys.cores');
    expect(w.title).toBe('Mine');
    expect(w.appearance).toEqual({ radius: 4 });
    expect(w.variant).toBeUndefined();
    expect(w.settings).toEqual({});
    const r = rect(a, ids[0])!;
    expect(r.w).toBeGreaterThanOrEqual(4);
    expect(r.h).toBeGreaterThanOrEqual(3);
    noOverlap(a);
    expect(replaceWidgetType(a, ids[0], 'sys.cores', D)).toBe(a);
  });
});

describe('visibility per device', () => {
  it('hiding on mobile detaches mobile only', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const a = setVisibility(doc, ids, 'mobile', false, { lookup });
    expect(a.layouts.mobile![ids[0]].hidden).toBe(true);
    expect(a.layouts.desktop).toBe(doc.layouts.desktop);
    expect(a.layouts.tablet).toBeNull();
    // no-op when already in that state
    expect(setVisibility(a, ids, 'mobile', false, { lookup })).toBe(a);
    const b = setVisibility(a, ids, 'mobile', true, { lookup });
    expect(b.layouts.mobile![ids[0]].hidden).toBeUndefined();
  });

  it('showing an item again moves it to a free spot in free placement', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const hidden = setVisibility(doc, [ids[0]], 'desktop', false, { lookup });
    const moved = moveBy(hidden, [ids[1]], -3, 0, D);
    const shown = setVisibility(moved, [ids[0]], 'desktop', true, { lookup });
    noOverlap(shown);
  });

  it('clearNewMarks removes isNew flags', () => {
    const { doc } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const custom = { ...doc, layouts: { ...doc.layouts, mobile: effectiveLayout(doc, 'mobile', lookup) } };
    const r = addWidget(custom, 'sys.ram', {}, D)!;
    const c = clearNewMarks(r.doc, 'mobile');
    expect(Object.values(c.layouts.mobile!).some((e) => e.isNew)).toBe(false);
    expect(clearNewMarks(c, 'mobile')).toBe(c);
  });
});

describe('align', () => {
  const three = () =>
    mk([
      ['sys.cpu', { x: 0, y: 1, w: 2, h: 2 }],
      ['sys.ram', { x: 4, y: 3, w: 3, h: 2 }],
      ['sys.temp', { x: 9, y: 0, w: 3, h: 2 }],
    ]);

  it('top and left', () => {
    const { doc, ids } = three();
    const a = align(doc, ids, 'top', D);
    expect(ids.map((id) => rect(a, id)!.y)).toEqual([0, 0, 0]);
    const b = align(doc, [ids[0], ids[1]], 'left', D);
    expect(rect(b, ids[1])!.x).toBe(0);
    noOverlap(b);
  });

  it('same width uses the first item, clamped to minimums', () => {
    const { doc, ids } = three();
    const a = align(doc, [ids[1], ids[0]], 'same-width', D);
    expect(rect(a, ids[0])!.w).toBe(3);
    const b = align(doc, [ids[0], ids[1]], 'same-height', D);
    expect(rect(b, ids[1])!.h).toBe(2);
  });

  it('distribute spreads evenly and needs three items', () => {
    const { doc, ids } = three();
    expect(align(doc, [ids[0], ids[1]], 'distribute', D)).toBe(doc);
    const a = align(doc, ids, 'distribute', D);
    const xs = ids.map((id) => rect(a, id)!.x);
    expect(xs[0]).toBe(0);
    expect(xs[2]).toBe(9);
    expect(xs[1]).toBeGreaterThan(2);
    expect(xs[1]).toBeLessThan(7);
  });
});

describe('sections', () => {
  it('adds up to the limit', () => {
    let doc = newDoc();
    for (let i = 1; i < LIMITS.sectionsPerDashboard; i++) doc = addSection(doc)!.doc;
    expect(doc.sections).toHaveLength(LIMITS.sectionsPerDashboard);
    expect(addSection(doc)).toBeNull();
  });

  it('adds after a given section', () => {
    const doc = newDoc();
    const a = addSection(doc)!;
    const b = addSection(a.doc, doc.sections[0].id)!;
    expect(b.doc.sections.map((s) => s.id)).toEqual([doc.sections[0].id, b.id, a.id]);
  });

  it('remove with keep widgets moves them below the previous section items', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const s2 = addSection(doc)!;
    const r = addWidget(s2.doc, 'sys.ram', { section: s2.id }, D)!;
    const a = removeSection(r.doc, s2.id, true, { lookup });
    expect(a.sections).toHaveLength(1);
    expect(a.sections[0].items.map((x) => x.id)).toEqual([ids[0], r.id]);
    expect(rect(a, r.id)!.y).toBe(2);
  });

  it('remove without keeping drops the widgets and their entries', () => {
    const { doc } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const s2 = addSection(doc)!;
    const r = addWidget(s2.doc, 'sys.ram', { section: s2.id }, D)!;
    const a = removeSection(r.doc, s2.id, false, { lookup });
    expect(a.layouts.desktop[r.id]).toBeUndefined();
    expect(countWidgets(a)).toBe(1);
  });

  it('the last section cannot be removed', () => {
    const { doc } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    expect(removeSection(doc, doc.sections[0].id, false, { lookup })).toBe(doc);
  });

  it('moves and updates sections', () => {
    const doc = newDoc();
    const a = addSection(doc)!;
    const m = moveSection(a.doc, a.id, 0);
    expect(m.sections[0].id).toBe(a.id);
    expect(moveSection(m, a.id, 0)).toBe(m);
    const u = updateSection(m, a.id, { title: 'Network' });
    expect(u.sections[0].title).toBe('Network');
    expect(u.sections[1]).toBe(m.sections[1]);
    expect(updateSection(u, a.id, { title: 'Network' })).toBe(u);
  });

  it('moveToSection moves items with their layout', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const s2 = addSection(doc)!;
    const a = moveToSection(s2.doc, [ids[1]], s2.id, D);
    expect(a.sections[1].items.map((x) => x.id)).toEqual([ids[1]]);
    expect(rect(a, ids[1])).toEqual({ x: 3, y: 0, w: 3, h: 2 });
  });
});

describe('columns and device reset', () => {
  it('12 → 24 doubles widths; custom tablet stays untouched (§9.3)', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const custom = { ...doc, layouts: { ...doc.layouts, tablet: effectiveLayout(doc, 'tablet', lookup) } };
    const a = setColumns(custom, 'desktop', 24, D);
    expect(a.cols.desktop).toBe(24);
    expect(rect(a, ids[0])).toEqual({ x: 0, y: 0, w: 6, h: 2 });
    expect(rect(a, ids[1])).toEqual({ x: 6, y: 0, w: 6, h: 2 });
    expect(a.layouts.tablet).toBe(custom.layouts.tablet);
    expect(setColumns(a, 'desktop', 24, D)).toBe(a);
  });

  it('12 → 8 keeps scaled minimums and never overlaps', () => {
    const { doc, ids } = mk([
      ['geo.map', { x: 0, y: 0, w: 5, h: 6 }],
      ['sys.cpu', { x: 5, y: 0, w: 2, h: 2 }],
      ['sys.ram', { x: 7, y: 0, w: 5, h: 2 }],
    ]);
    const a = setColumns(doc, 'desktop', 8, D);
    expect(rect(a, ids[0])!.w).toBe(4);
    noOverlap(a);
    expect(Object.keys(a.layouts.desktop)).toHaveLength(3);
  });

  it('Auto devices only change the count', () => {
    const { doc } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const a = setColumns(doc, 'mobile', 2, D);
    expect(a.cols.mobile).toBe(2);
    expect(a.layouts.mobile).toBeNull();
    expect(a.layouts.desktop).toBe(doc.layouts.desktop);
  });

  it('group members scale with the column change', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const a = setColumns(g.doc, 'desktop', 24, D);
    expect(rect(a, g.id)!.w).toBe(12);
    expect(rect(a, ids[1])).toEqual({ x: 6, y: 0, w: 6, h: 2 });
  });

  it('resetDeviceToAuto drops the custom layout', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const a = setVisibility(doc, ids, 'tablet', false, { lookup });
    expect(resetDeviceToAuto(a, 'tablet').layouts.tablet).toBeNull();
    expect(resetDeviceToAuto(doc, 'tablet')).toBe(doc);
    expect(resetDeviceToAuto(doc, 'desktop')).toBe(doc);
  });
});

describe('items, design and presets', () => {
  it('updateSettings merges and removes undefined keys; no-op keeps identity', () => {
    const { doc, ids } = mk([['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }]]);
    const a = updateSettings(doc, ids[0], { lineWidth: 2, __proto__: 1 } as Record<string, unknown>);
    expect((findItem(a, ids[0])!.item as WidgetItem).settings).toEqual({ lineWidth: 2 });
    expect(updateSettings(a, ids[0], { lineWidth: 2 })).toBe(a);
    const b = updateSettings(a, ids[0], { lineWidth: undefined });
    expect((findItem(b, ids[0])!.item as WidgetItem).settings).toEqual({});
    expect(b.layouts).toBe(doc.layouts);
  });

  it('updateItem works for group members and protects ids', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const g = groupItems(doc, ids, D)!;
    const a = updateItem(g.doc, ids[1], { title: 'RAM', id: 'x' });
    const m = findItem(a, ids[1])!.item as WidgetItem;
    expect(m.title).toBe('RAM');
    expect(m.id).toBe(ids[1]);
    const b = updateItem(a, g.id, { label: 'Host' });
    expect((findItem(b, g.id)!.item as GroupItem).label).toBe('Host');
  });

  it('updateDesign changes only given keys', () => {
    const doc = newDoc();
    const a = updateDesign(doc, { radius: 4 });
    expect(a.design.radius).toBe(4);
    expect(a.design.roles).toBe(doc.design.roles);
    expect(updateDesign(a, { radius: 4 })).toBe(a);
  });

  it('applyPreset replaces style values, keeps layout values and overrides; colour overrides can be reset', () => {
    const { doc, ids } = mk([
      ['sys.cpu', { x: 0, y: 0, w: 3, h: 2 }],
      ['sys.ram', { x: 3, y: 0, w: 3, h: 2 }],
    ]);
    const styled = updateItem(updateDesign(doc, { maxWidth: 1920 }), ids[0], { appearance: { accent: 'role:primary', radius: 2 } });
    const a = applyPresetToDoc(styled, 'aurora');
    expect(a.design.preset).toBe('aurora');
    expect(a.design.maxWidth).toBe(1920);
    expect(a.sections).toBe(styled.sections);
    expect(colorOverrideCount(a)).toBe(1);
    const r = resetColorOverrides(a);
    expect(colorOverrideCount(r)).toBe(0);
    expect((findItem(r, ids[0])!.item as WidgetItem).appearance).toEqual({ radius: 2 });
    expect(r.sections[0].items[1]).toBe(a.sections[0].items[1]);
    expect(applyPresetToDoc(a, 'aurora')).toBe(a);
    expect(applyPresetToDoc(a, 'no-such-preset')).toBe(a);
  });
});
