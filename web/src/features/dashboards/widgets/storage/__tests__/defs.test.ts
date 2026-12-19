// @vitest-environment jsdom
// Storage widget definitions (spec §7.5): ids, catalogue sizes, variants, setting defaults, template compatibility.
import { beforeAll, describe, expect, it } from 'vitest';
import { sizeOf } from '../../../__tests__/fixtures';
import type { DashboardDoc } from '../../../model/types';
import type { WidgetType } from '../../types';
import { checkDefs, checkTemplates, stubBrowser } from '../../network/__tests__/checkDefs';

const TYPES = ['sto.overview', 'sto.usage', 'sto.temps', 'sto.io', 'sto.smart', 'sto.array'];
let defs: WidgetType[] = [];
let templates: readonly { id: string; doc: DashboardDoc }[] = [];

beforeAll(async () => {
  stubBrowser();
  defs = (await import('../index')).STORAGE_WIDGETS;
  templates = (await import('../../../templates')).TEMPLATES;
});

describe('storage widget definitions', () => {
  it('are complete, unique and have valid defaults', () => {
    checkDefs(defs, 'storage', TYPES);
  });

  it('use the catalogue sizes of §7.5 and the Mobile Auto heights', () => {
    for (const d of defs) {
      const s = sizeOf(d.type)!;
      expect({ w: d.size.w, h: d.size.h, minW: d.size.minW, minH: d.size.minH, mobileH: d.mobileH }, d.type).toEqual(s);
    }
  });

  it('accept every setting and variant the templates use', () => {
    expect(checkTemplates(defs, templates)).toBeGreaterThan(10);
  });

  it('list the variants of §7.5 in catalogue order (first = default)', () => {
    const v = (type: string) => defs.find((d) => d.type === type)!.variants.map((x) => x.value);
    expect(v('sto.overview')).toEqual(['fill-bars', 'capacity-stat', 'split-bar-by-share']);
    expect(v('sto.smart')).toEqual(['summary', 'disk-list-with-pills', 'matrix']);
    expect(v('sto.array')).toEqual(['state', 'state-with-parity-progress', 'detailed']);
  });
});
