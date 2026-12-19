// Editor store contract (CONTRACT FILE). Module-level zustand store (survives remounts, G4). Spec §5, §11.

import type { Range } from '@/lib/series';
import type { DashboardDoc, DashboardMeta, Device, ItemId, LayoutEntry, SectionId, SectionItem, WidgetItem, Design, Section } from '../model/types';

export type SaveState =
  | { kind: 'saved'; at: number }
  | { kind: 'unsaved'; draftAt: number | null }
  | { kind: 'storing' }
  | { kind: 'saving' }
  | { kind: 'offline'; retryAt: number }
  | { kind: 'failed'; message: string }
  | { kind: 'conflict'; reason: 'saved-elsewhere' | 'draft-elsewhere'; at: number };

export interface HistoryStep { name: string; doc: DashboardDoc; selection: ItemId[] }

export type EditorMode = 'build' | 'design';

export interface Selection {
  items: ItemId[];
  section: SectionId | null;
  /** group whose members are being edited (entered with Enter / double click) */
  enteredGroup: ItemId | null;
}

export interface EditorState {
  /** dashboard being edited (null = editor closed) */
  id: string | null;
  meta: DashboardMeta | null;
  /** last saved document from the server */
  saved: DashboardDoc | null;
  /** current working document (draft) */
  doc: DashboardDoc | null;
  /** draftRev the current doc is based on / was stored as */
  draftRev: number;
  savedRev: number;
  dirty: boolean;
  save: SaveState;
  past: HistoryStep[];
  future: HistoryStep[];
  mode: EditorMode;
  device: Device;
  /** editor zoom, 'fit' or a factor */
  zoom: 'fit' | number;
  preview: boolean;
  previewRange: Range | null;
  selection: Selection;
  libraryOpen: boolean;
  propertiesOpen: boolean;
  gridOverlay: boolean;
  showHidden: boolean;
  /** internal clipboard (G2): copied items with their layouts */
  clipboard: { items: SectionItem[]; layouts: Partial<Record<Device, Record<ItemId, LayoutEntry>>> } | null;
  styleClipboard: Pick<WidgetItem, 'appearance'> & { viz?: Record<string, unknown> } | null;
  /** version preview (read-only) */
  versionPreview: { id: number; doc: DashboardDoc; savedAt: number } | null;
  /** type being dragged from the library */
  dragType: string | null;
}

export interface EditorActions {
  open(id: string): Promise<void>;
  close(): void;
  /** apply a change as one undo step. Producer returns the new doc (immutable). coalesceKey merges continuous input within 500 ms. */
  apply(name: string, producer: (doc: DashboardDoc) => DashboardDoc, opts?: { coalesceKey?: string; select?: ItemId[] }): void;
  undo(): void;
  redo(): void;
  saveNow(cause?: string): Promise<void>;
  discard(): Promise<void>;
  storeDraftNow(): Promise<void>;
  loadVersionAsDraft(doc: DashboardDoc, savedAt: number): void;
  resolveConflict(choice: 'keep-mine' | 'load-saved' | 'save-copy' | 'use-local' | 'use-stored'): Promise<void>;

  setMode(m: EditorMode): void;
  setDevice(d: Device): void;
  setZoom(z: 'fit' | number): void;
  setPreview(p: boolean): void;
  setPreviewRange(r: Range | null): void;
  select(items: ItemId[], opts?: { add?: boolean; toggle?: boolean; section?: SectionId | null }): void;
  enterGroup(id: ItemId | null): void;
  toggle(k: 'libraryOpen' | 'propertiesOpen' | 'gridOverlay' | 'showHidden'): void;
  setDragType(t: string | null): void;

  // High-level operations (each = one undo step, implemented in editor/ops.ts as pure doc transforms)
  addWidget(type: string, section?: SectionId, cell?: { x: number; y: number }): ItemId | null;
  removeItems(ids: ItemId[]): void;
  duplicateItems(ids: ItemId[]): void;
  copy(ids: ItemId[]): void;
  cut(ids: ItemId[]): void;
  paste(section?: SectionId): void;
  copyStyle(id: ItemId): void;
  pasteStyle(ids: ItemId[]): void;
  group(ids: ItemId[]): void;
  ungroup(id: ItemId): void;
  moveBy(ids: ItemId[], dx: number, dy: number): void;
  resizeBy(ids: ItemId[], dw: number, dh: number): void;
  updateWidget(id: ItemId, patch: Partial<WidgetItem>, opts?: { coalesceKey?: string; name?: string }): void;
  updateSettings(id: ItemId, patch: Record<string, unknown>, opts?: { coalesceKey?: string }): void;
  updateDesign(patch: Partial<Design>, opts?: { coalesceKey?: string; name?: string }): void;
  applyPreset(presetId: string): void;
  updateSection(id: SectionId, patch: Partial<Section>, opts?: { coalesceKey?: string }): void;
  addSection(after?: SectionId): SectionId;
  removeSection(id: SectionId, keepWidgets: boolean): void;
  moveSection(id: SectionId, toIndex: number): void;
  setColumns(device: Device, cols: number): void;
  resetDeviceToAuto(device: Device): void;
  setVisibility(ids: ItemId[], device: Device, visible: boolean): void;
  align(ids: ItemId[], how: 'top' | 'left' | 'same-width' | 'same-height' | 'distribute'): void;
}

export type EditorStore = EditorState & EditorActions;
