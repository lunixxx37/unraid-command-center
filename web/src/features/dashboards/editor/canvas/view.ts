// View state of the editor canvas that is not part of the editor store contract (spec §5.4): computed fit zoom,
// Desktop preview width, hover, the drag / resize in progress with its live layout, the keyboard drag (precise
// mode, §5.4.4) and the shared aria-live announcer (§13). Module-level, so the toolbar (SHELL-ED) can read the
// fit factor ("Fit · 69%") and set the large-screen preview width without prop drilling.

import { create } from 'zustand';
import type { DashboardDoc, ItemId, LayoutEntry, SectionId } from '../../model/types';
import type { R } from './geometry';
import { announce as sayShared } from '../announcer';

export type CanvasOpKind = 'drag' | 'resize';

export interface CanvasOp {
  kind: CanvasOpKind;
  /** item being dragged / resized (null until known) */
  id: ItemId | null;
  section: SectionId | null;
  group: ItemId | null;
  /** resize handle in use ('se', 'n', …) */
  handle?: string;
  /** rectangle of the item when the operation started (origin ghost) */
  origin: R | null;
  /** live layout of the grid from onLayoutPreview (cells of the edited device) */
  live: Record<ItemId, LayoutEntry> | null;
  /** min / max hint for the size tag (§5.4.2 Resizing), with the time it was reached */
  limit: { text: string; at: number } | null;
}

export interface KeyboardGrab {
  ids: ItemId[];
  /** document when the grab started (Esc restores it) */
  start: DashboardDoc;
  /** preview document shown on the canvas while grabbed; committed as one undo step on drop */
  doc: DashboardDoc;
}

export interface CanvasViewState {
  /** fit factor for the current device and stage width (published by the Canvas) */
  fitZoom: number;
  /** editor zoom actually applied (fit resolved) */
  editorZoom: number;
  /** Desktop large-screen preview width (§5.2 Zoom menu): 1440 · 1920 · 2560, null = 1280 */
  previewWidth: number | null;
  /** item under the pointer */
  hover: ItemId | null;
  /** section header under the pointer (section chrome) */
  hoverSection: string | null;
  op: CanvasOp | null;
  grab: KeyboardGrab | null;
  /** request to open the ⋯ menu of the selection (Shift+F10 / right click); point = client coordinates */
  menuRequest: { n: number; at: number; point: { x: number; y: number } | null } | null;
  /** lock tag flash (dragging a locked item is refused) */
  lockFlash: { id: ItemId; at: number } | null;
  /** items added by the canvas itself (drop into a new section) for the outline flash */
  localFlash: { ids: ItemId[]; at: number } | null;
  /** aria-live text (§13) */
  announcement: { text: string; n: number };
  /** section whose title is being edited in place */
  renaming: SectionId | null;

  setPreviewWidth(w: number | null): void;
}

export const useCanvasView = create<CanvasViewState>((set) => ({
  fitZoom: 1,
  editorZoom: 1,
  previewWidth: null,
  hover: null,
  hoverSection: null,
  op: null,
  grab: null,
  menuRequest: null,
  lockFlash: null,
  localFlash: null,
  announcement: { text: '', n: 0 },
  renaming: null,
  setPreviewWidth: (w) => set({ previewWidth: w && w > 0 ? w : null }),
}));

/** Announce a sentence in the editor's shared aria-live region (polite, A11Y-15). Never used for live values. */
export function announce(text: string): void {
  const prev = useCanvasView.getState().announcement;
  useCanvasView.setState({ announcement: { text, n: prev.n + 1 } });
  sayShared(text);
}

/** Set the Desktop preview width (1440 · 1920 · 2560) or null for the normal 1280 px sheet. */
export function setDesktopPreviewWidth(w: number | null): void {
  useCanvasView.getState().setPreviewWidth(w);
}

// ---------------------------------------------------------------------------------------------------------------
// Registered elements of the mounted canvas (for focus and scrolling from keyboard helpers)

const itemEls = new Map<ItemId, HTMLElement>();
let stageEl: HTMLElement | null = null;

export function setCanvasItemEl(id: ItemId, el: HTMLElement | null): void {
  if (el) itemEls.set(id, el);
  else if (itemEls.get(id)) itemEls.delete(id);
}

export function canvasItemEl(id: ItemId): HTMLElement | null {
  const el = itemEls.get(id);
  return el && el.isConnected ? el : null;
}

export function setCanvasStageEl(el: HTMLElement | null): void {
  stageEl = el;
}

export function canvasStageEl(): HTMLElement | null {
  return stageEl && stageEl.isConnected ? stageEl : null;
}
