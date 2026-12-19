// Presentation root size (spec §6.3) and rotation clock (§10.2).
import { describe, expect, it } from 'vitest';
import { baseRootPx, clampRootPx, fitRootPx, foldHeight, presentationDevice, presentationRootPx, sizeScaleOf } from '../rootSize';
import { TEMPLATES } from '../../templates';
import { DEFAULT_INTERVAL_S, elapsed, intervalOf, pauseClock, resumeClock, rotationOrder, secondsLeft, startClock, step } from '../rotation';

const d = (sizeScale = 1, foldGuide: '16:9' | '16:10' | '21:9' | 'off' = '16:9') => ({ sizeScale, foldGuide });

describe('presentation root size', () => {
  it('uses the app base size of the window', () => {
    expect(baseRootPx(1920)).toBe(16);
    expect(baseRootPx(2559)).toBe(16);
    expect(baseRootPx(2560)).toBe(18);
    expect(baseRootPx(3840)).toBe(27);
  });

  it('rounds to 0.5 px and limits to 10–64 px', () => {
    expect(clampRootPx(16.2)).toBe(16);
    expect(clampRootPx(16.26)).toBe(16.5);
    expect(clampRootPx(5)).toBe(10);
    expect(clampRootPx(80)).toBe(64);
    expect(clampRootPx(Number.NaN)).toBe(16);
  });

  it('Fit screen sizes the fold guide area to the window', () => {
    // W = 1280, H = 720: a 1920 × 1080 window is 1.5 × as large in both directions
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, '16:9'), windowW: 1920, windowH: 1080, contentH16: null })).toBe(24);
    // the height limits a wide window
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, '16:9'), windowW: 2560, windowH: 1080, contentH16: null })).toBe(24);
    // the width limits a tall window
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, '16:9'), windowW: 1920, windowH: 1600, contentH16: null })).toBe(24);
    // the size scale takes effect through W (1280 ÷ 1.25 = 1024)
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1.25, '16:9'), windowW: 1920, windowH: 1080, contentH16: null })).toBe(30);
    // Fit replaces the large-screen base
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, '16:9'), windowW: 3840, windowH: 2160, contentH16: null })).toBe(48);
  });

  it('Fit screen without a fold guide fits the measured Desktop layout', () => {
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, 'off'), windowW: 1920, windowH: 1080, contentH16: 1440 })).toBe(12);
    // until measured, the width decides
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, 'off'), windowW: 1920, windowH: 1080, contentH16: null })).toBe(24);
  });

  it('Fit screen rounds down so the content never ends below the screen edge', () => {
    expect(fitRootPx(14.87)).toBe(14.5);
    expect(fitRootPx(15)).toBe(15);
    expect(fitRootPx(9)).toBe(10);
    // Main Overview measured at 1072 px (16 px root) in a 1600 × 1000 window: 14.87 px would round up to 15
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, 'off'), windowW: 1596, windowH: 996, contentH16: 1072 })).toBe(14.5);
    // a critical alert banner takes 40 px of the height
    expect(presentationRootPx({ scale: 'fit-screen', design: d(1, 'off'), windowW: 1596, windowH: 956, contentH16: 1072 })).toBe(14);
  });

  it('Fit width and the fixed scales multiply base, size scale and factor', () => {
    expect(presentationRootPx({ scale: 'fit-width', design: d(1.25), windowW: 1920, windowH: 1080, contentH16: null })).toBe(20);
    expect(presentationRootPx({ scale: '100', design: d(1), windowW: 2560, windowH: 1440, contentH16: null })).toBe(18);
    expect(presentationRootPx({ scale: '150', design: d(1), windowW: 2560, windowH: 1440, contentH16: null })).toBe(27);
    expect(presentationRootPx({ scale: '125', design: d(1.5), windowW: 3840, windowH: 2160, contentH16: null })).toBe(50.5);
  });

  it('the NOC template fits completely above its 16:9 fold at size scale 1.25', () => {
    const noc = TEMPLATES.find((x) => x.id === 'noc')!.doc;
    const layout = noc.layouts.desktop ?? {};
    const rows = Math.max(...Object.values(layout).map((r) => r.y + r.h));
    // one section without a header: page padding (outer) top and bottom, 56 px rows and the gap between them
    const contentH = 2 * noc.design.outer + rows * 56 + (rows - 1) * noc.design.gap;
    expect(contentH).toBeLessThanOrEqual(foldHeight(noc.design.foldGuide, 1280 / noc.design.sizeScale)!);
  });

  it('fold heights and size scale guard', () => {
    expect(foldHeight('16:10', 1280)).toBe(800);
    expect(foldHeight('21:9', 2100)).toBe(900);
    expect(foldHeight('off', 1280)).toBeNull();
    expect(sizeScaleOf({ sizeScale: 9 })).toBe(1.5);
    expect(sizeScaleOf({ sizeScale: -1 })).toBe(1);
  });

  it('chooses the device: Desktop for Fit screen, the logical width otherwise', () => {
    expect(presentationDevice('fit-screen', 700, 10, null)).toBe('desktop');
    expect(presentationDevice('100', 1920, 16, null)).toBe('desktop');
    expect(presentationDevice('100', 800, 16, null)).toBe('tablet');
    // 150 % on 1280 px: 853 logical px
    expect(presentationDevice('150', 1280, 24, null)).toBe('tablet');
    // view-mode parity on a large screen: 100 % at 2560 px stays 2560 logical px
    expect(presentationDevice('fit-width', 2560, 18, null)).toBe('desktop');
  });
});

describe('rotation clock', () => {
  it('counts down, pauses and resumes', () => {
    let c = startClock(1000, false);
    expect(elapsed(c, 6000, 30000)).toBe(5000);
    expect(secondsLeft(c, 6000, 30000)).toBe(25);
    c = pauseClock(c, 11000);
    expect(elapsed(c, 50000, 30000)).toBe(10000);
    c = resumeClock(c, 60000);
    expect(c.pausedElapsed).toBeNull();
    expect(elapsed(c, 65000, 30000)).toBe(15000);
    expect(secondsLeft(c, 200000, 30000)).toBe(0);
  });

  it('starts paused when the rotation is not started', () => {
    const c = startClock(0, true);
    expect(c.pausedElapsed).toBe(0);
    expect(elapsed(c, 99999, 30000)).toBe(0);
  });

  it('steps around the list', () => {
    const o = ['a', 'b', 'c'];
    expect(step(o, 'c', 1)).toBe('a');
    expect(step(o, 'a', -1)).toBe('c');
    expect(step(o, 'x', 1)).toBe('a');
    expect(step([], 'x', 1)).toBe('x');
  });

  it('builds the rotation order and validates the interval', () => {
    expect(rotationOrder(['a', 'b', 'a', ''], 'c')).toEqual(['c', 'a', 'b']);
    expect(rotationOrder(['a', 'b'], 'b')).toEqual(['a', 'b']);
    expect(intervalOf(60)).toBe(60);
    expect(intervalOf(42)).toBe(DEFAULT_INTERVAL_S);
  });
});
