// Editor store (contract: editor/store-types.ts; spec §5, §8.1, §9, §11). A module-level zustand store, so the
// draft, the selection and the undo stack survive a remount of the editor (language switch, sign-in page, G4).
// The stack is cleared only by an explicit exit: close() (leave guard passed, Back) or closing the tab.
//
// Every high-level operation is a pure transform from editor/ops.ts applied as one named undo step.
// Persistence (mirror, autosave, save, conflicts) lives in editor/persistence.ts.
//
// Toasts emitted here (callers must not add their own): Removed ‘…’ · Undo, Preset ‘…’ applied · Undo,
// "<n> widgets keep their own colours · Reset them", Saved ‘…’, Discarded · Undo, Continuing the draft · Discard
// draft, limit notices.

import { create } from 'zustand';
import { t, tn } from '@/i18n';
import { useAuth } from '@/lib/api';
import { time } from '@/lib/format';
import { toast } from '@/components/ui/overlay';
import type { Range } from '@/lib/series';
import { getWidgetType } from '../widgets/registry';
import { registryNormalizeContext } from '../widgets/normalizeContext';
import { registerEditorDraftSource } from '../editorBridge';
import { dashboardsClient, errorMessage, toDashboardError } from '../client';
import { acquireSummarySync, notifyDashboardChanged, onDashboardsMessage, useSummaryStore } from '../summary';
import { newId } from '../model/ids';
import { remapIds } from '../model/remap';
import { getPreset } from '../model/presets';
import { normalizeDoc } from '../model/validate';
import { countWidgets, findItem } from '../model/traverse';
import { LIMITS, type DashboardDoc, type DashboardMeta, type DashboardPrefs, type Device, type GroupItem, type ItemId, type Rect, type SectionId, type SectionItem } from '../model/types';
import type { LayoutLookup } from '../layout/derive';
import * as ops from './ops';
import { deepEqual, emptyHistory, record, redo as redoStep, undo as undoStep } from './history';
import { decideOpen, detectRemoteSave } from './conflict';
import { expireMirrors, readMirror, removeMirror } from './mirror';
import { createPersistence } from './persistence';
import type { EditorActions, EditorState, EditorStore, HistoryStep, Selection } from './store-types';

// ---------------------------------------------------------------------------------------------------------------
// Registry bindings

/** Registry sizes for layout operations. */
export const registryLookup: LayoutLookup = (type) => {
  const w = getWidgetType(type);
  return w ? { w: w.size.w, h: w.size.h, minW: w.size.minW, minH: w.size.minH, mobileH: w.mobileH } : undefined;
};

/** Normalisation context for documents read from local storage (lives in widgets/normalizeContext.ts). */
export { registryNormalizeContext };

// ---------------------------------------------------------------------------------------------------------------
// State beyond the contract (additive)

export interface EditorExtras {
  /** user the store belongs to (mirror key); kept while the session is expired */
  userId: string | null;
  loading: boolean;
  loadError: string | null;
  /** local changes that are not stored on the server yet (drives the browser's leave prompt) */
  unstored: boolean;
  /** changes since the last save ("14 changes since 16:02") */
  changes: number;
  /** coalescing state of the undo history */
  coalesce: { key: string; at: number } | null;
  /** server meta when a conflict was detected (time and revisions for the bars) */
  conflictMeta: DashboardMeta | null;
  /** the server's draft in a draft conflict ("Use stored draft") */
  storedDraft: DashboardDoc | null;
  /** time of this browser's draft in a draft conflict ("A draft from this browser (<time>) …") */
  localDraftAt: number | null;
  /** items that were just added / duplicated / pasted (outline flash, §5.4.2) */
  flash: { ids: ItemId[]; at: number } | null;
  /** source of the style clipboard (Visualization is pasted onto the same type only) */
  styleSource: { type: string; variant?: string } | null;
  /** the user's own presets (applyPreset with 'custom:<id>') */
  customPresets: DashboardPrefs['customPresets'];
  /**
   * cause of the next Save when the working document came from a whole-document replacement (e.g.
   * 'before-reset-template'): the replaced saved version is then labelled in Saved versions (§3.3, R11)
   */
  pendingCause: string | null;
}

export interface EditorExtraActions {
  /** EditBindings.onLayoutCommit: one undo step per drag / resize / drop */
  commitLayout(section: SectionId, group: ItemId | null, entries: Record<ItemId, Rect>, cause: 'drag' | 'resize' | 'drop'): void;
  /** label, bracket, bracketColor, appearance of a group */
  updateGroup(id: ItemId, patch: Partial<Pick<GroupItem, 'label' | 'bracket' | 'bracketColor' | 'appearance'>>, opts?: { coalesceKey?: string; name?: string }): void;
  /** "Move to section ▸" / cross-section drop (cell on the edited device) */
  moveToSection(ids: ItemId[], section: SectionId, cell?: { x: number; y: number }): void;
  /** "Remove from group" (§5.5 membership) */
  removeFromGroup(ids: ItemId[]): void;
  /** "Move to group ▸" (§5.5 membership): one undo step; the widgets become members of `group` and stay selected */
  moveToGroup(ids: ItemId[], group: ItemId): void;
  /** "Reset them" after a preset (§8.1) */
  resetColorOverrides(): void;
  /** select every item of a section (Ctrl+A); a second call selects all items of the dashboard */
  selectAll(section?: SectionId | null): void;
  /** rename the dashboard (PATCH); throws the server error (e.g. name_taken) for inline validation */
  rename(name: string): Promise<void>;
  /** drop everything of the previous user (document, undo stack, clipboards) after another user signed in */
  resetForUser(): void;
  /** write the local mirror now (pointer release) */
  flushMirror(): void;
  /** retry storing the draft now (click on "Offline – kept locally") */
  retryNow(): Promise<void>;
  /** open a saved version read-only on the canvas (§11.4) */
  previewVersion(vid: number): Promise<void>;
  closeVersionPreview(): void;
  setCustomPresets(p: DashboardPrefs['customPresets']): void;
}

export type FullEditorState = EditorState & EditorExtras;
export type FullEditorStore = EditorStore & EditorExtras & EditorExtraActions;

const EMPTY_SELECTION: Selection = { items: [], section: null, enteredGroup: null };

function initialState(): FullEditorState {
  return {
    id: null,
    meta: null,
    saved: null,
    doc: null,
    draftRev: 0,
    savedRev: 0,
    dirty: false,
    save: { kind: 'saved', at: 0 },
    past: [],
    future: [],
    mode: 'build',
    device: 'desktop',
    zoom: 'fit',
    preview: false,
    previewRange: null,
    selection: EMPTY_SELECTION,
    libraryOpen: true,
    propertiesOpen: true,
    gridOverlay: false,
    showHidden: false,
    clipboard: null,
    styleClipboard: null,
    versionPreview: null,
    dragType: null,
    userId: null,
    loading: false,
    loadError: null,
    unstored: false,
    changes: 0,
    coalesce: null,
    conflictMeta: null,
    storedDraft: null,
    localDraftAt: null,
    flash: null,
    styleSource: null,
    customPresets: [],
    pendingCause: null,
  };
}

/** State that belongs to one open dashboard (reset when another one opens). Clipboards and panels survive. */
function documentState(): Partial<FullEditorState> {
  const s = initialState();
  return {
    meta: s.meta,
    saved: s.saved,
    doc: s.doc,
    draftRev: 0,
    savedRev: 0,
    dirty: false,
    save: s.save,
    past: [],
    future: [],
    mode: 'build',
    device: 'desktop',
    preview: false,
    previewRange: null,
    selection: EMPTY_SELECTION,
    versionPreview: null,
    dragType: null,
    loading: false,
    loadError: null,
    unstored: false,
    changes: 0,
    coalesce: null,
    conflictMeta: null,
    storedDraft: null,
    localDraftAt: null,
    flash: null,
    pendingCause: null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Names for steps and toasts

const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
const deviceName = (d: Device) => t(DEVICE_LABEL[d]);

/** Display name of an item: user title, else the translated type name; groups: label or "Group". */
export function itemName(item: SectionItem | null | undefined): string {
  if (!item) return '';
  if (item.kind === 'group') return item.label?.trim() || t('Unnamed group');
  if (typeof item.title === 'string' && item.title.trim()) return item.title;
  const def = getWidgetType(item.type);
  return def ? t(def.name) : item.type;
}

function nameOf(doc: DashboardDoc | null, id: ItemId | undefined): string {
  if (!doc || !id) return '';
  return itemName(findItem(doc, id)?.item);
}

function presetName(id: string, custom: DashboardPrefs['customPresets']): string {
  if (id.startsWith('custom:')) return custom.find((p) => p.id === id.slice(7))?.name ?? id;
  return getPreset(id)?.name ?? id;
}

// ---------------------------------------------------------------------------------------------------------------
// Dirty bookkeeping (§11.1): the document is compared with the saved one after every change, so an undo back to
// the saved version shows "Saved" at once. Undo returns the very document objects of earlier steps, so the
// structural compare usually ends at the first reference check.

/** True when `doc` is the saved document (same reference or structurally equal). */
export function isSaved(doc: DashboardDoc | null, saved: DashboardDoc | null): boolean {
  return doc === saved || (!!doc && !!saved && deepEqual(doc, saved));
}

/**
 * Save state after a document change. Conflict, offline and a running Save keep their state; otherwise a clean
 * document reads "Saved" (a server draft equal to the saved version is dropped by the next autosave tick) and a
 * dirty one "Unsaved changes". A running draft store keeps "storing"; its answer settles the state.
 */
export function saveAfterEdit(s: Pick<FullEditorState, 'save' | 'meta'>, dirty: boolean): FullEditorState['save'] {
  const k = s.save.kind;
  if (k === 'conflict' || k === 'offline' || k === 'saving' || k === 'storing') return s.save;
  if (!dirty) return { kind: 'saved', at: s.meta?.savedAt ?? 0 };
  return { kind: 'unsaved', draftAt: s.meta?.hasDraft ? (s.meta?.draftAt ?? null) : null };
}

/**
 * "n changes since <time>": counted per undo step, but never 0 while the document differs from the saved one and
 * always 0 when it equals it (undo after a Save, redo back to the saved version, S12).
 */
export function changeCount(n: number, dirty: boolean): number {
  return dirty ? Math.max(1, n) : 0;
}

// ---------------------------------------------------------------------------------------------------------------
// Store

/** Latest version preview request; a closed preview or a newer click makes older answers stale (S9). */
let previewSeq = 0;

let releaseSummary: (() => void) | null = null;
let releaseRemote: (() => void) | null = null;

export const useEditor = create<FullEditorStore>((set, get) => {
  const host = { get: () => get() as FullEditorState, set: (p: Partial<FullEditorState>) => set(p) };
  const persistence = createPersistence(host);

  const ctx = (): ops.OpsCtx => ({ lookup: registryLookup, device: get().device });

  /** Replace the document as one named undo step. */
  function commit(name: string, next: DashboardDoc, opts: { coalesceKey?: string; select?: ItemId[]; flash?: ItemId[] } = {}): boolean {
    const s = get();
    if (!s.doc || next === s.doc || s.versionPreview) return false;
    const h = record({ past: s.past, future: s.future, coalesce: s.coalesce }, { doc: s.doc, selection: s.selection.items }, name, { coalesceKey: opts.coalesceKey });
    const newStep = h.past.length !== s.past.length || h.past[h.past.length - 1] !== s.past[s.past.length - 1];
    const dirty = !isSaved(next, s.saved);
    const patch: Partial<FullEditorState> = {
      doc: next,
      past: h.past,
      future: h.future,
      coalesce: h.coalesce,
      dirty,
      unstored: true,
      changes: changeCount(newStep ? s.changes + 1 : s.changes, dirty),
    };
    patch.save = saveAfterEdit(s, dirty);
    if (opts.select) patch.selection = { ...s.selection, items: opts.select, section: null };
    if (opts.flash?.length) patch.flash = { ids: opts.flash, at: Date.now() };
    set(patch);
    persistence.changed();
    return true;
  }

  /** Change the document without an undo step (bookkeeping such as clearing "New on" marks). */
  function silent(next: DashboardDoc): void {
    const s = get();
    if (!s.doc || next === s.doc) return;
    const dirty = !isSaved(next, s.saved);
    set({ doc: next, dirty, unstored: true, save: saveAfterEdit(s, dirty) });
    persistence.changed();
  }

  function travel(dir: 'undo' | 'redo'): void {
    const s = get();
    if (!s.doc || s.versionPreview) return;
    const h = { past: s.past, future: s.future, coalesce: s.coalesce };
    const r = dir === 'undo' ? undoStep(h, { doc: s.doc, selection: s.selection.items }) : redoStep(h, { doc: s.doc, selection: s.selection.items });
    if (!r) return;
    const dirty = !isSaved(r.doc, s.saved);
    const items = r.selection.filter((id) => !!findItem(r.doc, id));
    set({
      doc: r.doc,
      past: r.history.past,
      future: r.history.future,
      coalesce: null,
      dirty,
      unstored: true,
      changes: changeCount(s.changes + (dir === 'undo' ? -1 : 1), dirty),
      selection: { items, section: null, enteredGroup: items.length && s.selection.enteredGroup && items.every((id) => findItem(r.doc, id)?.group?.id === s.selection.enteredGroup) ? s.selection.enteredGroup : null },
      save: saveAfterEdit(s, dirty),
    });
    persistence.changed();
  }

  function widgetNotice(before: number, after: number): void {
    if (before < LIMITS.widgetsNotice && after >= LIMITS.widgetsNotice) toast({ tone: 'info', title: t('Many live widgets can slow down older devices.') });
  }

  function limitToast(): void {
    toast({ tone: 'warn', title: t('A dashboard can hold up to 60 widgets.') });
  }

  /** Section for new items: explicit, the selected section, the section of the first selected item, the first. */
  function targetSection(section?: SectionId | null): SectionId | undefined {
    const s = get();
    if (!s.doc) return undefined;
    if (section && s.doc.sections.some((x) => x.id === section)) return section;
    if (s.selection.section) return s.selection.section;
    const first = s.selection.items[0];
    const f = first ? findItem(s.doc, first) : null;
    return f?.section.id ?? s.doc.sections[0]?.id;
  }

  function onRemote(savedRev: number | undefined, meta: Partial<DashboardMeta> | null): void {
    const s = get();
    if (!s.id || !s.doc || s.save.kind === 'conflict' || persistence.saving || savedRev === undefined) return;
    if (!detectRemoteSave(s.savedRev, { savedRev })) return;
    set({
      save: { kind: 'conflict', reason: 'saved-elsewhere', at: meta?.savedAt ?? Date.now() },
      conflictMeta: meta && s.meta ? ({ ...s.meta, ...meta } as DashboardMeta) : s.meta,
    });
  }

  function watchRemote(): void {
    if (releaseRemote) return;
    const unSummary = useSummaryStore.subscribe((st, prev) => {
      if (st.items === prev.items) return;
      const id = get().id;
      const item = id ? st.items?.find((x) => x.id === id) : undefined;
      if (item) onRemote(item.savedRev, item);
    });
    const unChannel = onDashboardsMessage((m) => {
      if (m.id === get().id && m.type === 'changed') onRemote(m.savedRev, null);
    });
    releaseRemote = () => {
      unSummary();
      unChannel();
    };
  }

  /** Keep the draft of a dashboard that is being left: store it (dirty) or drop a server draft equal to saved. */
  function leaveDraft(s: FullEditorState): void {
    if (!s.id || !s.doc || s.save.kind === 'conflict') return;
    if (s.dirty && s.unstored) persistence.flushSnapshot({ id: s.id, userId: s.userId, name: s.meta?.name ?? '', doc: s.doc, savedRev: s.savedRev, draftRev: s.draftRev });
    else if (!s.dirty && s.meta?.hasDraft) {
      // back at the saved version: store it as the draft with the revision check (the server clears a draft
      // equal to the saved version); a draft another browser stored meanwhile answers 409 and stays (S3)
      removeMirror(s.userId, s.id);
      persistence.flushSnapshot({ id: s.id, userId: s.userId, name: s.meta?.name ?? '', doc: s.doc, savedRev: s.savedRev, draftRev: s.draftRev }, { mirror: false });
    }
  }

  async function discardNow(): Promise<void> {
    const s = get();
    if (!s.id || !s.doc || !s.saved) return;
    const id = s.id;
    let meta = s.meta;
    try {
      const r = await dashboardsClient.discardDraft(id);
      meta = r.meta;
      notifyDashboardChanged(id, r.meta);
    } catch (e) {
      // offline: revert locally; the next autosave removes the server draft
      if (!toDashboardError(e).isNetwork) {
        set({ save: { kind: 'failed', message: errorMessage(e) } });
        return;
      }
    }
    const cur = get();
    if (cur.id !== id || !cur.doc || !cur.saved) return;
    const before = cur.doc;
    const h = record({ past: cur.past, future: cur.future, coalesce: null }, { doc: before, selection: cur.selection.items }, t('Discard changes'));
    const pending = !!meta?.hasDraft;
    set({
      doc: cur.saved,
      past: h.past,
      future: h.future,
      coalesce: null,
      meta,
      draftRev: meta?.draftRev ?? 0,
      dirty: false,
      unstored: pending,
      changes: 0,
      selection: EMPTY_SELECTION,
      save: { kind: 'saved', at: meta?.savedAt ?? Date.now() },
      conflictMeta: null,
      storedDraft: null,
      pendingCause: null,
    });
    removeMirror(cur.userId, id);
    if (pending) persistence.changed();
    const after = cur.saved;
    toast({
      tone: 'info',
      title: t('Discarded unsaved changes'),
      duration: 10_000,
      action: {
        label: t('Undo'),
        onClick: () => {
          if (get().id === id && get().doc === after) get().undo();
        },
      },
    });
  }

  function normalizeLocal(raw: unknown): DashboardDoc | null {
    try {
      return normalizeDoc(raw, registryNormalizeContext).doc;
    } catch {
      return null;
    }
  }

  const actions: EditorActions & EditorExtraActions = {
    // ---------------------------------------------------------------- lifecycle
    async open(id) {
      const user = useAuth.getState().user;
      const s = get();
      // a second call while the same dashboard is loading (StrictMode double effect) waits for the first
      if (s.id === id && s.loading) return;
      persistence.attach();
      releaseSummary ??= acquireSummarySync();
      watchRemote();
      if (s.id === id && s.doc && s.userId === user) {
        // remount (language switch, sign-in of the same user): keep draft, selection and undo stack
        if (s.unstored) persistence.changed();
        void useSummaryStore.getState().refresh();
        return;
      }
      // the previous document belongs to another user (signed in without a reload): never store it under this session
      if (s.userId === user) leaveDraft(s as FullEditorState);
      persistence.reset();
      if (user) expireMirrors(user);
      set({ ...documentState(), id, userId: user, loading: true });
      let resp;
      try {
        resp = await dashboardsClient.get(id);
      } catch (e) {
        if (get().id === id) set({ loading: false, loadError: errorMessage(e) });
        return;
      }
      if (get().id !== id) return;
      const server = resp.draft ?? resp.saved;
      let mirror = readMirror(user, id);
      if (mirror) {
        const doc = normalizeLocal(mirror.doc);
        if (doc) mirror = { ...mirror, doc };
        else {
          removeMirror(user, id);
          mirror = null;
        }
      }
      const decision = decideOpen(resp.meta, server, mirror);
      const base: Partial<FullEditorState> = { meta: resp.meta, saved: resp.saved, savedRev: resp.meta.savedRev, draftRev: resp.meta.draftRev, loading: false };
      if (decision.kind === 'server' || !mirror) {
        if (mirror) removeMirror(user, id);
        const dirty = !!resp.draft && !deepEqual(resp.draft, resp.saved);
        set({
          ...base,
          // a draft equal to the saved version is not an unsaved change: show the saved document and let the
          // next autosave tick drop the server draft
          doc: dirty ? server : resp.saved,
          dirty,
          unstored: !!resp.draft && !dirty,
          save: dirty ? { kind: 'unsaved', draftAt: resp.meta.draftAt } : { kind: 'saved', at: resp.meta.savedAt },
        });
        if (resp.draft && !dirty) persistence.changed();
        if (dirty && resp.meta.draftAt) {
          toast({
            tone: 'info',
            title: t('Continuing the draft from {time}', { time: time(resp.meta.draftAt) }),
            action: { label: t('Discard draft'), onClick: () => void get().discard() },
          });
        }
      } else {
        const doc = mirror.doc;
        const dirty = !deepEqual(doc, resp.saved);
        if (decision.kind === 'mirror-store') {
          set({ ...base, doc, dirty, unstored: true, save: dirty ? { kind: 'unsaved', draftAt: resp.meta.draftAt } : { kind: 'saved', at: resp.meta.savedAt } });
          void persistence.storeNow();
        } else if (decision.kind === 'mirror-vs-draft') {
          set({ ...base, doc, dirty, unstored: true, save: { kind: 'conflict', reason: 'draft-elsewhere', at: mirror.at }, conflictMeta: resp.meta, storedDraft: resp.draft, localDraftAt: mirror.at });
        } else {
          set({ ...base, savedRev: mirror.savedRev, doc, dirty, unstored: true, save: { kind: 'conflict', reason: 'saved-elsewhere', at: resp.meta.savedAt }, conflictMeta: resp.meta, localDraftAt: mirror.at });
        }
        persistence.changed();
      }
      // the user's own presets (for applyPreset with 'custom:<id>'); not critical
      dashboardsClient
        .getPrefs()
        .then((p) => {
          if (get().id === id) set({ customPresets: p.customPresets ?? [] });
        })
        .catch(() => undefined);
    },

    resetForUser() {
      // another user signed in (SEC-2): keep the previous user's work only in their own local mirror
      persistence.flushMirror();
      persistence.reset();
      persistence.detach();
      releaseSummary?.();
      releaseSummary = null;
      releaseRemote?.();
      releaseRemote = null;
      previewSeq++;
      const keep = { libraryOpen: get().libraryOpen, propertiesOpen: get().propertiesOpen, zoom: get().zoom, showHidden: get().showHidden };
      set({ ...initialState(), ...keep });
    },

    close() {
      const s = get();
      persistence.flushMirror();
      leaveDraft(s as FullEditorState);
      persistence.reset();
      persistence.detach();
      releaseSummary?.();
      releaseSummary = null;
      releaseRemote?.();
      releaseRemote = null;
      const keep = { clipboard: s.clipboard, styleClipboard: s.styleClipboard, styleSource: s.styleSource, libraryOpen: s.libraryOpen, propertiesOpen: s.propertiesOpen, zoom: s.zoom, showHidden: s.showHidden };
      set({ ...initialState(), ...keep });
    },

    apply(name, producer, opts) {
      const s = get();
      if (!s.doc) return;
      commit(name, producer(s.doc), { coalesceKey: opts?.coalesceKey, select: opts?.select });
    },

    undo: () => travel('undo'),
    redo: () => travel('redo'),

    async saveNow(cause) {
      const pending = get().pendingCause;
      const ok = await persistence.saveNow(cause ?? pending ?? undefined);
      if (ok && pending && get().pendingCause === pending && !get().dirty) set({ pendingCause: null });
    },

    async discard() {
      // pending autosave timers are dropped and no draft request may race the DELETE (S6)
      await persistence.exclusive(() => discardNow());
    },

    async storeDraftNow() {
      await persistence.storeNow();
    },

    loadVersionAsDraft(doc, savedAt) {
      const s = get();
      if (!s.doc) return;
      set({ versionPreview: null });
      commit(t('Restore version from {time}', { time: time(savedAt) }), doc);
    },

    async resolveConflict(choice) {
      const s = get();
      if (!s.id || !s.doc) return;
      const id = s.id;
      try {
        if (choice === 'save-copy') {
          const newSelfId = newId('d');
          const { doc } = remapIds(s.doc, { selfId: id, newSelfId });
          const r = await dashboardsClient.create({ id: newSelfId, name: t('{name} copy', { name: s.meta?.name ?? '' }), doc, cause: 'duplicate', template: s.meta?.template ?? null });
          removeMirror(s.userId, id);
          // the work now lives in the copy: drop this browser's own draft of the original (only while it is still
          // the one we stored; a draft of another browser answers 409 and stays), best effort (S10)
          if (s.draftRev > 0)
            dashboardsClient
              .discardDraft(id, { baseDraftRev: s.draftRev })
              .then((d) => notifyDashboardChanged(id, d.meta))
              .catch(() => undefined);
          persistence.reset();
          set({ ...documentState(), id: r.meta.id, meta: r.meta, saved: doc, doc, savedRev: r.meta.savedRev, draftRev: r.meta.draftRev, save: { kind: 'saved', at: r.meta.savedAt }, device: s.device, mode: s.mode });
          notifyDashboardChanged(r.meta.id, r.meta, 'created');
          toast({ tone: 'ok', title: t('Saved as ‘{name}’', { name: r.meta.name }) });
          return;
        }
        const g = await dashboardsClient.get(id);
        const cur = get();
        if (cur.id !== id || !cur.doc) return;
        if (choice === 'keep-mine' || choice === 'use-local') {
          set({ meta: g.meta, saved: g.saved, savedRev: g.meta.savedRev, draftRev: g.meta.draftRev, dirty: !deepEqual(cur.doc, g.saved), unstored: true, conflictMeta: null, storedDraft: null, localDraftAt: null, save: { kind: 'unsaved', draftAt: g.meta.draftAt } });
          await persistence.storeNow({ force: true });
          return;
        }
        if (choice === 'load-saved') {
          let meta = g.meta;
          if (g.draft) {
            const r = await dashboardsClient.discardDraft(id);
            meta = r.meta;
          }
          set({ meta, saved: g.saved, savedRev: meta.savedRev, draftRev: meta.draftRev, conflictMeta: null, storedDraft: null, localDraftAt: null, save: { kind: 'saved', at: meta.savedAt } });
          commit(t('Load the saved version'), g.saved);
          set({ dirty: false, unstored: false, changes: 0, save: { kind: 'saved', at: meta.savedAt } });
          persistence.reset();
          removeMirror(cur.userId, id);
          notifyDashboardChanged(id, meta);
          return;
        }
        // use-stored
        const doc = g.draft ?? g.saved;
        set({ meta: g.meta, saved: g.saved, savedRev: g.meta.savedRev, draftRev: g.meta.draftRev, conflictMeta: null, storedDraft: null, localDraftAt: null });
        commit(t('Use stored draft'), doc);
        const dirty = !deepEqual(doc, g.saved);
        set({ dirty, unstored: false, save: g.draft ? { kind: 'unsaved', draftAt: g.meta.draftAt } : { kind: 'saved', at: g.meta.savedAt } });
        persistence.reset();
        removeMirror(cur.userId, id);
      } catch (e) {
        if (get().id === id) set({ save: { kind: 'failed', message: errorMessage(e) } });
      }
    },

    // ---------------------------------------------------------------- view state
    setMode(m) {
      set(m === 'design' ? { mode: m, selection: EMPTY_SELECTION } : { mode: m });
    },
    setDevice(d) {
      const s = get();
      if (s.device === d) return;
      // "New on <device>" marks disappear once the user has seen that device
      if (s.doc && s.device !== 'desktop') silent(ops.clearNewMarks(s.doc, s.device));
      set({ device: d, selection: { ...get().selection, enteredGroup: null } });
    },
    setZoom: (z) => set({ zoom: z }),
    setPreview: (p) => set(p ? { preview: true } : { preview: false, previewRange: null }),
    setPreviewRange: (r: Range | null) => set({ previewRange: r }),
    select(items, opts) {
      const s = get();
      let next: ItemId[];
      if (opts?.toggle) {
        const cur = new Set(s.selection.items);
        for (const id of items) {
          if (cur.has(id)) cur.delete(id);
          else cur.add(id);
        }
        next = [...cur];
      } else if (opts?.add) next = [...new Set([...s.selection.items, ...items])];
      else next = [...items];
      const section = opts?.section !== undefined ? opts.section : next.length ? null : s.selection.section;
      const eg = s.selection.enteredGroup;
      const enteredGroup = eg && s.doc && next.every((id) => findItem(s.doc!, id)?.group?.id === eg) ? eg : null;
      set({ selection: { items: next, section, enteredGroup } });
    },
    enterGroup(id) {
      const s = get();
      if (id && (!s.doc || findItem(s.doc, id)?.item.kind !== 'group')) return;
      set({ selection: { items: id ? [] : s.selection.enteredGroup ? [s.selection.enteredGroup] : [], section: null, enteredGroup: id } });
    },
    toggle(k) {
      set({ [k]: !get()[k] } as Partial<FullEditorState>);
    },
    setDragType: (tp) => set({ dragType: tp }),
    selectAll(section) {
      const s = get();
      if (!s.doc) return;
      const sec = s.doc.sections.find((x) => x.id === (section ?? targetSection()));
      const inSection = sec?.items.map((x) => x.id) ?? [];
      const all = s.doc.sections.flatMap((x) => x.items.map((it) => it.id));
      const same = inSection.length === s.selection.items.length && inSection.every((id) => s.selection.items.includes(id));
      set({ selection: { items: same ? all : inSection, section: null, enteredGroup: null } });
    },

    // ---------------------------------------------------------------- operations
    addWidget(type, section, cell) {
      const s = get();
      if (!s.doc) return null;
      const before = countWidgets(s.doc);
      if (before >= LIMITS.widgetsPerDashboard) {
        limitToast();
        return null;
      }
      const r = ops.addWidget(s.doc, type, { section: targetSection(section), cell }, ctx());
      if (!r) return null;
      const def = getWidgetType(type);
      commit(t('Add ‘{name}’', { name: def ? t(def.name) : type }), r.doc, { select: [r.id], flash: [r.id] });
      widgetNotice(before, before + 1);
      return r.id;
    },

    removeItems(ids) {
      const s = get();
      if (!s.doc || !ids.length) return;
      const name = ids.length === 1 ? nameOf(s.doc, ids[0]) : '';
      const next = ops.removeItems(s.doc, ids, ctx());
      const step = ids.length === 1 ? t('Remove ‘{name}’', { name }) : tn(ids.length, 'Remove {n} item', 'Remove {n} items');
      const keep = s.selection.items.filter((id) => !!findItem(next, id));
      if (!commit(step, next, { select: keep })) return;
      const after = get().doc;
      toast({
        tone: 'info',
        title: ids.length === 1 ? t('Removed ‘{name}’', { name }) : tn(ids.length, 'Removed {n} item', 'Removed {n} items'),
        action: {
          label: t('Undo'),
          onClick: () => {
            if (get().doc === after) get().undo();
          },
        },
      });
    },

    duplicateItems(ids) {
      const s = get();
      if (!s.doc || !ids.length) return;
      const before = countWidgets(s.doc);
      const r = ops.duplicateItems(s.doc, ids, ctx());
      if (!r) {
        if (before >= LIMITS.widgetsPerDashboard - 1 || ids.length > 1) limitToast();
        return;
      }
      const step = ids.length === 1 ? t('Duplicate ‘{name}’', { name: nameOf(s.doc, ids[0]) }) : tn(ids.length, 'Duplicate {n} item', 'Duplicate {n} items');
      commit(step, r.doc, { select: r.ids, flash: r.ids });
      widgetNotice(before, countWidgets(r.doc));
    },

    copy(ids) {
      const s = get();
      if (!s.doc) return;
      const clip = ops.copyItems(s.doc, ids, registryLookup);
      if (clip) set({ clipboard: clip });
    },

    cut(ids) {
      const s = get();
      if (!s.doc) return;
      const clip = ops.copyItems(s.doc, ids, registryLookup);
      if (!clip) return;
      set({ clipboard: clip });
      const name = ids.length === 1 ? nameOf(s.doc, ids[0]) : '';
      commit(ids.length === 1 ? t('Cut ‘{name}’', { name }) : tn(ids.length, 'Cut {n} item', 'Cut {n} items'), ops.removeItems(s.doc, ids, ctx()), { select: [] });
    },

    paste(section) {
      const s = get();
      if (!s.doc || !s.clipboard) return;
      const sec = targetSection(section);
      if (!sec) return;
      const before = countWidgets(s.doc);
      const r = ops.pasteItems(s.doc, s.clipboard, sec, ctx());
      if (!r) {
        limitToast();
        return;
      }
      commit(tn(r.ids.length, 'Paste {n} item', 'Paste {n} items'), r.doc, { select: r.ids, flash: r.ids });
      widgetNotice(before, countWidgets(r.doc));
    },

    copyStyle(id) {
      const s = get();
      const it = s.doc ? findItem(s.doc, id)?.item : null;
      if (!it) return;
      const appearance = it.appearance ? structuredClone(it.appearance) : undefined;
      if (it.kind === 'group') {
        set({ styleClipboard: { appearance }, styleSource: null });
        return;
      }
      const def = getWidgetType(it.type);
      const viz: Record<string, unknown> = {};
      for (const sd of def?.settings ?? []) if (sd.tab === 'viz' && it.settings[sd.key] !== undefined) viz[sd.key] = structuredClone(it.settings[sd.key]);
      set({ styleClipboard: { appearance, viz }, styleSource: { type: it.type, variant: it.variant } });
    },

    pasteStyle(ids) {
      const s = get();
      if (!s.doc || !s.styleClipboard || !ids.length) return;
      const next = ops.pasteStyle(s.doc, ids, { appearance: s.styleClipboard.appearance, viz: s.styleClipboard.viz, type: s.styleSource?.type, variant: s.styleSource?.variant });
      commit(ids.length === 1 ? t('Paste style onto ‘{name}’', { name: nameOf(s.doc, ids[0]) }) : tn(ids.length, 'Paste style onto {n} item', 'Paste style onto {n} items'), next);
    },

    group(ids) {
      const s = get();
      if (!s.doc) return;
      const r = ops.groupItems(s.doc, ids, ctx());
      if (!r) return;
      commit(tn(ids.length, 'Group {n} widget', 'Group {n} widgets'), r.doc, { select: [r.id] });
    },

    ungroup(id) {
      const s = get();
      if (!s.doc) return;
      const g = findItem(s.doc, id)?.item;
      if (!g || g.kind !== 'group') return;
      const next = ops.ungroup(s.doc, id, ctx());
      if (commit(t('Ungroup ‘{name}’', { name: itemName(g) }), next, { select: g.members.map((m) => m.id) })) set({ selection: { ...get().selection, enteredGroup: null } });
    },

    moveBy(ids, dx, dy) {
      const s = get();
      if (!s.doc || !ids.length) return;
      const next = ops.moveBy(s.doc, ids, dx, dy, ctx());
      const step = ids.length === 1 ? t('Move ‘{name}’', { name: nameOf(s.doc, ids[0]) }) : tn(ids.length, 'Move {n} item', 'Move {n} items');
      commit(step, next, { coalesceKey: `move:${s.device}:${ids.join(',')}` });
    },

    resizeBy(ids, dw, dh) {
      const s = get();
      if (!s.doc || !ids.length) return;
      const next = ops.resizeBy(s.doc, ids, dw, dh, ctx());
      if (next === s.doc) return;
      let step: string;
      if (ids.length === 1) {
        const e = ops.storedLayout(next, s.device)?.[ids[0]];
        step = e ? t('Resize ‘{name}’ to {w} × {h}', { name: nameOf(s.doc, ids[0]), w: e.w, h: e.h }) : t('Resize ‘{name}’', { name: nameOf(s.doc, ids[0]) });
      } else step = tn(ids.length, 'Resize {n} item', 'Resize {n} items');
      commit(step, next, { coalesceKey: `resize:${s.device}:${ids.join(',')}` });
    },

    commitLayout(section, group, entries, cause) {
      const s = get();
      if (!s.doc) return;
      const next = ops.commitLayout(s.doc, section, group, entries, ctx());
      if (next === s.doc) return;
      const before = ops.storedLayout(s.doc, s.device);
      const after = ops.storedLayout(next, s.device) ?? {};
      const changed = Object.keys(entries).filter((id) => {
        const a = after[id];
        const b = before?.[id];
        return a && (!b || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h);
      });
      const primary = s.selection.items.find((id) => changed.includes(id)) ?? changed[0];
      let step: string;
      if (cause === 'resize' && primary && after[primary]) step = t('Resize ‘{name}’ to {w} × {h}', { name: nameOf(s.doc, primary), w: after[primary].w, h: after[primary].h });
      else if (primary) step = t('Move ‘{name}’', { name: nameOf(s.doc, primary) });
      else step = t('Change layout');
      commit(step, next);
    },

    updateWidget(id, patch, opts) {
      const s = get();
      if (!s.doc) return;
      commit(opts?.name ?? t('Change ‘{name}’', { name: nameOf(s.doc, id) }), ops.updateItem(s.doc, id, patch as Record<string, unknown>), { coalesceKey: opts?.coalesceKey });
    },

    updateGroup(id, patch, opts) {
      const s = get();
      if (!s.doc || findItem(s.doc, id)?.item.kind !== 'group') return;
      commit(opts?.name ?? t('Change ‘{name}’', { name: nameOf(s.doc, id) }), ops.updateItem(s.doc, id, patch as Record<string, unknown>), { coalesceKey: opts?.coalesceKey });
    },

    updateSettings(id, patch, opts) {
      const s = get();
      if (!s.doc) return;
      commit(t('Change settings of ‘{name}’', { name: nameOf(s.doc, id) }), ops.updateSettings(s.doc, id, patch), { coalesceKey: opts?.coalesceKey });
    },

    updateDesign(patch, opts) {
      const s = get();
      if (!s.doc) return;
      commit(opts?.name ?? t('Change design'), ops.updateDesign(s.doc, patch), { coalesceKey: opts?.coalesceKey });
    },

    applyPreset(presetId) {
      const s = get();
      if (!s.doc) return;
      const next = ops.applyPresetToDoc(s.doc, presetId, s.customPresets);
      const name = presetName(presetId, s.customPresets);
      if (!commit(t('Apply preset ‘{name}’', { name }), next)) return;
      const after = get().doc;
      // keyed: the next preset replaces these toasts (an older preset's Undo is a no-op once the doc moved on)
      toast({
        key: 'cd-preset-applied',
        tone: 'info',
        title: t('Preset ‘{name}’ applied', { name }),
        action: {
          label: t('Undo'),
          onClick: () => {
            if (get().doc === after) get().undo();
          },
        },
      });
      const n = ops.colorOverrideCount(next);
      if (n > 0) {
        toast({
          key: 'cd-color-overrides',
          tone: 'info',
          title: tn(n, '{n} widget keeps its own colours', '{n} widgets keep their own colours'),
          action: { label: t('Reset them'), onClick: () => get().resetColorOverrides() },
        });
      }
    },

    resetColorOverrides() {
      const s = get();
      if (!s.doc) return;
      commit(t('Reset widget colours'), ops.resetColorOverrides(s.doc));
    },

    updateSection(id, patch, opts) {
      const s = get();
      if (!s.doc) return;
      commit(t('Change section'), ops.updateSection(s.doc, id, patch), { coalesceKey: opts?.coalesceKey });
    },

    addSection(after) {
      const s = get();
      if (!s.doc) return '';
      const r = ops.addSection(s.doc, after);
      if (!r) {
        toast({ tone: 'warn', title: t('A dashboard can hold up to {n} sections.', { n: LIMITS.sectionsPerDashboard }) });
        return '';
      }
      commit(t('Add section'), r.doc, { select: [] });
      set({ selection: { items: [], section: r.id, enteredGroup: null } });
      return r.id;
    },

    removeSection(id, keepWidgets) {
      const s = get();
      if (!s.doc) return;
      const sec = s.doc.sections.find((x) => x.id === id);
      if (!sec) return;
      const removed = new Set<ItemId>();
      if (!keepWidgets) for (const it of sec.items) removed.add(it.id);
      if (commit(t('Delete section'), ops.removeSection(s.doc, id, keepWidgets, { lookup: registryLookup })))
        set({ selection: { items: get().selection.items.filter((x) => !removed.has(x)), section: null, enteredGroup: null } });
    },

    moveSection(id, toIndex) {
      const s = get();
      if (!s.doc) return;
      commit(t('Move section'), ops.moveSection(s.doc, id, toIndex));
    },

    setColumns(device, cols) {
      const s = get();
      if (!s.doc) return;
      const from = s.doc.cols[device];
      commit(t('{device}: {from} → {to} columns', { device: deviceName(device), from, to: cols }), ops.setColumns(s.doc, device, cols, { lookup: registryLookup }));
    },

    resetDeviceToAuto(device) {
      const s = get();
      if (!s.doc) return;
      commit(t('Reset {device} to auto', { device: deviceName(device) }), ops.resetDeviceToAuto(s.doc, device));
    },

    setVisibility(ids, device, visible) {
      const s = get();
      if (!s.doc || !ids.length) return;
      const next = ops.setVisibility(s.doc, ids, device, visible, { lookup: registryLookup });
      const name = ids.length === 1 ? nameOf(s.doc, ids[0]) : '';
      const step =
        ids.length === 1
          ? visible
            ? t('Show ‘{name}’ on {device}', { name, device: deviceName(device) })
            : t('Hide ‘{name}’ on {device}', { name, device: deviceName(device) })
          : visible
            ? tn(ids.length, 'Show {n} item on {device}', 'Show {n} items on {device}', { device: deviceName(device) })
            : tn(ids.length, 'Hide {n} item on {device}', 'Hide {n} items on {device}', { device: deviceName(device) });
      commit(step, next);
    },

    align(ids, how) {
      const s = get();
      if (!s.doc) return;
      const names: Record<typeof how, string> = {
        top: t('Align top'),
        left: t('Align left'),
        'same-width': t('Same width'),
        'same-height': t('Same height'),
        distribute: t('Distribute'),
      };
      commit(names[how], ops.align(s.doc, ids, how, ctx()));
    },

    moveToSection(ids, section, cell) {
      const s = get();
      if (!s.doc) return;
      const sec = s.doc.sections.find((x) => x.id === section);
      const title = sec?.title?.trim() || t('Untitled section');
      commit(t('Move to section ‘{name}’', { name: title }), ops.moveToSection(s.doc, ids, section, ctx(), cell));
    },

    removeFromGroup(ids) {
      const s = get();
      if (!s.doc) return;
      commit(ids.length === 1 ? t('Remove ‘{name}’ from group', { name: nameOf(s.doc, ids[0]) }) : t('Remove from group'), ops.removeFromGroup(s.doc, ids, ctx()), { select: ids });
    },

    moveToGroup(ids, group) {
      const s = get();
      if (!s.doc) return;
      const g = findItem(s.doc, group)?.item;
      if (!g || g.kind !== 'group') return;
      const next = ops.moveToGroup(s.doc, ids, group, ctx());
      const moved = ids.filter((id) => findItem(next, id)?.group?.id === group);
      const step = moved.length === 1 ? t('Move ‘{name}’ to group ‘{group}’', { name: nameOf(s.doc, moved[0]), group: itemName(g) }) : t('Move to group ‘{group}’', { group: itemName(g) });
      if (commit(step, next, { select: moved })) set({ selection: { items: moved, section: null, enteredGroup: group } });
    },

    async rename(name) {
      const s = get();
      if (!s.id) return;
      const id = s.id;
      const r = await dashboardsClient.patch(id, { name });
      if (get().id === id) set({ meta: r.meta });
      notifyDashboardChanged(id, r.meta);
    },

    flushMirror: () => persistence.flushMirror(),
    retryNow: () => persistence.storeNow(),

    async previewVersion(vid) {
      const s = get();
      if (!s.id) return;
      const id = s.id;
      const seq = ++previewSeq;
      const r = await dashboardsClient.version(id, vid);
      // ignore an answer for an older click or after the preview was closed meanwhile (S9)
      if (seq !== previewSeq || get().id !== id) return;
      set({ versionPreview: { id: vid, doc: r.doc, savedAt: r.savedAt }, selection: EMPTY_SELECTION });
    },
    closeVersionPreview: () => {
      previewSeq++;
      set({ versionPreview: null });
    },
    setCustomPresets: (p) => set({ customPresets: p }),
  };

  return { ...initialState(), ...actions };
});

// view mode and presentation read the open draft through the bridge (they never import this module, PERF-8)
registerEditorDraftSource(() => {
  const s = useEditor.getState();
  return { id: s.id, doc: s.doc, name: s.meta?.name ?? '', savedRev: s.savedRev };
});

// A different user signs in without a page reload (SEC-2): the previous user's document, undo stack and clipboards
// must not stay in memory or be written under the new user's mirror key. An expired session (user → null) and a
// sign-in of the same user keep everything (G4).
let lastAuthUser = useAuth.getState().user;
useAuth.subscribe((a) => {
  if (a.user === null || a.user === lastAuthUser) return;
  lastAuthUser = a.user;
  const owner = useEditor.getState().userId;
  if (owner && owner !== a.user) useEditor.getState().resetForUser();
});

// ---------------------------------------------------------------------------------------------------------------
// Selectors and helpers for components

/** "Undo: <step>" / "Redo: <step>" names (null when empty). */
export const selectUndoName = (s: Pick<EditorState, 'past'>): string | null => s.past[s.past.length - 1]?.name ?? null;
export const selectRedoName = (s: Pick<EditorState, 'future'>): string | null => s.future[s.future.length - 1]?.name ?? null;

/** True while the browser's own leave prompt is needed: local changes that are not stored on the server (§11.5). */
export const selectDraftAtRisk = (s: FullEditorState): boolean =>
  !!s.id && !!s.doc && s.dirty && (s.unstored || s.save.kind === 'storing' || s.save.kind === 'offline' || s.save.kind === 'failed');

/** History steps for the History popover, newest first. */
export const selectSteps = (s: Pick<EditorState, 'past'>): HistoryStep[] => s.past.slice().reverse();
