// Shared toolbar state and actions of the editor (used by the toolbar buttons and the editor's key handlers, so
// a button and its key always do the same thing).

import { useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { create } from 'zustand';
import { useEditor } from '../store';
import { allUrl } from '../../manage/actions';
import { requestPresentationFullscreen } from '../../present/fullscreen';

interface ToolbarState {
  /** last explicit persistence action; "Try again" after a failure repeats it */
  lastAction: 'save' | 'store';
  historyOpen: boolean;
  discardOpen: boolean;
  /** "Keyboard shortcuts · Dashboard editor" ('?' or ⋯ menu, A11Y-4) */
  shortcutsOpen: boolean;
  set(p: Partial<Omit<ToolbarState, 'set'>>): void;
}

export const useToolbarState = create<ToolbarState>((set) => ({
  lastAction: 'store',
  historyOpen: false,
  discardOpen: false,
  shortcutsOpen: false,
  set: (p) => set(p),
}));

/**
 * Save now (Ctrl+S / Save button). Does nothing when there is nothing to save, while a Save runs (a second one
 * would race it, S1) and during a conflict (the bar's choice comes first, S7).
 */
export function saveDashboard(): void {
  const s = useEditor.getState();
  if (!selectCanSave(s)) return;
  useToolbarState.getState().set({ lastAction: 'save' });
  void s.saveNow();
}

/** True when Save has something to do. */
export const selectCanSave = (s: { dirty: boolean; doc: unknown; versionPreview: unknown; save: { kind: string } }) =>
  !!s.doc && !s.versionPreview && s.dirty && s.save.kind !== 'saving' && s.save.kind !== 'conflict';

/** Navigation actions of the editor toolbar (need the router). */
export function useEditorNav() {
  const nav = useNavigate();
  const [, setParams] = useSearchParams();

  /** Present with the draft (§5.2): fullscreen inside the gesture, then `&present=1` on the editor URL. */
  const present = useCallback(
    (opts?: { rotate?: boolean }) => {
      requestPresentationFullscreen();
      setParams((prev) => {
        const p = new URLSearchParams(prev);
        p.set('present', '1');
        if (opts?.rotate) p.set('rotate', '1');
        else p.delete('rotate');
        return p;
      });
    },
    [setParams],
  );

  /** Back to "All dashboards" (an explicit exit; the leave guard asks when there are unsaved changes). */
  const back = useCallback(() => nav(allUrl()), [nav]);

  return { present, back };
}
