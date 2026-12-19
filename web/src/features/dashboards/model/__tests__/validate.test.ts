import { describe, expect, it } from 'vitest';
import { ctx, hex } from '../../__tests__/fixtures';
import { newDoc, newWidget } from '../defaults';
import { ID_RE } from '../ids';
import { countWidgets, itemIds } from '../traverse';
import type { DashboardDoc, GroupItem, WidgetItem } from '../types';
import { LIMITS } from '../types';
import { MSG, buildExport, checkImageDataUrl, exportFileName, highestSeverity, normalizeDoc, parseExportFile, sizeLabel, type ValidationIssue } from '../validate';

const W = (n: number) => `w_${n.toString(16).padStart(24, '0')}`;
const G = (n: number) => `g_${n.toString(16).padStart(24, '0')}`;
const S = (n: number) => `s_${n.toString(16).padStart(24, '0')}`;

/** A small valid raw document (plain JSON). */
function rawDoc(): Record<string, unknown> {
  return {
    format: 'ucc-dashboard',
    v: 1,
    range: '24h',
    autoArrange: true,
    cols: { desktop: 12, tablet: 8, mobile: 4 },
    design: { preset: 'midnight' },
    presentation: { scale: 'fit-screen', clock: 'off', clockPos: 'top-right' },
    sections: [
      {
        id: S(1),
        title: null,
        headerStyle: 'hidden',
        items: [
          { kind: 'widget', id: W(1), type: 'sys.cpu', title: null, settings: {} },
          { kind: 'widget', id: W(2), type: 'sys.ram', title: 'Memory', settings: { emphasis: 'used' } },
        ],
      },
    ],
    layouts: { desktop: { [W(1)]: { x: 0, y: 0, w: 3, h: 2 }, [W(2)]: { x: 3, y: 0, w: 3, h: 2 } }, tablet: null, mobile: null },
  };
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v));
const has = (issues: ValidationIssue[], message: string, severity?: string) => issues.some((i) => i.message === message && (!severity || i.severity === severity));


const bytesUrl = (type: string, b: number[]) => `data:image/${type};base64,` + btoa(String.fromCharCode(...b));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [(n >>> 8) & 255, n & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** PNG signature + IHDR with the given size */
const pngUrl = (w: number, h: number) => bytesUrl('png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), ...be32(w), ...be32(h), 8, 6, 0, 0, 0]);
/** JPEG: SOI, APP0 (JFIF), SOF0 with the given size */
const jpegUrl = (w: number, h: number) => bytesUrl('jpeg', [0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 17, 8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
/** WebP extended header (VP8X) with the given canvas */
const webpUrl = (w: number, h: number) => bytesUrl('webp', [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]);

describe('normalizeDoc – valid input', () => {
  it('accepts a valid document without issues', () => {
    const r = normalizeDoc(rawDoc(), ctx);
    expect(r.issues).toEqual([]);
    expect(r.doc).not.toBeNull();
    expect(r.doc!.sections[0].items).toHaveLength(2);
    expect(r.doc!.layouts.desktop[W(2)]).toEqual({ x: 3, y: 0, w: 3, h: 2 });
    expect(r.doc!.design.roles.primary).toBe(hex('4fd8eb'));
  });

  it('round-trips a document created by newDoc', () => {
    const d = newDoc();
    d.sections[0].items.push(newWidget('net.history'));
    d.layouts.desktop[d.sections[0].items[0].id] = { x: 0, y: 0, w: 7, h: 5 };
    const r = normalizeDoc(json(d), ctx);
    expect(r.issues).toEqual([]);
    expect(r.doc).toEqual(d);
  });
});

describe('normalizeDoc – errors', () => {
  it('rejects non-objects and missing markers', () => {
    for (const bad of [null, 1, 'x', [], [rawDoc()]]) expect(normalizeDoc(bad, ctx).doc).toBeNull();
    expect(normalizeDoc({ ...rawDoc(), format: 'other' }, ctx).issues[0].message).toBe(MSG.noFormat);
  });

  it('rejects newer versions with the version number', () => {
    const r = normalizeDoc({ ...rawDoc(), v: 3 }, ctx);
    expect(r.doc).toBeNull();
    expect(r.issues[0]).toMatchObject({ severity: 'error', message: MSG.newer, args: { v: 3, max: 1 } });
    expect(normalizeDoc({ ...rawDoc(), v: '1' }, ctx).doc).toBeNull();
    expect(normalizeDoc({ ...rawDoc(), v: 0.5 }, ctx).doc).toBeNull();
  });

  it('rejects missing sections', () => {
    const d = rawDoc();
    delete d.sections;
    expect(normalizeDoc(d, ctx).issues[0].message).toBe(MSG.sectionsMissing);
    expect(normalizeDoc({ ...rawDoc(), sections: 'many' }, ctx).issues[0].message).toBe(MSG.sectionsMissing);
  });

  it('rejects more than 60 widgets (members count)', () => {
    const items = Array.from({ length: 31 }, (_, i) => ({
      kind: 'group',
      id: G(i + 1),
      members: [
        { kind: 'widget', id: W(i * 2 + 1), type: 'sys.cpu', title: null, settings: {} },
        { kind: 'widget', id: W(i * 2 + 2), type: 'sys.cpu', title: null, settings: {} },
      ],
    }));
    const r = normalizeDoc({ ...rawDoc(), sections: [{ id: S(1), title: null, headerStyle: 'rule', items }] }, ctx);
    expect(r.doc).toBeNull();
    expect(r.issues[0]).toMatchObject({ message: MSG.tooManyWidgets, args: { n: 62, max: 60 } });
  });

  it('rejects more than 12 sections', () => {
    const sections = Array.from({ length: 13 }, (_, i) => ({ id: S(i + 1), title: null, headerStyle: 'rule', items: [] }));
    expect(normalizeDoc({ ...rawDoc(), sections }, ctx).issues[0].message).toBe(MSG.tooManySections);
  });

  it('rejects huge item arrays without reading them', () => {
    const items = new Array(200_000).fill({ kind: 'widget', type: 'sys.cpu' });
    const t0 = Date.now();
    const r = normalizeDoc({ ...rawDoc(), sections: [{ id: S(1), items }] }, ctx);
    expect(r.doc).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('rejects documents above 192 KiB after normalisation', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ kind: 'widget', id: W(i + 1), type: 'gen.markdown', title: null, settings: { content: 'x'.repeat(3900) } }));
    const r = normalizeDoc({ ...rawDoc(), sections: [{ id: S(1), items }] }, ctx);
    expect(r.doc).toBeNull();
    expect(r.issues.at(-1)?.message).toBe(MSG.docSize);
  });
});

describe('normalizeDoc – hostile input', () => {
  it('ignores prototype pollution keys', () => {
    const text = `{
      "format":"ucc-dashboard","v":1,"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},
      "design":{"__proto__":{"polluted":true},"roles":{"__proto__":{"primary":"x"}},"pins":{"__proto__":"x","constructor":"y"}},
      "sections":[{"id":"${S(1)}","__proto__":{"polluted":true},"items":[
        {"kind":"widget","id":"${W(1)}","type":"sys.cpu","settings":{"__proto__":{"polluted":true},"constructor":{"x":1},"ok":1},
         "appearance":{"__proto__":{"polluted":true}}}]}],
      "layouts":{"desktop":{"__proto__":{"x":0,"y":0,"w":3,"h":2},"${W(1)}":{"x":0,"y":0,"w":3,"h":2,"__proto__":{"hidden":true}}},"tablet":{"__proto__":{}},"mobile":null}
    }`;
    const r = normalizeDoc(JSON.parse(text), ctx);
    expect(r.doc).not.toBeNull();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
    const w = r.doc!.sections[0].items[0] as WidgetItem;
    expect(Object.getPrototypeOf(w.settings)).toBe(Object.prototype);
    expect(Object.keys(w.settings)).toEqual(['ok']);
    expect(Object.prototype.hasOwnProperty.call(w.settings, '__proto__')).toBe(false);
    expect(r.doc!.layouts.desktop[W(1)]).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(Object.keys(r.doc!.layouts.tablet ?? {})).toEqual([]);
  });

  it('does not read inherited properties', () => {
    const proto = { format: 'ucc-dashboard', v: 1, sections: [] };
    const obj = Object.create(proto);
    expect(normalizeDoc(obj, ctx).doc).toBeNull();
  });

  it('bounds deep nesting in settings', () => {
    let deep: unknown = 'leaf';
    for (let i = 0; i < 5000; i++) deep = { a: deep };
    const d = rawDoc();
    ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[])[0].settings = { deep, list: [[[[[[1]]]]]] };
    const r = normalizeDoc(d, ctx);
    expect(r.doc).not.toBeNull();
    expect(has(r.issues, MSG.settingsDropped)).toBe(true);
    expect(JSON.stringify(r.doc).length).toBeLessThan(10_000);
  });

  it('bounds deeply nested groups', () => {
    let g: Record<string, unknown> = { kind: 'widget', id: W(1), type: 'sys.cpu' };
    for (let i = 0; i < 2000; i++) g = { kind: 'group', id: G(i + 1), members: [g, { kind: 'widget', type: 'sys.ram' }] };
    const r = normalizeDoc({ ...rawDoc(), sections: [{ id: S(1), items: [g] }] }, ctx);
    expect(r.doc === null || countWidgets(r.doc) <= 60).toBe(true);
  });

  it('survives wrong types everywhere', () => {
    const d = {
      format: 'ucc-dashboard',
      v: 1,
      range: 5,
      autoArrange: 'yes',
      cols: { desktop: 13, tablet: 'x', mobile: null },
      design: { preset: 42, roles: { primary: 'blue', panel: 7 }, radius: 'big', gap: 13, background: { kind: 'video' }, font: 'Comic Sans', sizeScale: 9 },
      presentation: 'fullscreen',
      sections: [
        null,
        'x',
        { id: 5, title: 12, headerStyle: 'loud', background: 'url(x)', hiddenOn: 'all', items: [null, 1, { kind: 'widget' }, { type: 'sys.cpu', title: ['a'], header: 1, link: 'http://x', variant: '<b>', locked: 'yes', appearance: { opacity: 1000, radius: -5, icon: 'skull', background: 'red', padding: { t: 99 } } }] },
      ],
      layouts: { desktop: { a: 1 }, tablet: 'x', mobile: [] },
    };
    const r = normalizeDoc(d, ctx);
    expect(r.doc).not.toBeNull();
    const doc = r.doc!;
    expect(doc.range).toBe('24h');
    expect(doc.autoArrange).toBe(true);
    expect(doc.cols).toEqual({ desktop: 12, tablet: 8, mobile: 4 });
    expect(doc.design.preset).toBe('midnight');
    expect(doc.design.roles.primary).toBe(hex('4fd8eb'));
    expect(doc.design.gap).toBe(12);
    expect(doc.design.sizeScale).toBe(1);
    expect(doc.design.background).toEqual({ kind: 'solid' });
    expect(doc.presentation.scale).toBe('fit-screen');
    expect(doc.sections).toHaveLength(1);
    const s = doc.sections[0];
    expect(s.id).toMatch(ID_RE);
    expect(s.title).toBeNull();
    expect(s.headerStyle).toBe('rule');
    expect(s.background).toBe('none');
    expect(s.items).toHaveLength(1);
    const w = s.items[0] as WidgetItem;
    expect(w.type).toBe('sys.cpu');
    expect(w.title).toBeNull();
    expect(w.link).toBe('default');
    expect(w.variant).toBeUndefined();
    expect(w.locked).toBeUndefined();
    expect(w.appearance).toEqual({ opacity: 100, radius: 0, padding: { t: 32, r: 16, b: 16, l: 16 } });
    expect(doc.layouts.desktop[w.id]).toBeDefined();
    expect(doc.layouts.tablet).toBeNull();
    expect(has(r.issues, MSG.color, 'adjusted')).toBe(true);
    expect(has(r.issues, MSG.icon)).toBe(true);
    expect(has(r.issues, MSG.itemRemoved)).toBe(true);
    expect(highestSeverity(r.issues)).toBe('warning');
  });

  it('limits text lengths', () => {
    const d = rawDoc();
    const item = ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[])[0];
    item.title = 'T'.repeat(500);
    item.description = 'D'.repeat(500);
    const r = normalizeDoc(d, ctx);
    const w = r.doc!.sections[0].items[0] as WidgetItem;
    expect(w.title).toHaveLength(LIMITS.titleChars);
    expect(w.description).toHaveLength(LIMITS.descriptionChars);
    expect(r.issues.filter((i) => i.message === MSG.text)).toHaveLength(2);
  });

  it('never keeps var() or named colours', () => {
    const d = rawDoc();
    d.design = { roles: { primary: 'var(--cc-crit)' }, pins: { '--cc-text-2': 'red', '--cc-ok': hex('ffffff') } };
    const item = ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[])[0];
    item.appearance = { accent: 'var(--cc-ok)', textColor: 'series:3', borderColor: 'role:accent' };
    const r = normalizeDoc(d, ctx);
    expect(r.doc!.design.roles.primary).toBe(hex('4fd8eb'));
    expect(r.doc!.design.pins).toEqual({});
    expect((r.doc!.sections[0].items[0] as WidgetItem).appearance).toEqual({ textColor: 'series:3', borderColor: 'role:accent' });
  });
});

describe('normalizeDoc – structure', () => {
  it('keeps unknown widget types as placeholders with a warning', () => {
    const d = rawDoc();
    ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[]).push({ kind: 'widget', id: W(3), type: 'net.packetloss', title: null, settings: { a: 1 } });
    const r = normalizeDoc(d, ctx);
    const w = r.doc!.sections[0].items[2] as WidgetItem;
    expect(w.type).toBe('net.packetloss');
    expect(w.settings).toEqual({ a: 1 });
    expect(r.issues).toContainEqual({ severity: 'warning', path: 'sections[0].items[2].type', message: MSG.unknownType, args: { type: 'net.packetloss' } });
  });

  it('replaces invalid and duplicate ids and keeps them unique', () => {
    const d = rawDoc();
    const items = (d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[];
    items[1].id = W(1);
    items.push({ kind: 'widget', id: 'evil id', type: 'sys.temp', settings: {} });
    (d.layouts as { desktop: Record<string, unknown> }).desktop['evil id'] = { x: 6, y: 0, w: 3, h: 2 };
    const r = normalizeDoc(d, ctx);
    const ids = [...itemIds(r.doc!)];
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(ID_RE);
    expect(r.issues.filter((i) => i.message === MSG.id)).toHaveLength(2);
    // the malformed but unique id keeps its layout entry
    expect(r.doc!.layouts.desktop[ids[2]]).toEqual({ x: 6, y: 0, w: 3, h: 2 });
  });

  it('clamps layout sizes to the grid and the scaled minimum', () => {
    const d = rawDoc();
    (d.layouts as { desktop: Record<string, unknown> }).desktop = { [W(1)]: { x: 11, y: 0, w: 0, h: 0 }, [W(2)]: { x: 0, y: 5, w: 40, h: 2 } };
    const r = normalizeDoc(d, ctx);
    expect(r.doc!.layouts.desktop[W(1)]).toEqual({ x: 10, y: 0, w: 2, h: 2 });
    expect(r.doc!.layouts.desktop[W(2)]).toEqual({ x: 0, y: 5, w: 12, h: 2 });
    expect(r.issues).toContainEqual({ severity: 'adjusted', path: `layouts.desktop.${W(1)}.w`, message: MSG.wMin, args: { old: 0, new: 2 } });
  });

  it('scales the minimum with the column count (24 columns: twice the 12-column minimum)', () => {
    const d = rawDoc();
    d.cols = { desktop: 24, tablet: 8, mobile: 4 };
    (d.layouts as { desktop: Record<string, unknown> }).desktop = { [W(1)]: { x: 0, y: 0, w: 2, h: 2 }, [W(2)]: { x: 4, y: 0, w: 4, h: 2 } };
    const r = normalizeDoc(d, ctx);
    expect(r.doc!.layouts.desktop[W(1)].w).toBe(4);
  });

  it('places items without a desktop position and resolves overlaps', () => {
    const d = rawDoc();
    (d.layouts as { desktop: Record<string, unknown> }).desktop = { [W(1)]: { x: 0, y: 0, w: 4, h: 2 } };
    let r = normalizeDoc(d, ctx);
    expect(r.doc!.layouts.desktop[W(2)]).toEqual({ x: 0, y: 2, w: 3, h: 2 });
    expect(has(r.issues, MSG.positionMissing)).toBe(true);
    (d.layouts as { desktop: Record<string, unknown> }).desktop = { [W(1)]: { x: 0, y: 0, w: 4, h: 2 }, [W(2)]: { x: 2, y: 1, w: 4, h: 2 } };
    r = normalizeDoc(d, ctx);
    expect(r.doc!.layouts.desktop[W(2)]).toEqual({ x: 2, y: 2, w: 4, h: 2 });
    expect(has(r.issues, MSG.overlap)).toBe(true);
  });

  it('dissolves nested groups and small groups at their absolute cells', () => {
    const d = rawDoc();
    d.sections = [
      {
        id: S(1),
        items: [
          {
            kind: 'group',
            id: G(1),
            members: [
              { kind: 'widget', id: W(1), type: 'sys.cpu' },
              { kind: 'group', id: G(2), members: [{ kind: 'widget', id: W(2), type: 'sys.ram' }, { kind: 'widget', id: W(3), type: 'sys.temp' }] },
            ],
          },
          { kind: 'group', id: G(3), members: [{ kind: 'widget', id: W(4), type: 'gpu.usage' }] },
        ],
      },
    ];
    d.layouts = {
      desktop: {
        [G(1)]: { x: 0, y: 0, w: 6, h: 4 },
        [W(1)]: { x: 0, y: 0, w: 3, h: 2 },
        [G(2)]: { x: 3, y: 0, w: 3, h: 4 },
        [W(2)]: { x: 0, y: 0, w: 3, h: 2 },
        [W(3)]: { x: 0, y: 2, w: 3, h: 2 },
        [G(3)]: { x: 6, y: 1, w: 3, h: 2 },
        [W(4)]: { x: 1, y: 0, w: 2, h: 2 },
      },
      tablet: null,
      mobile: null,
    };
    const r = normalizeDoc(d, ctx);
    const items = r.doc!.sections[0].items;
    expect(items.map((i) => i.kind)).toEqual(['group', 'widget']);
    const g = items[0] as GroupItem;
    expect(g.members.map((m) => m.id)).toEqual([W(1), W(2), W(3)]);
    const l = r.doc!.layouts.desktop;
    expect(l[W(2)]).toEqual({ x: 3, y: 0, w: 3, h: 2 });
    expect(l[W(3)]).toEqual({ x: 3, y: 2, w: 3, h: 2 });
    expect(l[W(4)]).toEqual({ x: 7, y: 1, w: 2, h: 2 });
    expect(l[G(2)]).toBeUndefined();
    expect(l[G(3)]).toBeUndefined();
    expect(has(r.issues, MSG.groupNested)).toBe(true);
    expect(has(r.issues, MSG.groupSmall)).toBe(true);
  });

  it('checks setting types against the registry defaults', () => {
    const c = { ...ctx, typeDefaults: () => ({ settings: { rows: 5, sort: 'cpu', kinds: ['a'] }, size: { w: 3, h: 2, minW: 1, minH: 1 } }) };
    const d = rawDoc();
    ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[])[0].settings = { rows: 'ten', sort: 'ram', kinds: 'a', extra: true };
    const r = normalizeDoc(d, c);
    expect((r.doc!.sections[0].items[0] as WidgetItem).settings).toEqual({ rows: 5, sort: 'ram', kinds: ['a'], extra: true });
    expect(r.issues.filter((i) => i.message === MSG.settingType)).toHaveLength(2);
  });

  it('reports rejected Markdown links as adjusted', () => {
    const d = rawDoc();
    ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[]).push({ kind: 'widget', id: W(3), type: 'gen.markdown', title: 'Notes', settings: { content: '[x](javascript:alert(1)) [ok](https://example.org)' } });
    const r = normalizeDoc(d, ctx);
    expect(r.issues).toContainEqual(expect.objectContaining({ severity: 'adjusted', message: MSG.markdownLink, args: { title: 'Notes' } }));
  });

  it('warns about link targets that do not exist', () => {
    const d = rawDoc();
    ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[])[0].link = { dashboard: `d_${'0'.repeat(24)}` };
    const r = normalizeDoc(d, { ...ctx, dashboardExists: () => false });
    expect((r.doc!.sections[0].items[0] as WidgetItem).link).toBe('default');
    expect(has(r.issues, MSG.linkMissing, 'warning')).toBe(true);
  });

  it('removes external image addresses', () => {
    const d = rawDoc();
    d.design = { background: { kind: 'image', asset: 'https://evil.example/x.png', width: 10, height: 10 } };
    const r = normalizeDoc(d, ctx);
    expect(r.doc!.design.background).toEqual({ kind: 'solid' });
    expect(has(r.issues, MSG.imageExternal)).toBe(true);
  });

  describe('image background focal point and zoom', () => {
    const IMG = { kind: 'image', asset: 'a'.repeat(64), width: 800, height: 600, fit: 'cover', position: 'center', dim: 55, blur: 0 };
    const norm = (extra: Record<string, unknown>) => {
      const d = rawDoc();
      d.design = { background: { ...IMG, ...extra } };
      const r = normalizeDoc(d, ctx);
      return { bg: r.doc!.design.background as Record<string, unknown>, issues: r.issues };
    };

    it('keeps old documents without the new fields unchanged (keys omitted, no issue)', () => {
      const { bg, issues } = norm({});
      expect(bg).toEqual(IMG);
      expect('focusX' in bg || 'focusY' in bg || 'zoom' in bg).toBe(false);
      expect(issues.filter((i) => i.path.startsWith('design.background'))).toEqual([]);
    });

    it('accepts a focal point (2 decimals, silently rounded) and an integer zoom', () => {
      const { bg, issues } = norm({ focusX: 12.345, focusY: 0, zoom: 250, position: 'top-left' });
      expect(bg).toMatchObject({ focusX: 12.35, focusY: 0, zoom: 250, position: 'top-left' });
      expect(issues.filter((i) => i.path.startsWith('design.background'))).toEqual([]);
    });

    it('clamps out-of-range values with an adjusted message', () => {
      const { bg, issues } = norm({ focusX: -10, focusY: 140, zoom: 1000 });
      expect(bg).toMatchObject({ focusX: 0, focusY: 100, zoom: 400 });
      expect(issues.some((i) => i.path === 'design.background.focusX' && i.message === MSG.number && i.severity === 'adjusted')).toBe(true);
      expect(issues.some((i) => i.path === 'design.background.focusY' && i.message === MSG.number)).toBe(true);
      expect(issues.some((i) => i.path === 'design.background.zoom' && i.message === MSG.number)).toBe(true);
      expect(norm({ zoom: 10 }).bg.zoom).toBe(25);
      const r = norm({ zoom: 99.6 });
      expect(r.bg.zoom).toBe(100);
      expect(has(r.issues, MSG.number, 'adjusted')).toBe(true);
    });

    it('drops both axes when only one is present or one is not finite', () => {
      for (const extra of [{ focusX: 30 }, { focusY: 30 }, { focusX: 30, focusY: null }, { focusX: 'left', focusY: 20 }, { focusX: Number.NaN, focusY: 20 }]) {
        const { bg, issues } = norm(extra);
        expect('focusX' in bg || 'focusY' in bg).toBe(false);
        expect(bg.position).toBe('center');
        expect(has(issues, MSG.focusDropped, 'adjusted')).toBe(true);
      }
    });

    it('drops an invalid zoom with an adjusted message', () => {
      for (const zoom of ['200', null, Number.POSITIVE_INFINITY, {}]) {
        const { bg, issues } = norm({ zoom });
        expect('zoom' in bg).toBe(false);
        expect(has(issues, MSG.value, 'adjusted')).toBe(true);
      }
    });
  });

  describe('design surface opacity and glass', () => {
    const norm = (extra: Record<string, unknown>) => {
      const d = rawDoc();
      d.design = { preset: 'midnight', ...extra };
      const r = normalizeDoc(d, ctx);
      return { design: r.doc!.design as unknown as Record<string, unknown>, issues: r.issues.filter((i) => i.path.startsWith('design.')) };
    };

    it('omits the keys when absent or null (no issue)', () => {
      for (const extra of [{}, { surfaceOpacity: null, glass: null }]) {
        const { design, issues } = norm(extra);
        expect('surfaceOpacity' in design || 'glass' in design).toBe(false);
        expect(issues).toEqual([]);
      }
    });

    it('keeps valid values', () => {
      const { design, issues } = norm({ surfaceOpacity: 60, glass: 12 });
      expect(design).toMatchObject({ surfaceOpacity: 60, glass: 12 });
      expect(issues).toEqual([]);
      expect(norm({ surfaceOpacity: 100, glass: 0 }).design).toMatchObject({ surfaceOpacity: 100, glass: 0 });
    });

    it('clamps and snaps to the step with an adjusted message', () => {
      let r = norm({ surfaceOpacity: 5, glass: 40 });
      expect(r.design).toMatchObject({ surfaceOpacity: 20, glass: 24 });
      expect(r.issues.some((i) => i.path === 'design.surfaceOpacity' && i.message === MSG.number && i.severity === 'adjusted')).toBe(true);
      expect(r.issues.some((i) => i.path === 'design.glass' && i.message === MSG.number)).toBe(true);
      r = norm({ surfaceOpacity: 63, glass: 7 });
      expect(r.design).toMatchObject({ surfaceOpacity: 65, glass: 8 });
      expect(norm({ surfaceOpacity: 101, glass: -3 }).design).toMatchObject({ surfaceOpacity: 100, glass: 0 });
    });

    it('drops a value of the wrong type with an adjusted message', () => {
      for (const extra of [{ surfaceOpacity: '50' }, { glass: true }, { glass: Number.NaN }, { surfaceOpacity: {} }]) {
        const { design, issues } = norm(extra);
        expect('surfaceOpacity' in design || 'glass' in design).toBe(false);
        expect(has(issues, MSG.value, 'adjusted')).toBe(true);
      }
    });
  });

  it('adds a section when there is none', () => {
    const r = normalizeDoc({ ...rawDoc(), sections: [], layouts: {} }, ctx);
    expect(r.doc!.sections).toHaveLength(1);
    expect(has(r.issues, MSG.sectionAdded)).toBe(true);
  });
});

describe('parseExportFile', () => {
  const file = (doc: unknown = rawDoc(), extra: Record<string, unknown> = {}) =>
    JSON.stringify({ format: 'ucc-dashboard', v: 1, exportedAt: '2026-01-01T00:00:00Z', app: { name: 'Unraid Command Center', version: '1' }, name: 'Network', doc, ...extra });

  it('reads a file and replaces every id', () => {
    const text = file();
    const r = parseExportFile(text, text.length, ctx);
    expect(r.doc).not.toBeNull();
    expect(r.name).toBe('Network');
    expect(r.version).toBe(1);
    const ids = itemIds(r.doc!);
    expect(ids.has(W(1))).toBe(false);
    expect(ids.size).toBe(2);
    for (const id of ids) expect(r.doc!.layouts.desktop[id]).toBeDefined();
    expect(r.doc!.sections[0].id).not.toBe(S(1));
  });

  it('reports JSON syntax errors with a line', () => {
    const r = parseExportFile('{\n"format": "ucc-dashboard",\n', 30, ctx);
    expect(r.doc).toBeNull();
    expect(r.issues[0].severity).toBe('error');
    expect([MSG.notJsonEnd, MSG.notJsonChar, MSG.notJson]).toContain(r.issues[0].message);
  });

  it('rejects oversized files before parsing', () => {
    const r = parseExportFile('{}', 2000 * 1024, ctx);
    expect(r.issues[0]).toMatchObject({ message: MSG.fileSize, args: { size: 2000, max: 1536 } });
    // the raised limit (1.5 MiB) lets a file with a 1 MiB image through the size check
    expect(parseExportFile('{}', 1200 * 1024, ctx).issues[0].message).not.toBe(MSG.fileSize);
  });

  it('rejects files without marker and newer versions', () => {
    expect(parseExportFile('{"a":1}', 7, ctx).issues[0].message).toBe(MSG.noFormat);
    expect(parseExportFile('[1]', 3, ctx).issues[0].message).toBe(MSG.noFormat);
    const newer = JSON.stringify({ format: 'ucc-dashboard', v: 3 });
    expect(parseExportFile(newer, newer.length, ctx).issues[0]).toMatchObject({ message: MSG.newer, args: { v: 3, max: 1 } });
  });

  it('reports paths inside the document with a doc prefix', () => {
    const d = rawDoc();
    ((d.sections as Record<string, unknown>[])[0].items as Record<string, unknown>[])[0].type = 'x.unknown';
    const text = file(d);
    const r = parseExportFile(text, text.length, ctx);
    expect(r.issues[0].path).toBe('doc.sections[0].items[0].type');
  });

  it('remaps a link to the exported dashboard itself to the imported copy (S11)', () => {
    const d = rawDoc();
    const src = 'd_' + 'a'.repeat(24);
    const other = 'd_' + 'b'.repeat(24);
    const items = (d.sections as { items: Record<string, unknown>[] }[])[0].items;
    items[0].link = { dashboard: src };
    items[1].link = { dashboard: other };
    const text = file(d, { sourceId: src });
    const r = parseExportFile(text, text.length, { ...ctx, dashboardExists: (id: string) => id === other || id === src });
    expect(r.id).toMatch(/^d_[0-9a-f]{24}$/);
    const out = r.doc!.sections[0].items as { link?: unknown }[];
    expect(out[0].link).toEqual({ dashboard: r.id });
    expect(out[1].link).toEqual({ dashboard: other });
  });

  it('validates the embedded image', () => {
    const d = rawDoc();
    d.design = { background: { kind: 'image', asset: 'a'.repeat(64), width: 10, height: 10, fit: 'cover', position: 'center', dim: 55, blur: 0 } };
    const png = pngUrl(10, 10);
    let text = file(d, { image: { dataUrl: png } });
    let r = parseExportFile(text, text.length, ctx);
    expect(r.image).toEqual({ dataUrl: png });
    expect(r.doc!.design.background.kind).toBe('image');

    const fake = 'data:image/png;base64,' + btoa('<svg onload=alert(1)>');
    text = file(d, { image: { dataUrl: fake } });
    r = parseExportFile(text, text.length, ctx);
    expect(r.image).toBeNull();
    expect(r.doc!.design.background).toEqual({ kind: 'solid' });
    expect(has(r.issues, MSG.imageType, 'adjusted')).toBe(true);

    text = file(d, { image: { dataUrl: 'https://evil.example/a.png' } });
    expect(has(parseExportFile(text, text.length, ctx).issues, MSG.imageExternal)).toBe(true);
    // a data URL that would have passed the old 128 KiB limit is now accepted as far as size goes
    text = file(d, { image: { dataUrl: 'data:image/png;base64,' + 'A'.repeat(140 * 1024) } });
    expect(has(parseExportFile(text, text.length, ctx).issues, MSG.imageSize)).toBe(false);
    text = file(d, { image: { dataUrl: 'data:image/png;base64,' + 'A'.repeat(LIMITS.imageDataUrlBytes) } });
    const big = parseExportFile(text, text.length, ctx).issues.find((i) => i.message === MSG.imageSize);
    expect(big).toMatchObject({ severity: 'adjusted', path: 'image', args: { max: '1 MiB' } });
    expect(sizeLabel(LIMITS.imageDataUrlBytes)).toBe('1 MiB');
    expect(sizeLabel(LIMITS.fileBytes)).toBe('1.5 MiB');
    expect(sizeLabel(128 * 1024)).toBe('128 KiB');
    text = file(d);
    expect(has(parseExportFile(text, text.length, ctx).issues, MSG.imageMissing)).toBe(true);
  });

  it('checkImageDataUrl rejects images that declare a huge canvas (SEC-1)', () => {
    expect(checkImageDataUrl(pngUrl(1920, 1080))).toBeNull();
    expect(checkImageDataUrl(pngUrl(50_000, 50_000))).toBe(MSG.imageDimensions);
    expect(checkImageDataUrl(pngUrl(8192, 8192))).toBe(MSG.imageDimensions);
    expect(checkImageDataUrl(jpegUrl(9000, 100))).toBe(MSG.imageDimensions);
    expect(checkImageDataUrl(webpUrl(20_000, 20_000))).toBe(MSG.imageDimensions);
    // a header without dimensions is not an image
    expect(checkImageDataUrl('data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13)))).toBe(MSG.imageType);
  });

  it('checkImageDataUrl recognises JPEG and WebP signatures', () => {
    const jpeg = jpegUrl(640, 480);
    const webp = webpUrl(640, 480);
    expect(checkImageDataUrl(jpeg)).toBeNull();
    expect(checkImageDataUrl(webp)).toBeNull();
    expect(checkImageDataUrl(jpeg.replace('jpeg', 'png'))).toBe(MSG.imageType);
    expect(checkImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(MSG.imageType);
  });

  it('builds export files that read back', () => {
    const r0 = normalizeDoc(rawDoc(), ctx);
    const exp = buildExport('NOC Wall', r0.doc as DashboardDoc, { appVersion: '1.2.3', now: new Date('2026-12-19T10:00:00Z') });
    const text = JSON.stringify(exp);
    const r = parseExportFile(text, text.length, ctx);
    expect(r.issues).toEqual([]);
    expect(r.name).toBe('NOC Wall');
    expect(exportFileName('NOC Wall / Café', new Date(2026, 11, 19))).toBe('ucc-dashboard-noc-wall-cafe-2026-12-19.json');
  });
});
