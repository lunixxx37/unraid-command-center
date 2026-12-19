// Custom Dashboards: validation, store and routes against a temporary SQLite database.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// config.ts reads CC_DATA at import time → set it before any project module is imported (dynamic imports below).
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-dash-test-'));
process.env.CC_DATA = dataDir;

const dbm = await import('../src/db/db.js');
const { validateDoc, validatePrefs, countWidgets, isColor } = await import('../src/dashboards/validate.js');
const store = await import('../src/dashboards/store.js');
const assets = await import('../src/dashboards/assets.js');
const routes = await import('../src/dashboards/routes.js');
const { registerDashboardRoutes } = routes;
const { LIMITS, ASSET_QUOTA, BODY_LIMITS } = await import('../src/dashboards/limits.js');
const Fastify = (await import('fastify')).default;

dbm.openDb();

let seq = 0;
const hex = (n: number) => n.toString(16).padStart(24, '0');
const nid = (p: 'd' | 's' | 'w' | 'g') => `${p}_${hex(++seq)}`;

function widget(type = 'sys.cpu') {
  return { kind: 'widget', id: nid('w'), type, title: null, settings: {} } as Record<string, unknown>;
}

function makeDoc(opts: { widgets?: number; sections?: number } = {}): any {
  const sections = Array.from({ length: opts.sections ?? 1 }, () => ({ id: nid('s'), title: null, headerStyle: 'hidden', items: [] as any[] }));
  const desktop: Record<string, unknown> = {};
  for (let i = 0; i < (opts.widgets ?? 2); i++) {
    const w = widget();
    sections[0].items.push(w);
    desktop[w.id as string] = { x: 0, y: i * 2, w: 4, h: 2 };
  }
  return {
    format: 'ucc-dashboard',
    v: 1,
    range: '24h',
    autoArrange: true,
    cols: { desktop: 12, tablet: 8, mobile: 4 },
    design: {
      preset: 'midnight',
      base: 'dark',
      roles: { background: '#0b0f14', panel: '#111820', border: '#223', text: 'rgb(230 235 240)', primary: '#4fd8eb', secondary: 'rgb(120, 130, 140)', accent: '#ff8800' },
      rasterDots: true,
      background: { kind: 'solid' },
      radius: 10,
      shadow: 1,
      borderWidth: 1,
      gap: 12,
      outer: 20,
      padding: 'comfortable',
      font: 'theme',
      numbers: 'mono',
      sizeScale: 1,
      titleStyle: 'micro',
      valueSize: 'M',
      headerDensity: 'normal',
      width: 'full',
      maxWidth: 1600,
      align: 'center',
      sectionSpacing: 20,
      sidebar: 'normal',
      foldGuide: 'off',
    },
    presentation: { scale: 'fit-screen', clock: 'off', clockPos: 'top-right' },
    sections,
    layouts: { desktop, tablet: null, mobile: null },
  };
}

// minimal image payloads: signature and a header with the dimensions, then padding
const pngOf = (w: number, h: number) => {
  const ihdr = Buffer.alloc(8);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), ihdr, Buffer.alloc(32, 1)]);
};
const jpegOf = (w: number, h: number) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF'), Buffer.from([0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3]), Buffer.alloc(32, 2)]);
const webpOf = (w: number, h: number) =>
  Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x20, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.from([0x20, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, w & 255, (w >> 8) & 0x3f, h & 255, (h >> 8) & 0x3f]), Buffer.alloc(32, 3)]);
const PNG = pngOf(10, 10);
const JPEG = jpegOf(64, 48);
const WEBP = webpOf(40, 30);
const dataUrl = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString('base64')}`;
/** Data URL of a valid image padded to exactly `len` characters (len - prefix must allow whole base64 quads). */
const paddedDataUrl = (mime: string, img: Buffer, len: number) => {
  const prefix = `data:${mime};base64,`;
  const raw = ((len - prefix.length) / 4) * 3;
  if (!Number.isInteger(raw) || raw < img.length) throw new Error('bad length');
  const url = dataUrl(mime, Buffer.concat([img, Buffer.alloc(raw - img.length, 7)]));
  if (url.length !== len) throw new Error('length mismatch');
  return url;
};
/** Rounds a target length down so the base64 part is a whole number of quads. */
const quadLen = (mime: string, len: number) => {
  const prefix = `data:${mime};base64,`.length;
  return prefix + Math.floor((len - prefix) / 4) * 4;
};

afterAll(() => {
  try {
    dbm.getDb().close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* Windows may keep the WAL file open briefly */
  }
});

// ---------------------------------------------------------------------------
describe('validateDoc', () => {
  it('accepts a valid document and drops unknown keys', () => {
    const d = makeDoc();
    d.evil = '<script>';
    d.design.extra = 1;
    d.sections[0].items[0].onclick = 'x';
    const r = validateDoc(d);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((r.value as any).evil).toBeUndefined();
    expect((r.value.design as any).extra).toBeUndefined();
    expect((r.value.sections[0].items[0] as any).onclick).toBeUndefined();
    expect(countWidgets(r.value)).toBe(2);
  });

  it('accepts unknown but well-formed widget types and rejects malformed ones', () => {
    const d = makeDoc();
    d.sections[0].items[0].type = 'net.packetloss';
    expect(validateDoc(d).ok).toBe(true);
    d.sections[0].items[0].type = 'Bad Type!';
    const r = validateDoc(d);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0].path).toBe('sections[0].items[0].type');
  });

  it('rejects wrong format, version and ids', () => {
    expect(validateDoc({ ...makeDoc(), format: 'x' }).ok).toBe(false);
    expect(validateDoc({ ...makeDoc(), v: 2 }).ok).toBe(false);
    const d = makeDoc();
    d.sections[0].id = 's_XYZ';
    expect(validateDoc(d).ok).toBe(false);
    const e = makeDoc();
    e.sections[0].items[0].id = nid('g'); // widget with a group prefix
    expect(validateDoc(e).ok).toBe(false);
  });

  it('rejects duplicate ids', () => {
    const d = makeDoc();
    d.sections[0].items[1].id = d.sections[0].items[0].id;
    const r = validateDoc(d);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.message.includes('Duplicate'))).toBe(true);
  });

  it('enforces the widget limit (group members count) and the section limit', () => {
    expect(validateDoc(makeDoc({ widgets: LIMITS.widgetsPerDashboard })).ok).toBe(true);
    expect(validateDoc(makeDoc({ widgets: LIMITS.widgetsPerDashboard + 1 })).ok).toBe(false);
    const g = makeDoc({ widgets: LIMITS.widgetsPerDashboard - 1 });
    g.sections[0].items.push({ kind: 'group', id: nid('g'), members: [widget(), widget()] });
    expect(validateDoc(g).ok).toBe(false); // 59 + 2 members = 61
    expect(validateDoc(makeDoc({ sections: LIMITS.sectionsPerDashboard + 1 })).ok).toBe(false);
  });

  it('validates groups: at least 2 members, no nesting', () => {
    const d = makeDoc({ widgets: 0 });
    d.sections[0].items.push({ kind: 'group', id: nid('g'), members: [widget()] });
    expect(validateDoc(d).ok).toBe(false);
    const n = makeDoc({ widgets: 0 });
    n.sections[0].items.push({ kind: 'group', id: nid('g'), members: [widget(), { kind: 'group', id: nid('g'), members: [] }] });
    expect(validateDoc(n).ok).toBe(false);
    const ok = makeDoc({ widgets: 0 });
    const g = { kind: 'group', id: nid('g'), label: 'GPU', bracket: true, members: [widget(), widget()] };
    ok.sections[0].items.push(g);
    ok.layouts.desktop[g.id] = { x: 0, y: 0, w: 6, h: 4 };
    ok.layouts.desktop[(g.members[0] as any).id] = { x: 0, y: 0, w: 3, h: 4 };
    expect(validateDoc(ok).ok).toBe(true);
  });

  it('enforces string lengths', () => {
    const d = makeDoc();
    d.sections[0].items[0].title = 'x'.repeat(LIMITS.titleChars + 1);
    expect(validateDoc(d).ok).toBe(false);
    const e = makeDoc();
    e.sections[0].items[0].description = 'x'.repeat(LIMITS.descriptionChars + 1);
    expect(validateDoc(e).ok).toBe(false);
  });

  it('clamps finite numbers and rejects non-numbers', () => {
    const d = makeDoc();
    d.design.radius = 99;
    d.design.gap = 13;
    d.design.sizeScale = 1.1;
    const id = d.sections[0].items[0].id;
    d.layouts.desktop[id] = { x: -5, y: 1.6, w: 0, h: 500 };
    const r = validateDoc(d);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.design.radius).toBe(24);
    expect(r.value.design.gap).toBe(12);
    expect(r.value.design.sizeScale).toBe(1.12);
    expect(r.value.layouts.desktop[id]).toEqual({ x: 0, y: 2, w: 1, h: 200 });
    const e = makeDoc();
    e.design.radius = '10';
    expect(validateDoc(e).ok).toBe(false);
  });

  it('rejects bad enums and column counts', () => {
    const d = makeDoc();
    d.range = '2h';
    expect(validateDoc(d).ok).toBe(false);
    const e = makeDoc();
    e.cols.desktop = 10;
    expect(validateDoc(e).ok).toBe(false);
    const f = makeDoc();
    f.design.preset = 'custom:mine';
    expect(validateDoc(f).ok).toBe(true);
    f.design.preset = 'whatever';
    expect(validateDoc(f).ok).toBe(false);
  });

  it('checks colour syntax', () => {
    for (const c of ['#abc', '#A1B2C3', 'rgb(1 2 3)', 'rgb(1 2 3 / 0.5)', 'rgb(10, 20, 30)', 'role:accent', 'series:3']) expect(isColor(c)).toBe(true);
    for (const c of ['blue', 'var(--x)', '#abcd', 'rgb(300 0 0)', 'role:foo', 'url(x)', 'series:x']) expect(isColor(c)).toBe(false);
    const d = makeDoc();
    d.design.roles.accent = 'role:primary'; // roles must be fixed colours
    expect(validateDoc(d).ok).toBe(false);
    const e = makeDoc();
    e.sections[0].items[0].appearance = { accent: 'red' };
    expect(validateDoc(e).ok).toBe(false);
  });

  it('drops layout entries of unknown items', () => {
    const d = makeDoc();
    d.layouts.desktop[nid('w')] = { x: 0, y: 0, w: 1, h: 1 };
    d.layouts.desktop.__proto__ = { x: 0 };
    const r = validateDoc(d);
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.value.layouts.desktop)).toHaveLength(2);
  });

  it('bounds widget settings (size, depth, plain JSON)', () => {
    const d = makeDoc();
    d.sections[0].items[0].settings = { a: { b: { c: [1, 2] } }, s: 'text', n: null, t: true };
    expect(validateDoc(d).ok).toBe(true);
    const deep = makeDoc();
    deep.sections[0].items[0].settings = { a: { b: { c: { d: { e: 1 } } } } }; // 5 levels incl. the settings object
    expect(validateDoc(deep).ok).toBe(false);
    const big = makeDoc();
    big.sections[0].items[0].settings = { a: 'x'.repeat(3000), b: 'x'.repeat(3000), c: 'x'.repeat(3000), d: 'x'.repeat(3000), e: 'x'.repeat(3000), f: 'x'.repeat(3000) };
    expect(validateDoc(big).ok).toBe(false);
    const proto = makeDoc();
    proto.sections[0].items[0].settings = JSON.parse('{"__proto__":{"polluted":1},"ok":1}');
    const r = validateDoc(proto);
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.value.sections[0].items[0].kind === 'widget' ? r.value.sections[0].items[0].settings : {})).toEqual(['ok']);
    expect(({} as any).polluted).toBeUndefined();
  });

  it('enforces the document size', () => {
    const d = makeDoc({ widgets: 60 });
    for (const it of d.sections[0].items) it.settings = { a: 'x'.repeat(3500) };
    const r = validateDoc(d);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0].message).toMatch(/KiB/);
  });

  it('validates image backgrounds', () => {
    const d = makeDoc();
    d.design.background = { kind: 'image', asset: 'a'.repeat(64), width: 1920, height: 1080, fit: 'cover', position: 'center', dim: 55, blur: 0 };
    expect(validateDoc(d).ok).toBe(true);
    d.design.background.asset = 'https://example.com/x.png';
    expect(validateDoc(d).ok).toBe(false);
  });

  it('validates the focal point and zoom of image backgrounds', () => {
    const bgOf = (extra: Record<string, unknown>) => {
      const d = makeDoc();
      d.design.background = { kind: 'image', asset: 'a'.repeat(64), width: 1920, height: 1080, fit: 'cover', position: 'top-left', dim: 0, blur: 0, ...extra };
      const r = validateDoc(d);
      return r.ok ? (r.value.design.background as Record<string, unknown>) : null;
    };
    // absent: no keys are written
    let bg = bgOf({});
    expect(bg).not.toBeNull();
    expect('focusX' in bg! || 'focusY' in bg! || 'zoom' in bg!).toBe(false);
    // valid values are kept (focus rounded to 2 decimals, position untouched)
    bg = bgOf({ focusX: 12.3456, focusY: 0, zoom: 150 });
    expect(bg).toMatchObject({ focusX: 12.35, focusY: 0, zoom: 150, position: 'top-left' });
    bg = bgOf({ focusX: 100, focusY: 33.333333 });
    expect(bg).toMatchObject({ focusX: 100, focusY: 33.33 });
    expect('zoom' in bg!).toBe(false);
    // out of range: clamped
    expect(bgOf({ focusX: -20, focusY: 250, zoom: 1000 })).toMatchObject({ focusX: 0, focusY: 100, zoom: 400 });
    expect(bgOf({ zoom: 5 })).toMatchObject({ zoom: 25 });
    expect(bgOf({ zoom: -3 })).toMatchObject({ zoom: 25 });
    // zoom is an integer
    expect(bgOf({ zoom: 133.6 })).toMatchObject({ zoom: 134 });
    expect(bgOf({ zoom: 99.4 })).toMatchObject({ zoom: 99 });
    // a lone axis is dropped (also one sent as null, which is what JSON makes of NaN / Infinity)
    for (const extra of [{ focusX: 40 }, { focusY: 60 }, { focusX: 40, focusY: null }, JSON.parse(JSON.stringify({ focusX: NaN, focusY: 50 }))]) {
      bg = bgOf(extra);
      expect(bg).not.toBeNull();
      expect('focusX' in bg! || 'focusY' in bg!).toBe(false);
    }
    expect('zoom' in bgOf({ zoom: null })!).toBe(false);
    // a wrong type is an issue like every other number field
    for (const extra of [{ focusX: '50', focusY: 50 }, { focusX: 50, focusY: true }, { zoom: '150' }, { zoom: {} }]) {
      const d = makeDoc();
      d.design.background = { kind: 'image', asset: 'a'.repeat(64), width: 10, height: 10, fit: 'contain', position: 'center', dim: 0, blur: 0, ...extra };
      const r = validateDoc(d);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.issues[0].path).toMatch(/^design\.background\.(focusX|focusY|zoom)$/);
    }
  });

  it('validates the surface opacity and glass of the design', () => {
    const designOf = (extra: Record<string, unknown>) => {
      const d = makeDoc();
      Object.assign(d.design, extra);
      const r = validateDoc(d);
      return r.ok ? (r.value.design as unknown as Record<string, unknown>) : null;
    };
    // absent or null: no keys are written
    for (const extra of [{}, { surfaceOpacity: null, glass: null }]) {
      const d = designOf(extra);
      expect(d).not.toBeNull();
      expect('surfaceOpacity' in d! || 'glass' in d!).toBe(false);
    }
    // valid values are kept
    expect(designOf({ surfaceOpacity: 65, glass: 12 })).toMatchObject({ surfaceOpacity: 65, glass: 12 });
    expect(designOf({ surfaceOpacity: 100, glass: 0 })).toMatchObject({ surfaceOpacity: 100, glass: 0 });
    // out of range: clamped; off-step: snapped
    expect(designOf({ surfaceOpacity: 5, glass: -4 })).toMatchObject({ surfaceOpacity: 20, glass: 0 });
    expect(designOf({ surfaceOpacity: 180, glass: 99 })).toMatchObject({ surfaceOpacity: 100, glass: 24 });
    expect(designOf({ surfaceOpacity: 63, glass: 7.2 })).toMatchObject({ surfaceOpacity: 65, glass: 8 });
    expect(designOf({ surfaceOpacity: 97.6, glass: 23 })).toMatchObject({ surfaceOpacity: 100, glass: 24 });
    // a wrong type is an issue like every other number field
    for (const extra of [{ surfaceOpacity: '50' }, { glass: true }, { glass: {} }]) {
      const d = makeDoc();
      Object.assign(d.design, extra);
      const r = validateDoc(d);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.issues[0].path).toMatch(/^design\.(surfaceOpacity|glass)$/);
    }
  });
});

describe('validatePrefs', () => {
  it('drops unknown rotation ids and validates the interval and presets', () => {
    const a = nid('d');
    const r = validatePrefs({ rotation: { ids: [a, nid('d'), a], intervalS: 60 }, customPresets: [] }, new Set([a]));
    expect(r.ok && r.value.rotation.ids).toEqual([a]);
    expect(validatePrefs({ rotation: { ids: [], intervalS: 45 }, customPresets: [] }, new Set()).ok).toBe(false);
    expect(validatePrefs({ rotation: { ids: ['nope'], intervalS: 30 }, customPresets: [] }, new Set()).ok).toBe(false);
    const { background, width, maxWidth, align, sectionSpacing, sidebar, foldGuide, ...core } = makeDoc().design;
    void [background, width, maxWidth, align, sectionSpacing, sidebar, foldGuide];
    const ok = validatePrefs({ rotation: { ids: [], intervalS: 30 }, customPresets: [{ id: 'mine', name: 'Mine', design: core }] }, new Set());
    expect(ok.ok).toBe(true);
    const tooMany = Array.from({ length: LIMITS.customPresets + 1 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, design: core }));
    expect(validatePrefs({ rotation: { ids: [], intervalS: 30 }, customPresets: tooMany }, new Set()).ok).toBe(false);
  });

  it('keeps the surface opacity and glass of custom presets (clamped, omitted when absent)', () => {
    const { background, width, maxWidth, align, sectionSpacing, sidebar, foldGuide, ...core } = makeDoc().design;
    void [background, width, maxWidth, align, sectionSpacing, sidebar, foldGuide];
    const prefsOf = (extra: Record<string, unknown>) =>
      validatePrefs({ rotation: { ids: [], intervalS: 30 }, customPresets: [{ id: 'mine', name: 'Mine', design: { ...core, ...extra } }] }, new Set());
    let r = prefsOf({ surfaceOpacity: 72, glass: 9 });
    expect(r.ok && r.value.customPresets[0].design).toMatchObject({ surfaceOpacity: 70, glass: 10 });
    r = prefsOf({});
    expect(r.ok).toBe(true);
    if (r.ok) expect('surfaceOpacity' in r.value.customPresets[0].design || 'glass' in r.value.customPresets[0].design).toBe(false);
    r = prefsOf({ glass: 'strong' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0].path).toBe('customPresets[0].design.glass');
  });
});

// ---------------------------------------------------------------------------
describe('store', () => {
  const U = 1;
  const doc = () => {
    const r = validateDoc(makeDoc());
    if (!r.ok) throw new Error('fixture invalid');
    return r.value;
  };

  it('creates dashboards with unique names and exactly one default', () => {
    const a = store.create(U, { id: nid('d'), name: 'Main', doc: doc() });
    const b = store.create(U, { id: nid('d'), name: 'Main', doc: doc() });
    const c = store.create(U, { id: nid('d'), name: 'main', doc: doc() });
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (!a.ok || !b.ok || !c.ok) return;
    expect(a.meta.name).toBe('Main');
    expect(b.meta.name).toBe('Main 2');
    expect(c.meta.name).toBe('main 3');
    expect(a.meta.isDefault).toBe(true);
    expect(b.meta.isDefault).toBe(false);
    expect(a.meta).toMatchObject({ savedRev: 1, draftRev: 0, hasDraft: false, draftAt: null });
    // another user has its own namespace and default
    const o = store.create(2, { id: nid('d'), name: 'Main', doc: doc() });
    expect(o.ok && o.meta.name === 'Main' && o.meta.isDefault).toBe(true);
    expect(store.listSummary(U).filter((m) => m.isDefault)).toHaveLength(1);
    expect(store.getOne(2, a.meta.id)).toBeNull();
  });

  it('rejects a duplicate id and a malformed id', () => {
    const id = nid('d');
    expect(store.create(U, { id, name: 'X', doc: doc() }).ok).toBe(true);
    const r = store.create(U, { id, name: 'Y', doc: doc() });
    expect(!r.ok && r.error).toBe('id_taken');
    expect(store.create(U, { id: 'd_123', name: 'Z', doc: doc() }).ok).toBe(false);
  });

  it('moves the default and keeps it unique; renames reject duplicates', () => {
    const U3 = 3;
    const a = store.create(U3, { id: nid('d'), name: 'A', doc: doc() });
    const b = store.create(U3, { id: nid('d'), name: 'B', doc: doc() });
    if (!a.ok || !b.ok) throw new Error();
    const p = store.patch(U3, b.meta.id, { isDefault: true });
    expect(p.ok && p.defaulted && p.meta.isDefault).toBe(true);
    const defaults = store.listSummary(U3).filter((m) => m.isDefault);
    expect(defaults.map((m) => m.id)).toEqual([b.meta.id]);
    // isDefault:false never leaves the user without a default
    store.patch(U3, b.meta.id, { isDefault: false });
    expect(store.listSummary(U3).filter((m) => m.isDefault)).toHaveLength(1);
    const dup = store.patch(U3, a.meta.id, { name: 'b' });
    expect(!dup.ok && dup.error).toBe('name_taken');
    const ren = store.patch(U3, a.meta.id, { name: 'A renamed' });
    expect(ren.ok && ren.renamed && ren.meta.name).toBe('A renamed');
  });

  it('stores drafts with revision conflicts and saves with version pruning', () => {
    const c = store.create(4, { id: nid('d'), name: 'Rev', doc: doc() });
    if (!c.ok) throw new Error();
    const id = c.meta.id;
    const d1 = store.storeDraft(4, id, doc(), 0, false);
    expect(d1.ok && d1.meta.hasDraft && d1.meta.draftRev).toBe(1);
    // a second browser still based on draftRev 0 → conflict
    const stale = store.storeDraft(4, id, doc(), 0, false);
    expect(!stale.ok && stale.status).toBe(409);
    expect(!stale.ok && stale.meta?.draftRev).toBe(1);
    const forced = store.storeDraft(4, id, doc(), 0, true);
    expect(forced.ok && forced.meta.draftRev).toBe(2);
    // save: conflict on old savedRev
    const badSave = store.saveDoc(4, id, doc(), 0, false, null);
    expect(!badSave.ok && badSave.status).toBe(409);
    const s = store.saveDoc(4, id, doc(), 1, false, 'before-import');
    expect(s.ok && s.meta).toMatchObject({ savedRev: 2, hasDraft: false, draftRev: 0 });
    // after a save, a stale draft base (2) conflicts, base 0 is accepted and gets a fresh number (no reuse)
    expect(store.storeDraft(4, id, doc(), 2, false).ok).toBe(false);
    const d3 = store.storeDraft(4, id, doc(), 0, false);
    expect(d3.ok && d3.meta.draftRev).toBe(3);
    const disc = store.discardDraft(4, id);
    expect(disc.ok && disc.draft !== null && !disc.meta.hasDraft).toBe(true);
    let rev = 2;
    for (let i = 0; i < 12; i++) {
      const r = store.saveDoc(4, id, doc(), rev, false, null);
      if (!r.ok) throw new Error('save failed');
      rev = r.meta.savedRev;
    }
    const versions = store.listVersions(4, id)!;
    expect(versions).toHaveLength(LIMITS.versionsKept);
    expect(versions[0].rev).toBe(rev);
    expect(versions[9].rev).toBe(rev - 9);
    expect(versions[0].widgets).toBe(2);
    const v = store.getVersion(4, id, versions[3].id);
    expect(v?.rev).toBe(rev - 3);
    expect(store.getVersion(5, id, versions[3].id)).toBeNull();
  });

  it('soft-deletes, restores and purges after the retention time', () => {
    const U6 = 6;
    const a = store.create(U6, { id: nid('d'), name: 'Keep', doc: doc() });
    const b = store.create(U6, { id: nid('d'), name: 'Other', doc: doc() });
    if (!a.ok || !b.ok) throw new Error();
    const del = store.softDelete(U6, a.meta.id, 1000);
    expect(del.ok && del.nextDefault).toBe(b.meta.id);
    expect(store.getOne(U6, a.meta.id)).toBeNull();
    expect(store.listSummary(U6).map((m) => m.id)).toEqual([b.meta.id]);
    // a new dashboard takes the name meanwhile → restore renames
    expect(store.create(U6, { id: nid('d'), name: 'Keep', doc: doc() }).ok).toBe(true);
    const res = store.restore(U6, a.meta.id);
    expect(res.ok && res.meta.name).toBe('Keep 2');
    expect(res.ok && res.meta.isDefault).toBe(false);
    expect(store.listSummary(U6).filter((m) => m.isDefault)).toHaveLength(1);
    // delete again and purge
    store.softDelete(U6, a.meta.id, 1000);
    expect(store.purge(1000 + 3600e3).dashboards).toBe(0);
    expect(store.purge(1000 + 8 * 86400e3).dashboards).toBe(1);
    expect(store.restore(U6, a.meta.id).ok).toBe(false);
    expect(store.listVersions(U6, a.meta.id)).toBeNull();
  });

  it('lists recently deleted dashboards until the retention time ends', () => {
    const U9 = 9;
    const a = store.create(U9, { id: nid('d'), name: 'Gone', doc: doc() });
    const b = store.create(U9, { id: nid('d'), name: 'Also gone', doc: doc() });
    const c = store.create(U9, { id: nid('d'), name: 'Live', doc: doc() });
    if (!a.ok || !b.ok || !c.ok) throw new Error();
    expect(store.listDeleted(U9)).toEqual([]);
    const t0 = 10_000_000;
    store.softDelete(U9, a.meta.id, t0);
    store.softDelete(U9, b.meta.id, t0 + 1000);
    const list = store.listDeleted(U9, t0 + 2000);
    expect(list.map((m) => m.id)).toEqual([b.meta.id, a.meta.id]);
    expect(list[1]).toMatchObject({ name: 'Gone', isDefault: false, widgets: 2, deletedAt: t0, purgeAt: t0 + 7 * 86400e3 });
    // another user sees nothing; past the retention time the row is no longer offered
    expect(store.listDeleted(U9 + 100, t0 + 2000)).toEqual([]);
    expect(store.listDeleted(U9, t0 + 7 * 86400e3 + 500).map((m) => m.id)).toEqual([b.meta.id]);
    // restoring removes it from the list
    expect(store.restore(U9, b.meta.id).ok).toBe(true);
    expect(store.listDeleted(U9, t0 + 2000).map((m) => m.id)).toEqual([a.meta.id]);
  });

  it('clears the draft when it equals the saved document', () => {
    const saved = doc();
    const c = store.create(10, { id: nid('d'), name: 'Undo', doc: saved });
    if (!c.ok) throw new Error();
    const id = c.meta.id;
    const changed = { ...saved, range: '6h' as const };
    const d1 = store.storeDraft(10, id, changed, 0, false);
    expect(d1.ok && d1.meta).toMatchObject({ hasDraft: true, draftRev: 1 });
    // undo back to the saved document: no draft is kept, the dashboard reports "saved"
    const d2 = store.storeDraft(10, id, structuredClone(saved), 1, false);
    expect(d2.ok && d2.meta).toMatchObject({ hasDraft: false, draftRev: 0, draftAt: null });
    expect(store.getOne(10, id)?.draft).toBeNull();
    // the next real change is accepted on base 0 and gets a fresh number
    const d3 = store.storeDraft(10, id, changed, 0, false);
    expect(d3.ok && d3.meta.hasDraft && d3.meta.draftRev).toBe(3);
    // a second browser still on base 1 conflicts
    expect(store.storeDraft(10, id, saved, 1, false).ok).toBe(false);
  });

  it('limits the number of dashboards per user', () => {
    const U7 = 7;
    for (let i = 0; i < LIMITS.dashboardsPerUser; i++) expect(store.create(U7, { id: nid('d'), name: `D${i}`, doc: doc() }).ok).toBe(true);
    const r = store.create(U7, { id: nid('d'), name: 'Too many', doc: doc() });
    expect(!r.ok && r.error).toBe('limit');
  });

  it('keeps prefs per user and filters deleted dashboards from the rotation', () => {
    const U8 = 8;
    const a = store.create(U8, { id: nid('d'), name: 'A', doc: doc() });
    const b = store.create(U8, { id: nid('d'), name: 'B', doc: doc() });
    if (!a.ok || !b.ok) throw new Error();
    expect(store.getPrefs(U8)).toEqual(store.DEFAULT_PREFS);
    store.setPrefs(U8, { rotation: { ids: [a.meta.id, b.meta.id], intervalS: 60 }, customPresets: [] });
    store.softDelete(U8, a.meta.id);
    expect(store.getPrefs(U8).rotation).toEqual({ ids: [b.meta.id], intervalS: 60 });
    store.restore(U8, a.meta.id);
    expect(store.getPrefs(U8).rotation.ids).toEqual([a.meta.id, b.meta.id]);
  });
});

// ---------------------------------------------------------------------------
describe('version causes', () => {
  it("marks the replaced version with a 'before-' cause (R11)", () => {
    const id = nid('d');
    expect(store.create(31, { id, name: 'Reset me', doc: makeDoc() }).ok).toBe(true);
    const d = makeDoc();
    d.range = '7d';
    const r = store.saveDoc(31, id, d, 1, false, 'before-reset-template');
    expect(r.ok).toBe(true);
    const items = store.listVersions(31, id)!;
    const byRev = new Map(items.map((v) => [v.rev, v.cause]));
    expect(byRev.get(1)).toBe('before-reset-template');
    expect(byRev.get(2)).toBeNull();
  });
});

describe('assets', () => {
  it('accepts JPEG, PNG and WebP by signature only', () => {
    expect(assets.decodeDataUrl(dataUrl('image/png', PNG))).toMatchObject({ ok: true, type: 'image/png' });
    expect(assets.decodeDataUrl(dataUrl('image/jpeg', JPEG))).toMatchObject({ ok: true, type: 'image/jpeg' });
    expect(assets.decodeDataUrl(dataUrl('image/webp', WEBP))).toMatchObject({ ok: true, type: 'image/webp' });
    // declared type is ignored: a JPEG labelled PNG is served as JPEG
    expect(assets.decodeDataUrl(dataUrl('image/png', JPEG))).toMatchObject({ ok: true, type: 'image/jpeg' });
    expect(assets.decodeDataUrl(dataUrl('image/png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')))).toMatchObject({ ok: false, error: 'unsupported' });
    expect(assets.decodeDataUrl(dataUrl('image/svg+xml', PNG))).toMatchObject({ ok: false, error: 'unsupported' });
    expect(assets.decodeDataUrl('https://example.com/a.png')).toMatchObject({ ok: false, error: 'invalid' });
    expect(assets.decodeDataUrl(dataUrl('image/png', Buffer.concat([PNG, Buffer.alloc(800 * 1024)])))).toMatchObject({ ok: false, error: 'too_large' });
    // the dimensions come from the header
    expect(assets.decodeDataUrl(dataUrl('image/jpeg', JPEG))).toMatchObject({ ok: true, width: 64, height: 48 });
    expect(assets.decodeDataUrl(dataUrl('image/webp', WEBP))).toMatchObject({ ok: true, width: 40, height: 30 });
  });

  it('accepts data URLs up to 1 MiB', () => {
    expect(LIMITS.imageDataUrlBytes).toBe(1024 * 1024);
    // between the old 128 KiB limit and the new one
    expect(assets.decodeDataUrl(paddedDataUrl('image/jpeg', jpegOf(3840, 2160), quadLen('image/jpeg', 300 * 1024)))).toMatchObject({ ok: true, width: 3840, height: 2160 });
    const max = quadLen('image/png', LIMITS.imageDataUrlBytes);
    expect(assets.decodeDataUrl(paddedDataUrl('image/png', PNG, max))).toMatchObject({ ok: true });
    expect(assets.decodeDataUrl(paddedDataUrl('image/png', PNG, max + 4))).toMatchObject({ ok: false, error: 'too_large' });
  });

  it('rejects images that declare a huge canvas (decompression bomb, SEC-1)', () => {
    expect(assets.decodeDataUrl(dataUrl('image/png', pngOf(50_000, 50_000)))).toMatchObject({ ok: false, error: 'dimensions' });
    expect(assets.decodeDataUrl(dataUrl('image/png', pngOf(8192, 8192)))).toMatchObject({ ok: false, error: 'dimensions' });
    expect(assets.decodeDataUrl(dataUrl('image/jpeg', jpegOf(9000, 10)))).toMatchObject({ ok: false, error: 'dimensions' });
    expect(assets.decodeDataUrl(dataUrl('image/webp', webpOf(16000, 16000)))).toMatchObject({ ok: false, error: 'dimensions' });
    expect(assets.decodeDataUrl(dataUrl('image/png', pngOf(1920, 1080)))).toMatchObject({ ok: true, width: 1920, height: 1080 });
    // a signature without a readable header is refused
    expect(assets.decodeDataUrl(dataUrl('image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])))).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('stores by sha256 and purges unreferenced assets after the grace time', () => {
    const t0 = 10_000_000;
    const used = assets.putAsset(Buffer.concat([PNG, Buffer.from('used')]), 'image/png', t0);
    const unused = assets.putAsset(Buffer.concat([PNG, Buffer.from('unused')]), 'image/png', t0);
    const mentioned = assets.putAsset(Buffer.concat([PNG, Buffer.from('mentioned')]), 'image/png', t0);
    expect(used.hash).toMatch(/^[0-9a-f]{64}$/);
    const d = makeDoc();
    d.design.background = { kind: 'image', asset: used.hash, width: 10, height: 10, fit: 'cover', position: 'center', dim: 0, blur: 0 };
    // a hash anywhere else in the document (here a section title) does not keep the asset
    d.sections[0].title = mentioned.hash;
    d.sections[0].headerStyle = 'rule';
    const v = validateDoc(d);
    if (!v.ok) throw new Error();
    expect(store.create(9, { id: nid('d'), name: 'Img', doc: v.value }).ok).toBe(true);
    const r = store.purge(t0 + 2 * 86400e3);
    expect(r.assets).toBeGreaterThanOrEqual(1);
    expect(assets.assetExists(used.hash)).toBe(true);
    expect(assets.assetExists(unused.hash)).toBe(false);
    expect(assets.assetExists(mentioned.hash)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe('routes', () => {
  // same global body limit as the server bootstrap (src/index.ts), so the per-route limits are really tested
  const app = Fastify({ bodyLimit: 256 * 1024 });
  const audits: string[] = [];
  beforeAll(async () => {
    app.addHook('onRequest', async (req) => {
      req.session = { id: 's', userId: Number(req.headers['x-user'] ?? 20), user: 'tester', csrf: 'c', created: 0 };
    });
    registerDashboardRoutes(app, (_req, action, target) => audits.push(`${action}:${target}`));
    await app.ready();
  });
  afterAll(() => app.close());

  it('runs the create / draft / save / conflict cycle', async () => {
    const id = nid('d');
    let r = await app.inject({ method: 'POST', url: '/api/dashboards', payload: { id, name: '  Net  Wall ', doc: makeDoc(), cause: 'import' } });
    expect(r.statusCode).toBe(200);
    expect(r.json().meta).toMatchObject({ id, name: 'Net Wall', isDefault: true, savedRev: 1 });
    expect(audits).toContain('dashboard.import:Net Wall');

    r = await app.inject({ method: 'PUT', url: `/api/dashboards/${id}/draft`, payload: { doc: makeDoc(), baseSavedRev: 1, baseDraftRev: 0 } });
    expect(r.json().meta.draftRev).toBe(1);
    r = await app.inject({ method: 'PUT', url: `/api/dashboards/${id}/draft`, payload: { doc: makeDoc(), baseSavedRev: 1, baseDraftRev: 0 } });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ error: 'conflict', meta: { draftRev: 1 } });

    r = await app.inject({ method: 'GET', url: `/api/dashboards/${id}` });
    expect(r.json().draft).not.toBeNull();

    r = await app.inject({ method: 'POST', url: `/api/dashboards/${id}/save`, payload: { doc: makeDoc(), baseSavedRev: 1 } });
    expect(r.json().meta).toMatchObject({ savedRev: 2, hasDraft: false });
    expect(audits).toContain('dashboard.save:Net Wall');
    r = await app.inject({ method: 'POST', url: `/api/dashboards/${id}/save`, payload: { doc: makeDoc(), baseSavedRev: 1 } });
    expect(r.statusCode).toBe(409);

    r = await app.inject({ method: 'GET', url: '/api/dashboards/summary' });
    expect(r.json().items[0]).toMatchObject({ id, widgets: 2 });
    r = await app.inject({ method: 'GET', url: `/api/dashboards/${id}/versions` });
    expect(r.json().items).toHaveLength(2);
    const vid = r.json().items[1].id;
    r = await app.inject({ method: 'GET', url: `/api/dashboards/${id}/versions/${vid}` });
    expect(r.json().rev).toBe(1);

    // other users cannot see it
    r = await app.inject({ method: 'GET', url: `/api/dashboards/${id}`, headers: { 'x-user': '21' } });
    expect(r.statusCode).toBe(404);
  });

  it('returns 400 with issues for an invalid document', async () => {
    const d = makeDoc();
    d.sections[0].items[0].type = '<b>';
    const r = await app.inject({ method: 'POST', url: '/api/dashboards', payload: { id: nid('d'), name: 'Bad', doc: d } });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toMatchObject({ error: 'invalid', issues: [{ path: 'doc.sections[0].items[0].type' }] });
  });

  it('rejects a document that references an unknown image', async () => {
    const d = makeDoc();
    d.design.background = { kind: 'image', asset: 'f'.repeat(64), width: 10, height: 10, fit: 'cover', position: 'center', dim: 0, blur: 0 };
    const r = await app.inject({ method: 'POST', url: '/api/dashboards', payload: { id: nid('d'), name: 'NoImg', doc: d } });
    expect(r.statusCode).toBe(400);
    expect(r.json().issues[0].path).toBe('doc.design.background.asset');
  });

  it('uploads and serves assets with safe headers', async () => {
    let r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', payload: { dataUrl: dataUrl('image/webp', WEBP) } });
    expect(r.statusCode).toBe(200);
    const { hash, type, bytes } = r.json();
    expect(type).toBe('image/webp');
    expect(bytes).toBe(WEBP.length);
    r = await app.inject({ method: 'GET', url: `/api/dashboards/assets/${hash}` });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('image/webp');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    // private: the asset needs a session, a shared cache must not keep it (SEC-3)
    expect(r.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(r.rawPayload.equals(WEBP)).toBe(true);
    r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', payload: { dataUrl: dataUrl('image/png', Buffer.from('GIF89a-not-allowed-here')) } });
    expect(r.statusCode).toBe(400);
    r = await app.inject({ method: 'GET', url: '/api/dashboards/assets/../../etc' });
    expect(r.statusCode).toBe(404);
  });

  it('accepts uploads above the global body limit up to 1 MiB and refuses larger ones', async () => {
    routes.resetUploadQuota();
    expect(BODY_LIMITS.asset).toBeGreaterThan(LIMITS.imageDataUrlBytes);
    // 600 KiB: larger than the old 128 KiB limit and the global 256 KiB body limit
    const mid = paddedDataUrl('image/jpeg', jpegOf(3840, 2160), quadLen('image/jpeg', 600 * 1024));
    let r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', headers: { 'x-user': '79' }, payload: { dataUrl: mid } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ type: 'image/jpeg', width: 3840, height: 2160 });
    // exactly at the limit
    const max = paddedDataUrl('image/png', pngOf(3000, 2000), quadLen('image/png', LIMITS.imageDataUrlBytes));
    r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', headers: { 'x-user': '79' }, payload: { dataUrl: max } });
    expect(r.statusCode).toBe(200);
    // over the data URL limit but inside the body limit: 413 with the message of the route
    const over = paddedDataUrl('image/png', pngOf(3000, 2001), quadLen('image/png', LIMITS.imageDataUrlBytes) + 4);
    r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', headers: { 'x-user': '79' }, payload: { dataUrl: over } });
    expect(r.statusCode).toBe(413);
    expect(r.json()).toMatchObject({ error: 'too_large' });
    expect(r.json().message).toMatch(/1024 KiB/);
    // over the body limit: Fastify refuses it before the handler
    r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', headers: { 'x-user': '79' }, payload: { dataUrl: over, pad: 'x'.repeat(128 * 1024) } });
    expect(r.statusCode).toBe(413);
    routes.resetUploadQuota();
  });

  it('limits new uploads per user (SEC-4)', async () => {
    routes.resetUploadQuota();
    const n = ASSET_QUOTA.uploads;
    const uploads = Array.from({ length: n + 1 }, (_, i) => Buffer.concat([pngOf(10 + i, 10), Buffer.from(`q${i}`)]));
    let last = 0;
    for (const b of uploads) last = (await app.inject({ method: 'POST', url: '/api/dashboards/assets', headers: { 'x-user': '77' }, payload: { dataUrl: dataUrl('image/png', b) } })).statusCode;
    expect(last).toBe(429);
    // re-uploading a stored image is free, another user has an own quota
    let r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', headers: { 'x-user': '77' }, payload: { dataUrl: dataUrl('image/png', uploads[0]) } });
    expect(r.statusCode).toBe(200);
    r = await app.inject({ method: 'POST', url: '/api/dashboards/assets', headers: { 'x-user': '78' }, payload: { dataUrl: dataUrl('image/png', uploads[n]) } });
    expect(r.statusCode).toBe(200);
    routes.resetUploadQuota();
  });

  it('drops a draft with a revision check only when it is still that draft', async () => {
    const id = nid('d');
    await app.inject({ method: 'POST', url: '/api/dashboards', payload: { id, name: 'Rev check', doc: makeDoc() } });
    const d = makeDoc();
    d.range = '7d';
    let r = await app.inject({ method: 'PUT', url: `/api/dashboards/${id}/draft`, payload: { doc: d, baseSavedRev: 1, baseDraftRev: 0 } });
    const rev = r.json().meta.draftRev;
    r = await app.inject({ method: 'DELETE', url: `/api/dashboards/${id}/draft?baseDraftRev=${rev + 5}` });
    expect(r.statusCode).toBe(409);
    expect(r.json().meta.hasDraft).toBe(true);
    r = await app.inject({ method: 'DELETE', url: `/api/dashboards/${id}/draft?baseDraftRev=${rev}` });
    expect(r.statusCode).toBe(200);
    expect(r.json().meta.hasDraft).toBe(false);
    r = await app.inject({ method: 'DELETE', url: `/api/dashboards/${id}/draft?baseDraftRev=x` });
    expect(r.statusCode).toBe(400);
  });

  it('removes bidi overrides and zero-width characters from names (SEC-6)', async () => {
    const id = nid('d');
    const r = await app.inject({ method: 'POST', url: '/api/dashboards', payload: { id, name: 'Main\u202E weivrevO\u200B', doc: makeDoc() } });
    expect(r.json().meta.name).toBe('Main weivrevO');
  });

  it('enforces the body limit for documents', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/dashboards', payload: { id: nid('d'), name: 'Huge', doc: makeDoc(), pad: 'x'.repeat(300 * 1024) } });
    expect(r.statusCode).toBe(413);
  });

  it('patches, deletes and restores with audit entries', async () => {
    const h = { 'x-user': '22' };
    const a = nid('d');
    const b = nid('d');
    await app.inject({ method: 'POST', url: '/api/dashboards', headers: h, payload: { id: a, name: 'A', doc: makeDoc() } });
    await app.inject({ method: 'POST', url: '/api/dashboards', headers: h, payload: { id: b, name: 'B', doc: makeDoc() } });
    let r = await app.inject({ method: 'PATCH', url: `/api/dashboards/${b}`, headers: h, payload: { isDefault: true } });
    expect(r.json().meta.isDefault).toBe(true);
    expect(audits).toContain('dashboard.default:B');
    r = await app.inject({ method: 'PATCH', url: `/api/dashboards/${a}`, headers: h, payload: { name: 'B' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('name_taken');
    r = await app.inject({ method: 'DELETE', url: `/api/dashboards/${b}`, headers: h });
    expect(r.json()).toEqual({ ok: true });
    r = await app.inject({ method: 'GET', url: '/api/dashboards', headers: h });
    expect(r.json().items.map((m: any) => [m.id, m.isDefault])).toEqual([[a, true]]);
    r = await app.inject({ method: 'POST', url: `/api/dashboards/${b}/restore`, headers: h });
    expect(r.json().meta).toMatchObject({ id: b, isDefault: false });
    expect(audits).toEqual(expect.arrayContaining(['dashboard.delete:B', 'dashboard.restore:B']));
  });

  it('lists recently deleted dashboards per user', async () => {
    const h = { 'x-user': '24' };
    const a = nid('d');
    await app.inject({ method: 'POST', url: '/api/dashboards', headers: h, payload: { id: a, name: 'Temp', doc: makeDoc() } });
    let r = await app.inject({ method: 'GET', url: '/api/dashboards/deleted', headers: h });
    expect(r.json()).toEqual({ items: [] });
    await app.inject({ method: 'DELETE', url: `/api/dashboards/${a}`, headers: h });
    r = await app.inject({ method: 'GET', url: '/api/dashboards/deleted', headers: h });
    expect(r.statusCode).toBe(200);
    expect(r.json().items).toHaveLength(1);
    expect(r.json().items[0]).toMatchObject({ id: a, name: 'Temp', widgets: 2 });
    expect(r.json().items[0].saved).toBeUndefined();
    expect(r.json().items[0].purgeAt - r.json().items[0].deletedAt).toBe(7 * 86400e3);
    r = await app.inject({ method: 'GET', url: '/api/dashboards/deleted', headers: { 'x-user': '25' } });
    expect(r.json().items).toEqual([]);
    await app.inject({ method: 'POST', url: `/api/dashboards/${a}/restore`, headers: h });
    r = await app.inject({ method: 'GET', url: '/api/dashboards/deleted', headers: h });
    expect(r.json().items).toEqual([]);
  });

  it('reads and writes prefs', async () => {
    const h = { 'x-user': '23' };
    const a = nid('d');
    await app.inject({ method: 'POST', url: '/api/dashboards', headers: h, payload: { id: a, name: 'A', doc: makeDoc() } });
    let r = await app.inject({ method: 'PUT', url: '/api/dashboards/prefs', headers: h, payload: { rotation: { ids: [a, nid('d')], intervalS: 120 }, customPresets: [] } });
    expect(r.json().rotation).toEqual({ ids: [a], intervalS: 120 });
    r = await app.inject({ method: 'GET', url: '/api/dashboards/prefs', headers: h });
    expect(r.json().rotation.intervalS).toBe(120);
    r = await app.inject({ method: 'PUT', url: '/api/dashboards/prefs', headers: h, payload: { rotation: { ids: [], intervalS: 7 }, customPresets: [] } });
    expect(r.statusCode).toBe(400);
  });
});
