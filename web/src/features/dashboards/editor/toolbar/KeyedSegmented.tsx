// Segmented controls of the toolbar are re-keyed when their label form changes (Segmented measures its thumb only on
// a value change, so a collapse of the labels remounts it). A remount under keyboard focus would drop the focus to
// the body (A11Y-14): this hook notices that focus was in the control (found by its aria-label) before the swap and
// puts it back on the pressed option. No wrapper element, so the toolbar's width measuring is unchanged.
import { useLayoutEffect, useRef } from 'react';

function segmentOf(label: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>(`[data-cd-region="toolbar"] .cc-seg[aria-label="${CSS.escape(label)}"]`);
}

export function useKeepFocusOnRemount(remountKey: string, label: string): void {
  const prevKey = useRef(remountKey);
  const restore = useRef(false);
  if (prevKey.current !== remountKey) {
    // render runs before the old control leaves the DOM: is the focus still in it?
    const seg = segmentOf(label);
    restore.current = !!seg && seg.contains(document.activeElement);
    prevKey.current = remountKey;
  }
  useLayoutEffect(() => {
    if (!restore.current) return;
    restore.current = false;
    const seg = segmentOf(label);
    (seg?.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? seg?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  }, [remountKey, label]);
}
