// @vitest-environment jsdom
// Image background of the dashboard root (§8.7): a separate, decorative layer behind the content (image → scrim →
// raster dots from the bottom), inside the root or inside the sticky fixed layer; gradients stay CSS backgrounds.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { defaultDesign } from '../../model/defaults';
import type { Background, Design } from '../../model/types';
import { ThemeRoot } from '../ThemeRoot';

const HASH = 'b'.repeat(64);
let host: HTMLDivElement;
let root: Root;

beforeAll(() => {
  (globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(design: Design, background = true): HTMLElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root.render(
      <ThemeRoot design={design} revision="r" background={background}>
        <div className="cd-sheet">content</div>
      </ThemeRoot>,
    );
  });
  return host.querySelector('.cd-root') as HTMLElement;
}

const image = (o: Partial<Extract<Background, { kind: 'image' }>> = {}): Background => ({
  kind: 'image',
  asset: HASH,
  width: 800,
  height: 600,
  fit: 'cover',
  position: 'center',
  dim: 40,
  blur: 0,
  ...o,
});

describe('ThemeRoot image background', () => {
  it('renders image, scrim and dots in one aria-hidden box before the content', () => {
    const el = render({ ...defaultDesign('midnight'), rasterDots: true, background: image({ focusX: 30, focusY: 60, zoom: 150 }) });
    const box = el.querySelector(':scope > .cd-bg-img') as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.getAttribute('aria-hidden')).toBe('true');
    expect(box.style.position).toBe('absolute');
    expect(box.style.overflow).toBe('hidden');
    // painted below the sheet: earlier in the tree, z-index from dashboard.css
    expect(el.firstElementChild).toBe(box);
    const [img, scrim, dots] = Array.from(box.children) as HTMLElement[];
    expect(box.children).toHaveLength(3);
    expect(img.style.backgroundImage).toContain(`/api/dashboards/assets/${HASH}`);
    expect(img.style.backgroundPosition).toBe('30% 60%');
    expect(img.style.transform).toBe('scale(1.5)');
    expect(img.style.transformOrigin).toBe('30% 60%');
    expect(scrim.style.backgroundColor).toContain('color-mix');
    expect(dots.style.backgroundImage).toContain('--cc-raster-dot');
    // the root keeps only its colour: the image is no CSS background of the root any more
    expect(el.style.backgroundImage).toBe('');
    expect(el.querySelector('.cd-bg-layer')).toBeNull();
  });

  it('fixed: the image box fills the sticky layer', () => {
    const el = render({ ...defaultDesign('midnight'), rasterDots: false, background: image({ fixed: true, dim: 0 }) });
    const layer = el.querySelector(':scope > .cd-bg-layer') as HTMLElement;
    expect(layer).not.toBeNull();
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    const box = layer.querySelector(':scope > .cd-bg-img') as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.children).toHaveLength(1); // no scrim at dim 0, no dots
    expect(el.querySelectorAll('.cd-bg-img')).toHaveLength(1);
  });

  it('gradients and solid colours paint no image layer; background={false} paints nothing', () => {
    let el = render({ ...defaultDesign('midnight'), rasterDots: true, background: { kind: 'gradient', from: 'role:background', to: 'role:panel', angle: 90 } });
    expect(el.querySelector('.cd-bg-img')).toBeNull();
    expect(el.style.backgroundImage).toContain('linear-gradient');
    act(() => root.unmount());
    host.remove();
    el = render({ ...defaultDesign('midnight'), background: image() }, false);
    expect(el.querySelector('.cd-bg-img')).toBeNull();
    expect(el.querySelector('.cd-bg-layer')).toBeNull();
  });

  it('an invalid asset falls back to the colour', () => {
    const el = render({ ...defaultDesign('midnight'), background: image({ asset: 'https://evil.example/x.png' }) });
    expect(el.querySelector('.cd-bg-img')).toBeNull();
  });
});
