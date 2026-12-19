// Read-only view of the open editor draft for view mode and presentation (PERF-8). The editor store registers
// itself here when its (lazily loaded) chunk runs, so the view and presentation bundles never import the editor
// store with its operations, history and persistence. Without a loaded editor there is no draft to show.
import type { DashboardDoc } from './model/types';

export interface EditorDraftInfo {
  id: string | null;
  doc: DashboardDoc | null;
  name: string;
  savedRev: number;
}

let source: (() => EditorDraftInfo) | null = null;

/** Called once by editor/store.ts. */
export function registerEditorDraftSource(fn: () => EditorDraftInfo): void {
  source = fn;
}

/** The editor's current document, or null when the editor was never loaded. */
export function currentEditorDraft(): EditorDraftInfo | null {
  return source ? source() : null;
}
