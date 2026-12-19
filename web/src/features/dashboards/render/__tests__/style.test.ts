import { describe, expect, it } from 'vitest';
import { hex } from '../../__tests__/fixtures';
import { defaultDesign } from '../../model/defaults';
import type { Design } from '../../model/types';
import { appearanceStyle, assetUrl, backgroundStyle, cssColor, mergeAppearance, rootVars } from '../style';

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

  it('draws an image from the asset route with scrim, fit and position', () => {
    const s = backgroundStyle({ ...base, rasterDots: false, background: { kind: 'image', asset: HASH, width: 10, height: 10, fit: 'tile', position: 'top-left', dim: 40, blur: 0 } });
    expect(String(s.root.backgroundImage)).toContain(`url("/api/dashboards/assets/${HASH}")`);
    expect(String(s.root.backgroundImage)).toContain('color-mix(in srgb, var(--cc-bg-1) 40%, transparent)');
    expect(String(s.root.backgroundRepeat)).toContain('repeat');
    expect(String(s.root.backgroundPosition)).toContain('left top');
  });

  it('never builds a url from anything but a sha256 hash', () => {
    expect(assetUrl('../../etc/passwd')).toBeNull();
    expect(assetUrl('x") ; background: url("http://evil')).toBeNull();
    const s = backgroundStyle({ ...base, rasterDots: false, background: { kind: 'image', asset: 'http://evil/x.png', width: 1, height: 1, fit: 'cover', position: 'center', dim: 0, blur: 0 } });
    expect(s.root.backgroundImage).toBeUndefined();
  });
});

describe('appearanceStyle', () => {
  it('is empty without overrides', () => {
    expect(appearanceStyle(undefined)).toEqual({ vars: {}, chartColors: false });
    expect(appearanceStyle({})).toEqual({ vars: {}, chartColors: false });
  });

  it('maps surface, spacing and shadow to --cd-w-* properties', () => {
    const { vars, chartColors } = appearanceStyle({ background: hex('102030'), opacity: 60, borderWidth: 0, radius: 30, shadow: 'raised', padding: { t: 4, r: 8, b: 4, l: 8 } });
    expect(vars['--cd-w-bg']).toBe(`color-mix(in srgb, ${hex('102030')} 60%, transparent)`);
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

  it('transparent background ignores the opacity', () => {
    expect(appearanceStyle({ background: 'transparent', opacity: 40 }).vars['--cd-w-bg']).toBe('transparent');
  });

  it('merges group appearance under member values', () => {
    expect(mergeAppearance({ radius: 4, shadow: 'none' }, { radius: 8 })).toEqual({ radius: 8, shadow: 'none' });
    expect(mergeAppearance(undefined, { radius: 8 })).toEqual({ radius: 8 });
  });
});
