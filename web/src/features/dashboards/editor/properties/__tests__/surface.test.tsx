// @vitest-environment jsdom
// Widget surface (spec §5.6.4, §8.5): Design › Style › Widget surface writes the dashboard-wide widget opacity and
// frosted glass (one undo step per drag, the default stored as an absent key, reset to the preset), shows the
// glass and legibility notes, and Appearance › Opacity of a widget shows the inherited dashboard value.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Background, DashboardDoc, DashboardMeta, Design, GroupItem, WidgetItem } from '../../../model/types';

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async () => [], post: async () => ({}), put: async () => ({}), del: async () => ({}) },
}));

type React = typeof import('react');
let React: React;
let act: React['act'];
let root: import('react-dom/client').Root;
let host: HTMLDivElement;
let store: typeof import('../../store');
let base: DashboardDoc;

const WID = 'w_000000000000000000000001';
const IMG: Background = { kind: 'image', asset: 'a'.repeat(64), width: 1600, height: 900, fit: 'cover', position: 'center', dim: 30, blur: 0 };
const META: DashboardMeta = { id: 'd_000000000000000000000001', name: 'Test', isDefault: false, savedRev: 1, draftRev: 0, hasDraft: false, created: 0, savedAt: 0, draftAt: null };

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
  React = await import('react');
  act = React.act;
  store = await import('../../store');
  const { newDoc } = await import('../../../model/defaults');
  base = newDoc();
  base.sections[0].items = [{ kind: 'widget', id: WID, type: 'sys.ram', title: null, settings: {} } as WidgetItem];
  base.layouts.desktop[WID] = { x: 0, y: 0, w: 4, h: 3 };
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
});

function seed(design: Partial<Design> = {}, mode: 'build' | 'design' = 'design', opacity?: number) {
  const doc: DashboardDoc = {
    ...base,
    design: { ...base.design, ...design },
    sections: base.sections.map((s) => ({ ...s, items: s.items.map((it) => (opacity === undefined ? it : { ...it, appearance: { opacity } })) })),
  };
  store.useEditor.setState({
    id: META.id,
    meta: META,
    saved: doc,
    doc,
    past: [],
    future: [],
    coalesce: null,
    mode,
    device: 'desktop',
    preview: false,
    selection: { items: mode === 'build' ? [WID] : [], section: null, enteredGroup: null },
    versionPreview: null,
    loading: false,
  });
}

const design = () => store.useEditor.getState().doc!.design;
const appearance = () => (store.useEditor.getState().doc!.sections[0].items[0] as WidgetItem).appearance;
const tab = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent?.trim() === text);
/** The slider whose row label starts with `label` (the label carries " (modified)" for screen readers). */
const slider = (label: string) =>
  [...host.querySelectorAll<HTMLElement>('[role="slider"]')].find((s) => {
    const id = s.getAttribute('aria-labelledby');
    return !!id && !!document.getElementById(id)?.textContent?.startsWith(label);
  });
const resetButton = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="Reset ${label} to default"]`);
const key = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));

async function openStyle(d: Partial<Design> = {}) {
  await act(async () => seed(d));
  await act(async () => tab('Style')!.click());
  expect(host.textContent).toContain('Widget surface');
}

describe('Design › Style › Widget surface', () => {
  it('shows 100 % and Off for a design without the keys', async () => {
    await openStyle();
    expect(slider('Widget opacity')!.getAttribute('aria-valuenow')).toBe('100');
    expect(slider('Frosted glass')!.getAttribute('aria-valuetext')).toBe('Off');
    expect(resetButton('Widget opacity')).toBeNull();
    expect(resetButton('Frosted glass')).toBeNull();
  });

  it('writes the widget opacity, one undo step per drag, and stores 100 % as an absent key', async () => {
    await openStyle();
    const s = slider('Widget opacity')!;
    await key(s, 'ArrowLeft');
    await key(s, 'ArrowLeft');
    await key(s, 'ArrowLeft');
    expect(design().surfaceOpacity).toBe(85);
    expect(store.useEditor.getState().past).toHaveLength(1);
    expect(slider('Widget opacity')!.getAttribute('aria-valuenow')).toBe('85');
    expect(resetButton('Widget opacity')).toBeTruthy();
    await act(async () => store.useEditor.getState().undo());
    expect('surfaceOpacity' in design()).toBe(false);
    await openStyle({ surfaceOpacity: 50 });
    await key(slider('Widget opacity')!, 'End');
    expect('surfaceOpacity' in design()).toBe(false);
  });

  it('writes frosted glass in 2 px steps, 0 as an absent key', async () => {
    await openStyle({ surfaceOpacity: 70 });
    const s = slider('Frosted glass')!;
    await key(s, 'ArrowRight');
    await key(s, 'ArrowRight');
    expect(design().glass).toBe(4);
    expect(slider('Frosted glass')!.getAttribute('aria-valuetext')).toBe('4 px');
    expect(store.useEditor.getState().past).toHaveLength(1);
    await key(slider('Frosted glass')!, 'Home');
    expect('glass' in design()).toBe(false);
  });

  it('marks edited values and resets them to the preset', async () => {
    await openStyle({ surfaceOpacity: 60, glass: 8 });
    expect(resetButton('Widget opacity')).toBeTruthy();
    await act(async () => resetButton('Widget opacity')!.click());
    expect('surfaceOpacity' in design()).toBe(false);
    expect(resetButton('Widget opacity')).toBeNull();
    await act(async () => resetButton('Frosted glass')!.click());
    expect('glass' in design()).toBe(false);
    expect(store.useEditor.getState().past).toHaveLength(2);
  });

  it('an explicit default equals the preset (no modified dot)', async () => {
    await openStyle({ surfaceOpacity: 100, glass: 0 });
    expect(resetButton('Widget opacity')).toBeNull();
    expect(resetButton('Frosted glass')).toBeNull();
  });

  it('hints that glass needs a see-through surface', async () => {
    await openStyle({ glass: 6 });
    expect(host.textContent).toContain('Glass shows only on widgets below 100 % opacity.');
    await openStyle({ glass: 6, surfaceOpacity: 80 });
    expect(host.textContent).not.toContain('Glass shows only on widgets below 100 % opacity.');
  });

  it('warns about legibility at low opacity over an image only', async () => {
    const msg = 'Low opacity over a busy image can hurt legibility; frosted glass helps.';
    await openStyle({ surfaceOpacity: 40 });
    expect(host.textContent).not.toContain(msg);
    await openStyle({ surfaceOpacity: 40, background: IMG });
    expect(host.textContent).toContain(msg);
    await openStyle({ surfaceOpacity: 60, background: IMG });
    expect(host.textContent).not.toContain(msg);
  });
});

describe('Appearance › Opacity follows the dashboard', () => {
  async function openAppearance(d: Partial<Design>, opacity?: number) {
    await act(async () => seed(d, 'build', opacity));
    await act(async () => tab('Appearance')!.click());
  }

  it('shows the inherited dashboard value without an own value', async () => {
    await openAppearance({ surfaceOpacity: 70 });
    expect(slider('Opacity')!.getAttribute('aria-valuenow')).toBe('70');
    expect(host.textContent).toContain('Follows the dashboard: 70 %');
    expect(resetButton('Opacity')).toBeNull();
  });

  it('writes an own value and resets it to follow the dashboard again', async () => {
    await openAppearance({ surfaceOpacity: 70 });
    await key(slider('Opacity')!, 'ArrowRight');
    expect(appearance()?.opacity).toBe(75);
    expect(host.textContent).not.toContain('Follows the dashboard');
    await act(async () => resetButton('Opacity')!.click());
    expect(appearance()?.opacity).toBeUndefined();
    expect(host.textContent).toContain('Follows the dashboard: 70 %');
  });

  it('keeps an explicit 100 % when the dashboard is see-through', async () => {
    await openAppearance({ surfaceOpacity: 70 });
    await key(slider('Opacity')!, 'End');
    expect(appearance()?.opacity).toBe(100);
  });

  it('dragging back to the dashboard value removes the override', async () => {
    await openAppearance({ surfaceOpacity: 70 }, 65);
    expect(slider('Opacity')!.getAttribute('aria-valuenow')).toBe('65');
    await key(slider('Opacity')!, 'ArrowRight');
    expect(appearance()?.opacity).toBeUndefined();
  });

  it('a fully opaque dashboard behaves as before (100 % = no override)', async () => {
    await openAppearance({});
    expect(slider('Opacity')!.getAttribute('aria-valuenow')).toBe('100');
    await key(slider('Opacity')!, 'ArrowLeft');
    expect(appearance()?.opacity).toBe(95);
    await key(slider('Opacity')!, 'End');
    expect(appearance()?.opacity).toBeUndefined();
  });
});

describe('Appearance › Opacity of a group member follows the group', () => {
  const GID = 'g_000000000000000000000001';
  const M1 = 'w_000000000000000000000011';
  const M2 = 'w_000000000000000000000012';
  const member = (id: string) => (store.useEditor.getState().doc!.sections[0].items[0] as GroupItem).members.find((m) => m.id === id)!;

  async function openMember(groupOpacity: number | undefined, select: string[] = [M1], own?: number) {
    const group: GroupItem = {
      kind: 'group',
      id: GID,
      ...(groupOpacity === undefined ? {} : { appearance: { opacity: groupOpacity } }),
      members: [
        { kind: 'widget', id: M1, type: 'sys.ram', title: null, settings: {}, ...(own === undefined ? {} : { appearance: { opacity: own } }) } as WidgetItem,
        { kind: 'widget', id: M2, type: 'sys.cpu', title: null, settings: {} } as WidgetItem,
      ],
    };
    const doc: DashboardDoc = {
      ...base,
      design: { ...base.design, surfaceOpacity: 60 },
      sections: base.sections.map((s, i) => (i === 0 ? { ...s, items: [group] } : s)),
      layouts: { ...base.layouts, desktop: { [GID]: { x: 0, y: 0, w: 8, h: 4 }, [M1]: { x: 0, y: 0, w: 4, h: 4 }, [M2]: { x: 4, y: 0, w: 4, h: 4 } } },
    };
    await act(async () => {
      seed();
      store.useEditor.setState({ saved: doc, doc, mode: 'build', selection: { items: select, section: null, enteredGroup: GID } });
    });
    await act(async () => tab('Appearance')!.click());
  }

  it('shows the group value, not the dashboard value', async () => {
    await openMember(40);
    expect(slider('Opacity')!.getAttribute('aria-valuenow')).toBe('40');
    expect(host.textContent).toContain('Follows the group: 40 %');
    expect(host.textContent).not.toContain('Follows the dashboard');
  });

  it('can pin a member to the dashboard value against its group', async () => {
    await openMember(40, [M1], 55);
    await key(slider('Opacity')!, 'ArrowRight');
    expect(member(M1).appearance?.opacity).toBe(60);
    await key(slider('Opacity')!, 'ArrowLeft');
    await key(slider('Opacity')!, 'ArrowLeft');
    await key(slider('Opacity')!, 'ArrowLeft');
    await key(slider('Opacity')!, 'ArrowLeft');
    // back at the group's own value: the member follows the group again
    expect(member(M1).appearance?.opacity).toBeUndefined();
  });

  it('follows the dashboard when the group has no opacity', async () => {
    await openMember(undefined);
    expect(host.textContent).toContain('Follows the dashboard: 60 %');
  });

  it('a multi-selection of members uses the group value per member', async () => {
    await openMember(40, [M1, M2]);
    expect(host.textContent).toContain('Follows the group: 40 %');
    await key(slider('Opacity')!, 'ArrowRight');
    expect(member(M1).appearance?.opacity).toBe(45);
    expect(member(M2).appearance?.opacity).toBe(45);
  });
});
