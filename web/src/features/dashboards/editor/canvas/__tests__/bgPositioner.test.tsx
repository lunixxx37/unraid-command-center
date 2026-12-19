// @vitest-environment jsdom
// On-canvas positioning of the background image (spec §8.7): the overlay appears over the sheet only in Design mode
// with an image background, blocks the widgets below, moves the image with the pointer as one undo step per drag,
// nudges with the arrow keys, zooms with Ctrl + wheel, and Esc / Enter close it first without leaving Design mode.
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
import type { Background, DashboardDoc, WidgetItem } from '../../../model/types';
import { useEditor } from '../../store';
import { runEscapeLayers } from '../../keyboard';
import { Canvas } from '../Canvas';
import { focusMark, measureGeometry } from '../BackgroundPositioner';
import { startBgPositioning, useBgPositioner } from '../bgPosition';

type ImageBg = Extract<Background, { kind: 'image' }>;
const IMG: ImageBg = { kind: 'image', asset: 'b'.repeat(64), width: 1600, height: 900, fit: 'cover', position: 'center', dim: 55, blur: 0 };

function docWith(bg: Background): DashboardDoc {
  const doc = newDoc();
  doc.autoArrange = false;
  const w: WidgetItem = { kind: 'widget', id: 'w_a', type: 'test.unknown', title: null, settings: {} };
  doc.sections[0] = { ...doc.sections[0], items: [w] };
  doc.layouts.desktop = { w_a: { x: 0, y: 0, w: 3, h: 2 } };
  return { ...doc, design: { ...doc.design, background: bg } };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function load(bg: Background = IMG, mode: 'build' | 'design' = 'design') {
  const doc = docWith(bg);
  useEditor.setState({
    id: 'd_0123456789abcdef01234567',
    meta: { id: 'd_0123456789abcdef01234567', name: 'Test', isDefault: false, savedRev: 1, draftRev: 0, hasDraft: false, created: 1, savedAt: 1, draftAt: null },
    doc,
    saved: doc,
    past: [],
    future: [],
    selection: { items: [], section: null, enteredGroup: null },
    device: 'desktop',
    mode,
    preview: false,
    versionPreview: null,
    dragType: null,
  });
  useBgPositioner.setState({ active: false });
}

function mount() {
  host = document.createElement('div');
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

const overlay = () => host!.querySelector<HTMLElement>('.cdc-bgpos');
const image = () => useEditor.getState().doc!.design.background as ImageBg;
const Ptr: typeof MouseEvent = (globalThis as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
const pointer = (el: Element, type: string, x: number, y: number) => act(() => void el.dispatchEvent(new Ptr(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })));
const key = (el: Element, k: string, shift = false) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true })));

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
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('background positioning overlay', () => {
  it('appears over the sheet only while switched on in Design mode with an image', () => {
    load();
    mount();
    expect(overlay()).toBeNull();
    act(() => startBgPositioning());
    const el = overlay();
    expect(el).not.toBeNull();
    // part of the device frame, next to the sheet, marked as canvas UI owning its keys
    expect(el!.parentElement?.classList.contains('cdc-device')).toBe(true);
    expect(el!.hasAttribute('data-cdc-ui')).toBe(true);
    expect(el!.hasAttribute('data-cc-keys')).toBe(true);
    expect(el!.getAttribute('aria-valuetext')).toBe('X 50 %, Y 50 %');
    expect(el!.textContent).toContain('X 50 % · Y 50 % · 100 %');
    expect(document.activeElement).toBe(el);
    // leaving Design mode switches it off
    act(() => useEditor.getState().setMode('build'));
    expect(overlay()).toBeNull();
    expect(useBgPositioner.getState().active).toBe(false);
  });

  it('is not shown without an image background or in Preview', () => {
    load({ kind: 'solid' });
    mount();
    act(() => startBgPositioning());
    expect(overlay()).toBeNull();
    act(() => {
      useEditor.setState({ doc: docWith(IMG) });
      startBgPositioning();
      useEditor.setState({ preview: true });
    });
    expect(overlay()).toBeNull();
  });

  it('blocks widget interaction: a press on the overlay neither selects nor starts a widget drag', () => {
    load();
    const h = mount();
    act(() => startBgPositioning());
    const el = overlay()!;
    // the overlay is a sibling after the sheet (painted above it, z-index 4 above the chrome layer in canvas.css)
    expect(el.previousElementSibling?.classList.contains('cdc-sheet')).toBe(true);
    const stagePresses = vi.fn();
    h.querySelector('.cdc-stage')!.addEventListener('pointerdown', stagePresses);
    pointer(el, 'pointerdown', 10, 10);
    pointer(el, 'pointerup', 10, 10);
    // the press stays on the overlay: it is canvas UI (data-cdc-ui), so the stage's selection / marquee code skips it
    expect(stagePresses).toHaveBeenCalledTimes(1);
    expect(useEditor.getState().selection.items).toEqual([]);
    expect(useEditor.getState().selection.section).toBeNull();
    expect(useEditor.getState().mode).toBe('design');
  });

  it('moves the image with the pointer, one undo step per drag', () => {
    load();
    const el0 = mount();
    act(() => startBgPositioning());
    const box = el0.querySelector<HTMLElement>('.cd-bg-img') ?? el0.querySelector<HTMLElement>('.cdc-sheet')!;
    // an 800 × 800 box on screen with a 1600 × 900 image: cover 1422 × 800, x overflows by 622 px
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, width: 800, height: 800, right: 800, bottom: 800, toJSON: () => ({}) } as DOMRect);
    const steps = useEditor.getState().past.length;
    const el = overlay()!;
    pointer(el, 'pointerdown', 400, 400);
    pointer(el, 'pointermove', 450, 420);
    pointer(el, 'pointermove', 500, 440);
    pointer(el, 'pointerup', 500, 440);
    const bg = image();
    // dragged right by 100 px: 100 / 622 of the travel → the focal point moves left by 16.08 %
    expect(bg.focusX).toBeCloseTo(50 + (100 * 100) / (800 - (1600 * 800) / 900), 1);
    expect(bg.focusY).toBe(50);
    expect(bg.position).toBe('center');
    expect(useEditor.getState().past.length).toBe(steps + 1);
    pointer(el, 'pointerdown', 400, 400);
    pointer(el, 'pointermove', 100, 400);
    pointer(el, 'pointerup', 100, 400);
    expect(useEditor.getState().past.length).toBe(steps + 2);
    expect(image().position).toBe('right');
  });

  it('nudges with the arrow keys and zooms with Ctrl + wheel only', () => {
    load();
    mount();
    act(() => startBgPositioning());
    const el = overlay()!;
    key(el, 'ArrowLeft');
    key(el, 'ArrowUp', true);
    expect(image()).toMatchObject({ focusX: 49, focusY: 40 });
    // plain wheel scrolls the canvas: no zoom
    act(() => void el.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })));
    expect(image().zoom).toBeUndefined();
    const ev = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void el.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    expect(image().zoom).toBe(110);
    // the canvas zoom did not react to that wheel
    expect(useEditor.getState().zoom).not.toBe(1.1);
    expect(overlay()!.textContent).toContain('110 %');
  });

  it('Esc and Enter close the overlay first and stay in Design mode', () => {
    load();
    mount();
    act(() => startBgPositioning());
    key(overlay()!, 'Escape');
    expect(overlay()).toBeNull();
    expect(useEditor.getState().mode).toBe('design');
    act(() => startBgPositioning());
    key(overlay()!, 'Enter');
    expect(overlay()).toBeNull();
    // with focus elsewhere the editor's Esc runs the escape layers: the overlay is the innermost one
    act(() => startBgPositioning());
    let handled = false;
    act(() => {
      handled = runEscapeLayers();
    });
    expect(handled).toBe(true);
    expect(overlay()).toBeNull();
    expect(useEditor.getState().mode).toBe('design');
    expect(runEscapeLayers()).toBe(false);
  });

  it('keeps one drag one undo step when the pointer pauses mid-drag', () => {
    load();
    const el0 = mount();
    act(() => startBgPositioning());
    const box = el0.querySelector<HTMLElement>('.cd-bg-img') ?? el0.querySelector<HTMLElement>('.cdc-sheet')!;
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, width: 800, height: 800, right: 800, bottom: 800, toJSON: () => ({}) } as DOMRect);
    const steps = useEditor.getState().past.length;
    const el = overlay()!;
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    pointer(el, 'pointerdown', 400, 400);
    pointer(el, 'pointermove', 450, 400);
    // the pointer rests for 2 s, then the drag goes on
    now.mockReturnValue(1_002_000);
    pointer(el, 'pointermove', 500, 400);
    pointer(el, 'pointerup', 500, 400);
    expect(useEditor.getState().past.length).toBe(steps + 1);
    act(() => useEditor.getState().undo());
    expect(image().focusX).toBeUndefined();
  });

  it('places the crosshair on the measured box of a fixed background', () => {
    const overlayEl = document.createElement('div');
    const box = document.createElement('div');
    vi.spyOn(overlayEl, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, width: 400, height: 1000, right: 400, bottom: 1000, toJSON: () => ({}) } as DOMRect);
    // the sticky layer: 400 × 500, scrolled 300 px down the sheet
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 300, left: 0, top: 300, width: 400, height: 500, right: 400, bottom: 800, toJSON: () => ({}) } as DOMRect);
    expect(focusMark(overlayEl, box, { x: 25, y: 50 })).toEqual({ x: 25, y: 55 });
    // unmeasurable (no layout): null, the caller falls back to focus % of the overlay
    expect(focusMark(document.createElement('div'), box, { x: 25, y: 50 })).toBeNull();
  });

  it('scales the tile geometry by the display factor of the box', () => {
    const box = document.createElement('div');
    box.style.setProperty('--cd-bg-z', '0.5');
    document.body.appendChild(box);
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, toJSON: () => ({}) } as DOMRect);
    expect(measureGeometry(box, { ...IMG, fit: 'tile' }).scale).toBe(0.5);
    box.remove();
  });

  it('"Done" closes the overlay', () => {
    load();
    mount();
    act(() => startBgPositioning());
    const done = [...overlay()!.querySelectorAll('button')].find((b) => b.textContent?.includes('Done'))!;
    act(() => done.click());
    expect(overlay()).toBeNull();
  });
});
