// @vitest-environment jsdom
// Integration check of the widget registry against the catalogue (spec §7) and the templates: every catalogue type is
// registered exactly once with the catalogue sizes, and every template widget uses a registered type, an existing
// variant id, existing setting keys and values its controls accept.
import { beforeAll, describe, expect, it } from 'vitest';
import { CATALOGUE_TYPES, sizeOf } from '../../__tests__/fixtures';
import type { WidgetItem } from '../../model/types';
import { TEMPLATES } from '../../templates';
import type { Option, SettingDef, WidgetType } from '../../widgets/types';

let WIDGETS: readonly WidgetType[] = [];
let getWidgetType: (t: string) => WidgetType | undefined = () => undefined;

beforeAll(async () => {
  // lib/prefs reads matchMedia at module load; jsdom does not implement it
  if (!window.matchMedia)
    window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  const reg = await import('../../widgets/registry');
  WIDGETS = reg.WIDGETS;
  getWidgetType = reg.getWidgetType;
});

function widgetsOf(doc: (typeof TEMPLATES)[number]['doc']): WidgetItem[] {
  const out: WidgetItem[] = [];
  for (const s of doc.sections) for (const it of s.items) it.kind === 'group' ? out.push(...it.members) : out.push(it);
  return out;
}

const staticOptions = (c: SettingDef['control']): Option[] | null => ('options' in c && Array.isArray(c.options) ? c.options : null);

/** Problems of a stored template value for the setting's control (empty = accepted). */
function valueProblems(def: SettingDef, v: unknown): string[] {
  const c = def.control;
  const bad = (why: string) => [`${def.key}=${JSON.stringify(v)}: ${why}`];
  switch (c.kind) {
    case 'segmented':
    case 'select': {
      const opts = staticOptions(c);
      if (typeof v !== 'string') return bad('not a string');
      if (opts && !opts.some((o) => o.value === v)) return bad('not among the options');
      return [];
    }
    case 'multi': {
      if (!Array.isArray(v)) return bad('not an array');
      const opts = staticOptions(c);
      if (opts) for (const x of v) if (!opts.some((o) => o.value === x)) return bad(`unknown option ${String(x)}`);
      return [];
    }
    case 'toggle':
      return typeof v === 'boolean' ? [] : bad('not boolean');
    case 'slider':
    case 'stepper':
      return typeof v === 'number' && v >= c.min && v <= c.max ? [] : bad('number out of range');
    case 'range':
      return v === 'dashboard' || c.ranges.includes(v as never) ? [] : bad('unsupported range');
    case 'text':
    case 'markdown':
      return typeof v === 'string' && v.length <= c.maxLength ? [] : bad('text');
    default:
      return [];
  }
}

describe('widget registry vs catalogue (§7)', () => {
  it('registers all 51 catalogue types exactly once', () => {
    const ids = WIDGETS.map((w) => w.type);
    const dup = ids.filter((t, i) => ids.indexOf(t) !== i);
    expect(dup).toEqual([]);
    expect(CATALOGUE_TYPES).toHaveLength(51);
    expect([...ids].sort()).toEqual([...CATALOGUE_TYPES].sort());
  });

  it('uses the catalogue sizes', () => {
    for (const w of WIDGETS) {
      const s = sizeOf(w.type);
      expect({ type: w.type, w: w.size.w, h: w.size.h, minW: w.size.minW, minH: w.size.minH }).toEqual({ type: w.type, w: s?.w, h: s?.h, minW: s?.minW, minH: s?.minH });
    }
  });

  it('has unique setting keys and a component per type', () => {
    for (const w of WIDGETS) {
      const keys = w.settings.map((s) => s.key);
      expect(keys.filter((k, i) => keys.indexOf(k) !== i), w.type).toEqual([]);
      expect(typeof w.Component, w.type).toBe('function');
      expect(w.variants.length, w.type).toBeGreaterThan(0);
      // the frame reads the widget's range choice from its single range control
      expect(w.settings.filter((s) => s.control.kind === 'range').length, w.type).toBeLessThanOrEqual(1);
    }
  });
});

describe('templates use only registered types, variants and settings', () => {
  for (const tp of TEMPLATES) {
    it(tp.id, () => {
      const problems: string[] = [];
      for (const it of widgetsOf(tp.doc)) {
        const def = getWidgetType(it.type);
        if (!def) {
          problems.push(`${it.id}: unknown type ${it.type}`);
          continue;
        }
        if (it.variant !== undefined && !def.variants.some((v) => v.value === it.variant)) problems.push(`${it.id} ${it.type}: unknown variant ${it.variant}`);
        for (const [k, v] of Object.entries(it.settings ?? {})) {
          const s = def.settings.find((x) => x.key === k);
          if (!s) {
            problems.push(`${it.id} ${it.type}: unknown setting ${k}`);
            continue;
          }
          for (const p of valueProblems(s, v)) problems.push(`${it.id} ${it.type}: ${p}`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});
