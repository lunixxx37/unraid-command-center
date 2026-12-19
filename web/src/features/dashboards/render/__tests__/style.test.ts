import { describe, expect, it } from 'vitest';
import { hex } from '../../__tests__/fixtures';
import { defaultDesign } from '../../model/defaults';
import type { Design } from '../../model/types';
import {
  ANCHOR_FOCUS,
  appearanceStyle,
  assetUrl,
  backgroundStyle,
  cssColor,
  effectiveGlass,
  effectiveSurfaceOpacity,
  effectiveZoom,
  imageFocus,
  imageLayerStyle,
  mergeAppearance,
  nearestAnchor,
  rootVars,
  type ImageBg,
} from '../style';

const HASH = 'a'.repeat(64);

describe('cssColor', () => {
  it('turns references into tokens of the dashboard', () => {
    expect(cssColor('role:primary')).toBe('var(--cc-accent)');
    expect(cssColor('role:accent')).toBe('var(--cd-highlight)');
    expect(cssColor('role:background')).toBe('var(--cc-bg-1)');
    expect(cssColor('series:4')).toBe('var(--cc-series-4)');
  });
  it('normalises fixed colours and rejects everything else', () => {
    expect(cssColor(hex('4FD8EB'))).toBe(hex('4fd8eb'));
    expect(cssColor('red')).toBeNull();
    expect(cssColor('var(--x)')).toBeNull();
    expect(cssColor('#fff; background: url(x)')).toBeNull();
    expect(cssColor('series:99')).toBeNull();
    expect(cssColor(undefined)).toBeNull();
  });
});

describe('rootVars / backgroundStyle', () => {
  const base: Design = defaultDesign('midnight');

  it('contains the derived theme and the section spacing', () => {
    const v = rootVars({ ...base, sectionSpacing: 32 });
    expect(v['--cc-bg-1']).toBeTruthy();
    expect(v['--cd-highlight']).toBeTruthy();
    expect(v['--cd-sec-space']).toBe('2rem');
  });

  it('puts surface opacity and glass on the root (defaults: opaque, no glass)', () => {
    let v = rootVars(base);
    expect(v['--cd-surface-op']).toBe('100%');
    expect(v['--cd-glass']).toBe('none');
    expect(v['--cd-surface-filter']).toBe('none');
    v = rootVars({ ...base, surfaceOpacity: 65, glass: 10 });
    expect(v['--cd-surface-op']).toBe('65%');
    expect(v['--cd-glass']).toBe('blur(10px) saturate(1.2)');
    expect(v['--cd-surface-filter']).toBe('var(--cd-glass)');
    // glass without see-through surfaces: available to widgets with an own opacity, not on opaque defaults
    v = rootVars({ ...base, glass: 10 });
    expect(v['--cd-glass']).toBe('blur(10px) saturate(1.2)');
    expect(v['--cd-surface-filter']).toBe('none');
    // see-through without glass
    v = rootVars({ ...base, surfaceOpacity: 50, glass: 0 });
    expect(v['--cd-surface-op']).toBe('50%');
    expect(v['--cd-surface-filter']).toBe('none');
    // out of range values are clamped
    v = rootVars({ ...base, surfaceOpacity: 3, glass: 99 });
    expect(v['--cd-surface-op']).toBe('20%');
    expect(v['--cd-glass']).toBe('blur(24px) saturate(1.2)');
  });

  it('paints raster dots only when switched on', () => {
    expect(String(backgroundStyle({ ...base, rasterDots: true }).root.backgroundImage)).toContain('--cc-raster-dot');
    expect(backgroundStyle({ ...base, rasterDots: false }).root.backgroundImage).toBeUndefined();
  });

  it('draws gradients with resolved references; fixed uses the sticky layer', () => {
    const g = backgroundStyle({ ...base, rasterDots: false, background: { kind: 'gradient', from: 'role:background', to: hex('0a1430'), angle: 165 } });
    expect(g.fixed).toBeNull();
    expect(g.root.backgroundImage).toBe(`linear-gradient(165deg, var(--cc-bg-1), ${hex('0a1430')})`);
    const f = backgroundStyle({ ...base, rasterDots: true, background: { kind: 'gradient', from: 'role:background', to: hex('0a1430'), angle: 165, fixed: true } });
    expect(f.root.backgroundImage).toBeUndefined();
    expect(String(f.fixed?.backgroundImage)).toContain('linear-gradient');
    expect(String(f.fixed?.backgroundImage)).toContain('--cc-raster-dot');
  });

  it('draws an image from the asset route as a separate layer with scrim, fit and position', () => {
    const s = backgroundStyle({ ...base, rasterDots: false, background: { kind: 'image', asset: HASH, width: 10, height: 10, fit: 'tile', position: 'top-left', dim: 40, blur: 0 } });
    // no longer a CSS background of the root: only the colour stays there
    expect(s.root).toEqual({ backgroundColor: 'var(--cc-bg-1)' });
    expect(s.fixed).toBeNull();
    expect(s.dots).toBeNull();
    expect(s.image?.image.backgroundImage).toBe(`url("/api/dashboards/assets/${HASH}")`);
    expect(s.image?.scrim?.backgroundColor).toBe('color-mix(in srgb, var(--cc-bg-1) 40%, transparent)');
    expect(s.image?.image.backgroundRepeat).toBe('repeat');
    expect(s.image?.image.backgroundPosition).toBe('0% 0%');
  });

  it('keeps the raster dots above the image and its scrim', () => {
    const img: ImageBg = { kind: 'image', asset: HASH, width: 10, height: 10, fit: 'cover', position: 'center', dim: 30, blur: 0 };
    const s = backgroundStyle({ ...base, rasterDots: true, background: img });
    expect(s.root.backgroundImage).toBeUndefined();
    expect(String(s.dots?.backgroundImage)).toContain('--cc-raster-dot');
    expect(s.dots).toMatchObject({ position: 'absolute', inset: 0, backgroundSize: '24px 24px', backgroundRepeat: 'repeat' });
    expect(s.image?.scrim).not.toBeNull();
    // fixed: the sticky layer only carries the colour; the image box (with the dots) goes inside it
    const f = backgroundStyle({ ...base, rasterDots: true, background: { ...img, fixed: true } });
    expect(f.fixed).toEqual({ backgroundColor: 'var(--cc-bg-1)' });
    expect(f.root).toEqual({ backgroundColor: 'var(--cc-bg-1)' });
    expect(f.image).not.toBeNull();
    expect(String(f.dots?.backgroundImage)).toContain('--cc-raster-dot');
  });

  it('renders solid backgrounds without image layers', () => {
    const s = backgroundStyle({ ...base, rasterDots: false, background: { kind: 'solid' } });
    expect(s).toEqual({ root: { backgroundColor: 'var(--cc-bg-1)' }, fixed: null, image: null, dots: null });
  });

  it('renders an old document without focus / zoom exactly as the centre anchor did', () => {
    const old: ImageBg = { kind: 'image', asset: HASH, width: 1920, height: 1080, fit: 'cover', position: 'center', dim: 55, blur: 0 };
    const l = imageLayerStyle(old)!;
    expect(l.box).toEqual({ position: 'absolute', inset: 0, overflow: 'hidden' });
    expect(l.image).toEqual({
      position: 'absolute',
      inset: 0,
      backgroundImage: `url("/api/dashboards/assets/${HASH}")`,
      backgroundPosition: '50% 50%',
      backgroundSize: 'cover',
      backgroundRepeat: 'no-repeat',
    });
    expect(l.image.transform).toBeUndefined();
    expect(l.scrim).toEqual({ position: 'absolute', inset: 0, backgroundColor: 'color-mix(in srgb, var(--cc-bg-1) 55%, transparent)' });
    // dim 0 → no scrim
    expect(imageLayerStyle({ ...old, dim: 0 })!.scrim).toBeNull();
  });

  it('never builds a url from anything but a sha256 hash', () => {
    expect(assetUrl('../../etc/passwd')).toBeNull();
    expect(assetUrl('x") ; background: url("http://evil')).toBeNull();
    const s = backgroundStyle({ ...base, rasterDots: false, background: { kind: 'image', asset: 'http://evil/x.png', width: 1, height: 1, fit: 'cover', position: 'center', dim: 0, blur: 0 } });
    expect(s.root.backgroundImage).toBeUndefined();
    expect(s.image).toBeNull();
    expect(imageLayerStyle({ kind: 'image', asset: 'x") ; color: red', width: 1, height: 1, fit: 'cover', position: 'center', dim: 0, blur: 0 })).toBeNull();
  });
});

describe('image background helpers', () => {
  const img = (o: Partial<ImageBg> = {}): ImageBg => ({ kind: 'image', asset: HASH, width: 400, height: 300, fit: 'cover', position: 'center', dim: 0, blur: 0, ...o });

  it('maps the anchors to focal points', () => {
    expect(ANCHOR_FOCUS['top-left']).toEqual({ x: 0, y: 0 });
    expect(ANCHOR_FOCUS.center).toEqual({ x: 50, y: 50 });
    expect(ANCHOR_FOCUS.bottom).toEqual({ x: 50, y: 100 });
    expect(ANCHOR_FOCUS['bottom-right']).toEqual({ x: 100, y: 100 });
    for (const [k, v] of Object.entries(ANCHOR_FOCUS)) expect(nearestAnchor(v.x, v.y)).toBe(k);
  });

  it('imageFocus: the free point when both axes are finite, else the anchor', () => {
    expect(imageFocus(img({ position: 'top-right' }))).toEqual({ x: 100, y: 0 });
    expect(imageFocus(img({ position: 'top-right', focusX: 12.5, focusY: 80 }))).toEqual({ x: 12.5, y: 80 });
    expect(imageFocus(img({ position: 'left', focusX: 20 }))).toEqual({ x: 0, y: 50 });
    expect(imageFocus(img({ focusX: Number.NaN, focusY: 10 }))).toEqual({ x: 50, y: 50 });
    expect(imageFocus(img({ focusX: -5, focusY: 140 }))).toEqual({ x: 0, y: 100 });
    expect(imageFocus(img({ position: 'nowhere' as ImageBg['position'] }))).toEqual({ x: 50, y: 50 });
  });

  it('nearestAnchor snaps each axis by thirds', () => {
    expect(nearestAnchor(10, 10)).toBe('top-left');
    expect(nearestAnchor(33, 34)).toBe('left');
    expect(nearestAnchor(50, 66)).toBe('center');
    expect(nearestAnchor(67, 50)).toBe('right');
    expect(nearestAnchor(90, 95)).toBe('bottom-right');
    expect(nearestAnchor(40, 80)).toBe('bottom');
    expect(nearestAnchor(Number.NaN, 0)).toBe('top');
  });

  it('effectiveZoom: default 100, cover never below 100, contain / tile 25–400', () => {
    expect(effectiveZoom(img())).toBe(100);
    expect(effectiveZoom(img({ zoom: 50 }))).toBe(100);
    expect(effectiveZoom(img({ zoom: 150.4 }))).toBe(150);
    expect(effectiveZoom(img({ zoom: 900 }))).toBe(400);
    expect(effectiveZoom(img({ fit: 'contain', zoom: 50 }))).toBe(50);
    expect(effectiveZoom(img({ fit: 'contain', zoom: 10 }))).toBe(25);
    expect(effectiveZoom(img({ fit: 'tile', zoom: 30 }))).toBe(30);
    expect(effectiveZoom(img({ zoom: Number.POSITIVE_INFINITY }))).toBe(100);
  });

  it('cover / contain: zoom is a scale around the focal point (origin = background position)', () => {
    const l = imageLayerStyle(img({ focusX: 25, focusY: 75.5, zoom: 200 }))!;
    expect(l.image.backgroundPosition).toBe('25% 75.5%');
    expect(l.image.transform).toBe('scale(2)');
    expect(l.image.transformOrigin).toBe(l.image.backgroundPosition);
    expect(l.image.backgroundSize).toBe('cover');
    // cover clamps a small zoom to 100 → no transform
    expect(imageLayerStyle(img({ zoom: 50 }))!.image.transform).toBeUndefined();
    const c = imageLayerStyle(img({ fit: 'contain', zoom: 50, position: 'bottom-left' }))!;
    expect(c.image).toMatchObject({ backgroundSize: 'contain', backgroundRepeat: 'no-repeat', backgroundPosition: '0% 100%', transform: 'scale(0.5)', transformOrigin: '0% 100%' });
  });

  it('tile: zoom scales the tile size from the natural width, without a transform', () => {
    const t = imageLayerStyle(img({ fit: 'tile', zoom: 150, focusX: 10, focusY: 20 }))!;
    // times the box's display factor (editor zoom), so tiles keep their size relative to the content
    expect(t.image.backgroundSize).toBe('calc(600px * var(--cd-bg-z, 1)) auto');
    expect(t.image.backgroundRepeat).toBe('repeat');
    expect(t.image.backgroundPosition).toBe('10% 20%');
    expect(t.image.transform).toBeUndefined();
    expect(imageLayerStyle(img({ fit: 'tile' }))!.image.backgroundSize).toBe('calc(400px * var(--cd-bg-z, 1)) auto');
    expect(imageLayerStyle(img({ fit: 'tile', zoom: 25 }))!.image.backgroundSize).toBe('calc(100px * var(--cd-bg-z, 1)) auto');
    // without a usable natural width the tile keeps its intrinsic size
    expect(imageLayerStyle(img({ fit: 'tile', width: 0 }))!.image.backgroundSize).toBe('auto');
  });

  it('uses the given scrim colour', () => {
    expect(imageLayerStyle(img({ dim: 20 }), 'var(--x)')!.scrim?.backgroundColor).toBe('color-mix(in srgb, var(--x) 20%, transparent)');
  });
});

describe('appearanceStyle', () => {
  it('is empty without overrides', () => {
    expect(appearanceStyle(undefined)).toEqual({ vars: {}, chartColors: false });
    expect(appearanceStyle({})).toEqual({ vars: {}, chartColors: false });
  });

  it('maps surface, spacing and shadow to --cd-w-* properties', () => {
    const { vars, chartColors } = appearanceStyle({ background: hex('102030'), opacity: 60, borderWidth: 0, radius: 30, shadow: 'raised', padding: { t: 4, r: 8, b: 4, l: 8 } });
    expect(vars['--cd-w-base']).toBe(hex('102030'));
    expect(vars['--cd-w-op']).toBe('60%');
    expect(vars['--cd-w-filter']).toBe('var(--cd-glass)');
    expect(vars['--cd-w-bg']).toBeUndefined();
    expect(vars['--cd-w-border-w']).toBe('0px');
    expect(vars['--cd-w-radius']).toBe('24px');
    expect(vars['--cd-w-shadow']).toBe('var(--cc-shadow-raised)');
    expect(vars['--cd-w-pad']).toBe('0.25rem 0.5rem 0.25rem 0.5rem');
    expect(chartColors).toBe(false);
  });

  it('overrides text and accent tokens and asks for a nested chart theme', () => {
    const { vars, chartColors } = appearanceStyle({ textColor: hex('ffffff'), accent: 'role:secondary' });
    expect(vars['--cc-text-1']).toBe(hex('ffffff'));
    expect(vars['--cc-accent']).toBe('var(--cc-series-2)');
    expect(vars['--cc-series-1']).toBe('var(--cc-series-2)');
    expect(chartColors).toBe(true);
  });

  it('never declares a token through itself (would be a cycle)', () => {
    const { vars } = appearanceStyle({ textColor: 'role:text', accent: 'role:primary' });
    expect(vars['--cc-text-1']).toBeUndefined();
    expect(vars['--cc-accent']).toBeUndefined();
    expect(vars['--cc-series-1']).toBe('var(--cc-accent)');
  });

  it('transparent background ignores the opacity and opts out of the glass', () => {
    const { vars } = appearanceStyle({ background: 'transparent', opacity: 40 });
    expect(vars['--cd-w-bg']).toBe('transparent');
    expect(vars['--cd-w-filter']).toBe('none');
    expect(vars['--cd-w-op']).toBeUndefined();
    expect(vars['--cd-w-base']).toBeUndefined();
  });

  it('surface precedence: a colour alone follows the dashboard opacity, an own opacity replaces it', () => {
    // colour without own opacity: only the base colour, the opacity and glass come from the root
    expect(appearanceStyle({ background: 'role:accent' }).vars).toEqual({ '--cd-w-base': 'var(--cd-highlight)' });
    // own opacity 100 is written too, so the dashboard default never applies (and no blur on an opaque surface)
    expect(appearanceStyle({ opacity: 100 }).vars).toEqual({ '--cd-w-op': '100%', '--cd-w-filter': 'none' });
    expect(appearanceStyle({ opacity: 55 }).vars).toEqual({ '--cd-w-op': '55%', '--cd-w-filter': 'var(--cd-glass)' });
    // clamped like the stored range; a non-number follows the dashboard
    expect(appearanceStyle({ opacity: 5 }).vars['--cd-w-op']).toBe('20%');
    expect(appearanceStyle({ opacity: Number.NaN }).vars).toEqual({});
    // surface values never ask for a nested chart theme
    expect(appearanceStyle({ background: hex('102030'), opacity: 50 }).chartColors).toBe(false);
  });

  it('effectiveSurfaceOpacity / effectiveGlass: widget override vs dashboard default', () => {
    const plain = defaultDesign('midnight');
    const frosted: Design = { ...plain, surfaceOpacity: 60, glass: 12 };
    expect(effectiveSurfaceOpacity(undefined, plain)).toBe(100);
    expect(effectiveSurfaceOpacity(undefined, frosted)).toBe(60);
    expect(effectiveSurfaceOpacity({ background: hex('102030') }, frosted)).toBe(60);
    expect(effectiveSurfaceOpacity({ opacity: 100 }, frosted)).toBe(100);
    expect(effectiveSurfaceOpacity({ opacity: 35 }, plain)).toBe(35);
    expect(effectiveSurfaceOpacity({}, { ...plain, surfaceOpacity: 5 })).toBe(20);
    expect(effectiveGlass(undefined, frosted)).toBe(12);
    expect(effectiveGlass({ opacity: 100 }, frosted)).toBe(0);
    expect(effectiveGlass({ background: 'transparent' }, frosted)).toBe(0);
    expect(effectiveGlass({ opacity: 70 }, { ...plain, glass: 8 })).toBe(8);
    expect(effectiveGlass(undefined, { ...plain, glass: 8 })).toBe(0);
    expect(effectiveGlass({ opacity: 70 }, plain)).toBe(0);
  });

  it('merges group appearance under member values', () => {
    expect(mergeAppearance({ radius: 4, shadow: 'none' }, { radius: 8 })).toEqual({ radius: 8, shadow: 'none' });
    expect(mergeAppearance(undefined, { radius: 8 })).toEqual({ radius: 8 });
  });
});
