// @vitest-environment jsdom
// useThrottledTopic (PERF-3): the host re-renders only when the shown value changes, not on every payload.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const live = vi.hoisted(() => ({ handler: null as ((d: unknown, ts: number) => void) | null, state: 'open' }));
vi.mock('@/lib/live', async () => {
  const { useEffect, useRef } = await import('react');
  return {
    getLatest: () => undefined,
    useLiveMeta: { getState: () => ({ state: live.state }) },
    useStream: (_topic: string, h: (d: unknown, ts: number) => void) => {
      const ref = useRef(h);
      ref.current = h;
      useEffect(() => {
        live.handler = (d, ts) => ref.current(d, ts);
        return () => {
          live.handler = null;
        };
      }, []);
    },
  };
});

import { useThrottledTopic } from '../throttle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let renders: (number | undefined)[] = [];
function Probe({ interval }: { interval: string }) {
  renders.push(useThrottledTopic<number>('cpu', interval).data);
  return null;
}

describe('useThrottledTopic', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    renders = [];
    live.state = 'open';
  });
  afterEach(() => vi.useRealTimers());

  it('renders once per interval, not once per payload', () => {
    const root = createRoot(document.createElement('div'));
    act(() => root.render(createElement(Probe, { interval: '30s' })));
    expect(renders).toEqual([undefined]);
    act(() => live.handler!(1, 1));
    expect(renders[renders.length - 1]).toBe(1);
    const n = renders.length;
    for (let i = 2; i <= 10; i++) {
      act(() => {
        vi.advanceTimersByTime(2000);
        live.handler!(i, i);
      });
    }
    // nine payloads within the interval: no render yet
    expect(renders.length).toBe(n);
    act(() => vi.advanceTimersByTime(30_000));
    expect(renders[renders.length - 1]).toBe(10);
    expect(renders.length).toBe(n + 1);
    act(() => root.unmount());
  });

  it('passes every payload through for "live" and ignores payloads while paused', () => {
    const root = createRoot(document.createElement('div'));
    act(() => root.render(createElement(Probe, { interval: 'live' })));
    act(() => live.handler!(1, 1));
    act(() => live.handler!(2, 2));
    expect(renders[renders.length - 1]).toBe(2);
    live.state = 'paused';
    act(() => live.handler!(3, 3));
    expect(renders[renders.length - 1]).toBe(2);
    act(() => root.unmount());
  });
});
