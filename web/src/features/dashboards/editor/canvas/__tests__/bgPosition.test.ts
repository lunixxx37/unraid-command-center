// Pointer → focal-point mapping of the background image (spec §8.7), checked against the CSS semantics:
// with background-position x% the image's left edge sits at x/100 · (Bw − Rw); a drag by dx must move it by dx.
import { describe, expect, it } from 'vitest';
import type { Background } from '../../../model/types';
import { canPan, nudgeFocus, panFocus, renderedSize, wheelZoom, withFocus, withZoom, withoutPlacement, zoomRange, type PanGeometry } from '../bgPosition';

type ImageBg = Extract<Background, { kind: 'image' }>;

const IMG: ImageBg = { kind: 'image', asset: 'a'.repeat(64), width: 1600, height: 900, fit: 'cover', position: 'center', dim: 55, blur: 0 };
const geo = (p: Partial<PanGeometry> = {}): PanGeometry => ({ box: { w: 800, h: 800 }, image: { w: 1600, h: 900 }, fit: 'cover', zoom: 100, ...p });
/** left edge of the rendered image for a focal point (the CSS rule the mapping is derived from) */
const leftEdge = (x: number, g: PanGeometry) => (x / 100) * (g.box.w - renderedSize(g).w);

describe('renderedSize', () => {
  it('covers, contains and tiles like CSS', () => {
    // cover: k = max(800/1600, 800/900) = 0.889 → 1422 × 800
    expect(renderedSize(geo()).h).toBeCloseTo(800);
    expect(renderedSize(geo()).w).toBeCloseTo(1422.2, 1);
    // contain: k = min(…) = 0.5 → 800 × 450
    expect(renderedSize(geo({ fit: 'contain' }))).toEqual({ w: 800, h: 450 });
    // zoom scales the fitted size
    expect(renderedSize(geo({ fit: 'contain', zoom: 200 }))).toEqual({ w: 1600, h: 900 });
    // tile: natural size × zoom × screen scale
    expect(renderedSize(geo({ fit: 'tile', zoom: 50, scale: 0.5 }))).toEqual({ w: 400, h: 225 });
  });
});

describe('panFocus', () => {
  it('moves the image with the pointer on an overflowing axis (focal point against the pointer)', () => {
    const g = geo();
    const f = panFocus({ x: 50, y: 50 }, 100, 0, g);
    expect(f.x).toBeLessThan(50);
    // the image's left edge moved by exactly the pointer delta
    expect(leftEdge(f.x, g) - leftEdge(50, g)).toBeCloseTo(100, 0);
    // an axis that fits exactly cannot pan
    expect(f.y).toBe(50);
  });

  it('pans the overflowing axis of a portrait box', () => {
    const g = geo({ box: { w: 400, h: 800 }, image: { w: 900, h: 1600 } });
    // cover: k = max(400/900, 800/1600) = 0.5 → 450 × 800: x overflows by 50 px, y fits exactly
    expect(renderedSize(g)).toEqual({ w: 450, h: 800 });
    const f = panFocus({ x: 50, y: 50 }, -25, 40, g);
    expect(f).toEqual({ x: 100, y: 50 });
  });

  it('keeps the focal point at the zoom origin: zoom 200 doubles the travel per pixel', () => {
    const g1 = geo();
    const g2 = geo({ zoom: 200 });
    const a = panFocus({ x: 50, y: 50 }, 50, 50, g1);
    const b = panFocus({ x: 50, y: 50 }, 50, 50, g2);
    expect(50 - b.x).toBeLessThan(50 - a.x);
    // zoomed in, the vertical axis overflows too
    expect(b.y).toBeLessThan(50);
    expect(leftEdge(b.x, g2) - leftEdge(50, g2)).toBeCloseTo(50, 0);
  });

  it('moves a contained image within its free space (same direction as the pointer)', () => {
    const g = geo({ fit: 'contain' });
    // contain: 800 × 450 in 800 × 800 → horizontal fit is exact, vertical slack 350 px
    const f = panFocus({ x: 50, y: 50 }, 30, 35, g);
    expect(f.x).toBe(50);
    expect(f.y).toBe(60);
  });

  it('clamps to 0–100 and keeps two decimals', () => {
    expect(panFocus({ x: 50, y: 50 }, 10_000, 0, geo())).toEqual({ x: 0, y: 50 });
    expect(panFocus({ x: 50, y: 50 }, -10_000, 0, geo())).toEqual({ x: 100, y: 50 });
    const f = panFocus({ x: 50, y: 50 }, 1, 0, geo());
    expect(Math.round(f.x * 100) / 100).toBe(f.x);
  });

  it('pans tiles by the scaled tile size', () => {
    const g = geo({ fit: 'tile', zoom: 100, image: { w: 200, h: 200 }, scale: 2 });
    // tile 400 px on screen in an 800 px box: slack 400 px, 40 px = 10 %
    expect(panFocus({ x: 50, y: 50 }, 40, -40, g)).toEqual({ x: 60, y: 40 });
  });

  it('does nothing for an exact fit or an empty box', () => {
    const exact = geo({ box: { w: 1600, h: 900 } });
    expect(canPan(exact)).toBe(false);
    expect(panFocus({ x: 30, y: 70 }, 50, 50, exact)).toEqual({ x: 30, y: 70 });
    expect(canPan(geo())).toBe(true);
  });
});

describe('nudgeFocus and wheelZoom', () => {
  it('nudges by 1 % or 10 % with Shift and clamps', () => {
    expect(nudgeFocus({ x: 50, y: 50 }, 'ArrowRight', false)).toEqual({ x: 51, y: 50 });
    expect(nudgeFocus({ x: 50, y: 50 }, 'ArrowUp', true)).toEqual({ x: 50, y: 40 });
    expect(nudgeFocus({ x: 95, y: 3 }, 'ArrowRight', true)).toEqual({ x: 100, y: 3 });
    expect(nudgeFocus({ x: 50, y: 3 }, 'ArrowUp', true)).toEqual({ x: 50, y: 0 });
    expect(nudgeFocus({ x: 50, y: 50 }, 'Enter', false)).toBeNull();
  });
  it('zooms 10 % per notch within the fit range', () => {
    expect(wheelZoom(100, -1, 'cover')).toBe(110);
    expect(wheelZoom(100, 1, 'cover')).toBe(100);
    expect(wheelZoom(100, 1, 'contain')).toBe(91);
    expect(wheelZoom(400, -1, 'tile')).toBe(400);
    expect(wheelZoom(26, 1, 'contain')).toBe(25);
    expect(zoomRange('cover')).toEqual({ min: 100, max: 400 });
    expect(zoomRange('tile')).toEqual({ min: 25, max: 400 });
  });
});

describe('document patches', () => {
  it('writes the focal point with its nearest anchor', () => {
    expect(withFocus(IMG, { x: 10, y: 90 })).toMatchObject({ focusX: 10, focusY: 90, position: 'bottom-left' });
    expect(withFocus(IMG, { x: 50, y: 0 })).toMatchObject({ focusX: 50, focusY: 0, position: 'top' });
  });
  it('writes the zoom as an integer in range; 100 removes the key', () => {
    expect(withZoom(IMG, 152.4).zoom).toBe(152);
    expect(withZoom(IMG, 50).zoom).toBeUndefined();
    expect('zoom' in withZoom({ ...IMG, zoom: 150 }, 100)).toBe(false);
    expect(withZoom({ ...IMG, fit: 'contain' }, 10).zoom).toBe(25);
  });
  it('resets to the centre without focal point and zoom', () => {
    const r = withoutPlacement({ ...IMG, focusX: 10, focusY: 20, zoom: 200, position: 'top-left' });
    expect(r.position).toBe('center');
    expect('focusX' in r || 'focusY' in r || 'zoom' in r).toBe(false);
    expect(r.asset).toBe(IMG.asset);
  });
});
