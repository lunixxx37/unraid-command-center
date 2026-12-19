// Grid metrics of the dashboard renderer (spec §5.4.1, §6.3). All app dimensions are rem and rem resolves
// against <html>, so the pixel values of the grid follow the root font size (large-screen steps, presentation
// root size, density). One shared store for every mounted renderer; it re-reads on window resize and on
// attribute changes of <html> (data-density, data-cd-present, style --cd-root-px).
import { useSyncExternalStore } from 'react';

export interface RemMetrics {
  /** px of 1 rem (root font size) */
  rem: number;
  /** row height of the widget grid in rem (--cc-grid-row: 3.5, compact density 3) */
  rowRem: number;
}

const FALLBACK: RemMetrics = { rem: 16, rowRem: 3.5 };

function parseLength(v: string, rem: number): number | null {
  const s = v.trim();
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  if (s.endsWith('px')) return n / rem;
  return n; // rem (tokens.css writes rem)
}

function read(): RemMetrics {
  if (typeof document === 'undefined') return FALLBACK;
  const cs = getComputedStyle(document.documentElement);
  const rem = parseFloat(cs.fontSize) || 16;
  const rowRem = parseLength(cs.getPropertyValue('--cc-grid-row'), rem) ?? 3.5;
  return { rem, rowRem };
}

let current: RemMetrics = FALLBACK;
let started = false;
const listeners = new Set<() => void>();

function refresh() {
  const n = read();
  if (n.rem !== current.rem || n.rowRem !== current.rowRem) {
    current = n;
    for (const l of listeners) l();
  }
}

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  current = read();
  window.addEventListener('resize', refresh);
  // presentation sets data-cd-present / --cd-root-px on <html>; density and kiosk scale are attributes too
  new MutationObserver(() => requestAnimationFrame(refresh)).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-density', 'data-cd-present', 'data-kiosk', 'data-kiosk-scale'] });
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function snapshot() {
  start();
  return current;
}

/** Root font size and grid row height, shared by all renderers. */
export function useRemMetrics(): RemMetrics {
  return useSyncExternalStore(subscribe, snapshot, () => FALLBACK);
}

/** Design px (stored values such as gap 12) → CSS px at the current root size (the theme writes them as rem). */
export function designPx(px: number, m: RemMetrics): number {
  return ((Number(px) || 0) / 16) * m.rem;
}

/** Width of one column of a grid that is `width` px wide with `cols` columns and `gap` px between them. */
export function colWidth(width: number, cols: number, gap: number): number {
  return Math.max(0, (width - gap * (cols - 1)) / Math.max(1, cols));
}

/** Pixel size of `n` cells of size `cell` with `gap` between them. */
export function span(n: number, cell: number, gap: number): number {
  return Math.max(0, n * cell + Math.max(0, n - 1) * gap);
}
