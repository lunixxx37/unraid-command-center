// @vitest-environment jsdom
// End-to-end flow of Custom Dashboards against an in-memory fake server (fetch stub), through the real route
// component: create from a template → /dashboards?d=…&mode=edit (lazy EditorPage: toolbar, library, canvas,
// properties) → add a widget → undo / redo → save → management screen with two dashboards → view mode →
// presentation → Esc back to view mode.
// Live data is stubbed; nothing may log an error.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DashboardDoc, DashboardMeta, DashboardPrefs } from '../model/types';

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));

// ---------------------------------------------------------------------------------------------------------------
// Fake server

interface Row {
  meta: DashboardMeta;
  saved: DashboardDoc;
  draft: DashboardDoc | null;
}
interface Call {
  method: string;
  path: string;
  body: any;
}

const srv = {
  rows: new Map<string, Row>(),
  prefs: { rotation: { ids: [], intervalS: 30 }, customPresets: [] } as DashboardPrefs,
  calls: [] as Call[],
  sources: [] as { id: string; label: string; group: string; state: string; since: number }[],
  now: 1_700_000_000_000,
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function countWidgets(doc: DashboardDoc): number {
  let n = 0;
  for (const s of doc.sections) for (const it of s.items) n += it.kind === 'group' ? it.members.length : 1;
  return n;
}

function uniqueName(name: string): string {
  const taken = new Set([...srv.rows.values()].map((r) => r.meta.name));
  if (!taken.has(name)) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`)) return `${name} ${i}`;
}

function dashboardsRoute(method: string, path: string, body: any): Response {
  srv.now += 1000;
  if (path === '/dashboards/summary') return json(200, { items: [...srv.rows.values()].map((r) => ({ ...r.meta, widgets: countWidgets(r.saved) })) });
  if (path === '/dashboards/prefs') {
    if (method === 'PUT') srv.prefs = body;
    return json(200, srv.prefs);
  }
  if (path === '/dashboards' && method === 'GET') return json(200, { items: [...srv.rows.values()].map((r) => ({ ...r.meta, saved: r.saved })) });
  if (path === '/dashboards' && method === 'POST') {
    const first = srv.rows.size === 0;
    const meta: DashboardMeta = { id: body.id, name: uniqueName(body.name), isDefault: first, savedRev: 1, draftRev: 0, hasDraft: false, created: srv.now, savedAt: srv.now, draftAt: null, template: body.template ?? null };
    srv.rows.set(body.id, { meta, saved: body.doc, draft: null });
    return json(200, { meta });
  }
  const m = /^\/dashboards\/([^/]+)(?:\/(draft|save|versions))?$/.exec(path);
  const row = m ? srv.rows.get(decodeURIComponent(m[1])) : undefined;
  if (!m || !row) return json(404, { error: 'not-found' });
  const sub = m[2];
  if (!sub && method === 'GET') return json(200, { meta: row.meta, saved: row.saved, draft: row.draft });
  if (!sub && method === 'PATCH') {
    row.meta = { ...row.meta, ...(body.name ? { name: body.name } : {}), ...(body.isDefault ? { isDefault: true } : {}) };
    return json(200, { meta: row.meta });
  }
  if (sub === 'versions') return json(200, { items: [] });
  if (sub === 'draft' && method === 'PUT') {
    if (!body.force && body.baseDraftRev !== row.meta.draftRev) return json(409, { error: 'conflict', meta: row.meta });
    row.draft = body.doc;
    row.meta = { ...row.meta, hasDraft: true, draftRev: row.meta.draftRev + 1, draftAt: srv.now };
    return json(200, { meta: row.meta });
  }
  if (sub === 'draft' && method === 'DELETE') {
    const d = row.draft;
    row.draft = null;
    row.meta = { ...row.meta, hasDraft: false, draftRev: 0, draftAt: null };
    return json(200, { meta: row.meta, draft: d });
  }
  if (sub === 'save' && method === 'POST') {
    if (!body.force && body.baseSavedRev !== row.meta.savedRev) return json(409, { error: 'conflict', meta: row.meta });
    row.saved = body.doc;
    row.draft = null;
    row.meta = { ...row.meta, savedRev: row.meta.savedRev + 1, savedAt: srv.now, hasDraft: false, draftRev: 0, draftAt: null };
    return json(200, { meta: row.meta });
  }
  return json(405, { error: 'method' });
}

function otherRoute(path: string): unknown {
  if (path === '/sources') return srv.sources;
  if (path === '/history') return { since: null, series: {} };
  if (path === '/security') return { state: 'calm', checks: [], suspicious: [], frequent: [], timeline: [], recent: [], sshLogins: [], ports: [], note: '' };
  if (path === '/logs/stats') return { byCat: [], byApp: [], timeline: [] };
  if (path === '/logs') return { rows: [] };
  if (path === '/alerts') return { active: [], history: [] };
  return {};
}

async function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const full = String(url).replace(/^\/api/, '');
  const path = full.split('?')[0];
  const body = init.body ? JSON.parse(String(init.body)) : undefined;
  if (path.startsWith('/dashboards')) {
    srv.calls.push({ method, path, body });
    return dashboardsRoute(method, path, body);
  }
  return json(200, otherRoute(path));
}

// ---------------------------------------------------------------------------------------------------------------
// Environment

type Mods = {
  React: typeof import('react');
  client: typeof import('react-dom/client');
  router: typeof import('react-router');
  DashboardsPage: typeof import('../manage/DashboardsPage').DashboardsPage;
  createFromTemplate: typeof import('../manage/actions').createFromTemplate;
  useEditor: typeof import('../editor/store').useEditor;
};
let m: Mods;
const errors: unknown[][] = [];
const origError = console.error;

beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia = ((q: string) => {
    const min = /min-width:\s*(\d+)px/.exec(q);
    const max = /max-width:\s*(\d+)px/.exec(q);
    const w = 1600;
    const matches = !!(min || max) && !(min && w < Number(min[1])) && !(max && w > Number(max[1]));
    return { matches, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false };
  }) as unknown as typeof window.matchMedia;
  class Obs {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  g.ResizeObserver ??= Obs;
  g.IntersectionObserver ??= Obs;
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  console.error = (...a: unknown[]) => {
    errors.push(a);
  };
  const React = await import('react');
  const { useAuth } = await import('@/lib/api');
  useAuth.setState({ user: 'tester', csrf: 'x' } as never);
  const { WIDGETS } = await import('../widgets/registry');
  srv.sources = [...new Set(WIDGETS.flatMap((w) => w.sources))].map((id) => ({ id, label: id, group: 'test', state: 'ok', since: 0 }));
  m = {
    React,
    client: await import('react-dom/client'),
    router: await import('react-router'),
    DashboardsPage: (await import('../manage/DashboardsPage')).DashboardsPage,
    createFromTemplate: (await import('../manage/actions')).createFromTemplate,
    useEditor: (await import('../editor/store')).useEditor,
  };
});

afterAll(() => {
  console.error = origError;
  vi.unstubAllGlobals();
});

const tick = (ms = 20) => m.React.act(async () => new Promise<void>((res) => setTimeout(res, ms)));

async function until(cond: () => boolean, what: string, tries = 100): Promise<void> {
  for (let i = 0; i < tries; i++) {
    if (cond()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${what}`);
}

const callsTo = (method: string, re: RegExp) => srv.calls.filter((c) => c.method === method && re.test(c.path));

// ---------------------------------------------------------------------------------------------------------------

describe('Custom Dashboard flow', () => {
  it('creates, edits, saves and lists dashboards through the real page', async () => {
    const { React, client, router } = m;

    // 1. create from a template (management action → summary.createDashboard → POST /dashboards)
    const go = vi.fn();
    let meta: DashboardMeta | null = null;
    await React.act(async () => {
      meta = await m.createFromTemplate(go as never, 'main-overview');
    });
    expect(meta).not.toBeNull();
    const id = meta!.id;
    const created = callsTo('POST', /^\/dashboards$/);
    expect(created).toHaveLength(1);
    expect(created[0].body).toMatchObject({ id, cause: 'template', template: 'main-overview' });
    expect(go).toHaveBeenCalledWith(`/dashboards?d=${id}&mode=edit`, { state: { editName: true } });

    // 2. open the editor through the route component (lazy EditorPage)
    const host = document.createElement('div');
    document.body.append(host);
    const r = router.createMemoryRouter([{ path: '/dashboards', element: React.createElement(m.DashboardsPage) }], {
      initialEntries: [{ pathname: '/dashboards', search: `?d=${id}&mode=edit`, state: go.mock.calls[0][1].state }],
    });
    const root = client.createRoot(host);
    await React.act(async () => {
      root.render(React.createElement(router.RouterProvider, { router: r }));
    });
    const s = () => m.useEditor.getState();
    await until(() => s().id === id && !!s().doc && !!document.querySelector('[role="application"]'), 'the editor');
    expect(callsTo('GET', new RegExp(`^/dashboards/${id}$`)).length).toBeGreaterThan(0);
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Dashboard editor"]');
    // §3.3: the new dashboard's name is selected for editing in the toolbar; Esc keeps it and stays in the editor
    await until(() => document.activeElement instanceof HTMLInputElement && document.activeElement.getAttribute('aria-label') === 'Dashboard name', 'the name field');
    const nameInput = document.activeElement as HTMLInputElement;
    expect(nameInput.value).toBe('Main Overview');
    expect([nameInput.selectionStart, nameInput.selectionEnd]).toEqual([0, 'Main Overview'.length]);
    await React.act(async () => {
      nameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(toolbar?.textContent).toContain('Main Overview');
    expect(s().id).toBe(id);
    expect(document.querySelector('aside[aria-label="Widget library"]')).not.toBeNull();
    expect(document.querySelector('aside[aria-label="Properties"]')).not.toBeNull();
    expect(s().dirty).toBe(false);

    // 3. add a widget (store action = one undo step)
    const widgetsBefore = countWidgets(s().doc!);
    const pastBefore = s().past.length;
    let wid: string | null = null;
    await React.act(async () => {
      wid = s().addWidget('gen.clock');
    });
    expect(wid).not.toBeNull();
    expect(countWidgets(s().doc!)).toBe(widgetsBefore + 1);
    expect(s().past.length).toBe(pastBefore + 1);
    expect(s().dirty).toBe(true);
    expect(s().selection.items).toEqual([wid]);

    // 4. undo / redo
    await React.act(async () => s().undo());
    expect(countWidgets(s().doc!)).toBe(widgetsBefore);
    expect(s().dirty).toBe(false);
    expect(s().future.length).toBe(1);
    await React.act(async () => s().redo());
    expect(countWidgets(s().doc!)).toBe(widgetsBefore + 1);
    expect(s().dirty).toBe(true);
    expect(toolbar?.textContent).not.toContain('Saved');

    // 5. save (POST /dashboards/:id/save with the edited document)
    await React.act(async () => {
      await s().saveNow();
    });
    const saves = callsTo('POST', new RegExp(`^/dashboards/${id}/save$`));
    expect(saves).toHaveLength(1);
    expect(saves[0].body.baseSavedRev).toBe(1);
    expect(countWidgets(saves[0].body.doc)).toBe(widgetsBefore + 1);
    expect(s().dirty).toBe(false);
    expect(s().save.kind).toBe('saved');
    expect(s().savedRev).toBe(2);
    expect(countWidgets(srv.rows.get(id)!.saved)).toBe(widgetsBefore + 1);

    // 6. a second dashboard, then the management screen lists both (leaving the clean editor does not ask)
    let second: DashboardMeta | null = null;
    await React.act(async () => {
      second = await m.createFromTemplate(vi.fn() as never, 'network-monitoring');
    });
    expect(second).not.toBeNull();
    await React.act(async () => {
      await r.navigate('/dashboards?view=all');
    });
    await until(() => document.querySelectorAll('[role="list"][aria-label="Dashboards"] [role="listitem"]').length === 2, 'two dashboard cards');
    expect(s().id).toBeNull();
    const cards = document.querySelector('[role="list"][aria-label="Dashboards"]')!;
    expect(cards.textContent).toContain('Main Overview');
    expect(cards.textContent).toContain(second!.name);
    expect(document.querySelector(`[aria-label="Edit ‘Main Overview’"]`)).not.toBeNull();
    expect(document.querySelector(`[aria-label="Present ‘${second!.name}’"]`)).not.toBeNull();

    // 7. view mode of the edited dashboard shows the saved version
    await React.act(async () => {
      await r.navigate(`/dashboards?d=${id}`);
    });
    await until(() => !!document.querySelector('.cd-sheet'), 'view mode');
    expect(document.querySelector('[role="application"]')).toBeNull();
    await tick(50);

    // 8. present it, then Esc returns to view mode
    await React.act(async () => {
      await r.navigate(`/dashboards?d=${id}&present=1`);
    });
    await until(() => !!document.querySelector('[role="region"][aria-label="Presentation: Main Overview"]'), 'the presentation');
    expect(document.querySelector('[role="group"][aria-label="Presentation controls"]')).not.toBeNull();
    await React.act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await until(() => !r.state.location.search.includes('present=1'), 'leaving the presentation');
    expect(r.state.location.search).toBe(`?d=${id}`);
    await tick(50);

    await React.act(async () => root.unmount());
    expect(errors).toEqual([]);
  }, 30_000);
});
