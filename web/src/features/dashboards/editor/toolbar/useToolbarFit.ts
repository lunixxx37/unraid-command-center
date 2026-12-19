// Progressive collapse of the editor toolbar (spec §5.2, QA Q2). The toolbar must fit from a 1280 px window
// (app sidebar 64 px) without clipping Save. Instead of fixed breakpoints it measures: the natural width of its
// children (every child is flex-none, so its box is its natural width; flexible spacers count with their
// min-width) against the available width, and raises a squeeze step while the content does not fit. Each step
// collapses one more thing in the order of EditorToolbar's SQUEEZE table. The natural width of every step that
// was measured is remembered, so the toolbar steps back only when the less collapsed form fits again (no
// oscillation); a change of the content (name, range shown, problem button) forgets the remembered widths.

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Number of collapse steps (see EditorToolbar). */
export const SQUEEZE_MAX = 8;

/** Natural width of a flex row whose children do not shrink; children marked data-tb-flex count with their min-width. */
export function naturalWidth(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  const gap = parseFloat(cs.columnGap) || 0;
  let sum = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  let n = 0;
  for (const c of Array.from(el.children) as HTMLElement[]) {
    const st = getComputedStyle(c);
    if (st.display === 'none' || st.position === 'absolute' || st.position === 'fixed') continue;
    sum += c.dataset.tbFlex !== undefined ? parseFloat(st.minWidth) || 0 : c.offsetWidth;
    n++;
  }
  return sum + gap * Math.max(0, n - 1);
}

/** Pure step decision (exported for tests). `need` maps measured steps to their natural width. */
export function nextStep(step: number, natural: number, available: number, need: Map<number, number>, max = SQUEEZE_MAX): number {
  const prev = need.get(step);
  // the content changed since this step was measured: forget every remembered width
  if (prev !== undefined && Math.abs(prev - natural) > 1) need.clear();
  need.set(step, natural);
  if (natural > available + 0.5) return Math.min(max, step + 1);
  if (step > 0) {
    const less = need.get(step - 1);
    if (less === undefined || less <= available + 0.5) return step - 1;
  }
  return step;
}

/**
 * Squeeze step (0 … SQUEEZE_MAX) for the toolbar element. Re-measured after every render of the toolbar and
 * whenever the toolbar or one of its children changes size.
 */
export function useToolbarFit(ref: RefObject<HTMLElement | null>, enabled = true): number {
  const [step, setStep] = useState(0);
  const stepRef = useRef(step);
  stepRef.current = step;
  const need = useRef(new Map<number, number>());

  const check = useCallback(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const available = el.clientWidth;
    // no layout (hidden, jsdom): keep the current step
    if (!available) return;
    const next = nextStep(stepRef.current, naturalWidth(el), available, need.current);
    if (next !== stepRef.current) {
      stepRef.current = next;
      setStep(next);
    }
  }, [ref, enabled]);

  // after every render: the content may have changed (layout effect, so a collapse never paints overflowing)
  useLayoutEffect(() => {
    check();
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !enabled || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => check());
    const observeAll = () => {
      ro.disconnect();
      ro.observe(el);
      for (const c of Array.from(el.children)) ro.observe(c);
    };
    observeAll();
    // children that appear or disappear later (problem button, range select)
    const mo = new MutationObserver(() => {
      observeAll();
      check();
    });
    mo.observe(el, { childList: true });
    // web fonts change every text width: forget what was measured with the fallback font
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    const onFonts = () => {
      need.current.clear();
      check();
    };
    fonts?.addEventListener?.('loadingdone', onFonts);
    return () => {
      ro.disconnect();
      mo.disconnect();
      fonts?.removeEventListener?.('loadingdone', onFonts);
    };
  }, [ref, enabled, check]);

  useLayoutEffect(() => {
    if (!enabled && stepRef.current !== 0) setStep(0);
  }, [enabled]);

  return enabled ? step : 0;
}
