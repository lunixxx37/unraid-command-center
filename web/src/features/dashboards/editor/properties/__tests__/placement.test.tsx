// @vitest-environment jsdom
// Design › Background › Placement (spec §8.7 focal point and zoom): the "Background image" shortcut of the Dashboard
// panel opens Design mode on the Background tab; the placement preview is a 2D slider (keyboard nudge, drag = one
// undo step), anchor presets write the focal point with the anchor, X / Y fields and Reset position.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Background, DashboardDoc, DashboardMeta } from '../../../model/types';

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

type ImageBg = Extract<Background, { kind: 'image' }>;
type React = typeof import('react');
let React: React;
let act: React['act'];
let root: import('react-dom/client').Root;
let host: HTMLDivElement;
let store: typeof import('../../store');
let bgPos: typeof import('../../canvas/bgPosition');
let base: DashboardDoc;

const IMG: ImageBg = { kind: 'image', asset: 'a'.repeat(64), width: 1600, height: 900, fit: 'cover', position: 'center', dim: 55, blur: 0 };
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
  bgPos = await import('../../canvas/bgPosition');
  const { newDoc } = await import('../../../model/defaults');
  base = newDoc();
  base = { ...base, design: { ...base.design, background: IMG } };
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

function seed(bg: Background = IMG, mode: 'build' | 'design' = 'build') {
  const doc = { ...base, design: { ...base.design, background: bg } };
  store.useEditor.setState({ id: META.id, meta: META, saved: doc, doc, past: [], future: [], mode, device: 'desktop', preview: false, selection: { items: [], section: null, enteredGroup: null }, versionPreview: null, loading: false });
}

const image = (): ImageBg => store.useEditor.getState().doc!.design.background as ImageBg;
const slider = () => host.querySelector<HTMLElement>('[role="slider"][aria-roledescription="2D position"]')!;
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const key = (el: Element, k: string, shift = false) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true })));
const Ptr: typeof MouseEvent = (globalThis as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
const pointer = (el: Element, type: string, x: number, y: number) => act(async () => void el.dispatchEvent(new Ptr(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })));

async function openBackgroundTab() {
  await act(async () => seed());
  const b = button('Background image');
  expect(b, 'Background image button in the Dashboard panel').toBeTruthy();
  await act(async () => b!.click());
}

describe('Background image shortcut', () => {
  it('switches to Design mode on the Background tab', async () => {
    await openBackgroundTab();
    expect(store.useEditor.getState().mode).toBe('design');
    const tab = host.querySelector('[role="tab"][aria-selected="true"]');
    expect(tab?.textContent).toBe('Background');
    expect(host.textContent).toContain('Placement');
  });
});

describe('placement controls', () => {
  beforeEach(async () => {
    await openBackgroundTab();
  });

  it('labels the preview as a 2D slider with X / Y value text', () => {
    const s = slider();
    expect(s).toBeTruthy();
    expect(s.getAttribute('aria-label')).toBe('Focal point of the background image');
    expect(s.getAttribute('aria-valuetext')).toBe('X 50 %, Y 50 %');
    expect(s.tabIndex).toBe(0);
  });

  it('nudges the focal point with the arrow keys (Shift = 10 %) and writes the nearest anchor', async () => {
    await key(slider(), 'ArrowRight');
    expect(image()).toMatchObject({ focusX: 51, focusY: 50, position: 'center' });
    await key(slider(), 'ArrowDown', true);
    await key(slider(), 'ArrowDown', true);
    expect(image()).toMatchObject({ focusX: 51, focusY: 70, position: 'bottom' });
    expect(slider().getAttribute('aria-valuetext')).toBe('X 51 %, Y 70 %');
    // the anchor grid highlights nothing while the focal point is free
    expect(host.querySelector('[role="radiogroup"][aria-label="Image position"] [aria-checked="true"]')).toBeNull();
  });

  it('anchor presets write the focal point and the anchor; the anchor is highlighted', async () => {
    const tl = host.querySelector<HTMLButtonElement>('[role="radiogroup"][aria-label="Image position"] [aria-label="Top left"]')!;
    await act(async () => tl.click());
    expect(image()).toMatchObject({ focusX: 0, focusY: 0, position: 'top-left' });
    expect(host.querySelector('[role="radiogroup"][aria-label="Image position"] [aria-checked="true"]')?.getAttribute('aria-label')).toBe('Top left');
    expect(store.useEditor.getState().past.at(-1)?.name).toBe('Change background position');
  });

  it('Reset position returns to the centre with zoom 100', async () => {
    await act(async () => seed({ ...IMG, focusX: 12, focusY: 80, zoom: 180, position: 'bottom-left' }, 'design'));
    const reset = button('Reset position')!;
    expect(reset.disabled).toBe(false);
    await act(async () => reset.click());
    const bg = image();
    expect(bg.position).toBe('center');
    expect(bg.focusX).toBeUndefined();
    expect(bg.focusY).toBeUndefined();
    expect(bg.zoom).toBeUndefined();
    expect(button('Reset position')!.disabled).toBe(true);
  });

  it('takes the proportions of the canvas image box and scales tiles to the preview', async () => {
    // a stand-in for the editor canvas: a 1920 × 3000 sheet shown at editor zoom 50 % (960 × 1500 CSS px)
    const device = document.createElement('div');
    device.className = 'cdc-device';
    const box = document.createElement('div');
    box.className = 'cd-bg-img';
    box.style.setProperty('--cd-bg-z', '0.5');
    Object.defineProperty(box, 'offsetWidth', { configurable: true, value: 960 });
    Object.defineProperty(box, 'offsetHeight', { configurable: true, value: 1500 });
    device.appendChild(box);
    document.body.appendChild(device);
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('aria-roledescription') === '2D position' ? 192 : 0;
    });
    try {
      // a new image makes the preview look up the canvas box again
      await act(async () => seed({ ...IMG, asset: 'c'.repeat(64), fit: 'tile' }, 'design'));
      const s = slider();
      expect(s.style.aspectRatio).toBe('1920 / 3000');
      // 192 preview px for 1920 dashboard px: tiles at a tenth of their size
      expect(s.style.getPropertyValue('--cd-bg-z')).toBe('0.1');
    } finally {
      width.mockRestore();
      device.remove();
    }
  });

  it('a drag in the preview moves the image as one undo step per gesture', async () => {
    const s = slider();
    // 160 × 100 box, 1600 × 900 image (cover: 177.8 × 100): x overflows by 17.8 px, y fits exactly
    const rect = vi.spyOn(s, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, width: 160, height: 100, right: 160, bottom: 100, toJSON: () => ({}) } as DOMRect);
    const steps = store.useEditor.getState().past.length;
    await pointer(s, 'pointerdown', 50, 50);
    await pointer(s, 'pointermove', 46, 52);
    await pointer(s, 'pointermove', 41.11, 60);
    await pointer(s, 'pointerup', 41.11, 60);
    // moved left by 8.89 px = half the overflow: the focal point goes from 50 to 100; y cannot pan
    expect(image().focusX).toBeCloseTo(100, 0);
    expect(image().focusY).toBe(50);
    expect(image().position).toBe('right');
    expect(store.useEditor.getState().past.length).toBe(steps + 1);
    expect(store.useEditor.getState().past.at(-1)?.name).toBe('Move background image');
    // a second drag right away is its own undo step
    await pointer(s, 'pointerdown', 50, 50);
    await pointer(s, 'pointermove', 54, 50);
    await pointer(s, 'pointerup', 54, 50);
    expect(store.useEditor.getState().past.length).toBe(steps + 2);
    rect.mockRestore();
  });

  it('X / Y fields and the zoom slider write the image', async () => {
    expect(host.querySelector('input[aria-label="Focal point X"]')).toBeTruthy();
    expect(host.querySelector('input[aria-label="Focal point Y"]')).toBeTruthy();
    const zoom = () => host.querySelector<HTMLElement>('[role="slider"][aria-valuemax="400"]')!;
    expect(zoom().getAttribute('aria-valuemin')).toBe('100');
    await key(zoom(), 'ArrowRight');
    expect(image().zoom).toBe(105);
    expect(store.useEditor.getState().past.at(-1)?.name).toBe('Zoom background image');
    await act(async () => seed({ ...IMG, fit: 'contain' }, 'design'));
    expect(zoom().getAttribute('aria-valuemin')).toBe('25');
  });

  it('"Position on canvas" switches the overlay state on and off', async () => {
    const b = button('Position on canvas')!;
    await act(async () => b.click());
    expect(bgPos.useBgPositioner.getState().active).toBe(true);
    expect(button('Done positioning')?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => button('Done positioning')!.click());
    expect(bgPos.useBgPositioner.getState().active).toBe(false);
  });
});
