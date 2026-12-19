// Keyboard model of the Custom Dashboard area (spec §5.7, §13). One hook, four scopes:
//
//   useDashboardKeys(scope, handlers, opts?)
//
// registers ONE capture-phase `keydown` listener on window while the calling screen is mounted. It runs before
// the shell's bubble-phase handler in Layout.tsx (G3) and follows the rules of §5.7:
//
//  1. Bail out first: a modal is open (isModalOpen()), the target is a text field (only bindings marked
//     `inField`, i.e. Ctrl+S and F6, pass), `isComposing`, AltGr (Ctrl+Alt with getModifierState('AltGraph')),
//     a control that owns its keys (isKeyOwnedByControl: open popovers, sliders, listboxes …), and Esc while a
//     non-modal popover is open (the popover closes itself in its own document listener, which runs later).
//  2. Consume what is handled: stopPropagation() + preventDefault() for every key a handler accepted.
//     A handler returns `false` to decline (e.g. arrows without a selection); the key then passes on.
//  3. In the scopes 'editor' and 'presentation' the shell's single-key shortcuts (navigation keys, P, T, F, and
//     '?' in presentation; also their Shift variants, which the shell lowercases) are swallowed with
//     stopPropagation() only, so a stray digit cannot leave the editor, Shift+T cannot toggle the theme and
//     P cannot pause a wall display. Ctrl+K and '?' keep working in the editor.
//  4. Esc closes the innermost thing: the editor's 'escape' command runs the escape layers registered with
//     useEscapeLayer() in priority order (ESC_PRIORITY), see runEscapeLayers().
//  5. Ctrl+Z / Ctrl+Y are never intercepted inside a text field (rule 1, they are not `inField`).
//  6. Browser zoom keys (Ctrl + / - / 0) are not bound anywhere.
//  7. Ctrl+B is left to the shell: the editor sets a *locked* sidebar override, which makes the shell swallow it.
//
// Several hooks may serve the same scope at once (EditorPage handles the store-level commands, the canvas the
// spatial ones). An event handled by one instance is skipped by the others, so a command never runs twice.

import { useEffect, useRef } from 'react';
import { isKeyOwnedByControl, isModalOpen, isPopoverOpen, suppressShellKey } from '@/components/ui/overlay';
import { ALL_NAV } from '@/shell/nav';

export type KeyScope = 'management' | 'view' | 'editor' | 'presentation';

/** Commands per scope (the key table of §5.7). */
export type ManagementCommand = 'prev' | 'next' | 'up' | 'down' | 'open' | 'edit' | 'present' | 'rename' | 'delete' | 'menu';
export type ViewCommand = 'edit' | 'present';
export type PresentationCommand = 'exit' | 'prev' | 'next' | 'pause' | 'jump' | 'scrollUp' | 'scrollDown' | 'pageUp' | 'pageDown';
export type EditorCommand =
  | 'save'
  | 'undo'
  | 'redo'
  | 'preview'
  | 'present'
  | 'grid'
  | 'library'
  | 'properties'
  | 'zoomToggle'
  | 'deviceDesktop'
  | 'deviceTablet'
  | 'deviceMobile'
  | 'search'
  | 'nextWidget'
  | 'prevWidget'
  | 'regionNext'
  | 'regionPrev'
  | 'moveLeft'
  | 'moveRight'
  | 'moveUp'
  | 'moveDown'
  | 'resizeLeft'
  | 'resizeRight'
  | 'resizeUp'
  | 'resizeDown'
  | 'grab'
  | 'activate'
  | 'remove'
  | 'duplicate'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'copyStyle'
  | 'pasteStyle'
  | 'selectAll'
  | 'group'
  | 'ungroup'
  | 'menu'
  | 'help'
  | 'escape';

export interface ScopeCommands {
  management: ManagementCommand;
  view: ViewCommand;
  editor: EditorCommand;
  presentation: PresentationCommand;
}

/** What the handler is told about the event. */
export interface KeyInfo {
  /** the target is a text field (only `inField` bindings get here) */
  inField: boolean;
  /** focus is inside the editor canvas (role="application" / data-cd-canvas) or on the page body */
  inCanvas: boolean;
  /** 1–9 for the presentation 'jump' command */
  digit?: number;
}

/** Return `false` to decline the key (it is then neither consumed nor marked handled). */
export type KeyHandler = (e: KeyboardEvent, info: KeyInfo) => boolean | void;

export type DashboardKeyHandlers<S extends KeyScope> = Partial<Record<ScopeCommands[S], KeyHandler>>;

export interface DashboardKeyOptions {
  /** default true; false removes the listener (e.g. a hidden screen) */
  enabled?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// Binding tables

interface Binding<C extends string = string> {
  cmd: C;
  /** normalised key: lowercase letter, a symbol, or a named key ('ArrowLeft', 'Escape', ' ', 'F6') */
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  /** symbols and digits ignore Shift (their character already depends on the layout) */
  anyShift: boolean;
  /** also while a text field has focus */
  inField?: boolean;
  /** only while focus is in the canvas or on the body */
  canvas?: boolean;
}

const NAMED: Record<string, string> = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  esc: 'Escape',
  escape: 'Escape',
  space: ' ',
  enter: 'Enter',
  tab: 'Tab',
  del: 'Delete',
  delete: 'Delete',
  backspace: 'Backspace',
  pageup: 'PageUp',
  pagedown: 'PageDown',
};

/** 'Ctrl+Shift+Z' → binding fields. */
function combo<C extends string>(spec: string, cmd: C, extra: Pick<Binding, 'inField' | 'canvas'> = {}): Binding<C> {
  const parts = spec.split('+');
  const raw = parts.pop() ?? '';
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const lower = raw.toLowerCase();
  let key: string;
  if (NAMED[lower]) key = NAMED[lower];
  else if (/^f\d{1,2}$/.test(lower)) key = raw.toUpperCase();
  else key = raw.length === 1 ? lower : raw;
  const anyShift = key.length === 1 && !/[a-z]/.test(key) && key !== ' ';
  return { cmd, key, ctrl: mods.has('ctrl'), shift: mods.has('shift'), alt: mods.has('alt'), anyShift, ...extra };
}

const MANAGEMENT: Binding<ManagementCommand>[] = [
  combo('left', 'prev'),
  combo('right', 'next'),
  combo('up', 'up'),
  combo('down', 'down'),
  combo('enter', 'open'),
  combo('e', 'edit'),
  combo('f', 'present'),
  combo('F2', 'rename'),
  combo('del', 'delete'),
  combo('Shift+F10', 'menu'),
];

const VIEW: Binding<ViewCommand>[] = [combo('e', 'edit'), combo('f', 'present')];

const PRESENTATION: Binding<PresentationCommand>[] = [
  combo('esc', 'exit'),
  combo('left', 'prev'),
  combo('right', 'next'),
  combo('space', 'pause'),
  ...'123456789'.split('').map((d) => combo(d, 'jump' as const)),
  combo('up', 'scrollUp'),
  combo('down', 'scrollDown'),
  combo('pageup', 'pageUp'),
  combo('pagedown', 'pageDown'),
];

const EDITOR: Binding<EditorCommand>[] = [
  combo('Ctrl+s', 'save', { inField: true }),
  combo('Ctrl+z', 'undo'),
  combo('Ctrl+Shift+z', 'redo'),
  combo('Ctrl+y', 'redo'),
  combo('v', 'preview'),
  combo('f', 'present'),
  combo('g', 'grid'),
  combo('l', 'library'),
  combo('i', 'properties'),
  combo('z', 'zoomToggle'),
  combo('Shift+d', 'deviceDesktop'),
  combo('Shift+t', 'deviceTablet'),
  combo('Shift+m', 'deviceMobile'),
  combo('/', 'search'),
  combo('tab', 'nextWidget', { canvas: true }),
  combo('Shift+tab', 'prevWidget', { canvas: true }),
  combo('F6', 'regionNext', { inField: true }),
  combo('Shift+F6', 'regionPrev', { inField: true }),
  combo('left', 'moveLeft', { canvas: true }),
  combo('right', 'moveRight', { canvas: true }),
  combo('up', 'moveUp', { canvas: true }),
  combo('down', 'moveDown', { canvas: true }),
  combo('Shift+left', 'resizeLeft', { canvas: true }),
  combo('Shift+right', 'resizeRight', { canvas: true }),
  combo('Shift+up', 'resizeUp', { canvas: true }),
  combo('Shift+down', 'resizeDown', { canvas: true }),
  combo('space', 'grab', { canvas: true }),
  combo('enter', 'activate', { canvas: true }),
  combo('del', 'remove', { canvas: true }),
  combo('backspace', 'remove', { canvas: true }),
  combo('Ctrl+d', 'duplicate'),
  combo('Ctrl+c', 'copy'),
  combo('Ctrl+x', 'cut'),
  combo('Ctrl+v', 'paste'),
  combo('Ctrl+Alt+c', 'copyStyle'),
  combo('Ctrl+Alt+v', 'pasteStyle'),
  combo('Ctrl+a', 'selectAll'),
  combo('Ctrl+g', 'group'),
  combo('Ctrl+Shift+g', 'ungroup'),
  combo('Shift+F10', 'menu', { canvas: true }),
  combo('ContextMenu', 'menu', { canvas: true }),
  combo('esc', 'escape'),
  combo('?', 'help'),
];

const TABLES: { [S in KeyScope]: Binding<ScopeCommands[S]>[] } = {
  management: MANAGEMENT,
  view: VIEW,
  editor: EDITOR,
  presentation: PRESENTATION,
};

/** Single keys the shell (Layout.tsx) reacts to: navigation keys, P (pause), T (theme), F (kiosk), '?' (help). */
const SHELL_KEYS = new Set<string>([...ALL_NAV.map((n) => n.key.toLowerCase()), 'p', 't', 'f']);

// ---------------------------------------------------------------------------------------------------------------
// Event helpers (exported for tests and for screens with special needs)

/** Key of an event, normalised like the binding tables (letters lowercase; non-latin layouts fall back to e.code). */
export function normalizedKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const k = e.key;
  if (k.length !== 1) return k;
  const l = k.toLowerCase();
  if (/^[a-z]$/.test(l)) return l;
  // a letter key that types a non-latin character: use its physical position
  if (/^Key[A-Z]$/.test(e.code) && /\p{L}/u.test(l)) return e.code.slice(3).toLowerCase();
  return l;
}

/** True for a text input, textarea, select or contenteditable element (fields handle their own keys). */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest('[contenteditable=""], [contenteditable="true"], [role="textbox"]') !== null;
}

/** True when focus is in the editor canvas (or nowhere in particular: the body). */
export function isCanvasTarget(target: EventTarget | null): boolean {
  if (typeof document === 'undefined') return false;
  if (!target || target === window || target === document || target === document.body || target === document.documentElement) return true;
  return target instanceof Element && target.closest('[data-cd-canvas], [role="application"]') !== null;
}

/** AltGr on Windows layouts arrives as Ctrl+Alt; it must type its character (rule 1). */
export function isAltGraph(e: KeyboardEvent): boolean {
  return e.ctrlKey && e.altKey && typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
}

function matches(b: Binding, e: KeyboardEvent, key: string): boolean {
  if (b.key !== key) return false;
  const ctrl = e.ctrlKey || e.metaKey;
  if (b.ctrl !== ctrl || b.alt !== e.altKey) return false;
  if (!b.anyShift && b.shift !== e.shiftKey) return false;
  return true;
}

/** Digit 1–9 of a key event (also on layouts that need Shift for digits). */
function digitOf(e: KeyboardEvent): number | undefined {
  if (/^[1-9]$/.test(e.key)) return Number(e.key);
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  return m ? Number(m[1]) : undefined;
}

/** Events already handled by one hook instance; others skip them. */
const handledEvents = new WeakSet<Event>();

/**
 * Esc and Ctrl/⌘ combinations that arrived at a control owning its keys. The control gets them first; when it
 * leaves them unconsumed (not defaultPrevented, propagation not stopped) the document-level bubble listener of
 * useDashboardKeys runs the binding afterwards (A11Y-2).
 */
const lateEvents = new WeakSet<Event>();

// Keyboard modality for focus rings (A11Y-3): registered at module load, so it runs before every key listener of
// the dashboard screens and a focus() made by a key handler already sees the keyboard modality.
let keyboardModal = false;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey) keyboardModal = true;
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    () => {
      keyboardModal = false;
    },
    true,
  );
}

/** True when the last input was a key (not a pointer): focus moved now should show a focus ring. */
export function isKeyboardModality(): boolean {
  return keyboardModal;
}

/** Find the binding of a scope for an event (exported for tests). */
export function findBinding<S extends KeyScope>(scope: S, e: KeyboardEvent): Binding<ScopeCommands[S]> | undefined {
  const key = normalizedKey(e);
  const table = TABLES[scope] as Binding<ScopeCommands[S]>[];
  let b = table.find((x) => matches(x, e, key));
  if (!b && scope === 'presentation' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const d = digitOf(e);
    if (d) b = table.find((x) => x.cmd === 'jump');
  }
  return b;
}

/** True for a shell shortcut that rule 3 swallows in this scope. */
function isShellKey(scope: KeyScope, e: KeyboardEvent): boolean {
  if (scope !== 'editor' && scope !== 'presentation') return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  // the editor has its own help (ShortcutsDialog with the "Dashboard editor" keys), presentation none
  if (e.key === '?') return true;
  if (e.key.length !== 1) return false;
  return SHELL_KEYS.has(e.key.toLowerCase()) || (digitOf(e) !== undefined && scope === 'presentation');
}

/**
 * Process one keydown for a scope with a set of handlers. Returns true when the event was handled
 * (consumed). Exported for tests; components use useDashboardKeys().
 */
export function dispatchDashboardKey<S extends KeyScope>(scope: S, e: KeyboardEvent, handlers: DashboardKeyHandlers<S>): boolean {
  if (handledEvents.has(e)) return false;
  // rule 1: bail-outs
  if (e.isComposing || e.keyCode === 229) return false;
  if (isModalOpen()) return false;
  if (isAltGraph(e)) return false;
  if (e.key === 'Escape' && isPopoverOpen()) return false;
  const binding = findBinding(scope, e);
  const inField = isTextField(e.target);
  // controls that own their keys (sliders, listboxes, open popovers) keep them; Ctrl+S / F6 still work there
  if (isKeyOwnedByControl(e.target) && !binding?.inField) {
    if (!inField) {
      // Esc and Ctrl combinations the control does not use run afterwards (rule 1 / 4 / 5 still apply there)
      const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (binding && !binding.canvas && (e.key === 'Escape' || ctrl) && !(e.target instanceof Element && e.target.closest('[data-cc-popover]'))) lateEvents.add(e);
      // rule 3 also for keys that reach such a control: the shell must not act on them
      if (isShellKey(scope, e)) suppressShellKey(e);
    }
    return false;
  }
  if (binding?.cmd === 'save' && e.repeat) {
    // holding Ctrl+S: one Save, the repeats are swallowed (S1)
    handledEvents.add(e);
    e.stopPropagation();
    e.preventDefault();
    return true;
  }
  if (binding && (!inField || binding.inField)) {
    const handler = handlers[binding.cmd as ScopeCommands[S]];
    const inCanvas = isCanvasTarget(e.target);
    if (handler && (!binding.canvas || inCanvas)) {
      const res = handler(e, { inField, inCanvas, digit: binding.cmd === 'jump' ? digitOf(e) : undefined });
      if (res !== false) {
        // rule 2: consume
        handledEvents.add(e);
        e.stopPropagation();
        e.preventDefault();
        return true;
      }
    }
  }
  // rule 3: keep shell shortcuts away from the editor and the wall display
  if (!inField && isShellKey(scope, e)) e.stopPropagation();
  return false;
}

/**
 * The keyboard hook of the dashboard screens (§5.7). Handlers are read through a ref, so passing a new object
 * on every render is fine; the listener is registered once per mount (and per scope / enabled change).
 */
export function useDashboardKeys<S extends KeyScope>(scope: S, handlers: DashboardKeyHandlers<S>, opts: DashboardKeyOptions = {}): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  const enabled = opts.enabled ?? true;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      dispatchDashboardKey(scope, e, ref.current);
    };
    const onLate = (e: KeyboardEvent) => {
      dispatchLateKey(scope, e, ref.current);
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('keydown', onLate);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('keydown', onLate);
    };
  }, [scope, enabled]);
}

/**
 * Bubble-phase fallback on document for Esc / Ctrl combinations that a key-owning control left unconsumed
 * (A11Y-2). Returns true when handled. Exported for tests.
 */
export function dispatchLateKey<S extends KeyScope>(scope: S, e: KeyboardEvent, handlers: DashboardKeyHandlers<S>): boolean {
  if (!lateEvents.has(e) || handledEvents.has(e) || e.defaultPrevented) return false;
  if (isModalOpen() || (e.key === 'Escape' && isPopoverOpen())) return false;
  const binding = findBinding(scope, e);
  if (!binding || binding.canvas) return false;
  const handler = handlers[binding.cmd as ScopeCommands[S]];
  if (!handler) return false;
  const res = handler(e, { inField: false, inCanvas: false });
  if (res === false) return false;
  handledEvents.add(e);
  e.stopPropagation();
  e.preventDefault();
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Esc order (rule 4): popover (handled by the popover itself) → overlay panel / sheet → keyboard drag →
// entered group → version preview → selection → nothing. Preview mode returns to editing first.

export const ESC_PRIORITY = {
  preview: 100,
  panel: 90,
  keyboardDrag: 80,
  enteredGroup: 70,
  versionPreview: 60,
  selection: 50,
} as const;

interface EscapeLayer {
  priority: number;
  seq: number;
  run: () => void;
}

const escapeLayers = new Set<EscapeLayer>();
let escapeSeq = 0;

/** Register an Esc layer while `active`; the highest priority (then the latest) runs first. */
export function useEscapeLayer(active: boolean, priority: number, onEscape: () => void): void {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const layer: EscapeLayer = { priority, seq: ++escapeSeq, run: () => ref.current() };
    escapeLayers.add(layer);
    return () => {
      escapeLayers.delete(layer);
    };
  }, [active, priority]);
}

/** True while an Esc layer above `priority` is registered (e.g. a floating panel above the selection). */
export function hasEscapeLayerAbove(priority: number): boolean {
  for (const l of escapeLayers) if (l.priority > priority) return true;
  return false;
}

/** Run the innermost Esc layer. Returns false when there is nothing to close (Esc then does nothing). */
export function runEscapeLayers(): boolean {
  let top: EscapeLayer | null = null;
  for (const l of escapeLayers) if (!top || l.priority > top.priority || (l.priority === top.priority && l.seq > top.seq)) top = l;
  if (!top) return false;
  top.run();
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Key table for help texts and tooltips (English source strings; t() is applied where shown)

export interface KeyHelpRow {
  keys: string[];
  label: string;
}

export const EDITOR_KEY_HELP: { title: string; rows: KeyHelpRow[] }[] = [
  {
    title: 'Editor',
    rows: [
      { keys: ['Ctrl S'], label: 'Save' },
      { keys: ['Ctrl Z'], label: 'Undo' },
      { keys: ['Ctrl Shift Z', 'Ctrl Y'], label: 'Redo' },
      { keys: ['V'], label: 'Preview on / off' },
      { keys: ['F'], label: 'Present' },
      { keys: ['G'], label: 'Grid overlay' },
      { keys: ['L'], label: 'Widget library' },
      { keys: ['I'], label: 'Properties panel' },
      { keys: ['Z'], label: 'Zoom: fit ↔ 100 %' },
      { keys: ['Shift D', 'Shift T', 'Shift M'], label: 'Device: Desktop · Tablet · Mobile' },
      { keys: ['/'], label: 'Search the library' },
      { keys: ['F6', 'Shift F6'], label: 'Next · previous region' },
      { keys: ['Esc'], label: 'Close the innermost thing' },
      { keys: ['?'], label: 'Keyboard shortcuts' },
    ],
  },
  {
    title: 'Canvas',
    rows: [
      { keys: ['Tab', 'Shift Tab'], label: 'Next · previous widget' },
      { keys: ['←', '→', '↑', '↓'], label: 'Move by one cell' },
      { keys: ['Shift ←', 'Shift →', 'Shift ↑', 'Shift ↓'], label: 'Resize by one cell' },
      { keys: ['Space'], label: 'Grab · drop' },
      { keys: ['Enter'], label: 'Properties · enter the group' },
      { keys: ['Del', 'Backspace'], label: 'Remove' },
      { keys: ['Ctrl D'], label: 'Duplicate' },
      { keys: ['Ctrl C', 'Ctrl X', 'Ctrl V'], label: 'Copy · cut · paste' },
      { keys: ['Ctrl Alt C', 'Ctrl Alt V'], label: 'Copy · paste style' },
      { keys: ['Ctrl A'], label: 'Select all' },
      { keys: ['Ctrl G', 'Ctrl Shift G'], label: 'Group · ungroup' },
      { keys: ['Shift F10'], label: 'Menu of the selection' },
    ],
  },
  {
    title: 'App',
    rows: [
      { keys: ['Ctrl K'], label: 'Command palette' },
      { keys: ['Ctrl B'], label: 'Collapse/expand sidebar' },
    ],
  },
];
