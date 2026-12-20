// @vitest-environment jsdom
// Toasts: a toast with the same key or the same text replaces the one on screen instead of stacking a
// duplicate ("1 widget keeps its own colours" twice after two presets); the newest action and timer win.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Toasts, dismissToast, toast, type ToastInput } from '../overlay';

let host: HTMLDivElement;
let root: Root;
const ids: number[] = [];

beforeAll(() => {
  (globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Toasts />));
});
afterEach(() => {
  act(() => {
    for (const id of ids.splice(0)) dismissToast(id);
  });
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const show = (input: ToastInput) => act(() => void ids.push(toast(input)));
const region = () => document.querySelector('[aria-live="polite"]') as HTMLElement;
const titles = () => [...region().children].map((el) => el.querySelector('.text-sm')?.textContent ?? '');
const actionButton = (label: string) => [...region().querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

describe('toast replacing', () => {
  it('does not stack a toast with the same text', () => {
    show({ title: '1 widget keeps its own colours', action: { label: 'Reset them', onClick: () => {} } });
    show({ title: 'Preset ‘Aurora’ applied' });
    show({ title: '1 widget keeps its own colours', action: { label: 'Reset them', onClick: () => {} } });
    // the repeated one moves to the end (newest); the other toast stays
    expect(titles()).toEqual(['Preset ‘Aurora’ applied', '1 widget keeps its own colours']);
  });

  it('keeps toasts with different text, tone or detail apart', () => {
    show({ title: 'Saved' });
    show({ title: 'Saved', tone: 'crit' });
    show({ title: 'Saved', detail: 'other' });
    expect(titles()).toEqual(['Saved', 'Saved', 'Saved']);
  });

  it('replaces a toast with the same key and keeps only the latest action', () => {
    const undoA = vi.fn();
    const undoB = vi.fn();
    show({ key: 'preset', title: 'Preset ‘Aurora’ applied', action: { label: 'Undo', onClick: undoA } });
    show({ key: 'preset', title: 'Preset ‘Cyber Blue’ applied', action: { label: 'Undo', onClick: undoB } });
    expect(titles()).toEqual(['Preset ‘Cyber Blue’ applied']);
    act(() => actionButton('Undo').click());
    expect(undoB).toHaveBeenCalledTimes(1);
    expect(undoA).not.toHaveBeenCalled();
    expect(titles()).toEqual([]);
  });

  it('does not push other toasts out of the three-toast limit by a repeat', () => {
    show({ title: 'A' });
    show({ title: 'B' });
    show({ title: 'C' });
    show({ title: 'A' });
    expect(titles()).toEqual(['B', 'C', 'A']);
  });

  it('restarts the timer of a replaced toast', () => {
    vi.useFakeTimers();
    show({ title: 'Same' });
    act(() => void vi.advanceTimersByTime(4000));
    show({ title: 'Same' });
    // the first timer (5 s) must not remove the refreshed toast
    act(() => void vi.advanceTimersByTime(2000));
    expect(titles()).toEqual(['Same']);
    act(() => void vi.advanceTimersByTime(3100));
    expect(titles()).toEqual([]);
  });

  it('re-adds the refreshed toast to the polite live region so it is announced again', () => {
    show({ title: 'Same' });
    const first = region().lastElementChild;
    show({ title: 'Same' });
    expect(region().getAttribute('aria-live')).toBe('polite');
    expect(region().children).toHaveLength(1);
    expect(region().lastElementChild).not.toBe(first);
  });
});
