// Shared assertions of the W-GEN definition tests (Logs & Events, General). Not a test file itself.
import { expect } from 'vitest';
import { sizeOf } from '../../../__tests__/fixtures';
import { allWidgets } from '../../../model/traverse';
import { TEMPLATES } from '../../../templates';
import type { Option, OptionsContext, SettingDef, WidgetCategory, WidgetType } from '../../types';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ctx: OptionsContext = { latest: () => undefined };

function optionValues(o: Option[] | ((c: OptionsContext) => Option[])): string[] | null {
  if (typeof o === 'function') {
    const list = o(ctx);
    expect(Array.isArray(list)).toBe(true);
    return null; // dynamic: instances of the server, nothing to compare offline
  }
  return o.map((x) => x.value);
}

/** A value is valid for a setting's control. */
export function checkValue(def: WidgetType, s: SettingDef, v: unknown, where: string): void {
  const c = s.control;
  switch (c.kind) {
    case 'segmented':
    case 'select': {
      expect(typeof v, where).toBe('string');
      const values = optionValues(c.options);
      // '' = "nothing chosen yet" for instance selects
      if (values && v !== '') expect(values, where).toContain(v);
      break;
    }
    case 'multi': {
      expect(Array.isArray(v), where).toBe(true);
      const values = optionValues(c.options);
      if (values) for (const x of v as unknown[]) expect(values, where).toContain(x);
      if (c.max) expect((v as unknown[]).length, where).toBeLessThanOrEqual(c.max);
      break;
    }
    case 'toggle':
      expect(typeof v, where).toBe('boolean');
      break;
    case 'slider':
    case 'stepper':
      expect(typeof v, where).toBe('number');
      expect(v as number, where).toBeGreaterThanOrEqual(c.min);
      expect(v as number, where).toBeLessThanOrEqual(c.max);
      break;
    case 'text':
    case 'markdown':
      expect(typeof v, where).toBe('string');
      expect((v as string).length, where).toBeLessThanOrEqual(c.maxLength);
      break;
    case 'color':
      expect(typeof v, where).toBe('string');
      expect(v as string, where).toMatch(/^(role:\w+|series:\d+|#[0-9a-f]{3,8}|rgba?\(.+\))$/i);
      break;
    case 'threshold':
      expect(v === null || (typeof v === 'object' && !Array.isArray(v)), where).toBe(true);
      break;
    case 'icon':
      expect(typeof v, where).toBe('string');
      break;
    case 'range':
      expect(v === 'dashboard' || c.ranges.includes(v as never), where).toBe(true);
      if (def.ranges) for (const r of c.ranges) expect(def.ranges, where).toContain(r);
      break;
  }
}

/** Every rule the role's definitions must follow. */
export function checkDefs(defs: readonly WidgetType[], category: WidgetCategory, expectedTypes: readonly string[]): void {
  expect(defs.map((d) => d.type)).toEqual([...expectedTypes]);
  expect(new Set(defs.map((d) => d.type)).size).toBe(defs.length);
  for (const d of defs) {
    expect(d.category, d.type).toBe(category);
    expect(d.name.length, d.type).toBeGreaterThan(0);
    expect(d.description.length, d.type).toBeGreaterThan(0);
    expect(typeof d.Component, d.type).toBe('function');
    expect(d.icon, d.type).toBeTruthy();
    // sizes: catalogue default / min (§7), default ≥ min, fits 12 columns
    const cat = sizeOf(d.type);
    expect(cat, d.type).toBeDefined();
    expect({ w: d.size.w, h: d.size.h, minW: d.size.minW, minH: d.size.minH }, d.type).toEqual({ w: cat!.w, h: cat!.h, minW: cat!.minW, minH: cat!.minH });
    expect(d.size.w, d.type).toBeGreaterThanOrEqual(d.size.minW);
    expect(d.size.h, d.type).toBeGreaterThanOrEqual(d.size.minH);
    expect(d.size.w, d.type).toBeLessThanOrEqual(12);
    expect(d.mobileH, d.type).toBeGreaterThanOrEqual(1);
    // variants: non-empty, unique, kebab-case ids
    expect(d.variants.length, d.type).toBeGreaterThan(0);
    expect(new Set(d.variants.map((v) => v.value)).size, d.type).toBe(d.variants.length);
    for (const v of d.variants) expect(v.value, d.type).toMatch(KEBAB);
    // settings: unique keys, defaults valid for their controls
    expect(new Set(d.settings.map((s) => s.key)).size, d.type).toBe(d.settings.length);
    for (const s of d.settings) {
      expect(['data', 'viz'], `${d.type}.${s.key}`).toContain(s.tab);
      checkValue(d, s, s.default, `${d.type}.${s.key} default`);
      if (s.when) for (const v of d.variants) expect(typeof s.when(Object.fromEntries(d.settings.map((x) => [x.key, x.default])), v.value), `${d.type}.${s.key}`).toBe('boolean');
    }
    if (d.ranges) for (const r of d.ranges) expect(['1h', '6h', '24h', '7d', '30d', 'live'], d.type).toContain(r);
  }
}

/** Variant ids and setting keys/values the templates use for these types exist in the definitions. */
export function checkTemplates(defs: readonly WidgetType[]): number {
  const byType = new Map(defs.map((d) => [d.type, d]));
  let seen = 0;
  for (const tpl of TEMPLATES) {
    for (const w of allWidgets(tpl.doc)) {
      const d = byType.get(w.type);
      if (!d) continue;
      seen++;
      const where = `${tpl.id} ${w.type}`;
      if (w.variant !== undefined) expect(d.variants.map((v) => v.value), where).toContain(w.variant);
      for (const [k, v] of Object.entries(w.settings)) {
        const s = d.settings.find((x) => x.key === k);
        expect(s, `${where} setting ${k}`).toBeDefined();
        checkValue(d, s!, v, `${where} setting ${k}`);
      }
    }
  }
  return seen;
}
