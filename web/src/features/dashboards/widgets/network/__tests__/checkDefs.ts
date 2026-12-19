// Shared assertions for the widget definition tests of the Storage and Network categories (not a test file itself).
import { expect } from 'vitest';
import type { DashboardDoc, WidgetItem } from '../../../model/types';
import type { Option, SettingDef, WidgetCategory, WidgetType } from '../../types';

/** lib/prefs reads matchMedia at module load; jsdom does not implement it. Call before importing widget modules. */
export function stubBrowser() {
  const g = globalThis as unknown as { window: Window & typeof globalThis; ResizeObserver?: unknown; IntersectionObserver?: unknown };
  if (!g.window.matchMedia)
    g.window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
}

const optionsOf = (c: { options: Option[] | ((ctx: { latest: <T>(topic: string) => T | undefined }) => Option[]) }): Option[] => (typeof c.options === 'function' ? c.options({ latest: () => undefined }) : c.options);

/** Problems of a setting's default value for its control (empty = valid). */
export function defaultProblems(s: SettingDef): string[] {
  const d = s.default;
  const c = s.control;
  const out: string[] = [];
  const bad = (why: string) => out.push(`${s.key}: ${why} (${JSON.stringify(d)})`);
  switch (c.kind) {
    case 'segmented':
    case 'select': {
      const values = optionsOf(c).map((o) => o.value);
      if (typeof c.options === 'function') {
        // dynamic instance lists: the default must be the always-present automatic entry
        if (!values.includes(d as string)) bad('default not offered without payload');
      } else if (!values.includes(d as string)) bad('default not among the options');
      break;
    }
    case 'multi': {
      if (!Array.isArray(d)) bad('multi default must be an array');
      else if (typeof c.options !== 'function') {
        const values = c.options.map((o) => o.value);
        for (const v of d) if (!values.includes(v)) bad(`unknown option ${String(v)}`);
      }
      break;
    }
    case 'toggle':
      if (typeof d !== 'boolean') bad('toggle default must be boolean');
      break;
    case 'slider':
    case 'stepper':
      if (typeof d !== 'number' || d < (c.min ?? -Infinity) || d > (c.max ?? Infinity)) bad('number out of range');
      break;
    case 'range':
      if (d !== 'dashboard' && !c.ranges.includes(d as never)) bad('unsupported range');
      break;
    case 'threshold':
      if (d !== null && (typeof d !== 'object' || Array.isArray(d))) bad('threshold default must be null or {warn, crit}');
      break;
    case 'color':
      if (typeof d !== 'string' || !/^(role:|series:)/.test(d)) bad('colour default must be a theme reference');
      break;
    case 'text':
    case 'markdown':
      if (typeof d !== 'string' || d.length > c.maxLength) bad('text default too long');
      break;
    case 'icon':
      if (d !== null && typeof d !== 'string') bad('icon default');
      break;
  }
  return out;
}

export function checkDefs(defs: readonly WidgetType[], category: WidgetCategory, expectedTypes: string[]) {
  expect(defs.map((d) => d.type).sort()).toEqual([...expectedTypes].sort());
  expect(new Set(defs.map((d) => d.type)).size).toBe(defs.length);
  for (const d of defs) {
    const id = d.type;
    expect(d.category, id).toBe(category);
    expect(d.type.startsWith(category === 'storage' ? 'sto.' : 'net.'), id).toBe(true);
    expect(d.size.w, id).toBeGreaterThanOrEqual(d.size.minW);
    expect(d.size.h, id).toBeGreaterThanOrEqual(d.size.minH);
    expect(d.size.w, id).toBeLessThanOrEqual(12);
    expect(d.mobileH, id).toBeGreaterThan(0);
    expect(d.variants.length, id).toBeGreaterThan(0);
    expect(new Set(d.variants.map((v) => v.value)).size, id).toBe(d.variants.length);
    for (const v of d.variants) expect(v.value, id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(typeof d.Component, id).toBe('function');
    expect(d.sources.length, id).toBeGreaterThan(0);
    const keys = d.settings.map((s) => s.key);
    expect(new Set(keys).size, `${id} duplicate setting keys`).toBe(keys.length);
    const problems = d.settings.flatMap(defaultProblems);
    expect(problems, id).toEqual([]);
    if (d.ranges) for (const s of d.settings.filter((x) => x.control.kind === 'range')) for (const r of (s.control as { ranges: string[] }).ranges) expect(d.ranges as string[], id).toContain(r);
  }
}

function* widgetsOf(doc: DashboardDoc): Generator<WidgetItem> {
  for (const s of doc.sections)
    for (const it of s.items) {
      if (it.kind === 'group') yield* it.members;
      else yield it;
    }
}

/** Every template widget of these types uses existing setting keys, valid value types and an existing variant. */
export function checkTemplates(defs: readonly WidgetType[], templates: readonly { id: string; doc: DashboardDoc }[]): number {
  const byType = new Map(defs.map((d) => [d.type, d]));
  let seen = 0;
  for (const tpl of templates)
    for (const w of widgetsOf(tpl.doc)) {
      const def = byType.get(w.type);
      if (!def) continue;
      seen++;
      const where = `${tpl.id} ${w.type}`;
      if (w.variant) expect(def.variants.map((v) => v.value), where).toContain(w.variant);
      for (const [k, v] of Object.entries(w.settings ?? {})) {
        const s = def.settings.find((x) => x.key === k);
        expect(s, `${where} setting ${k}`).toBeDefined();
        const kind = (x: unknown) => (Array.isArray(x) ? 'array' : x === null ? 'null' : typeof x);
        if (s && s.default !== null) expect(kind(v), `${where} setting ${k} type`).toBe(kind(s.default));
        if (s && (s.control.kind === 'segmented' || (s.control.kind === 'select' && typeof s.control.options !== 'function'))) expect(optionsOf(s.control).map((o) => o.value), `${where} ${k}`).toContain(v);
        if (s && s.control.kind === 'range') expect(['dashboard', ...s.control.ranges], `${where} ${k}`).toContain(v);
        if (s && s.control.kind === 'stepper') expect(v as number, `${where} ${k}`).toBeGreaterThanOrEqual(s.control.min);
      }
    }
  return seen;
}
