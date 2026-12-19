// Render context shared by the sections, groups and widget frames of one DashboardRenderer (spec §6.1).
// WidgetFrame also works without it (library hover preview): every value has a default there.
import { createContext, useContext } from 'react';
import type { Range } from '@/lib/series';
import type { Device, ItemId, SectionId } from '../model/types';
import type { LayoutLookup } from '../layout/derive';
import { getWidgetType } from '../widgets/registry';
import { MODE_FLAGS, type EditBindings, type RenderMode } from './types';

export interface RenderContextValue {
  mode: RenderMode;
  flags: (typeof MODE_FLAGS)[RenderMode];
  device: Device;
  /** effective dashboard range (?range=, preview pill or the dashboard default) */
  range: Range;
  /** design revision (changes once per committed design change) */
  designRev: string;
  /** CSS zoom of the sheet (factor for createScaledStrategy) */
  zoom: number;
  autoArrange: boolean;
  edit?: EditBindings;
  showHidden: boolean;
  registerItemEl?: (id: ItemId, el: HTMLElement | null) => void;
  registerSectionEl?: (id: SectionId, el: HTMLElement | null) => void;
  /** grid metrics in CSS px of the sheet */
  rowPx: number;
  gapPx: number;
  /** px of the design's 20 px bracket height at the current root size */
  bracketPx: number;
}

export const RenderContext = createContext<RenderContextValue | null>(null);

/**
 * The few values a widget frame reads from its renderer, in a context of their own so a change of editor
 * bindings, selection or metrics does not re-render every frame.
 */
export interface FrameDefaults {
  mode: RenderMode;
  device: Device;
  range: Range;
  designRev: string;
}

export const FrameDefaultsContext = createContext<FrameDefaults | null>(null);

export function useFrameDefaults(): FrameDefaults | null {
  return useContext(FrameDefaultsContext);
}

export function useRenderContext(): RenderContextValue | null {
  return useContext(RenderContext);
}

/** Registry sizes for the layout functions (layout/derive.ts). Unknown types get placeholder sizes there. */
export const registryLookup: LayoutLookup = (type) => {
  const w = getWidgetType(type);
  return w ? { w: w.size.w, h: w.size.h, minW: w.size.minW, minH: w.size.minH, mobileH: w.mobileH } : undefined;
};
