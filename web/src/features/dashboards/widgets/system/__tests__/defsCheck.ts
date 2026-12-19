// Shared assertions for widget type definitions (used by the System and GPU defs tests). Not a test file itself.
import { expect } from 'vitest';
import { sizeOf } from '../../../__tests__/fixtures';
import { allWidgets } from '../../../model/traverse';
import { TEMPLATES } from '../../../templates';
import { SOURCE_RANGES } from '../../../data/range';
import type { OptionsContext, SettingDef, WidgetType } from '../../types';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Options context without live payloads (fresh load). */
export const NO_DATA: OptionsContext = { latest: () => undefined };

function optionValues(c: Extract<SettingDef['control'], { options: unknown }>): string[] | null {
  const opts = typeof c.options === 'function' ? c.options(NO_DATA) : c.options;
  return opts.map((o) => o.value);
}

/** Asserts that a setting's default is valid for its control. */
export function checkDefault(type: string, s: SettingDef) {
  const where = `${type} › ${s.key}`;
  const c = s.control;
  const d = s.default;
  switch (c.kind) {
    case 'segmented':
    case 'select': {
      const values = optionValues(c);
      expect(typeof d, where).toBe('string');
      // Dynamic option lists may be empty before the first payload; static ones must contain the default.
      if (typeof c.options !== 'function' || (values && values.length)) expect(values, where).toContain(d);
      break;
    }
    case 'multi': {
      expect(Array.isArray(d), where).toBe(true);
      const arr = d as unknown[];
      if (c.max !== undefined) expect(arr.length, where).toBeLessThanOrEqual(c.max);
      for (const v of arr) expect(typeof v, where).toBe('string');
      if (typeof c.options !== 'function') for (const v of arr) expect(optionValues(c), where).toContain(v);
      break;
    }
    case 'toggle':
      expect(typeof d, where).toBe('boolean');
      break;
    case 'slider':
    case 'stepper':
      expect(typeof d, where).toBe('number');
      expect(d as number, where).toBeGreaterThanOrEqual(c.min);
      expect(d as number, where).toBeLessThanOrEqual(c.max);
      break;
    case 'threshold':
      if (d !== null) {
        expect(typeof d, where).toBe('object');
        const { warn, crit } = d as { warn: unknown; crit: unknown };
        for (const v of [warn, crit]) if (v !== null) expect(typeof v, where).toBe('number');
      }
      break;
    case 'range':
      expect(d === 'dashboard' || (c.ranges as unknown[]).includes(d), where).toBe(true);
      break;
    case 'text':
    case 'markdown':
      expect(typeof d, where).toBe('string');
      expect((d as string).length, where).toBeLessThanOrEqual(c.maxLength);
      break;
    case 'color':
    case 'icon':
      expect(typeof d === 'string' || d === null, where).toBe(true);
      break;
  }
}

/** Every rule of the role brief: ids, sizes, variants, settings, ranges and the templates' use of the types. */
export function checkDefs(defs: readonly WidgetType[], category: WidgetType['category'], prefix: string, expectedTypes: string[]) {
  const ids = defs.map((d) => d.type);
  expect(new Set(ids).size, 'unique type ids').toBe(ids.length);
  expect([...ids].sort()).toEqual([...expectedTypes].sort());

  for (const d of defs) {
    expect(d.type.startsWith(prefix), d.type).toBe(true);
    expect(d.category, d.type).toBe(category);
    expect(typeof d.Component, d.type).toBe('function');
    expect(d.name.length, d.type).toBeGreaterThan(0);

    // sizes: default ≥ min, within the 12-column grid, equal to the catalogue (§7.3 / §7.4)
    const { w, h, minW, minH } = d.size;
    expect(minW, d.type).toBeGreaterThanOrEqual(1);
    expect(minH, d.type).toBeGreaterThanOrEqual(1);
    expect(w, d.type).toBeGreaterThanOrEqual(minW);
    expect(h, d.type).toBeGreaterThanOrEqual(minH);
    expect(w, d.type).toBeLessThanOrEqual(12);
    const cat = sizeOf(d.type);
    expect(cat, d.type).toBeDefined();
    expect({ w, h, minW, minH }, d.type).toEqual({ w: cat!.w, h: cat!.h, minW: cat!.minW, minH: cat!.minH });
    expect(d.mobileH, d.type).toBeGreaterThanOrEqual(1);

    // variants: non-empty, unique, kebab-case ids
    expect(d.variants.length, d.type).toBeGreaterThan(0);
    const vs = d.variants.map((v) => v.value);
    expect(new Set(vs).size, `${d.type} variants unique`).toBe(vs.length);
    for (const v of vs) expect(v, d.type).toMatch(KEBAB);

    // settings: unique keys, valid defaults, `when` callable with the defaults
    const keys = d.settings.map((s) => s.key);
    expect(new Set(keys).size, `${d.type} setting keys unique`).toBe(keys.length);
    const defaults = Object.fromEntries(d.settings.map((s) => [s.key, s.default]));
    for (const s of d.settings) {
      checkDefault(d.type, s);
      for (const v of vs) expect(typeof (s.when ? s.when(defaults, v) : true), `${d.type} › ${s.key} when`).toBe('boolean');
    }
    // every variant shows at least one setting or none at all is fine; GPU widgets must offer the GPU select (§7.4)
    if (category === 'gpu') expect(keys, d.type).toContain('gpu');

    // ranges: history widgets support exactly the history ranges, and the range setting lists them
    if (d.ranges) {
      expect([...d.ranges]).toEqual([...SOURCE_RANGES.history]);
      const r = d.settings.find((s) => s.key === 'range');
      expect(r, `${d.type} range setting`).toBeDefined();
      expect(r!.control.kind).toBe('range');
    }
    expect(d.sources.length, d.type).toBeGreaterThan(0);
  }

  // templates: variant ids and settings keys used for these types exist in the definitions
  const byType = new Map(defs.map((d) => [d.type, d]));
  let used = 0;
  for (const tpl of TEMPLATES) {
    for (const w of allWidgets(tpl.doc)) {
      const def = byType.get(w.type);
      if (!def) continue;
      used++;
      if (w.variant !== undefined) expect(def.variants.map((v) => v.value), `${tpl.id} › ${w.type} variant`).toContain(w.variant);
      const known = new Set(def.settings.map((s) => s.key));
      for (const k of Object.keys(w.settings ?? {})) expect(known.has(k), `${tpl.id} › ${w.type} setting ${k}`).toBe(true);
    }
  }
  return used;
}
