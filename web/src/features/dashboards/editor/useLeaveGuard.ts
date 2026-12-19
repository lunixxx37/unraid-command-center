// Leave-page guard of the editor (spec §11.5).
// - In-app: react-router's useBlocker blocks a navigation that leaves the editor (another path, another
//   dashboard `d`, or `mode=edit` removed) while the editor has unsaved changes. Changes inside the editor's own
//   URL (`present=1`, `range`) are not blocked. The caller renders the three-button dialog (LeaveDialog) from the
//   returned state: Save and leave · Leave, keep draft · Cancel.
// - Tab close / reload: the browser's own prompt only while the draft is not yet stored on the server
//   (storing, offline, failed, or changes waiting for the autosave tick).
// Leaving through the guard is an explicit exit: the editor store is closed (undo stack cleared, §11.2).

import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker, type Location } from 'react-router';
import { selectDraftAtRisk, useEditor } from './store';

/** True when navigating from `current` to `next` leaves the editor of dashboard `id`. */
export function leavesEditor(current: Pick<Location, 'pathname' | 'search'>, next: Pick<Location, 'pathname' | 'search'>, id: string | null): boolean {
  if (next.pathname !== current.pathname) return true;
  const n = new URLSearchParams(next.search);
  if (n.get('mode') !== 'edit') return true;
  const d = n.get('d');
  // the store may already have switched to another dashboard ("Save mine as a copy"): following it is no exit
  return d !== (id ?? new URLSearchParams(current.search).get('d'));
}

export interface LeaveGuard {
  /** a navigation is waiting for the user's decision (show the dialog) */
  blocked: boolean;
  /** Save is running after "Save and leave" */
  saving: boolean;
  /** Save, then leave when it succeeded (a failed save keeps the dialog closed and the editor open) */
  saveAndLeave(): Promise<void>;
  /** store the draft (best effort) and leave */
  leaveKeepDraft(): void;
  cancel(): void;
}

export function useLeaveGuard(): LeaveGuard {
  const dirty = useEditor((s) => s.dirty);
  const atRisk = useEditor(selectDraftAtRisk);
  const [saving, setSaving] = useState(false);

  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }: { currentLocation: Location; nextLocation: Location }) => {
        const s = useEditor.getState();
        if (!s.id || !s.doc) return false;
        const leaving = leavesEditor(currentLocation, nextLocation, s.id);
        if (leaving && !s.dirty) {
          // nothing to ask: leaving is still an explicit exit, so the store is closed after the navigation
          // (unless the next page opened another dashboard in the meantime)
          const closing = s.id;
          setTimeout(() => {
            if (useEditor.getState().id === closing) useEditor.getState().close();
          }, 0);
          return false;
        }
        return leaving;
      },
      [],
    ),
  );

  // the browser prompt on close / reload only while nothing is stored yet
  useEffect(() => {
    if (!atRisk) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      useEditor.getState().flushMirror();
      e.preventDefault();
      // legacy browsers need a return value
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [atRisk]);

  // the latest blocker: an await continuation must not act on the stale blocker object of its closure (S5)
  const blockerRef = useRef(blocker);
  blockerRef.current = blocker;
  /** set while "Save and leave" / "Leave, keep draft" runs; the effect below must not proceed a second time */
  const leavingRef = useRef(false);

  // a blocker that is no longer needed (changes were saved meanwhile) lets the navigation through
  useEffect(() => {
    if (leavingRef.current) return;
    if (blocker.state === 'blocked' && !dirty) {
      blocker.proceed();
      useEditor.getState().close();
    }
  }, [blocker, dirty]);

  const saveAndLeave = useCallback(async () => {
    if (blockerRef.current.state !== 'blocked' || leavingRef.current) return;
    leavingRef.current = true;
    setSaving(true);
    let ok = false;
    try {
      await useEditor.getState().saveNow();
      // nothing unsaved is left (a server draft equal to the saved version is dropped on close)
      ok = !useEditor.getState().dirty;
    } finally {
      setSaving(false);
      leavingRef.current = false;
    }
    const b = blockerRef.current;
    if (b.state !== 'blocked') return;
    if (ok) {
      b.proceed();
      useEditor.getState().close();
    } else b.reset();
  }, []);

  const leaveKeepDraft = useCallback(() => {
    if (blocker.state !== 'blocked') return;
    leavingRef.current = true;
    blocker.proceed();
    // close() writes the mirror and stores the draft (keepalive) before clearing the store
    useEditor.getState().close();
    setTimeout(() => {
      leavingRef.current = false;
    }, 0);
  }, [blocker]);

  const cancel = useCallback(() => {
    if (blocker.state === 'blocked') blocker.reset();
  }, [blocker]);

  return { blocked: blocker.state === 'blocked', saving, saveAndLeave, leaveKeepDraft, cancel };
}
