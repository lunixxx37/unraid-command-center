// Non-modal anchored popover: the base of Menu, Select, ColorPopover and IconPicker (custom-dashboard spec §5.6.2).
// It registers as "popover open" (isPopoverOpen) but never as a modal, whatever ARIA role it carries.
// Behaviour: portal to <body>, fixed position next to the anchor (flips and clamps into the viewport),
// closes on Esc (innermost overlay first), outside pointer-down, focus leaving it, and Tab past its ends;
// focus returns to the anchor when it closes while focus was inside.
import { useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { registerPopover } from './overlay';

export type PopoverPlacement = 'bottom-start' | 'bottom' | 'bottom-end' | 'top-start' | 'top' | 'top-end' | 'right-start' | 'left-start';
export type PopoverCloseReason = 'escape' | 'outside' | 'blur' | 'tab' | 'select';
export type PopoverAnchor = HTMLElement | null | RefObject<HTMLElement | null>;

export interface PopoverProps {
  open: boolean;
  onClose: (reason: PopoverCloseReason) => void;
  /** element the popover is placed next to (also excluded from "outside" clicks) */
  anchor: PopoverAnchor;
  placement?: PopoverPlacement;
  /** gap to the anchor in px (default 4) */
  offset?: number;
  /** CSS width, e.g. '15.5rem' */
  width?: string;
  /** at least as wide as the anchor */
  matchAnchorWidth?: boolean;
  /** CSS max-height of the popover box (it is always capped to the viewport) */
  maxHeight?: string;
  /** ARIA role of the popover box; omit when an inner element carries the role (listbox, grid) */
  role?: 'dialog' | 'menu' | 'listbox' | 'group';
  label?: string;
  labelledBy?: string;
  id?: string;
  /** where focus goes on open: first focusable (default), the box itself, an element, or nowhere */
  initialFocus?: 'first' | 'container' | 'none' | RefObject<HTMLElement | null>;
  /** focus the anchor again when the popover closes with focus inside it (default true) */
  returnFocus?: boolean;
  className?: string;
  style?: CSSProperties;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

const VIEWPORT_MARGIN = 8;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function resolveAnchor(a: PopoverAnchor): HTMLElement | null {
  if (!a) return null;
  return a instanceof HTMLElement ? a : a.current;
}

/** Computes the fixed position of a box of size w × h next to rect `a`, flipped and clamped into the viewport. */
export function computePopoverPosition(a: DOMRect, w: number, h: number, placement: PopoverPlacement, offset: number, vw: number, vh: number): { left: number; top: number } {
  const [side, align = 'center'] = placement.split('-') as [string, string | undefined];
  const m = VIEWPORT_MARGIN;
  let left: number;
  let top: number;
  if (side === 'bottom' || side === 'top') {
    const below = a.bottom + offset;
    const above = a.top - offset - h;
    const fitsBelow = below + h <= vh - m;
    const fitsAbove = above >= m;
    top = side === 'bottom' ? (fitsBelow || !fitsAbove ? below : above) : fitsAbove || !fitsBelow ? above : below;
    // neither side fits: use the larger one (content scrolls)
    if (!fitsBelow && !fitsAbove) top = vh - a.bottom > a.top ? below : Math.max(m, above);
    left = align === 'start' ? a.left : align === 'end' ? a.right - w : a.left + a.width / 2 - w / 2;
  } else {
    const right = a.right + offset;
    const leftSide = a.left - offset - w;
    left = side === 'right' ? (right + w <= vw - m || leftSide < m ? right : leftSide) : leftSide >= m || right + w > vw - m ? leftSide : right;
    top = a.top;
  }
  left = Math.min(Math.max(m, left), Math.max(m, vw - w - m));
  top = Math.min(Math.max(m, top), Math.max(m, vh - h - m));
  return { left, top };
}

export function Popover({
  open,
  onClose,
  anchor,
  placement = 'bottom-start',
  offset = 4,
  width,
  matchAnchorWidth,
  maxHeight,
  role,
  label,
  labelledBy,
  id,
  initialFocus = 'first',
  returnFocus = true,
  className = '',
  style,
  onKeyDown,
  children,
}: PopoverProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  // latest props for listeners registered once per open
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  // read once per open
  const focusRef = useRef(initialFocus);
  focusRef.current = initialFocus;

  const reposition = useCallback(() => {
    const box = boxRef.current;
    const a = resolveAnchor(anchorRef.current);
    if (!box) return;
    if (!a) {
      box.style.visibility = 'visible';
      return;
    }
    const r = a.getBoundingClientRect();
    if (matchAnchorWidth) box.style.minWidth = `${r.width}px`;
    const { left, top } = computePopoverPosition(r, box.offsetWidth, box.offsetHeight, placement, offset, window.innerWidth, window.innerHeight);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.visibility = 'visible';
  }, [placement, offset, matchAnchorWidth]);

  // position before paint, then move focus in (a hidden element cannot take focus)
  useLayoutEffect(() => {
    if (open) reposition();
  }, [open, reposition]);
  useLayoutEffect(() => {
    if (!open) return;
    const box = boxRef.current;
    if (!box) return;
    const f = focusRef.current;
    let target: HTMLElement | null = null;
    if (f === 'first') target = box.querySelector<HTMLElement>(FOCUSABLE) ?? box;
    else if (f === 'container') target = box;
    else if (f !== 'none') target = f.current;
    target?.focus({ preventScroll: true });
  }, [open]);

  // registry, Esc, outside pointer, viewport changes
  useEffect(() => {
    if (!open) return;
    const layer = registerPopover();
    const box = boxRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !layer.isTop()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      closeRef.current('escape');
    };
    const onPointer = (e: PointerEvent) => {
      const tgt = e.target as Node | null;
      if (!tgt || box?.contains(tgt) || resolveAnchor(anchorRef.current)?.contains(tgt)) return;
      // a click into a popover opened from this one (nested) is not "outside"
      if (tgt instanceof Element && tgt.closest('[data-cc-popover]')) return;
      closeRef.current('outside');
    };
    let frame = 0;
    const onViewport = (e?: Event) => {
      // scrolling inside the popover (a long list) does not move it
      if (e?.type === 'scroll' && e.target instanceof Node && box?.contains(e.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reposition);
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => onViewport()) : null;
    if (box) ro?.observe(box);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('resize', onViewport);
    window.addEventListener('scroll', onViewport, true);
    return () => {
      layer.release();
      cancelAnimationFrame(frame);
      ro?.disconnect();
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('resize', onViewport);
      window.removeEventListener('scroll', onViewport, true);
      // focus back to the anchor if it was inside the popover (or got lost with it)
      const active = document.activeElement;
      if (returnFocus && (!active || active === document.body || (box && box.contains(active)))) resolveAnchor(anchorRef.current)?.focus({ preventScroll: true });
    };
  }, [open, reposition, returnFocus]);

  if (!open) return null;

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || e.key !== 'Tab') return;
    // Tab past either end leaves the popover: close and continue from the anchor
    const box = boxRef.current;
    if (!box) return;
    const f = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = f[0];
    const last = f[f.length - 1];
    const active = document.activeElement;
    if (!f.length || (e.shiftKey && (active === first || active === box)) || (!e.shiftKey && active === last)) {
      e.preventDefault();
      e.stopPropagation();
      closeRef.current('tab');
    }
  };

  return createPortal(
    <div
      ref={boxRef}
      id={id}
      role={role}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-modal={role === 'dialog' ? false : undefined}
      tabIndex={-1}
      data-cc-popover=""
      className={`cc-popover fixed z-popover flex flex-col overflow-hidden outline-none ${className}`}
      style={{
        left: 0,
        top: 0,
        visibility: 'hidden',
        width,
        maxWidth: `calc(100vw - ${2 * VIEWPORT_MARGIN}px)`,
        maxHeight: maxHeight ? `min(${maxHeight}, calc(100dvh - ${2 * VIEWPORT_MARGIN}px))` : `calc(100dvh - ${2 * VIEWPORT_MARGIN}px)`,
        animation: 'cc-tip-in var(--cc-dur-2) var(--cc-ease-out)',
        ...style,
      }}
      onKeyDown={handleKeyDown}
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null;
        if (!next) return; // pointer-down outside is handled separately
        if (e.currentTarget.contains(next) || resolveAnchor(anchorRef.current)?.contains(next)) return;
        if (next instanceof Element && next.closest('[data-cc-popover]')) return;
        closeRef.current('blur');
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** True for a key that types one character (type-ahead), without Ctrl/Meta/Alt. */
export function isPrintableKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
}

/**
 * Type-ahead for lists and menus: collects typed characters for 600 ms and finds the next item whose label
 * starts with them. Returns a handler: call it with the key event and the current index; it returns the
 * matching index or -1 (and whether the key was consumed).
 */
export function useTypeahead(labels: readonly string[], isDisabled?: (index: number) => boolean) {
  const buf = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return {
    /** text typed so far (a Space continues a search instead of selecting while this is non-empty) */
    pending: () => buf.current,
    handle: (key: string, from: number): number => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => (buf.current = ''), 600);
      const repeat = buf.current.length === 1 && key.toLowerCase() === buf.current;
      buf.current = repeat ? buf.current : buf.current + key.toLowerCase();
      const n = labels.length;
      if (!n) return -1;
      // a fresh or repeated single letter cycles to the next match; a longer prefix may stay on the current item
      const start = buf.current.length === 1 ? from + 1 : Math.max(from, 0);
      for (let k = 0; k < n; k++) {
        const i = (((start + k) % n) + n) % n;
        if (isDisabled?.(i)) continue;
        if (labels[i].toLowerCase().startsWith(buf.current)) return i;
      }
      return -1;
    },
  };
}
