// @vitest-environment jsdom
// Smoke test of the left editor panel with the real widget registry and editor store: the library lists the
// catalogue, search filters, a click adds a widget to the selected section, the outline shows the tree, and
// Design mode lists the seven presets and applies one as an undo step.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ sources: [] as { id: string; label: string; group: string; state: string; since: number }[] }));

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (path: string) => (path.split('?')[0] === '/sources' ? state.sources : {}), post: async () => ({}), put: async () => ({}), del: async () => ({}) },
}));

type React = typeof import('react');
let R: React;
let client: typeof import('react-dom/client');
let lib: typeof import('../index');
let store: typeof import('../../store');
let defaults: typeof import('../../../model/defaults');
let root: import('react-dom/client').Root;
let host: HTMLDivElement;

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
  Element.prototype.scrollIntoView ??= function () {};
  R = await import('react');
  client = await import('react-dom/client');
  lib = await import('../index');
  store = await import('../../store');
  defaults = await import('../../../model/defaults');
  const { WIDGETS } = await import('../../../widgets/registry');
  state.sources = [...new Set(WIDGETS.flatMap((w) => w.sources))].map((id) => ({ id, label: id, group: 'test', state: 'ok', since: 0 }));

  const doc = defaults.newDoc();
  store.useEditor.setState({ id: 'd_000000000000000000000000', doc, saved: doc, mode: 'build', device: 'desktop', selection: { items: [], section: null, enteredGroup: null } });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = client.createRoot(host);
  await R.act(async () => root.render(R.createElement(lib.LibraryPanel)));
  // let the shared /sources request resolve
  await R.act(async () => new Promise((r) => setTimeout(r, 20)));
});

afterAll(() => {
  R.act(() => root.unmount());
  host.remove();
});

const tiles = () => [...host.querySelectorAll<HTMLButtonElement>('[data-cd-tile]')];

describe('left editor panel', () => {
  it('lists the catalogue as tiles with one tab stop', () => {
    expect(tiles().length).toBeGreaterThan(30);
    expect(tiles().filter((b) => b.tabIndex === 0)).toHaveLength(1);
    expect(host.querySelector('[role="tablist"]')).not.toBeNull();
  });

  it('collects types without a data source in a hatched row', () => {
    const na = host.querySelector<HTMLButtonElement>('.cd-lib-na');
    expect(na).not.toBeNull();
    expect(na!.getAttribute('aria-expanded')).toBe('false');
    expect(tiles().some((b) => b.dataset.cdTile === 'gpu.vram')).toBe(false);
    R.act(() => na!.click());
    expect(tiles().some((b) => b.dataset.cdTile === 'gpu.vram' || b.dataset.na === '1')).toBe(true);
  });

  it('filters by search', async () => {
    const input = host.querySelector<HTMLInputElement>('.cd-lib-search input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await R.act(async () => {
      setter.call(input, 'uptime');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(tiles().map((b) => b.dataset.cdTile)).toEqual(['sys.uptime']);
    await R.act(async () => {
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  it('adds a widget on click as one undo step and marks it "on canvas"', async () => {
    const before = store.useEditor.getState().past.length;
    const tile = tiles().find((b) => b.dataset.cdTile === 'sys.cpu')!;
    await R.act(async () => tile.click());
    const s = store.useEditor.getState();
    expect(s.past.length).toBe(before + 1);
    expect(s.doc!.sections[0].items.some((i) => i.kind === 'widget' && i.type === 'sys.cpu')).toBe(true);
    expect(s.selection.items).toHaveLength(1);
    expect(tiles().find((b) => b.dataset.cdTile === 'sys.cpu')!.querySelector('.cd-tile-used')).not.toBeNull();
  });

  it('shows the outline tree with the new widget selected', async () => {
    await R.act(async () => lib.useLibraryPanel.getState().setTab('outline'));
    const tree = host.querySelector('[role="tree"]');
    expect(tree).not.toBeNull();
    const items = [...host.querySelectorAll('[role="treeitem"]')];
    expect(items.length).toBe(2);
    expect(items[1].getAttribute('aria-selected')).toBe('true');
    expect(items[1].getAttribute('aria-level')).toBe('2');
  });

  it('lists the seven presets in Design mode and applies one', async () => {
    await R.act(async () => store.useEditor.getState().setMode('design'));
    const cards = [...host.querySelectorAll<HTMLButtonElement>('[data-cd-preset-apply]')];
    expect(cards).toHaveLength(7);
    expect(cards.filter((c) => c.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    const before = store.useEditor.getState().past.length;
    await R.act(async () => cards[2].click());
    expect(store.useEditor.getState().doc!.design.preset).toBe('aurora');
    expect(store.useEditor.getState().past.length).toBe(before + 1);
  });
});
