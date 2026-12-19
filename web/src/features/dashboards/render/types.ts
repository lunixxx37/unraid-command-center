// Renderer contract (CONTRACT FILE). One renderer for view, editor canvas, preview, presentation and previews (§6.1).

import type { ReactNode } from 'react';
import type { Range } from '@/lib/series';
import type { DashboardDoc, Device, ItemId, LayoutEntry, SectionId } from '../model/types';

export type RenderMode = 'view' | 'edit' | 'preview' | 'present' | 'thumbnail';

/** Flags per mode (§6.1 table). */
export const MODE_FLAGS: Record<RenderMode, { interactive: boolean; navigable: boolean }> = {
  view: { interactive: true, navigable: true },
  edit: { interactive: false, navigable: false },
  preview: { interactive: true, navigable: false },
  present: { interactive: true, navigable: false },
  thumbnail: { interactive: false, navigable: false },
};

/** Editing hooks the canvas passes in mode 'edit'. All coordinates are grid cells of the given device. */
export interface EditBindings {
  /** live layout during drag/resize (do not push undo) */
  onLayoutPreview?: (section: SectionId, group: ItemId | null, entries: Record<ItemId, LayoutEntry>) => void;
  /** committed layout after drag/resize stop (one undo step) */
  onLayoutCommit: (section: SectionId, group: ItemId | null, entries: Record<ItemId, LayoutEntry>, cause: 'drag' | 'resize' | 'drop') => void;
  /** item dropped from the library: widget type and target cell */
  onDropNew?: (section: SectionId, type: string, cell: { x: number; y: number }) => void;
  /** type currently dragged from the library (for the drop placeholder size), or null */
  droppingType?: string | null;
  /** group whose nested grid is editable (entered group, §5.5) */
  enteredGroup?: ItemId | null;
  /** ids that must not be dragged (locked) */
  locked?: Set<ItemId>;
  /** pointer down on an item: selection is handled by the canvas */
  onItemPointerDown?: (id: ItemId, e: React.PointerEvent) => void;
  /** combined display factor z for createScaledStrategy (§6.3) */
  scale: number;
}

export interface DashboardRendererProps {
  doc: DashboardDoc;
  mode: RenderMode;
  /** device whose layout is rendered; omitted = chosen from the logical width with hysteresis (§9.1) */
  device?: Device;
  /** dashboard range override (?range=, preview pill) */
  range?: Range;
  /** sheet width in CSS px before zoom (editor: device width; view: available width) */
  width?: number;
  /** CSS zoom factor applied to the sheet (editor zoom × size scale, §6.3); default design.sizeScale in view */
  zoom?: number;
  edit?: EditBindings;
  /** show items hidden on this device as dashed outlines (editor footer option) */
  showHidden?: boolean;
  /** register the wrapper element of every item (for the chrome layer measuring, §5.4.3) */
  registerItemEl?: (id: ItemId, el: HTMLElement | null) => void;
  /** register section grid elements */
  registerSectionEl?: (id: SectionId, el: HTMLElement | null) => void;
  /** content placeholders the editor puts into the sheet (empty canvas block etc.) */
  emptyState?: ReactNode;
  /** called with the device actually used (auto mode) */
  onDevice?: (d: Device) => void;
  className?: string;
}
