// Panel layout helpers of the editor frame (spec §5.1).
//
// | window width  | mode      | library / properties                                              |
// | ≥ 1440 px     | 'docked'  | docked asides (288 px / 320 px) left and right of the canvas      |
// | 1024–1439 px  | 'overlay' | non-modal overlay panels sliding over the full-width canvas        |
// | 640–1023 px   | 'sheet'   | library as a bottom sheet (48 %), properties as a right sheet      |
// | < 640 px      | 'phone'   | Arrange view (a list of the mobile layout); full-screen sheets     |

import { useMedia } from '@/lib/hooks';

export type PanelMode = 'docked' | 'overlay' | 'sheet' | 'phone';

/** Fixed dimensions of the editor frame in px (§5.1). */
export const EDITOR_DIMENSIONS = {
  toolbar: 48,
  library: 288,
  properties: 320,
  canvasMin: 480,
  edgeButton: 28,
} as const;

/** Window-width mode of the editor frame. */
export function usePanelMode(): PanelMode {
  const docked = useMedia('(min-width: 1440px)');
  const overlay = useMedia('(min-width: 1024px)');
  const sheet = useMedia('(min-width: 640px)');
  if (docked) return 'docked';
  if (overlay) return 'overlay';
  if (sheet) return 'sheet';
  return 'phone';
}

/** Zoom steps of the toolbar menu (Fit is separate). */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25] as const;

/** F6 / Shift+F6: move focus to the next / previous visible region (toolbar → library → canvas → properties). */
export function cycleRegion(dir: 1 | -1, root: ParentNode = document): boolean {
  const regions = [...root.querySelectorAll<HTMLElement>('[data-cd-region]')].filter((r) => r.offsetParent !== null || r.getClientRects().length > 0);
  if (!regions.length) return false;
  const active = document.activeElement;
  const cur = regions.findIndex((r) => active && r.contains(active));
  const next = regions[(cur + dir + regions.length) % regions.length] ?? regions[0];
  focusRegion(next);
  return true;
}

const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Focus the remembered or first focusable element of a region (or the region itself). */
export function focusRegion(region: HTMLElement): void {
  const target =
    region.querySelector<HTMLElement>('[aria-selected="true"][tabindex], [tabindex="0"][data-cd-id]') ??
    region.querySelector<HTMLElement>('[role="toolbar"] [tabindex="0"]') ??
    region.querySelector<HTMLElement>(FOCUSABLE);
  if (target) target.focus({ preventScroll: true });
  else {
    if (!region.hasAttribute('tabindex')) region.tabIndex = -1;
    region.focus({ preventScroll: true });
  }
}
