// @vitest-environment jsdom
// Keyboard model of §5.7 (editor/keyboard.ts): bindings, bail-outs (rule 1), consumption (rule 2), shell
// suppression (rule 3), Esc layers (rule 4) and the de-duplication between two hook instances.
import { afterEach, describe, expect, it, vi } from 'vitest';

const overlay = vi.hoisted(() => ({ modal: false, popover: false, suppressed: new WeakSet<Event>() }));
vi.mock('@/components/ui/overlay', () => ({
  isModalOpen: () => overlay.modal,
  isPopoverOpen: () => overlay.popover,
  isKeyOwnedByControl: (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-cc-keys], [data-cc-popover]'),
  suppressShellKey: (e: Event) => overlay.suppressed.add(e),
}));

import { dispatchDashboardKey, dispatchLateKey, findBinding, normalizedKey, runEscapeLayers, ESC_PRIORITY, type DashboardKeyHandlers } from '../keyboard';

function key(init: KeyboardEventInit & { key: string }, target: EventTarget = document.body): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(e, 'target', { value: target });
  return e;
}

afterEach(() => {
  overlay.modal = false;
  overlay.popover = false;
  document.body.innerHTML = '';
});

describe('bindings', () => {
  it('maps the editor table', () => {
    expect(findBinding('editor', key({ key: 's', ctrlKey: true }))?.cmd).toBe('save');
    expect(findBinding('editor', key({ key: 'Z', ctrlKey: true, shiftKey: true }))?.cmd).toBe('redo');
    expect(findBinding('editor', key({ key: 'y', ctrlKey: true }))?.cmd).toBe('redo');
    expect(findBinding('editor', key({ key: 'z', ctrlKey: true }))?.cmd).toBe('undo');
    expect(findBinding('editor', key({ key: 'T', shiftKey: true }))?.cmd).toBe('deviceTablet');
    expect(findBinding('editor', key({ key: 't' }))).toBeUndefined();
    expect(findBinding('editor', key({ key: 'ArrowLeft', shiftKey: true }))?.cmd).toBe('resizeLeft');
    expect(findBinding('editor', key({ key: 'c', ctrlKey: true, altKey: true }))?.cmd).toBe('copyStyle');
    expect(findBinding('editor', key({ key: 'G', ctrlKey: true, shiftKey: true }))?.cmd).toBe('ungroup');
    expect(findBinding('editor', key({ key: 'F6', shiftKey: true }))?.cmd).toBe('regionPrev');
    // '/' is Shift+7 on German layouts: Shift is ignored for symbols
    expect(findBinding('editor', key({ key: '/', shiftKey: true }))?.cmd).toBe('search');
  });

  it('maps view, management and presentation', () => {
    expect(findBinding('view', key({ key: 'e' }))?.cmd).toBe('edit');
    expect(findBinding('view', key({ key: 'f' }))?.cmd).toBe('present');
    expect(findBinding('management', key({ key: 'F2' }))?.cmd).toBe('rename');
    expect(findBinding('management', key({ key: 'F10', shiftKey: true }))?.cmd).toBe('menu');
    expect(findBinding('presentation', key({ key: ' ' }))?.cmd).toBe('pause');
    expect(findBinding('presentation', key({ key: '7' }))?.cmd).toBe('jump');
    // AZERTY: digits need Shift and arrive with their code
    expect(findBinding('presentation', key({ key: '&', code: 'Digit1' }))?.cmd).toBe('jump');
  });

  it('uses the physical letter for non-latin layouts', () => {
    expect(normalizedKey({ key: 'ф', code: 'KeyA' })).toBe('a');
    expect(normalizedKey({ key: 'Z', code: 'KeyY' })).toBe('z');
    expect(normalizedKey({ key: 'ArrowUp', code: 'ArrowUp' })).toBe('ArrowUp');
  });
});

describe('dispatch', () => {
  it('consumes a handled key (rule 2)', () => {
    const save = vi.fn();
    const e = key({ key: 's', ctrlKey: true });
    const stop = vi.spyOn(e, 'stopPropagation');
    expect(dispatchDashboardKey('editor', e, { save })).toBe(true);
    expect(save).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
  });

  it('lets a declined key pass', () => {
    const e = key({ key: 'ArrowLeft' });
    expect(dispatchDashboardKey('editor', e, { moveLeft: () => false })).toBe(false);
    expect(e.defaultPrevented).toBe(false);
  });

  it('bails out while a modal is open, during composition and on AltGr (rule 1)', () => {
    const undo = vi.fn();
    overlay.modal = true;
    expect(dispatchDashboardKey('editor', key({ key: 'z', ctrlKey: true }), { undo })).toBe(false);
    overlay.modal = false;
    expect(dispatchDashboardKey('editor', key({ key: 'z', ctrlKey: true, isComposing: true }), { undo })).toBe(false);
    const altGr = key({ key: 'c', ctrlKey: true, altKey: true });
    Object.defineProperty(altGr, 'getModifierState', { value: (m: string) => m === 'AltGraph' });
    expect(dispatchDashboardKey('editor', altGr, { copyStyle: undo })).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });

  it('leaves text fields alone except Ctrl+S (rules 1 and 5)', () => {
    const input = document.createElement('input');
    document.body.append(input);
    const undo = vi.fn();
    const save = vi.fn();
    expect(dispatchDashboardKey('editor', key({ key: 'z', ctrlKey: true }, input), { undo })).toBe(false);
    expect(dispatchDashboardKey('editor', key({ key: 'g' }, input), { grid: undo })).toBe(false);
    expect(dispatchDashboardKey('editor', key({ key: 's', ctrlKey: true }, input), { save })).toBe(true);
    expect(undo).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledOnce();
  });

  it('leaves Esc to an open popover and keys to controls that own them', () => {
    const esc = vi.fn();
    overlay.popover = true;
    expect(dispatchDashboardKey('editor', key({ key: 'Escape' }), { escape: esc })).toBe(false);
    overlay.popover = false;
    const slider = document.createElement('div');
    slider.setAttribute('data-cc-keys', '');
    document.body.append(slider);
    expect(dispatchDashboardKey('editor', key({ key: 'ArrowLeft' }, slider), { moveLeft: esc })).toBe(false);
    expect(esc).not.toHaveBeenCalled();
  });

  it('runs canvas commands only with focus in the canvas', () => {
    const move = vi.fn();
    const btn = document.createElement('button');
    const canvas = document.createElement('div');
    canvas.setAttribute('role', 'application');
    const item = document.createElement('div');
    canvas.append(item);
    document.body.append(btn, canvas);
    expect(dispatchDashboardKey('editor', key({ key: 'ArrowLeft' }, btn), { moveLeft: move })).toBe(false);
    expect(dispatchDashboardKey('editor', key({ key: 'ArrowLeft' }, item), { moveLeft: move })).toBe(true);
    expect(move).toHaveBeenCalledOnce();
  });

  it('swallows shell keys in editor and presentation only (rule 3)', () => {
    const t = key({ key: 'T', shiftKey: true });
    const stopT = vi.spyOn(t, 'stopPropagation');
    dispatchDashboardKey('editor', t, {});
    expect(stopT).toHaveBeenCalled();
    const digit = key({ key: '3' });
    const stopD = vi.spyOn(digit, 'stopPropagation');
    dispatchDashboardKey('editor', digit, {});
    expect(stopD).toHaveBeenCalled();
    // '?' opens the editor's own help, the shell's generic help never shows in the editor (A11Y-4)
    const helpFn = vi.fn();
    const help = key({ key: '?', shiftKey: true });
    const stopH = vi.spyOn(help, 'stopPropagation');
    dispatchDashboardKey('editor', help, { help: helpFn });
    expect(stopH).toHaveBeenCalled();
    expect(helpFn).toHaveBeenCalledOnce();
    const help2 = key({ key: '?', shiftKey: true });
    const stopH2 = vi.spyOn(help2, 'stopPropagation');
    dispatchDashboardKey('presentation', help2, {});
    expect(stopH2).toHaveBeenCalled();
    // view mode passes everything it does not handle
    const p = key({ key: 'p' });
    const stopP = vi.spyOn(p, 'stopPropagation');
    dispatchDashboardKey('view', p, {});
    expect(stopP).not.toHaveBeenCalled();
  });

  it('keeps shell keys away from controls that own their keys and lets Esc / Ctrl combos fall back (A11Y-1/2)', () => {
    const tree = document.createElement('div');
    tree.setAttribute('data-cc-keys', '');
    const row = document.createElement('button');
    tree.appendChild(row);
    document.body.appendChild(tree);
    // a digit on the Outline: the control keeps it, the shell must not navigate
    const digit = key({ key: '3' }, row);
    const stopD = vi.spyOn(digit, 'stopPropagation');
    expect(dispatchDashboardKey('editor', digit, {})).toBe(false);
    expect(stopD).not.toHaveBeenCalled();
    expect(overlay.suppressed.has(digit)).toBe(true);
    // Esc and Ctrl+Z reach the control first and run afterwards when it left them alone
    const escape = vi.fn();
    const undo = vi.fn();
    const esc = key({ key: 'Escape' }, row);
    expect(dispatchDashboardKey('editor', esc, { escape })).toBe(false);
    expect(escape).not.toHaveBeenCalled();
    expect(dispatchLateKey('editor', esc, { escape })).toBe(true);
    expect(escape).toHaveBeenCalledOnce();
    const z = key({ key: 'z', ctrlKey: true }, row);
    dispatchDashboardKey('editor', z, { undo });
    expect(dispatchLateKey('editor', z, { undo })).toBe(true);
    expect(undo).toHaveBeenCalledOnce();
    // a control that consumed the key keeps it
    const z2 = key({ key: 'z', ctrlKey: true }, row);
    dispatchDashboardKey('editor', z2, { undo });
    z2.preventDefault();
    expect(dispatchLateKey('editor', z2, { undo })).toBe(false);
    // arrows stay with the control
    const arrow = key({ key: 'ArrowDown' }, row);
    dispatchDashboardKey('editor', arrow, {});
    expect(dispatchLateKey('editor', arrow, { moveDown: vi.fn() })).toBe(false);
  });

  it('runs Save once while Ctrl+S is held (S1)', () => {
    const save = vi.fn();
    dispatchDashboardKey('editor', key({ key: 's', ctrlKey: true }), { save });
    const rep = key({ key: 's', ctrlKey: true, repeat: true });
    expect(dispatchDashboardKey('editor', rep, { save })).toBe(true);
    expect(rep.defaultPrevented).toBe(true);
    expect(save).toHaveBeenCalledOnce();
  });

  it('handles an event once across hook instances', () => {
    const a = vi.fn();
    const b = vi.fn();
    const e = key({ key: 'Delete' });
    const h1: DashboardKeyHandlers<'editor'> = { remove: a };
    const h2: DashboardKeyHandlers<'editor'> = { remove: b };
    expect(dispatchDashboardKey('editor', e, h1)).toBe(true);
    expect(dispatchDashboardKey('editor', e, h2)).toBe(false);
    expect(a).toHaveBeenCalledOnce();
    expect(b).not.toHaveBeenCalled();
  });

  it('passes the digit of a jump', () => {
    const jump = vi.fn();
    dispatchDashboardKey('presentation', key({ key: '4' }), { jump });
    expect(jump.mock.calls[0][1].digit).toBe(4);
  });
});

describe('escape layers (rule 4)', () => {
  it('runs the innermost layer', async () => {
    const { createElement, act } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { useEscapeLayer } = await import('../keyboard');
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const order: string[] = [];
    const mount = (priority: number, name: string) => {
      const host = document.createElement('div');
      const root = createRoot(host);
      function Layer() {
        useEscapeLayer(true, priority, () => order.push(name));
        return null;
      }
      act(() => root.render(createElement(Layer)));
      return () => act(() => root.unmount());
    };
    const u1 = mount(ESC_PRIORITY.selection, 'selection');
    const u2 = mount(ESC_PRIORITY.panel, 'panel');
    expect(runEscapeLayers()).toBe(true);
    u2();
    expect(runEscapeLayers()).toBe(true);
    u1();
    expect(runEscapeLayers()).toBe(false);
    expect(order).toEqual(['panel', 'selection']);
  });
});
