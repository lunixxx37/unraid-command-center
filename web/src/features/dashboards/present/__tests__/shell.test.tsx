// @vitest-environment jsdom
// PresentationShell: owns the window while mounted (shell state, html attributes, live pause), loads saved
// documents, rotates with the keyboard, consumes shell keys and cleans up on exit and on unmount.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DashboardDoc } from '../../model/types';

const state = vi.hoisted(() => ({ docs: {} as Record<string, unknown>, gets: [] as string[], alerts: undefined as unknown }));

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: (topic: string) => (topic === 'alerts' && state.alerts ? { data: state.alerts, ts: 1 } : { data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (path: string) => (path.startsWith('/sources') ? [] : {}), post: async () => ({}), put: async () => ({}), del: async () => ({}) },
}));
vi.mock('../../client', async (orig) => ({
  ...(await orig<typeof import('../../client')>()),
  dashboardsClient: {
    get: async (id: string) => {
      state.gets.push(id);
      const doc = state.docs[id];
      if (!doc) throw Object.assign(new Error('not found'), { status: 404 });
      return { meta: { id, name: `Board ${id}`, isDefault: false, savedRev: 1, draftRev: 0, hasDraft: false, created: 0, savedAt: 0, draftAt: null }, saved: doc, draft: null };
    },
    getPrefs: async () => ({ rotation: { ids: [], intervalS: 15 }, customPresets: [] }),
  },
}));
vi.mock('../../summary', () => ({
  useDashboardSummary: () => ({ items: null, loading: false, error: null, ts: 0, refresh: async () => undefined }),
}));

type Mods = {
  React: typeof import('react');
  act: typeof import('react').act;
  client: typeof import('react-dom/client');
  router: typeof import('react-router');
  Shell: typeof import('../PresentationShell').PresentationShell;
  newDoc: typeof import('../../model/defaults').newDoc;
  shell: typeof import('@/shell/shellStore');
  live: typeof import('@/lib/live');
  overlay: typeof import('@/components/ui/overlay');
};
let m: Mods;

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
  const React = await import('react');
  m = {
    React,
    act: React.act,
    client: await import('react-dom/client'),
    router: await import('react-router'),
    Shell: (await import('../PresentationShell')).PresentationShell,
    newDoc: (await import('../../model/defaults')).newDoc,
    shell: await import('@/shell/shellStore'),
    live: await import('@/lib/live'),
    overlay: await import('@/components/ui/overlay'),
  };
});

let root: import('react-dom/client').Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  m.act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  state.docs = {};
  state.gets = [];
  state.alerts = undefined;
});

const flush = async () => {
  for (let i = 0; i < 5; i++) await m.act(async () => new Promise((r) => setTimeout(r, 0)));
};

function doc(): DashboardDoc {
  const d = m.newDoc();
  d.presentation = { scale: '100', clock: 'time', clockPos: 'top-right' };
  return d;
}

async function mount(props: Partial<import('../PresentationShell').PresentationShellProps> & { startId: string }) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = m.client.createRoot(host);
  const onExit = vi.fn();
  await m.act(async () => {
    root!.render(m.React.createElement(m.router.MemoryRouter, null, m.React.createElement(m.Shell, { ids: [props.startId], rotate: false, onExit, ...props })));
  });
  await flush();
  return onExit;
}

const key = (k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  window.dispatchEvent(e);
  return e;
};

describe('PresentationShell', () => {
  it('owns the window while mounted and cleans up on unmount', async () => {
    state.docs.d_a = doc();
    m.live.setPaused(true);
    await mount({ startId: 'd_a' });
    const html = document.documentElement;
    expect(m.shell.useShell.getState().presenting).toBe(true);
    expect(html.hasAttribute('data-cd-present')).toBe(true);
    expect(html.style.getPropertyValue('--cd-root-px')).toMatch(/^\d+(\.5)?px$/);
    expect(m.live.useLiveMeta.getState().state).not.toBe('paused');
    expect(document.querySelector('.cd-pr-layer[data-state="current"] .cd-root')).not.toBeNull();
    expect(document.querySelector('.cd-pr-name')?.textContent).toBe('Board d_a');
    expect(document.querySelector('.cd-pr-clock')).not.toBeNull();
    // one dashboard: no rotation controls
    expect(document.querySelector('.cd-pr-dots')).toBeNull();

    m.act(() => root?.unmount());
    root = null;
    expect(m.shell.useShell.getState().presenting).toBe(false);
    expect(html.hasAttribute('data-cd-present')).toBe(false);
    expect(html.style.getPropertyValue('--cd-root-px')).toBe('');
    expect(m.live.useLiveMeta.getState().state).toBe('paused');
    m.live.setPaused(false);
  });

  it('moves the dashboard below the critical alert banner instead of covering it', async () => {
    state.docs.d_a = doc();
    state.alerts = [{ id: 'a1', level: 'crit', title: 'Disk 3 failed', subject: 'sdc', started: Date.now() - 60000 }];
    await mount({ startId: 'd_a' });
    expect(document.querySelector('.cd-pr-alert')?.textContent).toContain('Disk 3 failed');
    expect(document.querySelector('.cd-pr-stage')?.getAttribute('data-banner')).toBe('1');
  });

  it('drops toasts while presenting, including those already shown', async () => {
    state.docs.d_a = doc();
    const toastsHost = document.createElement('div');
    document.body.appendChild(toastsHost);
    const toastsRoot = m.client.createRoot(toastsHost);
    await m.act(async () => toastsRoot.render(m.React.createElement(m.overlay.Toasts)));
    await m.act(async () => {
      m.overlay.toast({ title: 'Before' });
    });
    expect(document.body.textContent).toContain('Before');
    await mount({ startId: 'd_a' });
    expect(document.body.textContent).not.toContain('Before');
    let id = 0;
    await m.act(async () => {
      id = m.overlay.toast({ title: 'During' });
    });
    expect(id).toBe(-1);
    expect(document.body.textContent).not.toContain('During');
    m.act(() => root?.unmount());
    root = null;
    // not queued: nothing appears after the presentation ends
    expect(document.body.textContent).not.toContain('During');
    await m.act(async () => {
      m.overlay.toast({ title: 'After' });
    });
    expect(document.body.textContent).toContain('After');
    m.act(() => toastsRoot.unmount());
    toastsHost.remove();
  });

  it('shows the editor draft with a Draft tag and does not load the saved version', async () => {
    await mount({ startId: 'd_x', fromEditorDraft: doc() });
    expect(state.gets).not.toContain('d_x');
    expect(document.querySelector('.cd-pr-tag')).not.toBeNull();
    expect(document.querySelector('.cd-pr-layer[data-state="current"]')).not.toBeNull();
  });

  it('rotates with the keyboard and consumes shell keys', async () => {
    state.docs.d_a = doc();
    state.docs.d_b = doc();
    state.docs.d_c = doc();
    await mount({ startId: 'd_a', ids: ['d_a', 'd_b', 'd_c'] });
    expect(document.querySelectorAll('.cd-pr-dot')).toHaveLength(3);
    await m.act(async () => void key('ArrowRight'));
    await flush();
    expect(document.querySelector('.cd-pr-name')?.textContent).toBe('Board d_b');
    await m.act(async () => void key('3'));
    await flush();
    expect(document.querySelector('.cd-pr-name')?.textContent).toBe('Board d_c');
    await m.act(async () => void key('ArrowLeft'));
    await flush();
    expect(document.querySelector('.cd-pr-name')?.textContent).toBe('Board d_b');
    // Space resumes the (initially paused) rotation
    expect(document.querySelector('.cd-pr-progress')?.getAttribute('data-paused')).toBe('1');
    const sp = await m.act(async () => key(' '));
    expect(sp.defaultPrevented).toBe(true);
    expect(document.querySelector('.cd-pr-progress')?.getAttribute('data-paused')).toBeNull();
    // shell keys never reach the shell's bubble listener
    const seen: string[] = [];
    const bubble = (e: KeyboardEvent) => seen.push(e.key);
    window.addEventListener('keydown', bubble);
    await m.act(async () => {
      key('p');
      key('t');
      key('5');
    });
    window.removeEventListener('keydown', bubble);
    expect(seen).toEqual([]);
  });

  it('keeps the pre-mounted dashboard mounted through the switch (PERF-2)', async () => {
    state.docs.d_a = doc();
    state.docs.d_b = doc();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await mount({ startId: 'd_a', ids: ['d_a', 'd_b'], rotate: true });
      // interval 15 s (prefs): the next dashboard is pre-mounted 2 s before the switch
      await m.act(async () => void (await vi.advanceTimersByTimeAsync(13_500)));
      const pre = document.querySelector<HTMLElement>('.cd-pr-layer[data-state="preload"]');
      expect(pre).not.toBeNull();
      await m.act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
      await m.act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(document.querySelector('.cd-pr-name')?.textContent).toBe('Board d_b');
      expect(pre!.isConnected).toBe(true);
      expect(pre!.getAttribute('data-state')).toBe('current');
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips a dashboard that cannot be loaded', async () => {
    state.docs.d_a = doc();
    await mount({ startId: 'd_gone', ids: ['d_gone', 'd_a'] });
    expect(document.querySelector('.cd-pr-name')?.textContent).toBe('Board d_a');
  });

  it('shows an error with Exit when nothing can be loaded', async () => {
    const onExit = await mount({ startId: 'd_gone' });
    expect(document.querySelector('.cd-pr-center')).not.toBeNull();
    await m.act(async () => void key('Escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('exits with Esc in the window', async () => {
    state.docs.d_a = doc();
    const onExit = await mount({ startId: 'd_a' });
    const e = await m.act(async () => key('Escape'));
    expect(e.defaultPrevented).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
