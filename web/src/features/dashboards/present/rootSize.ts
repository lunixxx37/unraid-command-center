// Presentation root size (spec §6.3, §10.2 "Scaling"). Presentation owns the window, so the whole dashboard is
// scaled through the root font size: PresentationShell writes `--cd-root-px` (always px, never %) and
// `data-cd-present` on <html>; app.css applies `html[data-cd-present] { font-size: var(--cd-root-px) }`.
// Pure functions only, so the formulas are unit tested.
import { chooseDevice } from '../render/device';
import type { Design, Device, PresentationSettings } from '../model/types';

/** Logical Desktop width at size scale 1 (the editor's Desktop sheet, §9.1). */
export const DESKTOP_LOGICAL_W = 1280;
export const ROOT_PX_MIN = 10;
export const ROOT_PX_MAX = 64;

/** The app's root size for a window width, as in tokens.css (16 px, 18 px from 2560 px, 27 px from 3840 px). */
export function baseRootPx(windowW: number): number {
  if (windowW >= 3840) return 27;
  if (windowW >= 2560) return 18;
  return 16;
}

/** Rounded to 0.5 px and limited to 10–64 px (§6.3). */
export function clampRootPx(px: number): number {
  if (!Number.isFinite(px) || px <= 0) return 16;
  const r = Math.round(px * 2) / 2;
  return Math.min(ROOT_PX_MAX, Math.max(ROOT_PX_MIN, r));
}

/**
 * Fit screen rounds down to 0.5 px (then limits to 10–64 px): rounding up could push the last rows of a
 * dashboard that fits exactly a few px below the screen edge.
 */
export function fitRootPx(px: number): number {
  if (!Number.isFinite(px) || px <= 0) return 16;
  return clampRootPx(Math.floor(px * 2 + 1e-9) / 2);
}

const SIZE_SCALES = [0.875, 1, 1.12, 1.25, 1.5];

/** The dashboard's size scale, defensively limited to the values the editor offers. */
export function sizeScaleOf(design: Pick<Design, 'sizeScale'> | null | undefined): number {
  const n = Number(design?.sizeScale);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(SIZE_SCALES[SIZE_SCALES.length - 1], Math.max(SIZE_SCALES[0], n));
}

/** Height of the fold guide in logical px for a logical width (§5.4.2 fold guide), or null without a guide. */
export function foldHeight(foldGuide: Design['foldGuide'] | undefined, logicalW: number): number | null {
  switch (foldGuide) {
    case '16:9':
      return (logicalW * 9) / 16;
    case '16:10':
      return (logicalW * 10) / 16;
    case '21:9':
      return (logicalW * 9) / 21;
    default:
      return null;
  }
}

const FACTOR: Record<Exclude<PresentationSettings['scale'], 'fit-screen'>, number> = { 'fit-width': 1, '100': 1, '125': 1.25, '150': 1.5 };

export interface RootSizeInput {
  scale: PresentationSettings['scale'];
  design: Pick<Design, 'sizeScale' | 'foldGuide'>;
  windowW: number;
  windowH: number;
  /**
   * Without a fold guide, "Fit screen" sizes the whole Desktop layout: its height in px at a root size of 16 px.
   * null while it has not been measured yet (the width alone decides until then).
   */
  contentH16: number | null;
}

/**
 * `--cd-root-px` for the presentation (§6.3):
 * - Fit screen: 16 px × min(window width ÷ W, window height ÷ H) with W = 1280 px ÷ size scale and H = the fold
 *   guide's height at W (without a guide: the measured height of the Desktop layout). Replaces the large-screen base.
 * - Fit width · 100 % · 125 % · 150 %: B × size scale × (1 · 1 · 1.25 · 1.5), B = baseRootPx(window width).
 * Always rounded to 0.5 px (Fit screen: down) and limited to 10–64 px. `windowH` is the height available to the
 * dashboard (without the space a critical alert banner reserves).
 */
export function presentationRootPx(input: RootSizeInput): number {
  const s = sizeScaleOf(input.design);
  const winW = Math.max(1, input.windowW);
  const winH = Math.max(1, input.windowH);
  if (input.scale === 'fit-screen') {
    const W = DESKTOP_LOGICAL_W / s;
    const H = foldHeight(input.design.foldGuide, W) ?? (input.contentH16 && input.contentH16 > 0 ? input.contentH16 : null);
    const byW = winW / W;
    const f = H ? Math.min(byW, winH / H) : byW;
    return fitRootPx(16 * f);
  }
  const factor = FACTOR[input.scale] ?? 1;
  return clampRootPx(baseRootPx(winW) * s * factor);
}

/**
 * Device layout shown in the presentation. "Fit screen" always sizes the Desktop layout (§10.2). Otherwise the
 * logical width decides exactly as in view mode (width ÷ size scale, §6.3), with the renderer's hysteresis.
 */
export function presentationDevice(scale: PresentationSettings['scale'], windowW: number, rootPx: number, prev: Device | null): Device {
  if (scale === 'fit-screen') return 'desktop';
  const logical = (Math.max(1, windowW) * baseRootPx(windowW)) / Math.max(1, rootPx);
  return chooseDevice(logical, prev);
}
