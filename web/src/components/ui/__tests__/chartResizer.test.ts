// @vitest-environment jsdom
// Charts follow their container's size (useEChart, WorldMap): a change shows on the next frame, a running size
// transition (the editor's ~0.4 s device morph) is followed at most every 100 ms and its end size is applied as
// soon as one frame passes without a change, not after a quiet period. Reports of the applied size do nothing.
import { describe, expect, it } from 'vitest';
import { chartResizer } from '../charts';

const FRAME_MS = 16;

/** A fake rendering loop: each frame runs the animation-frame callbacks, then layout (the new size), then the observer. */
function harness(start = { w: 390, h: 300 }) {
  let t = 0;
  let id = 0;
  let queue = new Map<number, () => void>();
  let size = { ...start };
  const resized: { w: number; h: number; t: number }[] = [];
  const r = chartResizer(() => resized.push({ ...size, t }), { width: start.w, height: start.h }, {
    now: () => t,
    raf: (cb) => {
      queue.set(++id, cb);
      return id;
    },
    caf: (i) => {
      queue.delete(i);
    },
  });
  const frame = (w = size.w, h = size.h) => {
    t += FRAME_MS;
    const cbs = [...queue.values()];
    queue = new Map();
    for (const cb of cbs) cb();
    if (w !== size.w || h !== size.h) {
      size = { w, h };
      r.observe(w, h);
    }
  };
  return { r, frame, resized, now: () => t, scheduled: () => queue.size };
}

describe('chartResizer', () => {
  it('ignores the first report of the size the chart was created with', () => {
    const h = harness();
    h.r.observe(390, 300);
    h.frame();
    expect(h.scheduled()).toBe(0);
    expect(h.resized).toEqual([]);
  });

  it('applies a size change on the next frame', () => {
    const h = harness();
    h.frame(1000, 300);
    expect(h.resized).toEqual([]);
    h.frame();
    expect(h.resized).toEqual([{ w: 1000, h: 300, t: 2 * FRAME_MS }]);
    h.frame();
    h.frame();
    expect(h.resized).toHaveLength(1);
  });

  it('follows a size transition and applies its end size right after it ends', () => {
    const h = harness();
    // Mobile → Desktop: the grid item grows from 390 to 1000 px over 10 frames (160 ms)
    for (let i = 1; i <= 10; i++) h.frame(390 + i * 61, 300);
    const end = h.now();
    for (let i = 0; i < 6; i++) h.frame();
    const last = h.resized[h.resized.length - 1];
    expect(last).toMatchObject({ w: 1000, h: 300 });
    // the end size shows within two frames of the end of the transition (the old 100 ms debounce: ≥ 100 ms later)
    expect(last.t - end).toBeLessThanOrEqual(2 * FRAME_MS);
    // during the transition: a resize at its start and at most one per 100 ms, not one per frame
    expect(h.resized.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < h.resized.length - 1; i++) expect(h.resized[i].t - h.resized[i - 1].t).toBeGreaterThanOrEqual(100);
  });

  it('applies a second change that follows soon after the first once it has settled', () => {
    const h = harness();
    h.frame(800, 300);
    h.frame();
    h.frame(1000, 300);
    h.frame();
    h.frame();
    expect(h.resized.map((x) => x.w)).toEqual([800, 1000]);
    expect(h.resized[1].t - h.resized[0].t).toBeLessThan(100);
  });

  it('does nothing for the size it last applied (no loop) or for sub-pixel jitter', () => {
    const h = harness();
    h.frame(1000, 300);
    h.frame();
    expect(h.resized).toHaveLength(1);
    h.r.observe(1000, 300);
    h.r.observe(1000.3, 299.8);
    expect(h.scheduled()).toBe(0);
    h.frame();
    expect(h.resized).toHaveLength(1);
  });

  it('drops a change that returns to the applied size before the next frame', () => {
    const h = harness();
    h.r.observe(500, 300);
    h.r.observe(390, 300);
    h.frame();
    h.frame();
    expect(h.resized).toEqual([]);
  });

  it('cancels a scheduled resize on dispose', () => {
    const h = harness();
    h.frame(1000, 300);
    expect(h.scheduled()).toBe(1);
    h.r.dispose();
    expect(h.scheduled()).toBe(0);
    h.frame();
    expect(h.resized).toEqual([]);
  });
});
