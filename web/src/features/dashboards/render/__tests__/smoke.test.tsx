// @vitest-environment jsdom
// Integration smoke test: DashboardRenderer renders every template with the real widget registry, in view and edit
// mode, against a server that answers with empty data (no live payloads, empty REST answers, all sources ok).
// Every widget gets its frame, no widget falls into its error boundary and nothing logs an error.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DashboardDoc, Device, WidgetItem } from '../../model/types';
import type { TemplateId } from '../../templates';
import type { RenderMode } from '../types';

// Source ids the availability resolver checks: filled in beforeAll from the registry, answered as 'ok'.
const state = vi.hoisted(() => ({ sources: [] as { id: string; label: string; group: string; state: string; since: number }[] }));

/** Empty answers in the shape the server always returns (no rows, no series, no events). */
function apiAnswer(path: string): unknown {
  const p = path.split('?')[0];
  if (p === '/sources') return state.sources;
  if (p === '/history') return { since: null, series: {} };
  if (p === '/security') return { state: 'calm', checks: [], suspicious: [], frequent: [], timeline: [], recent: [], sshLogins: [], ports: [], note: '' };
  if (p === '/logs/stats') return { byCat: [], byApp: [], timeline: [] };
  if (p === '/logs') return { rows: [] };
  if (p === '/alerts') return { active: [], history: [] };
  return {};
}

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (path: string) => apiAnswer(path), post: async () => ({}), put: async () => ({}), del: async () => ({}) },
}));

type Mods = {
  React: typeof import('react');
  act: typeof import('react').act;
  client: typeof import('react-dom/client');
  router: typeof import('react-router');
  Renderer: typeof import('../DashboardRenderer').DashboardRenderer;
  templates: typeof import('../../templates');
  derive: typeof import('../../layout/derive');
  context: typeof import('../context');
};
let m: Mods;
const errors: unknown[][] = [];
const origError = console.error;

beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  if (!window.matchMedia)
    window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  class Obs {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  g.ResizeObserver ??= Obs;
  g.IntersectionObserver ??= Obs;
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  console.error = (...a: unknown[]) => {
    errors.push(a);
  };
  const React = await import('react');
  m = {
    React,
    act: React.act,
    client: await import('react-dom/client'),
    router: await import('react-router'),
    Renderer: (await import('../DashboardRenderer')).DashboardRenderer,
    templates: await import('../../templates'),
    derive: await import('../../layout/derive'),
    context: await import('../context'),
  };
  const { WIDGETS } = await import('../../widgets/registry');
  const ids = new Set(WIDGETS.flatMap((w) => w.sources));
  state.sources = [...ids].map((id) => ({ id, label: id, group: 'test', state: 'ok', since: 0 }));
});

afterAll(() => {
  console.error = origError;
});

let root: import('react-dom/client').Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(async () => {
  await m.act(async () => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  errors.length = 0;
});

async function mount(doc: DashboardDoc, mode: RenderMode, device: Device) {
  const { React, act, client, router, Renderer } = m;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = client.createRoot(host);
  const width = device === 'desktop' ? 1280 : device === 'tablet' ? 900 : 390;
  const edit = mode === 'edit' ? { scale: 1, onLayoutCommit: () => {} } : undefined;
  await act(async () => {
    root!.render(React.createElement(router.MemoryRouter, null, React.createElement(Renderer, { doc, mode, device, width, edit })));
  });
  // let the shared REST answers (sources, history, api) settle and the widgets re-render
  for (let i = 0; i < 3; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
  return host;
}

function visibleWidgets(doc: DashboardDoc, device: Device): WidgetItem[] {
  const layout = m.derive.effectiveLayout(doc, device, m.context.registryLookup);
  const out: WidgetItem[] = [];
  for (const s of doc.sections)
    for (const it of s.items) {
      if (layout[it.id]?.hidden) continue;
      if (it.kind === 'group') for (const mb of it.members) !layout[mb.id]?.hidden && out.push(mb);
      else out.push(it);
    }
  return out;
}

const IDS: TemplateId[] = ['blank', 'main-overview', 'network-monitoring', 'hardware-monitoring', 'security', 'docker-overview', 'minimal', 'noc'];
const CASES: [RenderMode, Device][] = [
  ['view', 'desktop'],
  ['edit', 'desktop'],
  ['view', 'mobile'],
];

/** One section with every registered type: each variant at the default size, the first variant at the minimum. */
async function everyTypeDoc(): Promise<DashboardDoc> {
  const { newDoc } = await import('../../model/defaults');
  const { WIDGETS } = await import('../../widgets/registry');
  const doc = newDoc();
  const cols = doc.cols.desktop;
  const items: WidgetItem[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  const place = (id: string, w: number, h: number) => {
    if (x + w > cols) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    doc.layouts.desktop[id] = { x, y, w, h };
    x += w;
    rowH = Math.max(rowH, h);
  };
  let n = 0;
  for (const def of WIDGETS) {
    const sizes: [string, number, number][] = def.variants.map((v) => [v.value, def.size.w, def.size.h]);
    sizes.push([def.variants[0].value, def.size.minW, def.size.minH]);
    for (const [variant, w, h] of sizes) {
      const id = `w_${++n}`;
      items.push({ kind: 'widget', id, type: def.type, title: null, variant, settings: {} });
      place(id, Math.min(w, cols), h);
    }
  }
  doc.sections[0].items = items;
  return doc;
}

describe('DashboardRenderer with every widget type and variant', () => {
  for (const mode of ['view', 'edit'] as RenderMode[])
    it(mode, async () => {
      const doc = await everyTypeDoc();
      const el = await mount(doc, mode, 'desktop');
      const want = visibleWidgets(doc, 'desktop');
      expect(el.querySelectorAll('.cd-fw').length).toBe(want.length);
      expect(el.querySelectorAll('[data-cd-unknown="1"]').length).toBe(0);
      const failed = [...el.querySelectorAll('.cd-fw')].filter((f) => f.textContent?.includes('This widget could not be displayed')).map((f) => f.getAttribute('data-cd-type'));
      const logged = errors.map((a) => a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 300));
      expect({ failed, logged }).toEqual({ failed: [], logged: [] });
    });
});

describe('DashboardRenderer with every template', () => {
  for (const id of IDS)
    for (const [mode, device] of CASES)
      it(`${id} · ${mode} · ${device}`, async () => {
        const doc = m.templates.buildFromTemplate(id);
        const el = await mount(doc, mode, device);
        expect(el.querySelector('.cd-root')).toBeTruthy();
        const want = visibleWidgets(doc, device);
        for (const w of want) {
          const inner = el.querySelector(`[data-cd-id="${w.id}"]`);
          expect(inner, `${w.id} ${w.type}`).toBeTruthy();
          const fw = inner!.querySelector(`.cd-fw[data-cd-type="${w.type}"]`);
          expect(fw, `frame of ${w.id} ${w.type}`).toBeTruthy();
          expect(fw!.getAttribute('data-cd-unknown'), w.type).toBeNull();
        }
        expect(el.querySelectorAll('.cd-fw').length).toBe(want.length);
        const failed = [...el.querySelectorAll('.cd-fw')].filter((f) => f.textContent?.includes('This widget could not be displayed')).map((f) => f.getAttribute('data-cd-type'));
        const logged = errors.map((a) => a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 300));
        expect({ failed, logged: failed.length ? logged : [] }).toEqual({ failed: [], logged: [] });
        expect(logged).toEqual([]);
      });
});
