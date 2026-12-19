// @vitest-environment jsdom
// Integration smoke test of the editor frame (EditorPage + toolbar + panels + canvas + properties) against a fake
// server: it opens a template, renders the three areas at desktop width, drives a few editor keys (§5.7) and the
// Preview / Esc round trip, and renders the phone Arrange view. Nothing may log an error.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DashboardDoc, DashboardMeta } from '../../../model/types';

const fake = vi.hoisted(() => ({
  width: 1600,
  doc: null as DashboardDoc | null,
  sources: [] as { id: string; label: string; group: string; state: string; since: number }[],
}));

function apiAnswer(path: string): unknown {
  const p = path.split('?')[0];
  if (p === '/sources') return fake.sources;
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

const ID = 'd_0123456789abcdef01234567';
const META: DashboardMeta = { id: ID, name: 'Main Overview', isDefault: true, savedRev: 1, draftRev: 0, hasDraft: false, created: 1, savedAt: Date.now(), draftAt: null, template: 'main-overview' };

vi.mock('../../../client', async (orig) => {
  const real = await orig<typeof import('../../../client')>();
  return {
    ...real,
    dashboardsClient: {
      ...real.dashboardsClient,
      summary: async () => ({ items: [{ ...META, widgets: 3 }] }),
      get: async () => ({ meta: META, saved: fake.doc, draft: null }),
      getPrefs: async () => ({ rotation: { ids: [], intervalS: 30 }, customPresets: [] }),
      versions: async () => ({ items: [] }),
      storeDraft: async () => ({ meta: { ...META, hasDraft: true, draftRev: 1, draftAt: Date.now() } }),
      discardDraft: async () => ({ meta: META, draft: null }),
      save: async () => ({ meta: { ...META, savedRev: 2 } }),
    },
  };
});

type Mods = {
  React: typeof import('react');
  client: typeof import('react-dom/client');
  router: typeof import('react-router');
  EditorPage: typeof import('../../EditorPage').EditorPage;
  useEditor: typeof import('../../store').useEditor;
};
let m: Mods;
const errors: unknown[][] = [];
const origError = console.error;

function mediaMatches(q: string): boolean {
  const min = /min-width:\s*(\d+)px/.exec(q);
  const max = /max-width:\s*(\d+)px/.exec(q);
  if (min && fake.width < Number(min[1])) return false;
  if (max && fake.width > Number(max[1])) return false;
  return !!(min || max);
}

beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia = ((q: string) => ({ matches: mediaMatches(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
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
  const { useAuth } = await import('@/lib/api');
  useAuth.setState({ user: 'tester', csrf: 'x' } as never);
  const { WIDGETS } = await import('../../../widgets/registry');
  fake.sources = [...new Set(WIDGETS.flatMap((w) => w.sources))].map((id) => ({ id, label: id, group: 'test', state: 'ok', since: 0 }));
  const { buildFromTemplate } = await import('../../../templates');
  fake.doc = buildFromTemplate('main-overview');
  m = {
    React,
    client: await import('react-dom/client'),
    router: await import('react-router'),
    EditorPage: (await import('../../EditorPage')).EditorPage,
    useEditor: (await import('../../store')).useEditor,
  };
});

afterAll(() => {
  console.error = origError;
});

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
  m.useEditor.getState().close();
  document.body.innerHTML = '';
  errors.length = 0;
});

async function mount(): Promise<HTMLElement> {
  const { React, client, router } = m;
  const host = document.createElement('div');
  document.body.append(host);
  const r = router.createMemoryRouter([{ path: '/dashboards', element: React.createElement(m.EditorPage) }], { initialEntries: [`/dashboards?d=${ID}&mode=edit`] });
  const root = client.createRoot(host);
  await React.act(async () => {
    root.render(React.createElement(router.RouterProvider, { router: r }));
  });
  // the store loads the dashboard (fake server) and the panels slide in
  for (let i = 0; i < 5; i++) await React.act(async () => new Promise((res) => setTimeout(res, 20)));
  unmount = () => React.act(() => root.unmount());
  return host;
}

async function press(init: KeyboardEventInit & { key: string }, target: EventTarget = document.body) {
  await m.React.act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  });
}

describe('EditorPage', () => {
  it('renders toolbar, library, canvas and properties at desktop width', async () => {
    fake.width = 1600;
    await mount();
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Dashboard editor"]');
    expect(toolbar).not.toBeNull();
    expect(document.querySelector('aside[aria-label="Widget library"]')).not.toBeNull();
    expect(document.querySelector('aside[aria-label="Properties"]')).not.toBeNull();
    expect(document.querySelector('[role="application"]')).not.toBeNull();
    expect(toolbar!.textContent).toContain('Main Overview');
    expect(toolbar!.textContent).toContain('Saved');
    // roving tabindex: exactly one tab stop in the toolbar
    expect(toolbar!.querySelectorAll('[tabindex="0"]').length).toBe(1);
    expect(errors).toEqual([]);
  });

  it('handles editor keys and the Preview round trip', async () => {
    fake.width = 1600;
    await mount();
    const s = () => m.useEditor.getState();
    expect(s().gridOverlay).toBe(false);
    await press({ key: 'g' });
    expect(s().gridOverlay).toBe(true);
    await press({ key: 'T', shiftKey: true });
    expect(s().device).toBe('tablet');
    await press({ key: 'D', shiftKey: true });
    expect(s().device).toBe('desktop');
    await press({ key: 'z' });
    expect(s().zoom).toBe(1);
    await press({ key: 'l' });
    expect(s().libraryOpen).toBe(false);
    await press({ key: 'l' });
    expect(s().libraryOpen).toBe(true);
    await press({ key: 'v' });
    expect(s().preview).toBe(true);
    expect(document.querySelector('[role="toolbar"][aria-label="Dashboard editor"]')).toBeNull();
    expect(document.querySelector('[role="toolbar"][aria-label="Preview"]')).not.toBeNull();
    await press({ key: 'Escape' });
    expect(s().preview).toBe(false);
    expect(errors).toEqual([]);
  });

  it('shows the Arrange view on a phone', async () => {
    fake.width = 400;
    await mount();
    expect(document.body.textContent).toContain('Free placement needs a larger screen.');
    expect(m.useEditor.getState().device).toBe('mobile');
    expect(document.querySelector('[role="application"]')).toBeNull();
    expect(errors).toEqual([]);
  });
});
