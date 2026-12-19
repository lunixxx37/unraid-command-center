// Roving tabindex for the editor toolbar (spec §13: role="toolbar" with roving tabindex). One Tab stop for the
// whole toolbar; ←/→ move between controls, Home/End jump to the ends. A segmented control is one stop (its
// pressed option); inside it ←/→ switch the option as before and move on to the next control at its ends.
// Text fields keep their arrow keys. Controls that appear later (problem button, rename field) are picked up
// by a MutationObserver.

import { useEffect, useRef, type RefObject } from 'react';

const CONTROL = 'button, input, [role="combobox"], [tabindex]';

function visible(el: HTMLElement): boolean {
  return el.offsetParent !== null || el.getClientRects().length > 0;
}

/** Tab stops in DOM order; a segmented control contributes one entry (its pressed option). */
function stops(root: HTMLElement): HTMLElement[] {
  const list = collect(root, true);
  // never leave the toolbar without a tab stop (no layout information, e.g. before the first paint)
  return list.length ? list : collect(root, false);
}

function collect(root: HTMLElement, checkVisible: boolean): HTMLElement[] {
  const out: HTMLElement[] = [];
  const seen = new Set<Element>();
  for (const el of root.querySelectorAll<HTMLElement>(CONTROL)) {
    if (el.closest('[data-roving-skip]') || (checkVisible && !visible(el))) continue;
    if (el.getAttribute('aria-hidden') === 'true' || (el instanceof HTMLButtonElement && el.disabled)) continue;
    const seg = el.closest('.cc-seg');
    if (seg) {
      if (seen.has(seg)) continue;
      seen.add(seg);
      out.push(seg.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? el);
      continue;
    }
    if (el.matches('[role="status"]') && !el.hasAttribute('tabindex')) continue;
    out.push(el);
  }
  return out;
}

function allControls(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(CONTROL)].filter((el) => !el.closest('[data-roving-skip]'));
}

export function useRovingToolbar(ref: RefObject<HTMLElement | null>): void {
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    let applying = false;
    const apply = () => {
      if (applying) return;
      applying = true;
      const list = stops(root);
      let cur = current.current;
      if (cur && !list.includes(cur)) {
        // a segmented option that is no longer pressed: its group's pressed option takes over
        const seg = cur.isConnected ? cur.closest('.cc-seg') : null;
        cur = seg ? (list.find((s) => seg.contains(s)) ?? null) : null;
      }
      if (!cur) cur = list[0] ?? null;
      current.current = cur;
      for (const el of allControls(root)) {
        const want = el === cur ? '0' : '-1';
        if (el.getAttribute('tabindex') !== want) el.setAttribute('tabindex', want);
      }
      applying = false;
    };

    const focusStop = (el: HTMLElement | undefined) => {
      if (!el) return;
      current.current = el;
      apply();
      el.focus();
    };

    const onFocusIn = (e: FocusEvent) => {
      const tgt = e.target as HTMLElement;
      const list = stops(root);
      const seg = tgt.closest('.cc-seg');
      const stop = seg ? list.find((s) => seg.contains(s)) : list.find((s) => s === tgt || s.contains(tgt));
      if (stop && stop !== current.current) {
        current.current = seg ? (tgt as HTMLElement) : stop;
        apply();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
      const tgt = e.target as HTMLElement;
      if (tgt instanceof HTMLInputElement || tgt.isContentEditable) return;
      const list = stops(root);
      if (!list.length) return;
      const seg = tgt.closest('.cc-seg');
      if (seg && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const opts = [...seg.querySelectorAll<HTMLElement>('button')];
        const i = opts.indexOf(tgt);
        const inside = e.key === 'ArrowRight' ? i < opts.length - 1 : i > 0;
        if (inside) {
          // the Segmented switches the option; keep focus on the newly pressed one
          requestAnimationFrame(() => focusStop(seg.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? undefined));
          return;
        }
      }
      const idx = list.findIndex((s) => s === tgt || s.contains(tgt) || (seg !== null && seg.contains(s)));
      let next = idx;
      if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      else if (e.key === 'ArrowRight') next = Math.min(list.length - 1, idx + 1);
      else next = Math.max(0, idx - 1);
      if (next === idx && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      focusStop(list[next]);
    };

    apply();
    const mo = new MutationObserver(() => apply());
    mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'disabled', 'hidden', 'class'] });
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('keydown', onKeyDown);
    return () => {
      mo.disconnect();
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('keydown', onKeyDown);
    };
  }, [ref]);
}
