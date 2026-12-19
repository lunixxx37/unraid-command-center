// @vitest-environment jsdom
// Canvas smoke test: the stage renders the sheet with the editor bindings, items become focusable groups with a
// descriptive name and one tab stop, the footer reports counts, the empty canvas block appears for a blank
// dashboard, and the keyboard helpers move, grab / drop (one undo step) and cancel with announcements.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (p: string) => (p.startsWith('/sources') ? [] : {}), post: async () => ({}), put: async () => ({}), del: async () => ({}) },
}));

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { newDoc } from '../../../model/defaults';
import type { DashboardDoc, WidgetItem } from '../../../model/types';
import { useEditor } from '../../store';
import { Canvas } from '../Canvas';
import { canvasEscape, cancelGrab, dropGrab, grabSelection, moveSelection, resizeSelection } from '../keyboard';
import { useCanvasView } from '../view';

const w = (id: string): WidgetItem => ({ kind: 'widget', id, type: 'test.unknown', title: null, settings: {} });

function twoWidgets(): DashboardDoc {
  const doc = newDoc();
  doc.autoArrange = false;
  doc.sections[0] = { ...doc.sections[0], title: 'Network', headerStyle: 'rule', items: [w('w_a'), w('w_b')] };
  doc.layouts.desktop = { w_a: { x: 0, y: 0, w: 3, h: 2 }, w_b: { x: 6, y: 0, w: 3, h: 2 } };
  return doc;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function load(doc: DashboardDoc) {
  useEditor.setState({
    id: 'd_0123456789abcdef01234567',
    meta: { id: 'd_0123456789abcdef01234567', name: 'Test', isDefault: false, savedRev: 1, draftRev: 0, hasDraft: false, created: 1, savedAt: 1, draftAt: null },
    doc,
    saved: doc,
    past: [],
    future: [],
    selection: { items: [], section: null, enteredGroup: null },
    device: 'desktop',
    mode: 'build',
    preview: false,
    versionPreview: null,
    dragType: null,
  });
  useCanvasView.setState({ grab: null, op: null, hover: null });
}

function mount() {
  host = document.createElement('div');
  host.style.width = '1200px';
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <MemoryRouter>
        <Canvas />
      </MemoryRouter>,
    );
  });
  return host;
}

beforeAll(() => {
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
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('Canvas', () => {
  it('renders the stage, the sheet and accessible items with one tab stop', () => {
    load(twoWidgets());
    const el = mount();
    const stage = el.querySelector('[role="application"]');
    expect(stage?.getAttribute('aria-label')).toBe('Dashboard canvas');
    expect(el.querySelector('.cd-root.cdc-sheet')).not.toBeNull();
    const items = [...el.querySelectorAll<HTMLElement>('.cd-item-inner[data-cd-id]')];
    expect(items).toHaveLength(2);
    for (const it of items) expect(it.getAttribute('role')).toBe('group');
    expect(items.find((x) => x.dataset.cdId === 'w_a')?.getAttribute('aria-label')).toContain('column 1 to 3, row 1 to 2, section Network');
    expect(items.filter((x) => x.tabIndex === 0)).toHaveLength(1);
    expect(el.querySelector('.cdc-foot')?.textContent).toContain('2 widgets');
    expect(el.querySelector('.cdc-ruler')).not.toBeNull();
  });

  it('shows the empty canvas block for a new blank dashboard', () => {
    load(newDoc());
    const el = mount();
    const block = el.querySelector('.cdc-empty');
    expect(block?.textContent).toContain('Drag a widget here');
    expect(el.querySelector('.cdc-stage')?.hasAttribute('data-blank')).toBe(true);
  });

  it('moves and resizes by keyboard with announcements', () => {
    load(twoWidgets());
    mount();
    act(() => useEditor.getState().select(['w_a']));
    act(() => {
      moveSelection(1, 0);
    });
    expect(useEditor.getState().doc!.layouts.desktop.w_a.x).toBe(1);
    expect(useCanvasView.getState().announcement.text).toContain('Moved to column 2, row 1.');
    act(() => {
      resizeSelection(1, 0);
    });
    expect(useEditor.getState().doc!.layouts.desktop.w_a.w).toBe(4);
    expect(useCanvasView.getState().announcement.text).toContain('Resized to 4 by 2.');
  });

  it('grabs, moves on a preview and drops as one undo step; Esc cancels', () => {
    load(twoWidgets());
    mount();
    act(() => useEditor.getState().select(['w_a']));
    const before = useEditor.getState().doc;
    const steps = useEditor.getState().past.length;
    act(() => {
      grabSelection();
    });
    expect(useCanvasView.getState().announcement.text).toContain('Grabbed');
    act(() => {
      moveSelection(0, 1);
      moveSelection(0, 1);
    });
    // the store is untouched while grabbed; the canvas shows the preview
    expect(useEditor.getState().doc).toBe(before);
    expect(useCanvasView.getState().grab?.doc.layouts.desktop.w_a.y).toBe(2);
    act(() => {
      dropGrab();
    });
    expect(useEditor.getState().doc!.layouts.desktop.w_a.y).toBe(2);
    expect(useEditor.getState().past.length).toBe(steps + 1);

    const mid = useEditor.getState().doc;
    act(() => {
      grabSelection();
      moveSelection(1, 0);
      cancelGrab();
    });
    expect(useEditor.getState().doc).toBe(mid);
    expect(useCanvasView.getState().announcement.text).toContain('Move cancelled.');
  });

  it('Esc clears the selection', () => {
    load(twoWidgets());
    mount();
    act(() => useEditor.getState().select(['w_a', 'w_b']));
    let handled = false;
    act(() => {
      handled = canvasEscape();
    });
    expect(handled).toBe(true);
    expect(useEditor.getState().selection.items).toEqual([]);
    expect(canvasEscape()).toBe(false);
  });
});
