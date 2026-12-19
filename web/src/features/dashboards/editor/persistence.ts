// Draft persistence of the editor (spec §11.1, §11.2, §11.5):
// - local mirror in localStorage when input rests (300 ms) — editor/mirror.ts;
// - autosave of the draft: 1.5 s after the last change, at the latest 10 s after the first unstored change,
//   and when the tab is hidden or closed (fetch keepalive, best effort, only bodies ≤ 60 KiB because browsers
//   cap all pending keepalive bodies at 64 KiB; a larger draft stays in the mirror and is stored next visit);
// - Save (publish), conflict detection on 409 using savedRev / draftRev, offline retry with backoff.
//
// The editor store (store.ts) owns the state; this module owns timers, requests and window listeners.

import { t } from '@/i18n';
import { toast } from '@/components/ui/overlay';
import { bodyBytes, dashboardsClient, errorMessage, toDashboardError } from '../client';
import { notifyDashboardChanged } from '../summary';
import type { DashboardDoc, DashboardMeta } from '../model/types';
import { classifyConflict } from './conflict';
import { deepEqual } from './history';
import { createMirrorWriter, readMirror, removeMirror, writeMirror, type MirrorRecord } from './mirror';
import type { FullEditorState } from './store';

export const AUTOSAVE_DEBOUNCE_MS = 1500;
export const AUTOSAVE_MAX_MS = 10_000;
/** keepalive budget for one draft body (browsers allow 64 KiB for all pending keepalive requests) */
export const KEEPALIVE_MAX_BYTES = 60 * 1024;
const BACKOFF_MS = [2000, 4000, 8000, 15_000, 30_000, 60_000];

export interface PersistenceHost {
  get(): FullEditorState;
  set(patch: Partial<FullEditorState>): void;
}

/** What is needed to store a draft of a dashboard that is no longer the open one. */
export interface DraftSnapshot {
  id: string;
  userId: string | null;
  name: string;
  doc: DashboardDoc;
  savedRev: number;
  draftRev: number;
}

export function createPersistence(host: PersistenceHost) {
  const mirror = createMirrorWriter();
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let maxTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let backoff = 0;
  let inflight: Promise<void> | null = null;
  let again = false;
  let saving = false;
  /** running Save (a second Save waits for it instead of racing it, S1) */
  let saveP: Promise<boolean> | null = null;
  let followUp: Promise<boolean> | null = null;
  /** >0 while Discard runs: no draft request may race its DELETE (S6) */
  let held = 0;
  let attached = false;

  const clearTimers = () => {
    if (debounce) clearTimeout(debounce);
    if (maxTimer) clearTimeout(maxTimer);
    if (retryTimer) clearTimeout(retryTimer);
    debounce = maxTimer = retryTimer = null;
  };

  /** Mirror record of the current state, or null when there is nothing to keep. */
  const mirrorOf = (): { userId: string | null; rec: MirrorRecord } | null => {
    const s = host.get();
    if (!s.id || !s.doc || !s.userId) return null;
    if (!s.unstored && !s.dirty) {
      removeMirror(s.userId, s.id);
      return null;
    }
    return {
      userId: s.userId,
      rec: { v: 1, id: s.id, name: s.meta?.name ?? '', doc: s.doc, savedRev: s.savedRev, draftRev: s.draftRev, stored: !s.unstored, at: Date.now() },
    };
  };

  const autosave = () => {
    if (debounce) clearTimeout(debounce);
    if (maxTimer) clearTimeout(maxTimer);
    debounce = maxTimer = null;
    void storeNow();
  };

  /** Call after every document change. */
  function changed(): void {
    mirror.schedule(mirrorOf);
    const s = host.get();
    if (!s.unstored) return;
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(autosave, AUTOSAVE_DEBOUNCE_MS);
    if (!maxTimer) maxTimer = setTimeout(autosave, AUTOSAVE_MAX_MS);
  }

  async function handleConflict(id: string, meta: DashboardMeta, doc: DashboardDoc): Promise<void> {
    const reason = classifyConflict(host.get().savedRev, meta);
    if (reason === 'draft-elsewhere') {
      // the stored draft may be our own (a keepalive flush whose answer was lost, another tab of this browser)
      try {
        const g = await dashboardsClient.get(id);
        if (host.get().id !== id) return;
        if (g.draft && deepEqual(g.draft, doc)) {
          const same = host.get().doc === doc;
          host.set({ meta: g.meta, draftRev: g.meta.draftRev, unstored: !same, save: { kind: 'unsaved', draftAt: g.meta.draftAt } });
          if (!same) changed();
          return;
        }
        if (classifyConflict(host.get().savedRev, g.meta) === 'saved-elsewhere') {
          host.set({ save: { kind: 'conflict', reason: 'saved-elsewhere', at: g.meta.savedAt }, conflictMeta: g.meta, storedDraft: null });
          return;
        }
        host.set({ save: { kind: 'conflict', reason: 'draft-elsewhere', at: Date.now() }, conflictMeta: g.meta, storedDraft: g.draft, localDraftAt: Date.now() });
      } catch (e) {
        if (host.get().id === id) host.set({ save: { kind: 'failed', message: errorMessage(e) } });
      }
      return;
    }
    host.set({ save: { kind: 'conflict', reason, at: meta.savedAt }, conflictMeta: meta, storedDraft: null });
  }

  function scheduleRetry(): void {
    const delay = BACKOFF_MS[Math.min(backoff, BACKOFF_MS.length - 1)];
    backoff++;
    const retryAt = Date.now() + delay;
    host.set({ save: { kind: 'offline', retryAt } });
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void storeNow();
    }, delay);
  }

  async function run(opts: { keepalive?: boolean; force?: boolean }): Promise<void> {
    // a running Save or Discard owns the dashboard; the draft is stored again when it has finished (S2, S6)
    if (saving || held > 0) return;
    const s = host.get();
    if (!s.id || !s.doc || !s.unstored) return;
    if (s.save.kind === 'conflict' && !opts.force) return;
    const id = s.id;
    const doc = s.doc;
    if (!s.dirty && !s.meta?.hasDraft) {
      // back at the saved version and no server draft: nothing to store
      host.set({ unstored: false, save: { kind: 'saved', at: s.meta?.savedAt ?? Date.now() } });
      mirror.cancel();
      removeMirror(s.userId, id);
      return;
    }
    // A clean document with a server draft is stored like any other draft: the server clears a draft equal to
    // the saved version, and the baseDraftRev check still reports a draft another browser stored meanwhile (S3).
    host.set({ save: { kind: 'storing' } });
    const body = JSON.stringify({ doc, baseSavedRev: s.savedRev, baseDraftRev: s.draftRev, ...(opts.force ? { force: true } : {}) });
    const keepalive = !!opts.keepalive && bodyBytes(body) <= KEEPALIVE_MAX_BYTES;
    try {
      const r = await dashboardsClient.storeDraft(id, body, { keepalive });
      const cur = host.get();
      if (cur.id !== id) return;
      backoff = 0;
      const same = cur.doc === doc;
      host.set({
        meta: r.meta,
        draftRev: r.meta.draftRev,
        savedRev: opts.force ? r.meta.savedRev : cur.savedRev,
        unstored: !same,
        // the document may be back at the saved version meanwhile (undo): the next run drops this draft again
        save: cur.dirty ? { kind: 'unsaved', draftAt: r.meta.draftAt } : { kind: 'saved', at: r.meta.savedAt },
        conflictMeta: null,
        storedDraft: null,
      });
      if (same) {
        mirror.cancel();
        removeMirror(cur.userId, id);
      } else changed();
      notifyDashboardChanged(id, r.meta);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      if (host.get().id !== id) return;
      const err = toDashboardError(e);
      if (err.isNetwork) scheduleRetry();
      else if (err.isConflict && err.meta) await handleConflict(id, err.meta, doc);
      else host.set({ save: { kind: 'failed', message: errorMessage(e) } });
    }
  }

  /** Store the draft now (autosave tick, page hide, "retry now"). `force` overrides a draft conflict (§11.5). */
  function storeNow(opts: { keepalive?: boolean; force?: boolean } = {}): Promise<void> {
    if (debounce) clearTimeout(debounce);
    if (maxTimer) clearTimeout(maxTimer);
    if (retryTimer) clearTimeout(retryTimer);
    debounce = maxTimer = retryTimer = null;
    if (inflight) {
      again = true;
      return inflight;
    }
    const p = run(opts).finally(() => {
      inflight = null;
      if (again) {
        again = false;
        if (host.get().unstored) changed();
      }
    });
    inflight = p;
    return p;
  }

  /** Wait for a running draft request (before Save / Discard). */
  async function idle(): Promise<void> {
    while (inflight) await inflight.catch(() => undefined);
  }

  /**
   * Publish the current document (Ctrl+S, Save). Returns true when the dashboard is saved afterwards.
   * `cause` is a code such as 'before-import' (stored with the version entry).
   * A call while a Save runs waits for it and saves once more only when the document changed meanwhile (S1).
   */
  function saveNow(cause?: string): Promise<boolean> {
    if (saveP) {
      followUp ??= saveP.then((ok) => {
        followUp = null;
        return ok && host.get().dirty ? saveNow(cause) : ok;
      });
      return followUp;
    }
    const p = doSave(cause).finally(() => {
      saveP = null;
    });
    saveP = p;
    return p;
  }

  async function doSave(cause?: string): Promise<boolean> {
    clearTimers();
    mirror.flush();
    // set before waiting, so an autosave tick during the wait does not start another draft request (S2)
    saving = true;
    try {
      await idle();
      const s = host.get();
      if (!s.id || !s.doc) return false;
      // a conflict is resolved through the bar first; Save must not overwrite the other browser's draft (S7)
      if (s.save.kind === 'conflict') return false;
      // nothing to publish: a server draft equal to the saved version is dropped by the next autosave tick
      if (!s.dirty) return true;
      return await publish(s, cause);
    } finally {
      saving = false;
      const cur = host.get();
      if (cur.unstored && cur.save.kind !== 'conflict') changed();
    }
  }

  async function publish(s: FullEditorState, cause?: string): Promise<boolean> {
    const id = s.id!;
    const doc = s.doc!;
    host.set({ save: { kind: 'saving' } });
    try {
      const r = await dashboardsClient.save(id, { doc, baseSavedRev: s.savedRev, ...(cause ? { cause } : {}) });
      const cur = host.get();
      if (cur.id !== id) return true;
      const dirty = !deepEqual(cur.doc, doc);
      host.set({
        saved: doc,
        savedRev: r.meta.savedRev,
        draftRev: r.meta.draftRev,
        meta: r.meta,
        dirty,
        unstored: dirty,
        changes: dirty ? cur.changes : 0,
        save: dirty ? { kind: 'unsaved', draftAt: null } : { kind: 'saved', at: r.meta.savedAt },
        conflictMeta: null,
        storedDraft: null,
      });
      if (dirty) changed();
      else {
        mirror.cancel();
        removeMirror(cur.userId, id);
      }
      toast({ tone: 'ok', title: t('Saved ‘{name}’', { name: r.meta.name }) });
      notifyDashboardChanged(id, r.meta);
      return true;
    } catch (e) {
      if (host.get().id !== id) return false;
      const err = toDashboardError(e);
      if (err.isConflict && err.meta) host.set({ save: { kind: 'conflict', reason: classifyConflict(host.get().savedRev, err.meta), at: err.meta.savedAt }, conflictMeta: err.meta });
      else host.set({ save: { kind: 'failed', message: errorMessage(e) } });
      return false;
    }
  }

  /**
   * Fire-and-forget store of a dashboard that is being left (switch / close). The mirror is written first, unless
   * `mirror` is false (a clean document whose server draft is only being dropped).
   */
  function flushSnapshot(snap: DraftSnapshot, opts: { mirror?: boolean } = {}): void {
    if (opts.mirror !== false) writeMirror(snap.userId, { v: 1, id: snap.id, name: snap.name, doc: snap.doc, savedRev: snap.savedRev, draftRev: snap.draftRev, stored: false, at: Date.now() });
    const body = JSON.stringify({ doc: snap.doc, baseSavedRev: snap.savedRev, baseDraftRev: snap.draftRev });
    dashboardsClient
      .storeDraft(snap.id, body, { keepalive: bodyBytes(body) <= KEEPALIVE_MAX_BYTES })
      .then((r) => {
        const rec = readMirror(snap.userId, snap.id);
        if (rec && rec.doc && deepEqual(rec.doc, snap.doc)) removeMirror(snap.userId, snap.id);
        notifyDashboardChanged(snap.id, r.meta);
      })
      .catch(() => {
        /* the mirror keeps it; the next visit stores it (§11.5) */
      });
  }

  const onHide = () => {
    mirror.flush();
    const s = host.get();
    if (s.id && s.unstored && s.save.kind !== 'conflict') void storeNow({ keepalive: true });
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') onHide();
  };

  function attach(): void {
    if (attached || typeof window === 'undefined') return;
    attached = true;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
  }

  function detach(): void {
    if (!attached) return;
    attached = false;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onHide);
  }

  /** Drop timers (open of another dashboard, close). A running request finishes but is ignored. */
  function reset(): void {
    clearTimers();
    mirror.cancel();
    backoff = 0;
    again = false;
  }

  /**
   * Hold draft requests while `fn` runs (Discard, S6): pending autosave timers are dropped, a running request is
   * awaited first, and no new draft request starts until `fn` has settled.
   */
  async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    clearTimers();
    mirror.cancel();
    held++;
    try {
      await idle();
      return await fn();
    } finally {
      held--;
      const cur = host.get();
      if (held === 0 && cur.unstored && cur.save.kind !== 'conflict') changed();
    }
  }

  return {
    changed,
    storeNow,
    saveNow,
    idle,
    flushSnapshot,
    flushMirror: () => mirror.flush(),
    cancelMirror: () => mirror.cancel(),
    attach,
    detach,
    reset,
    exclusive,
    /** true while Save runs (the summary poll must not report our own save as "Changed elsewhere") */
    get saving() {
      return saving;
    },
    get busy() {
      return inflight !== null || saving;
    },
  };
}

export type Persistence = ReturnType<typeof createPersistence>;
