// Dialog, confirmation dialog, drawer and toasts (DESIGN §6.15–6.17).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { X, CircleCheck, OctagonAlert, Info, TriangleAlert } from 'lucide-react';
import { Button, Kbd } from './controls';
import { useMedia } from '@/lib/hooks';
import { t, t as tr } from '@/i18n';

// Stack of open overlays: only the topmost one handles Esc and the focus trap
const overlayStack: symbol[] = [];

function useFocusTrap(active: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const me = Symbol('overlay');
    overlayStack.push(me);
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const key = (e: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== me) return;
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        onClose();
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
      const i = overlayStack.indexOf(me);
      if (i >= 0) overlayStack.splice(i, 1);
      prev?.focus?.();
    };
  }, [active, onClose]);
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

/** Confirmation for destructive actions. Focus starts on "Cancel"; optional type-to-confirm. */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, facts, actionLabel, danger = true, requireText, busy }: { open: boolean; onClose: () => void; onConfirm: () => void; title: ReactNode; children?: ReactNode; facts?: [ReactNode, ReactNode][]; actionLabel: string; danger?: boolean; requireText?: string; busy?: boolean }) {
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
interface Toast { id: number; tone: 'ok' | 'warn' | 'crit' | 'info'; title: string; detail?: string }
const useToasts = create<{ list: Toast[]; push: (t: Omit<Toast, 'id'>) => void; drop: (id: number) => void }>((set, get) => ({
  list: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    set({ list: [...get().list, { ...t, id }].slice(-3) });
    setTimeout(() => get().drop(id), t.tone === 'crit' ? 10000 : 5000);
  },
  drop: (id) => set({ list: get().list.filter((x) => x.id !== id) }),
}));
export const toast = (t: Omit<Toast, 'id'>) => useToasts.getState().push(t);

export function Toasts() {
  const list = useToasts((s) => s.list);
  const drop = useToasts((s) => s.drop);
  const I = { ok: CircleCheck, warn: TriangleAlert, crit: OctagonAlert, info: Info };
  return createPortal(
    <div className="pointer-events-none fixed bottom-4 right-4 z-toast flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {list.map((t) => {
        const Icon = I[t.tone];
        return (
          <div key={t.id} className="cc-float pointer-events-auto flex gap-2.5 rounded-[var(--cc-radius-lg)] px-3.5 py-3 shadow-popover" style={{ animation: 'cc-drawer-in var(--cc-dur-3) var(--cc-ease-out)' }}>
            <Icon className="mt-px size-4" style={{ color: `var(--cc-${t.tone}-text)` }} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-fg-1">{t.title}</div>
              {t.detail && <div className="mt-0.5 text-xs text-fg-3">{t.detail}</div>}
            </div>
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
