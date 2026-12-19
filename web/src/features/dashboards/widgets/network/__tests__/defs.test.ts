// @vitest-environment jsdom
// Network widget definitions (spec §7.6): ids, catalogue sizes, variants, setting defaults, template compatibility.
import { beforeAll, describe, expect, it } from 'vitest';
import { sizeOf } from '../../../__tests__/fixtures';
import type { WidgetType } from '../../types';
import { checkDefs, checkTemplates, stubBrowser } from './checkDefs';

const TYPES = ['net.down', 'net.up', 'net.throughput', 'net.history', 'net.conns', 'net.ifaces', 'net.errors', 'net.distribution'];
let defs: WidgetType[] = [];
let templates: readonly { id: string; doc: import('../../../model/types').DashboardDoc }[] = [];

beforeAll(async () => {
  stubBrowser();
  defs = (await import('../index')).NETWORK_WIDGETS;
  templates = (await import('../../../templates')).TEMPLATES;
});

describe('network widget definitions', () => {
  it('are complete, unique and have valid defaults', () => {
    checkDefs(defs, 'network', TYPES);
  });

  it('use the catalogue sizes of §7.6 and the Mobile Auto heights', () => {
    for (const d of defs) {
      const s = sizeOf(d.type)!;
      expect({ w: d.size.w, h: d.size.h, minW: d.size.minW, minH: d.size.minH, mobileH: d.mobileH }, d.type).toEqual(s);
    }
  });

  it('offer the Interface select with "Main interface" as default where one interface is shown', () => {
    for (const type of ['net.down', 'net.up', 'net.throughput', 'net.history']) {
      const s = defs.find((d) => d.type === type)!.settings.find((x) => x.key === 'iface');
      expect(s?.default, type).toBe('auto');
    }
  });

  it('accept every setting and variant the templates use', () => {
    expect(checkTemplates(defs, templates)).toBeGreaterThan(10);
  });

  it('keep the template values the data layer reads (measure, entries)', () => {
    const dist = defs.find((d) => d.type === 'net.distribution')!;
    expect(dist.settings.find((s) => s.key === 'measure')?.default).toBe('rate');
    expect(dist.settings.find((s) => s.key === 'entries')?.default).toBe(8);
  });
});
