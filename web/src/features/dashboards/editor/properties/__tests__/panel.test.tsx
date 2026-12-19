// @vitest-environment jsdom
// Smoke test of the properties panel against the real widget registry: every widget type with every variant
// renders all of its tabs, the multi-selection, section, group, dashboard and the four Design tabs render, and
// generated controls write through the editor store (one undo step per change, live).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DashboardDoc, DashboardMeta, WidgetItem } from '../../../model/types';

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));
const state = vi.hoisted(() => ({ sources: [] as unknown[] }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (p: string) => (p.startsWith('/sources') ? state.sources : {}), post: async () => ({}), put: async () => ({}), del: async () => ({}) },
}));

type React = typeof import('react');
let React: React;
let act: React['act'];
let root: import('react-dom/client').Root;
let host: HTMLDivElement;
let store: typeof import('../../store');
let WIDGETS: typeof import('../../../widgets/registry').WIDGETS;
const errors: string[] = [];
const origError = console.error;

beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  class Obs {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  g.ResizeObserver ??= Obs;
  if (!window.matchMedia)
    window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  console.error = (...a: unknown[]) => errors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 300));
  React = await import('react');
  act = React.act;
  store = await import('../../store');
  WIDGETS = (await import('../../../widgets/registry')).WIDGETS;
  state.sources = [...new Set(WIDGETS.flatMap((w) => w.sources))].map((id) => ({ id, label: id, group: 't', state: 'ok', since: 0, intervalMs: 2000 }));
  const { PropertiesPanel } = await import('..');
  const client = await import('react-dom/client');
  const router = await import('react-router');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = client.createRoot(host);
  await act(async () => {
    seed();
    root.render(React.createElement(router.MemoryRouter, null, React.createElement(PropertiesPanel)));
  });
});

afterAll(async () => {
  await act(async () => root.unmount());
  host.remove();
  console.error = origError;
});

const META: DashboardMeta = { id: 'd_000000000000000000000001', name: 'Test', isDefault: false, savedRev: 1, draftRev: 0, hasDraft: false, created: 0, savedAt: 0, draftAt: null };

async function docWithEveryType(): Promise<DashboardDoc> {
  const { newDoc } = await import('../../../model/defaults');
  const doc = newDoc();
  let y = 0;
  doc.sections[0].items = WIDGETS.map((def, i) => {
    const id = `w_${String(i + 1).padStart(24, '0')}`;
    doc.layouts.desktop[id] = { x: 0, y, w: Math.min(12, def.size.w), h: def.size.h };
    y += def.size.h;
    return { kind: 'widget', id, type: def.type, title: null, settings: {} } as WidgetItem;
  });
  return doc;
}

let base: DashboardDoc;
function seed() {
  store.useEditor.setState({ id: META.id, meta: META, saved: base, doc: base, past: [], future: [], mode: 'build', device: 'desktop', selection: { items: [], section: null, enteredGroup: null }, versionPreview: null, loading: false });
}

async function settle() {
  for (let i = 0; i < 2; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function clickTabs(): Promise<string[]> {
  const seen: string[] = [];
  const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  for (const tab of tabs) {
    await act(async () => tab.click());
    seen.push(tab.textContent ?? '');
    expect(host.querySelector('[role="tabpanel"]'), tab.textContent ?? '').toBeTruthy();
  }
  return seen;
}

describe('properties panel', () => {
  beforeAll(async () => {
    base = await docWithEveryType();
    await act(async () => seed());
  });

  it('shows the dashboard panel without a selection', async () => {
    await settle();
    expect(host.textContent).toContain('Open Design mode');
    expect(errors).toEqual([]);
  });

  it('renders every tab of every widget type and variant', async () => {
    for (const def of WIDGETS) {
      for (const v of def.variants) {
        const item = base.sections[0].items.find((x) => x.kind === 'widget' && x.type === def.type)!;
        await act(async () => {
          store.useEditor.setState({ doc: { ...base, sections: [{ ...base.sections[0], items: base.sections[0].items.map((x) => (x.id === item.id ? { ...x, variant: v.value } : x)) }] } });
          store.useEditor.getState().select([item.id]);
        });
        const tabs = await clickTabs();
        expect(tabs[0], def.type).toBe('General');
        expect(host.textContent, def.type).toContain('Visible on');
      }
    }
    await settle();
    expect(errors).toEqual([]);
  }, 60_000);

  it('writes a generated setting as one undo step and resets it with the dot', async () => {
    await act(async () => seed());
    const def = WIDGETS.find((w) => w.settings.some((s) => s.control.kind === 'toggle' && !s.when))!;
    const sd = def.settings.find((s) => s.control.kind === 'toggle' && !s.when)!;
    const item = base.sections[0].items.find((x) => x.kind === 'widget' && x.type === def.type)!;
    await act(async () => store.useEditor.getState().select([item.id]));
    const tab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent === (sd.tab === 'data' ? 'Data' : 'Visualization'))!;
    await act(async () => tab.click());
    const row = [...host.querySelectorAll('[role="switch"]')].find((s) => {
      const id = s.getAttribute('aria-labelledby');
      return id && document.getElementById(id)?.textContent?.startsWith(sd.label);
    }) as HTMLButtonElement;
    expect(row, `${def.type}.${sd.key}`).toBeTruthy();
    await act(async () => row.click());
    const after = store.useEditor.getState();
    const w = after.doc!.sections[0].items.find((x) => x.id === item.id) as WidgetItem;
    expect(w.settings[sd.key]).toBe(!sd.default);
    expect(after.past.length).toBe(1);
    const reset = host.querySelector<HTMLButtonElement>(`button[aria-label^="Reset ${sd.label}"]`);
    expect(reset).toBeTruthy();
    await act(async () => reset!.click());
    const w2 = store.useEditor.getState().doc!.sections[0].items.find((x) => x.id === item.id) as WidgetItem;
    expect(w2.settings[sd.key]).toBeUndefined();
  });

  it('renders a multi-selection with shared settings', async () => {
    await act(async () => seed());
    const ids = base.sections[0].items.slice(0, 3).map((x) => x.id);
    await act(async () => store.useEditor.getState().select(ids));
    expect(host.textContent).toContain('3 widgets');
    expect(host.textContent).toContain('Align top');
    await clickTabs();
    await settle();
    expect(errors).toEqual([]);
  });

  it('renders a group and a section', async () => {
    await act(async () => seed());
    const ids = base.sections[0].items.slice(0, 2).map((x) => x.id);
    await act(async () => store.useEditor.getState().group(ids));
    const g = store.useEditor.getState().doc!.sections[0].items.find((x) => x.kind === 'group')!;
    await act(async () => store.useEditor.getState().select([g.id]));
    expect(host.textContent).toContain('Owner bracket');
    await clickTabs();
    await act(async () => store.useEditor.getState().select([], { section: base.sections[0].id }));
    expect(host.textContent).toContain('Header style');
    await settle();
    expect(errors).toEqual([]);
  });

  it('renders the four Design tabs', async () => {
    await act(async () => {
      seed();
      store.useEditor.getState().setMode('design');
    });
    const tabs = await clickTabs();
    expect(tabs).toEqual(['Theme', 'Style', 'Layout', 'Background']);
    // background types
    for (const label of ['Gradient', 'Image', 'Solid colour']) {
      const b = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((x) => x.textContent === label)!;
      await act(async () => b.click());
    }
    expect(host.textContent).toContain('Colour');
    await settle();
    expect(errors).toEqual([]);
  });
});
