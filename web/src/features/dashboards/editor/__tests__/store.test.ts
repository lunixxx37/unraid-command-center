// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookup } from '../../__tests__/fixtures';

vi.mock('../../widgets/registry', async () => {
  const f = await import('../../__tests__/fixtures');
  return {
    getWidgetType: (type: string) => {
      const s = f.sizeOf(type);
      return s ? { type, name: type, size: { w: s.w, h: s.h, minW: s.minW, minH: s.minH }, mobileH: s.mobileH, settings: [] } : undefined;
    },
    isKnownWidgetType: (type: string) => !!f.sizeOf(type),
    widgetTypeDefaults: () => undefined,
  };
});

// the real toast, observed (keys of the preset toasts)
vi.mock('@/components/ui/overlay', async (orig) => {
  const m = await orig<typeof import('@/components/ui/overlay')>();
  return { ...m, toast: vi.fn(m.toast) };
});

import { toast } from '@/components/ui/overlay';
import { useAuth } from '@/lib/api';
import { newDoc, newWidget } from '../../model/defaults';
import type { DashboardDoc, DashboardMeta } from '../../model/types';
import { mirrorKey } from '../mirror';
import { useEditor } from '../store';

const ID = 'd_0123456789abcdef01234567';

interface Fake {
  meta: DashboardMeta;
  saved: DashboardDoc;
  draft: DashboardDoc | null;
  internalDraft: number;
  calls: { method: string; path: string; body: any }[];
}

let srv: Fake;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function reported(): DashboardMeta {
  return { ...srv.meta, hasDraft: !!srv.draft, draftRev: srv.draft ? srv.internalDraft : 0 };
}

function install() {
  const doc = newDoc();
  const w = newWidget('sys.cpu');
  doc.sections[0].items = [w];
  doc.layouts.desktop = { [w.id]: { x: 0, y: 0, w: 3, h: 2 } };
  doc.autoArrange = false;
  srv = {
    meta: { id: ID, name: 'Main', isDefault: true, savedRev: 1, draftRev: 0, hasDraft: false, created: 1, savedAt: 1000, draftAt: null },
    saved: doc,
    draft: null,
    internalDraft: 0,
    calls: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const path = String(url).replace(/^\/api/, '');
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      srv.calls.push({ method, path, body });
      if (path === `/dashboards/${ID}` && method === 'GET') return json(200, { meta: reported(), saved: srv.saved, draft: srv.draft });
      if (path === `/dashboards/${ID}/draft` && method === 'PUT') {
        if (!body.force && body.baseDraftRev !== reported().draftRev) return json(409, { error: 'conflict', meta: reported() });
        srv.internalDraft++;
        // like the server: a draft equal to the saved version is cleared
        srv.draft = JSON.stringify(body.doc) === JSON.stringify(srv.saved) ? null : body.doc;
        srv.meta = { ...srv.meta, draftAt: srv.draft ? 2000 : null };
        return json(200, { meta: reported() });
      }
      if (path.startsWith(`/dashboards/${ID}/draft`) && method === 'DELETE') {
        const base = /baseDraftRev=(\d+)/.exec(path);
        if (base && Number(base[1]) !== reported().draftRev) return json(409, { error: 'conflict', meta: reported() });
        const d = srv.draft;
        srv.draft = null;
        return json(200, { meta: reported(), draft: d });
      }
      if (path === `/dashboards/${ID}/save` && method === 'POST') {
        if (!body.force && body.baseSavedRev !== srv.meta.savedRev) return json(409, { error: 'conflict', meta: reported() });
        srv.saved = body.doc;
        srv.draft = null;
        srv.meta = { ...srv.meta, savedRev: srv.meta.savedRev + 1, savedAt: 3000 };
        return json(200, { meta: reported() });
      }
      if (path === '/dashboards/summary') return json(200, { items: [{ ...reported(), widgets: 1 }] });
      if (path === '/dashboards/prefs') return json(200, { rotation: { ids: [], intervalS: 30 }, customPresets: [] });
      if (path === '/dashboards' && method === 'POST') return json(200, { meta: { ...reported(), id: body.id, name: body.name, savedRev: 1, hasDraft: false, draftRev: 0 } });
      return json(404, { error: 'not_found' });
    }),
  );
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  useAuth.getState().set({ user: 'admin', csrf: 'x' });
  install();
});

afterEach(() => {
  useEditor.getState().close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const first = () => useEditor.getState().doc!.sections[0].items[0].id;

describe('editor store', () => {
  it('opens the saved version and autosaves a change as draft after 1.5 s', async () => {
    await useEditor.getState().open(ID);
    const s = useEditor.getState();
    expect(s.doc).toBe(s.saved);
    expect(s.save.kind).toBe('saved');
    s.moveBy([first()], 1, 0);
    expect(useEditor.getState().dirty).toBe(true);
    expect(useEditor.getState().past).toHaveLength(1);
    expect(useEditor.getState().past[0].name).toContain('Move');
    // the mirror is written when input rests (300 ms)
    await vi.advanceTimersByTimeAsync(300);
    expect(localStorage.getItem(mirrorKey('admin', ID))).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1300);
    await flush();
    const puts = srv.calls.filter((c) => c.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0].body.baseDraftRev).toBe(0);
    expect(useEditor.getState().draftRev).toBe(1);
    expect(useEditor.getState().unstored).toBe(false);
    expect(useEditor.getState().save.kind).toBe('unsaved');
    expect(localStorage.getItem(mirrorKey('admin', ID))).toBeNull();
  });

  it('save publishes the draft and clears dirty state', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    await useEditor.getState().saveNow();
    const s = useEditor.getState();
    expect(s.save.kind).toBe('saved');
    expect(s.dirty).toBe(false);
    expect(s.savedRev).toBe(2);
    expect(s.saved).toBe(s.doc);
    // the undo stack is not cleared by saving
    expect(s.past).toHaveLength(1);
  });

  it('undo back to the saved version drops the server draft', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    await vi.advanceTimersByTimeAsync(1600);
    await flush();
    expect(srv.draft).not.toBeNull();
    useEditor.getState().undo();
    expect(useEditor.getState().dirty).toBe(false);
    // "Saved" at once, not only after the next autosave tick (QA Q3)
    expect(useEditor.getState().save.kind).toBe('saved');
    await vi.advanceTimersByTimeAsync(1600);
    await flush();
    expect(srv.draft).toBeNull();
    expect(useEditor.getState().save.kind).toBe('saved');
  });

  it('undo while the draft is being stored settles on "Saved" and drops that draft', async () => {
    await useEditor.getState().open(ID);
    // the draft PUT answers after 200 ms
    const real = globalThis.fetch as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', (u: string, i: RequestInit = {}) => (i.method === 'PUT' ? new Promise<Response>((res) => setTimeout(() => res(real(u, i)), 200)) : real(u, i)));
    useEditor.getState().moveBy([first()], 1, 0);
    await vi.advanceTimersByTimeAsync(1500);
    expect(useEditor.getState().save.kind).toBe('storing');
    useEditor.getState().undo();
    expect(useEditor.getState().dirty).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await flush();
    expect(useEditor.getState().save.kind).toBe('saved');
    // the clean document is stored once more (the server clears a draft equal to the saved version, S3)
    await vi.advanceTimersByTimeAsync(1800);
    await flush();
    expect(srv.draft).toBeNull();
    expect(srv.calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(useEditor.getState().dirty).toBe(false);
    expect(useEditor.getState().save.kind).toBe('saved');
  });

  it('changing a value and changing it back is clean again', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    useEditor.getState().moveBy([first()], -1, 0);
    expect(useEditor.getState().dirty).toBe(false);
    expect(useEditor.getState().save.kind).toBe('saved');
  });

  it('a save elsewhere turns the next draft store into "Changed elsewhere"', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    await vi.advanceTimersByTimeAsync(1600);
    await flush();
    // another device saves
    srv.meta = { ...srv.meta, savedRev: 5, savedAt: 9000 };
    srv.draft = null;
    useEditor.getState().moveBy([first()], 1, 0);
    await vi.advanceTimersByTimeAsync(1600);
    await flush();
    const s = useEditor.getState();
    expect(s.save).toMatchObject({ kind: 'conflict', reason: 'saved-elsewhere' });
    // keep my draft: stored with force, the next save replaces the other one
    await useEditor.getState().resolveConflict('keep-mine');
    await flush();
    expect(useEditor.getState().savedRev).toBe(5);
    expect(useEditor.getState().save.kind).toBe('unsaved');
    await useEditor.getState().saveNow();
    expect(useEditor.getState().save.kind).toBe('saved');
    expect(srv.meta.savedRev).toBe(6);
  });

  it('a local mirror ahead of the server is stored on open (§11.5)', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 2, 0);
    useEditor.getState().flushMirror();
    const mirrored = useEditor.getState().doc;
    // the tab dies before the autosave tick
    useEditor.setState({ id: null, doc: null });
    srv.calls = [];
    await useEditor.getState().open(ID);
    await flush();
    expect(useEditor.getState().doc).toEqual(mirrored);
    expect(srv.calls.some((c) => c.method === 'PUT')).toBe(true);
    expect(srv.draft).toEqual(mirrored);
  });

  it('a mirror whose base draft changed elsewhere asks (draft conflict)', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 2, 0);
    useEditor.getState().flushMirror();
    useEditor.setState({ id: null, doc: null });
    // another browser stored a different draft meanwhile
    srv.internalDraft = 7;
    srv.draft = { ...srv.saved, range: '7d' };
    await useEditor.getState().open(ID);
    expect(useEditor.getState().save).toMatchObject({ kind: 'conflict', reason: 'draft-elsewhere' });
    await useEditor.getState().resolveConflict('use-stored');
    expect(useEditor.getState().doc!.range).toBe('7d');
    expect(useEditor.getState().save.kind).toBe('unsaved');
    expect(localStorage.getItem(mirrorKey('admin', ID))).toBeNull();
  });

  it('discard returns to the saved version as an undoable step', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    await vi.advanceTimersByTimeAsync(1600);
    await flush();
    await useEditor.getState().discard();
    const s = useEditor.getState();
    expect(s.doc).toBe(s.saved);
    expect(s.dirty).toBe(false);
    expect(srv.draft).toBeNull();
    s.undo();
    expect(useEditor.getState().dirty).toBe(true);
  });

  it('a second Save while one runs waits for it instead of racing it (S1)', async () => {
    await useEditor.getState().open(ID);
    const real = globalThis.fetch as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', (u: string, i: RequestInit = {}) => (i.method === 'POST' ? new Promise<Response>((res) => setTimeout(() => res(real(u, i)), 300)) : real(u, i)));
    useEditor.getState().moveBy([first()], 1, 0);
    const a = useEditor.getState().saveNow();
    const b = useEditor.getState().saveNow();
    await vi.advanceTimersByTimeAsync(700);
    await Promise.all([a, b]);
    await flush();
    expect(srv.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/save'))).toHaveLength(1);
    expect(useEditor.getState().save.kind).toBe('saved');
    expect(srv.meta.savedRev).toBe(2);
  });

  it('no draft is stored while a Save runs; the edit made meanwhile is stored afterwards (S2)', async () => {
    await useEditor.getState().open(ID);
    const real = globalThis.fetch as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', (u: string, i: RequestInit = {}) => (i.method === 'POST' ? new Promise<Response>((res) => setTimeout(() => res(real(u, i)), 3000)) : real(u, i)));
    useEditor.getState().moveBy([first()], 1, 0);
    const p = useEditor.getState().saveNow();
    await flush();
    useEditor.getState().moveBy([first()], 1, 0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(srv.calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(useEditor.getState().save.kind).toBe('saving');
    await vi.advanceTimersByTimeAsync(1100);
    await p;
    await vi.advanceTimersByTimeAsync(1600);
    await flush();
    expect(useEditor.getState().save.kind).toBe('unsaved');
    expect(srv.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    expect(srv.calls.find((c) => c.method === 'PUT')!.body.baseDraftRev).toBe(0);
  });

  it('Save does nothing during a conflict and when the document is clean (S1, S7)', async () => {
    await useEditor.getState().open(ID);
    await useEditor.getState().saveNow();
    expect(srv.calls.some((c) => c.method === 'POST')).toBe(false);
    useEditor.getState().moveBy([first()], 1, 0);
    useEditor.setState({ save: { kind: 'conflict', reason: 'draft-elsewhere', at: 1 } });
    await useEditor.getState().saveNow();
    expect(srv.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('counts changes against the saved version (S12)', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    await useEditor.getState().saveNow();
    expect(useEditor.getState().changes).toBe(0);
    useEditor.getState().undo();
    expect(useEditor.getState().dirty).toBe(true);
    expect(useEditor.getState().changes).toBe(1);
    useEditor.getState().redo();
    expect(useEditor.getState().dirty).toBe(false);
    expect(useEditor.getState().changes).toBe(0);
  });

  it('a late version answer does not reopen a closed preview (S9)', async () => {
    await useEditor.getState().open(ID);
    const real = globalThis.fetch as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', (u: string, i: RequestInit = {}) =>
      String(u).includes('/versions/') ? new Promise<Response>((res) => setTimeout(() => res(new Response(JSON.stringify({ doc: srv.saved, savedAt: 1, rev: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })), 200)) : real(u, i),
    );
    const p = useEditor.getState().previewVersion(3);
    useEditor.getState().closeVersionPreview();
    await vi.advanceTimersByTimeAsync(300);
    await p;
    expect(useEditor.getState().versionPreview).toBeNull();
  });

  it('another user signing in drops the previous document and undo stack (SEC-2)', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    useAuth.getState().set({ user: null, csrf: null });
    expect(useEditor.getState().doc).not.toBeNull();
    useAuth.getState().set({ user: 'other', csrf: 'y' });
    expect(useEditor.getState().doc).toBeNull();
    expect(useEditor.getState().past).toHaveLength(0);
    expect(localStorage.getItem(mirrorKey('other', ID))).toBeNull();
    useAuth.getState().set({ user: 'admin', csrf: 'x' });
  });

  it('a remount keeps the draft and the undo stack; close clears them', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().moveBy([first()], 1, 0);
    const doc = useEditor.getState().doc;
    await useEditor.getState().open(ID);
    expect(useEditor.getState().doc).toBe(doc);
    expect(useEditor.getState().past).toHaveLength(1);
    useEditor.getState().close();
    expect(useEditor.getState().id).toBeNull();
    expect(useEditor.getState().past).toHaveLength(0);
  });

  it('operations are single named steps and keep the selection', async () => {
    await useEditor.getState().open(ID);
    const id = useEditor.getState().addWidget('sys.ram')!;
    expect(id).toBeTruthy();
    expect(useEditor.getState().selection.items).toEqual([id]);
    useEditor.getState().duplicateItems([id]);
    expect(useEditor.getState().selection.items).toHaveLength(1);
    expect(useEditor.getState().past.map((p) => p.name)).toHaveLength(2);
    useEditor.getState().undo();
    expect(useEditor.getState().selection.items).toEqual([id]);
    useEditor.getState().updateDesign({ radius: 3 }, { coalesceKey: 'r' });
    useEditor.getState().updateDesign({ radius: 4 }, { coalesceKey: 'r' });
    expect(useEditor.getState().past).toHaveLength(2);
    void lookup;
  });

  it('preset toasts are keyed, so the next preset replaces them instead of stacking', async () => {
    await useEditor.getState().open(ID);
    useEditor.getState().updateWidget(first(), { appearance: { accent: 'role:primary' } });
    vi.mocked(toast).mockClear();
    useEditor.getState().applyPreset('aurora');
    useEditor.getState().applyPreset('cyber-blue');
    const keys = vi.mocked(toast).mock.calls.map(([x]) => x.key);
    expect(keys).toEqual(['cd-preset-applied', 'cd-color-overrides', 'cd-preset-applied', 'cd-color-overrides']);
  });
});
