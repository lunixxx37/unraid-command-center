// Shared assertions for the widget definition tests of the W-SEC role (geo-security and docker).
// Not a test file itself (vitest only collects *.test.ts).
import { expect } from 'vitest';
import { TEMPLATES } from '../../../templates';
import { allWidgets } from '../../../model/traverse';
import { sizeOf } from '../../../__tests__/fixtures';
import type { SettingDef, WidgetCategory, WidgetType } from '../../types';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A setting's default is a valid value of its control. */
export function checkDefault(def: WidgetType, s: SettingDef): void {
  const where = `${def.type}.${s.key}`;
  const c = s.control;
  const staticValues = (o: unknown) => (Array.isArray(o) ? o.map((x: { value: string }) => x.value) : null);
  switch (c.kind) {
    case 'segmented':
    case 'select': {
      const values = staticValues(c.options);
      expect(typeof s.default, where).toBe('string');
      if (values) expect(values, where).toContain(s.default);
      break;
    }
    case 'multi': {
      expect(Array.isArray(s.default), where).toBe(true);
      const values = staticValues(c.options);
      if (values) for (const v of s.default as unknown[]) expect(values, where).toContain(v);
      if (c.max) expect((s.default as unknown[]).length, where).toBeLessThanOrEqual(c.max);
      break;
    }
    case 'toggle':
      expect(typeof s.default, where).toBe('boolean');
      break;
    case 'slider':
    case 'stepper':
      expect(typeof s.default, where).toBe('number');
      expect(s.default as number, where).toBeGreaterThanOrEqual(c.min);
      expect(s.default as number, where).toBeLessThanOrEqual(c.max);
      break;
    case 'range':
      expect(c.ranges.length, where).toBeGreaterThan(0);
      expect(s.default === 'dashboard' || c.ranges.includes(s.default as never), where).toBe(true);
      // every offered range is one the widget type supports
      // (types without `ranges` resolve their period and draw the range pill themselves, e.g. geo.ips)
      if (def.ranges) for (const r of c.ranges) expect(def.ranges, where).toContain(r);
      break;
    case 'color':
      expect(typeof s.default, where).toBe('string');
      break;
    case 'threshold':
      expect(s.default === null || typeof s.default === 'object', where).toBe(true);
      break;
    case 'text':
    case 'markdown':
      expect(typeof s.default, where).toBe('string');
      break;
    case 'icon':
      expect(s.default === null || typeof s.default === 'string', where).toBe(true);
      break;
  }
  // `when` predicates must not throw on the defaults of any variant
  if (s.when) for (const v of def.variants) expect(typeof s.when(defaultsOf(def), v.value), where).toBe('boolean');
}

export function defaultsOf(def: WidgetType): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const s of def.settings) out[s.key] = s.default;
  return out;
}

/** Runs every definition check for the given widget types of one category. */
export function checkDefs(defs: readonly WidgetType[], category: WidgetCategory, prefixes: readonly string[]): void {
  // unique type ids, category, prefix
  const ids = defs.map((d) => d.type);
  expect(new Set(ids).size).toBe(ids.length);
  for (const d of defs) {
    expect(d.category, d.type).toBe(category);
    expect(prefixes.some((p) => d.type.startsWith(p)), d.type).toBe(true);
    expect(d.name.length, d.type).toBeGreaterThan(0);
    expect(typeof d.Component, d.type).toBe('function');

    // sizes: default ≥ min ≥ 1, within 12 columns, and equal to the catalogue (§7)
    const { w, h, minW, minH } = d.size;
    expect(minW, d.type).toBeGreaterThanOrEqual(1);
    expect(minH, d.type).toBeGreaterThanOrEqual(1);
    expect(w, d.type).toBeGreaterThanOrEqual(minW);
    expect(h, d.type).toBeGreaterThanOrEqual(minH);
    expect(w, d.type).toBeLessThanOrEqual(12);
    const cat = sizeOf(d.type);
    expect(cat, d.type).toBeDefined();
    expect({ w, h, minW, minH }, d.type).toEqual({ w: cat!.w, h: cat!.h, minW: cat!.minW, minH: cat!.minH });
    expect(d.mobileH, d.type).toBe(cat!.mobileH);

    // variants: non-empty, unique, kebab-case
    expect(d.variants.length, d.type).toBeGreaterThan(0);
    const vs = d.variants.map((v) => v.value);
    expect(new Set(vs).size, d.type).toBe(vs.length);
    for (const v of vs) expect(v, d.type).toMatch(KEBAB);

    // settings: unique keys, valid defaults
    const keys = d.settings.map((s) => s.key);
    expect(new Set(keys).size, d.type).toBe(keys.length);
    for (const s of d.settings) {
      expect(['data', 'viz'], `${d.type}.${s.key}`).toContain(s.tab);
      checkDefault(d, s);
    }

    // sources and ranges
    expect(d.sources.length, d.type).toBeGreaterThan(0);
    if (d.ranges) expect(d.ranges.length, d.type).toBeGreaterThan(0);
  }
}

/** Template widgets of these types use variants and settings keys that the definitions know. */
export function checkTemplates(defs: readonly WidgetType[]): number {
  const byType = new Map(defs.map((d) => [d.type, d]));
  let seen = 0;
  for (const tpl of TEMPLATES) {
    for (const item of allWidgets(tpl.doc)) {
      const def = byType.get(item.type);
      if (!def) continue;
      seen++;
      const where = `${tpl.id}:${item.type}`;
      if (item.variant) expect(def.variants.map((v) => v.value), where).toContain(item.variant);
      const keys = def.settings.map((s) => s.key);
      for (const [k, v] of Object.entries(item.settings ?? {})) {
        expect(keys, `${where}.${k}`).toContain(k);
        const s = def.settings.find((x) => x.key === k)!;
        // the stored value has the type of the default (model/validate.ts resets mismatches)
        expect(Array.isArray(v) ? 'array' : typeof v, `${where}.${k}`).toBe(Array.isArray(s.default) ? 'array' : typeof s.default);
        const c = s.control;
        if ((c.kind === 'segmented' || c.kind === 'select') && Array.isArray(c.options)) expect(c.options.map((o) => o.value), `${where}.${k}`).toContain(v);
        if (c.kind === 'range') expect(v === 'dashboard' || c.ranges.includes(v as never), `${where}.${k}`).toBe(true);
      }
    }
  }
  return seen;
}
