// Dialog, confirmation dialog, drawer and toasts (DESIGN §6.15–6.17).
// Also the overlay registries used by global keyboard handlers (custom-dashboard spec §5.7 rule 1 and 4):
// isModalOpen() is true while a modal overlay is mounted, isPopoverOpen() while a non-modal Popover is open.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { X, CircleCheck, OctagonAlert, Info, TriangleAlert } from 'lucide-react';
import { Button, Kbd } from './controls';
import { useMedia } from '@/lib/hooks';
import { useShell } from '@/shell/shellStore';
import { t, t as tr } from '@/i18n';

// Stack of open overlays (modal dialogs, drawers and non-modal popovers): only the topmost one handles Esc
// and the focus trap. A popover opened inside a dialog therefore gets Esc first.
const overlayStack: symbol[] = [];

// ---------- Modal registry ----------
// Not a `[role="dialog"]` DOM query: the non-modal popovers may carry that role too.
const modals = new Set<symbol>();

/**
 * Registers a modal overlay that is not built on Dialog/Drawer (command palette, custom sheets).
 * Returns the unregister function. Dialog, ConfirmDialog and Drawer register themselves.
 */
export function registerModal(): () => void {
  const me = Symbol('modal');
  modals.add(me);
  return () => {
    modals.delete(me);
  };
}

/** Hook form of registerModal: registered while `active` is true and the component is mounted. */
export function useModalRegistration(active: boolean): void {
  useEffect(() => (active ? registerModal() : undefined), [active]);
}

/** True while a Dialog, ConfirmDialog, Drawer or another registered modal (palette, help) is mounted. */
export function isModalOpen(): boolean {
  return modals.size > 0;
}

// ---------- Popover registry ----------
const popovers = new Set<symbol>();

/** Handle returned by registerPopover. */
export interface PopoverLayer {
  /** true while this popover is the innermost open overlay (it owns Esc and Tab) */
  isTop: () => boolean;
  release: () => void;
}

/** Used by the Popover primitive. Registers "popover open" (not modal) and puts the popover on the Esc stack. */
export function registerPopover(): PopoverLayer {
  const me = Symbol('popover');
  popovers.add(me);
  overlayStack.push(me);
  return {
    isTop: () => overlayStack[overlayStack.length - 1] === me,
    release: () => {
      popovers.delete(me);
      const i = overlayStack.indexOf(me);
      if (i >= 0) overlayStack.splice(i, 1);
    },
  };
}

/** True while any non-modal popover (menu, select list, colour or icon popover) is open. */
export function isPopoverOpen(): boolean {
  return popovers.size > 0;
}

/**
 * True when a key event target belongs to a control that handles its own keys: inside an open popover or
 * a control marked with `data-cc-keys` (slider, stepper, listbox, icon grid, colour square).
 * Global capture-phase handlers should leave such events alone.
 */
export function isKeyOwnedByControl(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[data-cc-keys], [data-cc-popover]');
}

/**
 * Key events a screen has claimed for itself although it did not consume them (they still reach the focused
 * control): the shell's single-key shortcuts (Layout.tsx) skip them. Used by the dashboard editor and
 * presentation (§5.7 rule 3) for keys that pass through controls owning their keys.
 */
const shellSuppressed = new WeakSet<Event>();
export function suppressShellKey(e: Event): void {
  shellSuppressed.add(e);
}
export function isShellKeySuppressed(e: Event): boolean {
  return shellSuppressed.has(e);
}

function useFocusTrap(active: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Latest onClose in a ref: an inline callback must not re-run the effect, which would move this overlay
  // to the top of the stack (above a popover opened inside it) and send focus back to the opener.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!active) return;
    const me = Symbol('overlay');
    overlayStack.push(me);
    modals.add(me);
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const key = (e: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== me) return;
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key === 'Tab' && el) {
        const f = el.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      modals.delete(me);
      const i = overlayStack.indexOf(me);
      if (i >= 0) overlayStack.splice(i, 1);
      prev?.focus?.();
    };
  }, [active]);
  return ref;
}

export function Dialog({ open, onClose, title, icon, children, footer, width = '30rem' }: { open: boolean; onClose: () => void; title: ReactNode; icon?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  const ref = useFocusTrap(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-dialog flex items-center justify-center p-4" style={{ background: 'var(--cc-scrim)', animation: 'cc-fade-in var(--cc-dur-3) var(--cc-ease-out)' }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" className="cc-float-strong w-full rounded-[var(--cc-radius-xl)] shadow-dialog" style={{ maxWidth: width, animation: 'cc-dialog-in var(--cc-dur-3) var(--cc-ease-out)' }}>
        <div className="flex items-center gap-2.5 px-5 pb-2 pt-4">
          {icon}
          <h2 className="text-md font-semibold text-fg-1">{title}</h2>
          <button className="cc-iconbtn ml-auto" aria-label={t('Close')} onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="px-5 pb-4 text-sm text-fg-2">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line-1 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Optional middle button of a ConfirmDialog ("Leave, keep draft", "Keep widgets"). */
export interface ConfirmSecondary {
  label: string;
  onClick: () => void;
  /** default 'secondary' */
  variant?: 'secondary' | 'tertiary' | 'danger';
  disabled?: boolean;
}

/**
 * Confirmation for destructive actions. Focus starts on "Cancel"; optional type-to-confirm.
 * `secondary` adds a third button between Cancel and the main action (it is not gated by requireText).
 */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, facts, actionLabel, danger = true, requireText, busy, secondary }: { open: boolean; onClose: () => void; onConfirm: () => void; title: ReactNode; children?: ReactNode; facts?: [ReactNode, ReactNode][]; actionLabel: string; danger?: boolean; requireText?: string; busy?: boolean; secondary?: ConfirmSecondary }) {
  const [typed, setTyped] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) {
      setTyped('');
      setTimeout(() => cancelRef.current?.focus(), 30);
    }
  }, [open]);
  const ok = !requireText || typed === requireText;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      icon={danger ? <TriangleAlert className="size-[1.125rem] text-warn-fg" /> : undefined}
      footer={
        <>
          <Button ref={cancelRef} variant="tertiary" onClick={onClose}>
            {t('Cancel')} <Kbd>Esc</Kbd>
          </Button>
          {secondary && (
            <Button variant={secondary.variant ?? 'secondary'} onClick={secondary.onClick} disabled={secondary.disabled || busy}>
              {secondary.label}
            </Button>
          )}
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={!ok || busy}>
            {actionLabel}
          </Button>
        </>
      }
    >
      {children}
      {facts && facts.length > 0 && (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-[var(--cc-radius-md)] bg-bg-2 px-3 py-2.5 text-xs">
          {facts.map(([k, v], i) => (
            <div key={i} className="contents">
              <dt className="text-fg-3">{k}</dt>
              <dd className="num text-fg-1">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {requireText && (
        <label className="mt-3 flex flex-col gap-1.5">
          <span className="text-xs text-fg-3">
            {(() => {
              const [a, b] = t('To confirm, type {name}').split('{name}');
              return (
                <>
                  {a}
                  <b className="num text-fg-1">{requireText}</b>
                  {b}
                </>
              );
            })()}
          </span>
          <input className="cc-input num" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
      )}
    </Dialog>
  );
}

/** Drawer from the right (bottom sheet on phones). The page stays usable on desktop. */
export function Drawer({ open, onClose, title, status, actions, tabs, children, width }: { open: boolean; onClose: () => void; title: ReactNode; status?: ReactNode; actions?: ReactNode; tabs?: ReactNode; children: ReactNode; width?: string }) {
  const ref = useFocusTrap(open, onClose);
  const mobile = useMedia('(max-width: 639px)');
  const wide = useMedia('(min-width: 2560px)');
  if (!open) return null;
  const panel = (
    <aside
      ref={ref}
      role="dialog"
      aria-modal={mobile}
      className="cc-float fixed z-drawer flex flex-col shadow-dialog"
      style={
        mobile
          ? { left: 0, right: 0, bottom: 0, height: '92dvh', borderRadius: 'var(--cc-radius-xl) var(--cc-radius-xl) 0 0', animation: 'cc-sheet-in var(--cc-dur-3) var(--cc-ease-out)' }
          : { top: 'calc(var(--cc-statusbar-h) + 0.5rem)', right: '0.5rem', bottom: '0.5rem', width: width ?? (wide ? '40rem' : '35rem'), maxWidth: 'calc(100vw - 1rem)', borderRadius: 'var(--cc-radius-xl)', animation: 'cc-drawer-in var(--cc-dur-3) var(--cc-ease-out)' }
      }
    >
      <header className="flex min-h-14 items-center gap-2.5 border-b border-line-1 px-4">
        <h2 className="min-w-0 truncate text-md font-semibold text-fg-1">{title}</h2>
        {status}
        <div className="ml-auto flex items-center gap-1">
          {actions}
          <button className="cc-iconbtn" aria-label={t('Close')} onClick={onClose}>
            <X />
          </button>
        </div>
      </header>
      {tabs && <div className="px-4">{tabs}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
    </aside>
  );
  return createPortal(
    mobile ? (
      <div className="fixed inset-0 z-drawer" style={{ background: 'var(--cc-scrim)' }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        {panel}
      </div>
    ) : (
      panel
    ),
    document.body,
  );
}

// ---------- Toasts ----------
export type ToastTone = 'ok' | 'warn' | 'crit' | 'info';

/** Button inside a toast (Undo, Open, Edit …). Clicking it runs onClick and dismisses the toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastBase {
  /** default 'info' */
  tone?: ToastTone;
  detail?: string;
  action?: ToastAction;
  /** ms until auto-dismiss; default 5000 (crit 10000); 0 or Infinity = stays until closed */
  duration?: number;
  /** pause the timer while the toast is hovered or focused; default true when an action is given */
  holdOnHover?: boolean;
  /**
   * Toasts with the same key replace each other ("Preset ‘…’ applied" after another preset). Without a key, a
   * toast with the same tone, title and detail as one on screen replaces it. The new toast (its action, its
   * timer) wins and is added at the end, so it is announced again like any new toast.
   */
  key?: string;
}
/** `title` is the established name; `message` is accepted as an alias. */
export type ToastInput = ToastBase & ({ title: string; message?: never } | { message: string; title?: never });

interface Toast {
  id: number;
  /** identity for replacing (see ToastBase.key) */
  key: string;
  tone: ToastTone;
  title: string;
  detail?: string;
  action?: ToastAction;
  hold: boolean;
}

// Timers live outside React so toasts expire even while <Toasts/> re-renders; `remaining` supports pausing.
const timers = new Map<number, { handle: ReturnType<typeof setTimeout> | null; remaining: number; started: number }>();

const useToasts = create<{ list: Toast[]; push: (t: ToastInput) => number; drop: (id: number) => void; hold: (id: number) => void; release: (id: number) => void }>((set, get) => {
  const schedule = (id: number, ms: number) => {
    if (!Number.isFinite(ms) || ms <= 0) return;
    timers.set(id, { handle: setTimeout(() => get().drop(id), ms), remaining: ms, started: Date.now() });
  };
  return {
    list: [],
    push: (input) => {
      const id = Date.now() + Math.random();
      const tone = input.tone ?? 'info';
      const title = input.title ?? input.message ?? '';
      const key = input.key !== undefined ? `k:${input.key}` : `t:${tone}\u0000${title}\u0000${input.detail ?? ''}`;
      const next: Toast = { id, key, tone, title, detail: input.detail, action: input.action, hold: input.holdOnHover ?? !!input.action };
      // a toast with the same key (or the same text) is replaced instead of stacking a duplicate
      const cur = get().list;
      const replaced = cur.filter((x) => x.key === key);
      const list = [...cur.filter((x) => x.key !== key), next];
      // keep at most three; replaced and dropped ones lose their timers
      for (const old of [...replaced, ...list.slice(0, Math.max(0, list.length - 3))]) {
        const tm = timers.get(old.id);
        if (tm?.handle) clearTimeout(tm.handle);
        timers.delete(old.id);
      }
      set({ list: list.slice(-3) });
      schedule(id, input.duration ?? (tone === 'crit' ? 10000 : 5000));
      return id;
    },
    drop: (id) => {
      const tm = timers.get(id);
      if (tm?.handle) clearTimeout(tm.handle);
      timers.delete(id);
      set({ list: get().list.filter((x) => x.id !== id) });
    },
    hold: (id) => {
      const tm = timers.get(id);
      if (!tm || !tm.handle) return;
      clearTimeout(tm.handle);
      timers.set(id, { handle: null, remaining: Math.max(0, tm.remaining - (Date.now() - tm.started)), started: 0 });
    },
    release: (id) => {
      const tm = timers.get(id);
      if (!tm || tm.handle) return;
      // give the reader at least a moment after leaving the toast
      schedule(id, Math.max(tm.remaining, 1500));
    },
  };
});

/**
 * Shows a toast and returns its id (for dismissToast). Backwards compatible with `{ tone, title, detail }`.
 * A toast with the same `key` or the same text as one on screen replaces it (see ToastBase.key).
 * While a dashboard is presented (shell state `presenting`) toasts are dropped, not queued (Custom Dashboard
 * spec §10.2: a wall display has no reader for them); the call then returns -1.
 */
export const toast = (input: ToastInput): number => (useShell.getState().presenting ? -1 : useToasts.getState().push(input));

// Toasts already on screen when a presentation starts are dropped as well (with their timers).
useShell.subscribe((s, prev) => {
  if (!s.presenting || prev.presenting) return;
  const { list, drop } = useToasts.getState();
  for (const x of list) drop(x.id);
});

/** Removes a toast before it expires (e.g. when its Undo is no longer possible). */
export const dismissToast = (id: number): void => useToasts.getState().drop(id);

export function Toasts() {
  const list = useToasts((s) => s.list);
  const { drop, hold, release } = useToasts.getState();
  const I = { ok: CircleCheck, warn: TriangleAlert, crit: OctagonAlert, info: Info };
  return createPortal(
    <div className="pointer-events-none fixed bottom-4 right-4 z-toast flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {list.map((t) => {
        const Icon = I[t.tone];
        const pause = t.hold ? () => hold(t.id) : undefined;
        const resume = t.hold ? () => release(t.id) : undefined;
        return (
          <div
            key={t.id}
            className="cc-float pointer-events-auto flex gap-2.5 rounded-[var(--cc-radius-lg)] px-3.5 py-3 shadow-popover"
            style={{ animation: 'cc-drawer-in var(--cc-dur-3) var(--cc-ease-out)' }}
            onMouseEnter={pause}
            onMouseLeave={resume}
            onFocus={pause}
            onBlur={(e) => {
              if (resume && !e.currentTarget.contains(e.relatedTarget as Node | null)) resume();
            }}
          >
            <Icon className="mt-px size-4" style={{ color: `var(--cc-${t.tone}-text)` }} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-fg-1">{t.title}</div>
              {t.detail && <div className="mt-0.5 text-xs text-fg-3">{t.detail}</div>}
            </div>
            {t.action && (
              <button
                type="button"
                className="-my-1 h-[1.625rem] flex-none self-center rounded-[var(--cc-radius-sm)] px-2 text-xs font-medium text-accent-fg hover:bg-accent-bg"
                onClick={() => {
                  const run = t.action?.onClick;
                  drop(t.id);
                  run?.();
                }}
              >
                {t.action.label}
              </button>
            )}
            <button className="text-fg-3 hover:text-fg-1" aria-label={tr('Close')} onClick={() => drop(t.id)}>
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
