import { describe, expect, it } from 'vitest';
import { lookup } from '../../__tests__/fixtures';
import { newDoc, newWidget } from '../../model/defaults';
import type { DashboardDoc, GroupItem, WidgetItem } from '../../model/types';
import { layoutChecks } from '../checks';
import { canPlace, compactVertical, findCollisions, firstFreeSpot, resolveCollisions } from '../compact';
import { deriveMobile, deriveTablet, effectiveLayout, withCompleteCustomLayouts } from '../derive';
import { scaleGroupMembers, scaleRect, scaledMin } from '../scale';

describe('width scaling rule (§5.4.1)', () => {
  it('scales the minimum: Global Traffic Map min 5 of 12', () => {
    expect(scaledMin(5, 24)).toBe(10);
    expect(scaledMin(5, 16)).toBe(7);
    expect(scaledMin(5, 8)).toBe(4);
    expect(scaledMin(5, 4)).toBe(2);
    expect(scaledMin(5, 12)).toBe(5);
    expect(scaledMin(13, 12)).toBe(12);
  });

  it('scales width with clamp to [min, columns]', () => {
    // w' = clamp(round(w × columns / 12), min', columns)
    expect(scaleRect({ x: 0, y: 0, w: 8, h: 6 }, 12, 24, { minW: 5, minH: 4 })).toEqual({ x: 0, y: 0, w: 16, h: 6 });
    expect(scaleRect({ x: 0, y: 0, w: 5, h: 4 }, 12, 8, { minW: 5, minH: 4 })).toEqual({ x: 0, y: 0, w: 4, h: 4 });
    expect(scaleRect({ x: 0, y: 0, w: 3, h: 2 }, 12, 8, { minW: 2, minH: 2 })).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    expect(scaleRect({ x: 9, y: 3, w: 3, h: 2 }, 12, 16, { minW: 3, minH: 2 })).toEqual({ x: 12, y: 3, w: 4, h: 2 });
    expect(scaleRect({ x: 0, y: 0, w: 12, h: 1 }, 12, 4, { minW: 3, minH: 1 }).w).toBe(4);
  });

  it('heights never scale; x moves left at the edge', () => {
    const r = scaleRect({ x: 10, y: 7, w: 2, h: 3 }, 12, 8, { minW: 5, minH: 1 });
    expect(r).toEqual({ x: 4, y: 7, w: 4, h: 3 });
  });

  it('goes through 12 between other column counts', () => {
    expect(scaleRect({ x: 0, y: 0, w: 8, h: 2 }, 16, 24, { minW: 1, minH: 1 }).w).toBe(12);
    expect(scaleRect({ x: 0, y: 0, w: 10, h: 2 }, 24, 8, { minW: 5, minH: 1 }).w).toBe(4);
  });

  it('scales group members with the rule', () => {
    const m = scaleGroupMembers({ a: { x: 0, y: 0, w: 3, h: 2 }, b: { x: 3, y: 0, w: 3, h: 2 } }, 6, 4, () => 2);
    expect(m).toEqual({ a: { x: 0, y: 0, w: 2, h: 2 }, b: { x: 2, y: 0, w: 2, h: 2 } });
  });
});

describe('compaction and collisions', () => {
  const items = [
    { id: 'a', x: 0, y: 3, w: 4, h: 2 },
    { id: 'b', x: 4, y: 5, w: 4, h: 2 },
    { id: 'c', x: 0, y: 6, w: 8, h: 1 },
  ];

  it('floats items up', () => {
    const c = compactVertical(items, 12);
    expect(c.find((i) => i.id === 'a')).toMatchObject({ y: 0 });
    expect(c.find((i) => i.id === 'b')).toMatchObject({ y: 0 });
    expect(c.find((i) => i.id === 'c')).toMatchObject({ y: 2 });
    expect(findCollisions(c)).toEqual([]);
  });

  it('checks free placement', () => {
    expect(canPlace(items, { x: 0, y: 0, w: 4, h: 3 }, 12)).toBe(true);
    expect(canPlace(items, { x: 0, y: 2, w: 4, h: 2 }, 12)).toBe(false);
    expect(canPlace(items, { x: 0, y: 2, w: 4, h: 2 }, 12, 'a')).toBe(true);
    expect(canPlace(items, { x: 10, y: 0, w: 4, h: 2 }, 12)).toBe(false);
    expect(firstFreeSpot(items, 4, 3, 12)).toEqual({ x: 0, y: 0 });
    expect(firstFreeSpot([{ id: 'x', x: 0, y: 0, w: 12, h: 2 }], 4, 2, 12)).toEqual({ x: 0, y: 2 });
  });

  it('pushes overlapping items down without moving anything up', () => {
    const r = resolveCollisions([{ id: 'a', x: 0, y: 0, w: 4, h: 2 }, { id: 'b', x: 2, y: 1, w: 4, h: 2 }, { id: 'c', x: 8, y: 5, w: 2, h: 2 }], 12);
    expect(r.find((i) => i.id === 'b')).toMatchObject({ x: 2, y: 2 });
    expect(r.find((i) => i.id === 'c')).toMatchObject({ y: 5 });
  });
});

function sampleDoc(): DashboardDoc {
  const d = newDoc();
  const s = d.sections[0];
  const cpu = newWidget('sys.cpu');
  const ram = newWidget('sys.ram');
  const map = newWidget('geo.map');
  const spacer = newWidget('gen.spacer');
  const a = newWidget('gpu.usage');
  const b = newWidget('gpu.temp');
  const g: GroupItem = { kind: 'group', id: 'g_' + 'f'.repeat(24), members: [a, b] };
  s.items.push(cpu, ram, map, spacer, g);
  d.layouts.desktop = {
    [cpu.id]: { x: 0, y: 0, w: 3, h: 2 },
    [ram.id]: { x: 3, y: 0, w: 3, h: 2 },
    [spacer.id]: { x: 6, y: 0, w: 2, h: 1 },
    [map.id]: { x: 0, y: 2, w: 8, h: 6 },
    [g.id]: { x: 8, y: 2, w: 4, h: 2 },
    [a.id]: { x: 0, y: 0, w: 2, h: 2 },
    [b.id]: { x: 2, y: 0, w: 2, h: 2 },
  };
  return d;
}

const ids = (d: DashboardDoc) => d.sections[0].items.map((i) => i.id);

describe('Tablet Auto', () => {
  it('scales widths and minimums from desktop to tablet columns, keeps heights, no overlaps', () => {
    const d = sampleDoc();
    const t = deriveTablet(d, lookup);
    const [cpu, ram, map, , g] = ids(d);
    expect(t[cpu]).toMatchObject({ w: 2, h: 2 });
    expect(t[ram]).toMatchObject({ w: 2, h: 2 });
    expect(t[map].w).toBe(5); // round(8 × 8 / 12) = 5 ≥ min 4
    expect(t[map].h).toBe(6);
    expect(t[g].w).toBe(3); // round(4 × 8 / 12) = 3 ≥ widest member min 2
    const top = d.sections[0].items.map((i) => ({ id: i.id, ...t[i.id] }));
    expect(findCollisions(top)).toEqual([]);
    for (const it of top) expect(it.x + it.w).toBeLessThanOrEqual(8);
    // members inside the group grid
    const grp = d.sections[0].items[4] as GroupItem;
    for (const m of grp.members) expect(t[m.id].x + t[m.id].w).toBeLessThanOrEqual(t[g].w);
  });

  it('keeps reading order', () => {
    const d = sampleDoc();
    const t = deriveTablet(d, lookup);
    const [cpu, ram, map] = ids(d);
    expect(t[cpu].y).toBeLessThanOrEqual(t[ram].y);
    expect(t[ram].y).toBeLessThanOrEqual(t[map].y);
  });
});

describe('Mobile Auto', () => {
  it('is a single-column stack in reading order with mobile heights', () => {
    const d = sampleDoc();
    const m = deriveMobile(d, lookup);
    const [cpu, ram, map, spacer, g] = ids(d);
    expect(m[cpu]).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    expect(m[ram]).toEqual({ x: 0, y: 2, w: 4, h: 2 });
    expect(m[map]).toEqual({ x: 0, y: 4, w: 4, h: 5 });
    expect(m[g]).toEqual({ x: 0, y: 9, w: 4, h: 4 });
    expect(m[spacer].hidden).toBe(true);
    const grp = d.sections[0].items[4] as GroupItem;
    expect(m[grp.members[0].id]).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    expect(m[grp.members[1].id]).toEqual({ x: 0, y: 2, w: 4, h: 2 });
  });

  it('drops the vertical divider but not the horizontal one', () => {
    const d = newDoc();
    const v = newWidget('gen.divider', { variant: 'vertical' });
    const h = newWidget('gen.divider');
    d.sections[0].items.push(v, h);
    d.layouts.desktop = { [v.id]: { x: 0, y: 0, w: 1, h: 2 }, [h.id]: { x: 1, y: 0, w: 11, h: 1 } };
    const m = deriveMobile(d, lookup);
    expect(m[v.id].hidden).toBe(true);
    expect(m[h.id].hidden).toBeUndefined();
  });
});

describe('effective layouts and guardrails (§9.3)', () => {
  it('derives Auto devices and completes custom ones with isNew entries', () => {
    const d = sampleDoc();
    d.layouts.mobile = deriveMobile(d, lookup);
    const added = newWidget('net.history');
    d.sections[0].items.push(added);
    d.layouts.desktop[added.id] = { x: 0, y: 8, w: 7, h: 5 };
    const m = effectiveLayout(d, 'mobile', lookup);
    expect(m[added.id]).toEqual({ x: 0, y: 13, w: 4, h: 4, isNew: true });
    expect(effectiveLayout(d, 'tablet', lookup)[added.id].isNew).toBeUndefined();
    const persisted = withCompleteCustomLayouts(d, lookup);
    expect(persisted.layouts.mobile?.[added.id]?.isNew).toBe(true);
    expect(persisted.layouts.tablet).toBeNull();
    expect(withCompleteCustomLayouts(persisted, lookup)).toBe(persisted);
  });

  it('desktop edits do not change a custom mobile layout', () => {
    const d = sampleDoc();
    d.layouts.mobile = deriveMobile(d, lookup);
    const before = JSON.stringify(effectiveLayout(d, 'mobile', lookup));
    const cpu = ids(d)[0];
    d.layouts.desktop[cpu] = { x: 6, y: 9, w: 6, h: 3 };
    expect(JSON.stringify(effectiveLayout(d, 'mobile', lookup))).toBe(before);
  });
});

describe('layout checks (§9.4)', () => {
  it('finds hidden-everywhere items', () => {
    const d = sampleDoc();
    const cpu = ids(d)[0];
    d.layouts.desktop[cpu].hidden = true;
    d.layouts.tablet = { ...deriveTablet(d, lookup), [cpu]: { ...deriveTablet(d, lookup)[cpu], hidden: true } };
    d.layouts.mobile = { ...deriveMobile(d, lookup), [cpu]: { ...deriveMobile(d, lookup)[cpu], hidden: true } };
    const issues = layoutChecks(d, 'desktop', { lookup });
    expect(issues).toContainEqual(expect.objectContaining({ kind: 'hidden-everywhere', itemId: cpu, fix: 'show-desktop' }));
  });

  it('finds widgets below their scaled minimum', () => {
    const d = sampleDoc();
    const map = ids(d)[2];
    d.layouts.desktop[map] = { x: 0, y: 2, w: 3, h: 2 };
    expect(layoutChecks(d, 'desktop', { lookup })).toContainEqual(expect.objectContaining({ kind: 'below-min', itemId: map, fix: 'resize-min', args: expect.objectContaining({ w: 5, h: 4 }) }));
  });

  it('finds narrow charts on tablet', () => {
    const d = newDoc();
    const c = newWidget('sys.cpu', { variant: 'line-chart' });
    d.sections[0].items.push(c);
    d.layouts.desktop = { [c.id]: { x: 0, y: 0, w: 3, h: 2 } };
    expect(layoutChecks(d, 'tablet', { lookup })).toContainEqual(expect.objectContaining({ kind: 'narrow-chart', itemId: c.id, fix: 'full-width' }));
  });

  it('hints at a long scroll on mobile', () => {
    const d = newDoc();
    const texts: WidgetItem[] = Array.from({ length: 16 }, () => newWidget('gen.text'));
    const cpu = newWidget('sys.cpu');
    d.sections[0].items.push(...texts, cpu);
    texts.forEach((t, i) => (d.layouts.desktop[t.id] = { x: 0, y: i, w: 3, h: 1 }));
    d.layouts.desktop[cpu.id] = { x: 0, y: 16, w: 3, h: 2 };
    expect(layoutChecks(d, 'mobile', { lookup })).toContainEqual(expect.objectContaining({ kind: 'long-scroll', itemId: cpu.id, args: { n: 16 } }));
  });

  it('flags content below the fold guide', () => {
    const d = sampleDoc();
    d.design.foldGuide = '16:9';
    const map = ids(d)[2];
    d.layouts.desktop[map] = { x: 0, y: 12, w: 8, h: 6 };
    expect(layoutChecks(d, 'desktop', { lookup })).toContainEqual(expect.objectContaining({ kind: 'below-fold', fix: 'open-layout' }));
    d.design.foldGuide = 'off';
    expect(layoutChecks(d, 'desktop', { lookup }).some((i) => i.kind === 'below-fold')).toBe(false);
  });
});
