import { describe, expect, it } from 'vitest';
import { CATALOGUE_TYPES, ctx, lookup } from '../../__tests__/fixtures';
import { layoutChecks } from '../../layout/checks';
import { findCollisions } from '../../layout/compact';
import { ID_RE } from '../../model/ids';
import { countWidgets, itemIds } from '../../model/traverse';
import type { WidgetItem } from '../../model/types';
import { normalizeDoc, parseExportFile } from '../../model/validate';
import { TEMPLATES, TEMPLATE_IDS, buildFromTemplate, templateCreatedName } from '../index';

const NEVER_COLLECTED = ['gpu.vram', 'gpu.power', 'gpu.fan'];

describe('templates (§3.5)', () => {
  it('has the eight starting points with the specified widget counts, presets and columns', () => {
    const table = Object.fromEntries(TEMPLATES.map((t) => [t.id, [t.name, t.widgets, t.preset, t.doc.cols.desktop, t.doc.range]]));
    expect(table).toEqual({
      blank: ['Blank dashboard', 0, 'midnight', 12, '24h'],
      'main-overview': ['Main Overview', 13, 'midnight', 12, '24h'],
      'network-monitoring': ['Network Monitoring', 12, 'cyber-blue', 12, '24h'],
      'hardware-monitoring': ['Hardware Monitoring', 14, 'midnight', 12, '6h'],
      security: ['Security Dashboard', 9, 'midnight', 12, '24h'],
      'docker-overview': ['Docker Overview', 9, 'midnight', 12, '6h'],
      minimal: ['Minimal Dashboard', 7, 'minimal-dark', 12, '24h'],
      noc: ['Full Screen NOC Dashboard', 14, 'noc', 24, '24h'],
    });
  });

  it('every template validates cleanly against the catalogue', () => {
    for (const t of TEMPLATES) {
      const r = normalizeDoc(JSON.parse(JSON.stringify(t.doc)), ctx);
      expect(r.issues, t.id).toEqual([]);
      expect(r.doc, t.id).toEqual(t.doc);
    }
  });

  it('every template file reads as an import without issues', async () => {
    for (const id of TEMPLATE_IDS) {
      const mod = await import(`../${id}.json`);
      const text = JSON.stringify(mod.default);
      const r = parseExportFile(text, text.length, ctx);
      expect(r.issues, id).toEqual([]);
    }
  });

  it('uses catalogue types only, no never-collected widget, unset titles, Auto tablet and mobile', () => {
    for (const t of TEMPLATES) {
      for (const s of t.doc.sections) {
        for (const it of s.items) {
          const w = it as WidgetItem;
          expect(CATALOGUE_TYPES, `${t.id} ${w.type}`).toContain(w.type);
          expect(NEVER_COLLECTED).not.toContain(w.type);
          expect(w.title).toBeNull();
        }
      }
      expect(t.doc.layouts.tablet).toBeNull();
      expect(t.doc.layouts.mobile).toBeNull();
      expect(t.doc.presentation).toEqual({ scale: 'fit-screen', clock: 'off', clockPos: 'top-right' });
    }
  });

  it('positions are inside the grid, above the minimum and free of overlaps', () => {
    for (const t of TEMPLATES) {
      const cols = t.doc.cols.desktop;
      for (const s of t.doc.sections) {
        const placed = s.items.map((i) => ({ id: i.id, ...t.doc.layouts.desktop[i.id] }));
        expect(findCollisions(placed), t.id).toEqual([]);
        for (const p of placed) expect(p.x + p.w, `${t.id} ${p.id}`).toBeLessThanOrEqual(cols);
      }
      expect(layoutChecks(t.doc, 'desktop', { lookup }).filter((i) => i.kind === 'below-min'), t.id).toEqual([]);
    }
  });

  it('NOC: 24 columns, fold guide 16:9, sidebar hidden, everything starts above the fold', () => {
    const noc = TEMPLATES.find((t) => t.id === 'noc')!;
    expect(noc.doc.design.foldGuide).toBe('16:9');
    expect(noc.doc.design.sidebar).toBe('hidden');
    expect(noc.doc.design.sizeScale).toBe(1.25);
    expect(layoutChecks(noc.doc, 'desktop', { lookup })).toEqual([]);
  });

  it('Minimal uses compact widget headers', () => {
    const m = TEMPLATES.find((t) => t.id === 'minimal')!;
    for (const it of m.doc.sections[0].items) expect((it as WidgetItem).header).toBe('compact');
  });

  it('buildFromTemplate returns a fresh document with new ids', () => {
    for (const id of TEMPLATE_IDS) {
      const a = buildFromTemplate(id);
      const b = buildFromTemplate(id);
      const t = TEMPLATES.find((x) => x.id === id)!;
      const idsA = itemIds(a);
      const idsT = itemIds(t.doc);
      for (const x of idsA) {
        expect(x).toMatch(ID_RE);
        expect(idsT.has(x)).toBe(false);
        expect(itemIds(b).has(x)).toBe(false);
        expect(a.layouts.desktop[x]).toBeDefined();
      }
      expect(countWidgets(a)).toBe(t.widgets);
      expect(a.sections.map((s) => s.title)).toEqual(t.doc.sections.map((s) => s.title));
      // mutating the result does not touch the template
      a.sections[0].items.length = 0;
      expect(countWidgets(t.doc)).toBe(t.widgets);
    }
    expect(templateCreatedName('blank')).toBe('New dashboard');
    expect(templateCreatedName('noc')).toBe('Full Screen NOC Dashboard');
  });
});
