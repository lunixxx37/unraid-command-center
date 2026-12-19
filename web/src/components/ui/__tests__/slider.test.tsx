// @vitest-environment jsdom
// Slider keyboard and typed values must change the value even when no onCommit is passed
// (`onCommit?.(set(v))` would skip set() entirely).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Slider } from '../Slider';

let host: HTMLDivElement;
let root: Root;

beforeAll(() => {
  (globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function mount(onChange: (v: number) => void, onCommit?: (v: number) => void) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Slider label="Zoom" value={100} min={25} max={400} step={5} onChange={onChange} onCommit={onCommit} />));
  return host.querySelector('[role="slider"]') as HTMLElement;
}

describe('Slider keyboard', () => {
  it('changes the value with arrow keys without onCommit', () => {
    const onChange = vi.fn();
    const thumb = mount(onChange);
    act(() => thumb.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(onChange).toHaveBeenCalledWith(105);
  });

  it('changes and commits the value with onCommit', () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    const thumb = mount(onChange, onCommit);
    act(() => thumb.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    expect(onChange).toHaveBeenCalledWith(400);
    expect(onCommit).toHaveBeenCalledWith(400);
  });
});
