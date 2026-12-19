// @vitest-environment jsdom
// useThrottledValue: the value at mount must not use up the leading edge (QA Q7: a widget with a 30 s redraw
// throttle kept its skeleton for up to 30 s because the first payload waited for the trailing update).
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useThrottledValue } from '../throttle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let seen: (string | undefined)[] = [];
function Probe({ v, ms }: { v: string | undefined; ms: number }) {
  seen.push(useThrottledValue(v, ms));
  return null;
}

describe('useThrottledValue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    seen = [];
  });
  afterEach(() => vi.useRealTimers());

  it('shows the first change immediately and throttles the following ones', () => {
    const el = document.createElement('div');
    const root = createRoot(el);
    act(() => root.render(createElement(Probe, { v: undefined, ms: 30_000 })));
    act(() => vi.advanceTimersByTime(2_000));
    act(() => root.render(createElement(Probe, { v: 'a', ms: 30_000 })));
    expect(seen[seen.length - 1]).toBe('a');
    act(() => vi.advanceTimersByTime(2_000));
    act(() => root.render(createElement(Probe, { v: 'b', ms: 30_000 })));
    expect(seen[seen.length - 1]).toBe('a');
    act(() => vi.advanceTimersByTime(30_000));
    expect(seen[seen.length - 1]).toBe('b');
    act(() => root.unmount());
  });

  it('passes values through without a throttle', () => {
    const el = document.createElement('div');
    const root = createRoot(el);
    act(() => root.render(createElement(Probe, { v: 'x', ms: 0 })));
    act(() => root.render(createElement(Probe, { v: 'y', ms: 0 })));
    expect(seen[seen.length - 1]).toBe('y');
    act(() => root.unmount());
  });
});
