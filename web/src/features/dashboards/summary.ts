// Shell-level dashboard summary (spec §2.1, §4, §11.5): GET /api/dashboards/summary once after sign-in, after
// every dashboard mutation of this browser, and every 30 s while the page is visible (the revision poll).
// Tabs of the same browser notify each other through the BroadcastChannel 'ucc-dashboards'.
// The summary drives the 6 px nav dot on "Custom Dashboard" while any dashboard has an unsaved draft.
//
// Deliberately light: no widget registry, no editor store (this module is loaded by the shell on every page).
//
// Mount `useDashboardSummarySync()` once in the shell (or use `useDashboardSummary()` anywhere: it starts the
// shared sync while mounted). Mutation helpers for the management screen live here too, because each of them
// must refresh the summary and notify other tabs.

import { useEffect } from 'react';
import { create } from 'zustand';
import { useAuth } from '@/lib/api';
import { useShell } from '@/shell/shellStore';
import { t } from '@/i18n';
import type { SummaryResp } from './api-types';
import { dashboardsClient, errorMessage } from './client';
import { removeMirror } from './editor/mirror';
import { newId } from './model/ids';
import { remapIds } from './model/remap';
import type { DashboardDoc, DashboardMeta } from './model/types';

export type SummaryItem = SummaryResp['items'][number];

export const SUMMARY_POLL_MS = 30_000;
export const CHANNEL_NAME = 'ucc-dashboards';
const NAV_PATH = '/dashboards';

export interface SummaryState {
  /** null until the first load (or after sign-out) */
  items: SummaryItem[] | null;
  loading: boolean;
  error: string | null;
  /** ms epoch of the last successful load */
  ts: number;
  refresh: () => Promise<void>;
}

let inflight: Promise<void> | null = null;
let again = false;

export const useSummaryStore = create<SummaryState>((set, get) => ({
  items: null,
  loading: false,
  error: null,
  ts: 0,
  refresh: () => {
    if (!useAuth.getState().user) {
      if (get().items !== null) set({ items: null, ts: 0, error: null });
      return Promise.resolve();
    }
    if (inflight) {
      // a mutation happened while a poll was running: load once more afterwards
      again = true;
      return inflight;
    }
    set({ loading: true });
    inflight = (async () => {
      try {
        do {
          again = false;
          const r = await dashboardsClient.summary();
          set({ items: r.items, loading: false, error: null, ts: Date.now() });
        } while (again);
      } catch (e) {
        set({ loading: false, error: errorMessage(e) });
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  },
}));

/** Refresh the summary now (after a mutation). */
export function refreshDashboardSummary(): Promise<void> {
  return useSummaryStore.getState().refresh();
}

/** Summary entry of one dashboard, or undefined. */
export function summaryItem(id: string): SummaryItem | undefined {
  return useSummaryStore.getState().items?.find((x) => x.id === id);
}

// ---------------------------------------------------------------------------------------------------------------
// BroadcastChannel (same-browser updates)

export interface DashboardsMessage {
  type: 'changed' | 'deleted' | 'created';
  /** dashboard id ('*' = several / unknown) */
  id: string;
  savedRev?: number;
  draftRev?: number;
  /** sending tab; messages of this tab are ignored by its own listeners */
  tab: string;
  /** user name; messages of another user are ignored */
  user: string | null;
}

/** Id of this tab (random, per page load). */
export const TAB_ID = newId('d').slice(2, 14);

let channel: BroadcastChannel | null = null;
const listeners = new Set<(m: DashboardsMessage) => void>();

function ensureChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (ev: MessageEvent) => {
      const m = ev.data as DashboardsMessage | null;
      if (!m || typeof m !== 'object' || typeof m.id !== 'string' || m.tab === TAB_ID) return;
      if (m.user !== useAuth.getState().user) return;
      void refreshDashboardSummary();
      for (const fn of listeners) fn(m);
    };
  } catch {
    channel = null;
  }
  return channel;
}

/** Listen to messages of other tabs of this browser (same user). Returns the unsubscribe function. */
export function onDashboardsMessage(fn: (m: DashboardsMessage) => void): () => void {
  ensureChannel();
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * A dashboard changed in this tab: refresh the summary and tell the other tabs. Pass the new meta when known so
 * other editors can detect "Changed elsewhere" at once (§11.5).
 */
export function notifyDashboardChanged(id: string, meta?: Pick<DashboardMeta, 'savedRev' | 'draftRev'> | null, type: DashboardsMessage['type'] = 'changed'): void {
  void refreshDashboardSummary();
  const ch = ensureChannel();
  if (!ch) return;
  const msg: DashboardsMessage = { type, id, tab: TAB_ID, user: useAuth.getState().user };
  if (meta) {
    msg.savedRev = meta.savedRev;
    msg.draftRev = meta.draftRev;
  }
  try {
    ch.postMessage(msg);
  } catch {
    /* channel closed */
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Nav badge: dot while any dashboard has a draft

function updateBadge(items: SummaryItem[] | null): void {
  const drafts = (items ?? []).filter((x) => x.hasDraft);
  const shell = useShell.getState();
  if (!drafts.length) {
    shell.setNavBadge(NAV_PATH, null);
    return;
  }
  const tip = drafts.length === 1 ? t('Unsaved draft in ‘{name}’', { name: drafts[0].name }) : t('Unsaved drafts in {n} dashboards', { n: drafts.length });
  shell.setNavBadge(NAV_PATH, 'dot', tip);
}

// ---------------------------------------------------------------------------------------------------------------
// Shared sync: poll while visible, reload on sign-in / user change

let refs = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let unsubs: (() => void)[] = [];

function onVisibility() {
  if (document.visibilityState !== 'visible') return;
  if (Date.now() - useSummaryStore.getState().ts >= SUMMARY_POLL_MS) void refreshDashboardSummary();
}

function start() {
  ensureChannel();
  void refreshDashboardSummary();
  timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void refreshDashboardSummary();
  }, SUMMARY_POLL_MS);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  let lastUser = useAuth.getState().user;
  unsubs = [
    useSummaryStore.subscribe((s, prev) => {
      if (s.items !== prev.items) updateBadge(s.items);
    }),
    useAuth.subscribe((s) => {
      if (s.user === lastUser) return;
      lastUser = s.user;
      useSummaryStore.setState({ items: null, ts: 0, error: null });
      if (s.user) void refreshDashboardSummary();
    }),
  ];
  updateBadge(useSummaryStore.getState().items);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
  for (const u of unsubs) u();
  unsubs = [];
}

/** Start the shared summary sync; returns the release function (ref-counted). */
export function acquireSummarySync(): () => void {
  if (refs++ === 0) start();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--refs === 0) stop();
  };
}

/** Keep the summary in sync while the calling component is mounted (mount once in the shell). */
export function useDashboardSummarySync(): void {
  useEffect(() => acquireSummarySync(), []);
}

/** The dashboard summary (starts the shared sync while mounted). */
export function useDashboardSummary(): SummaryState {
  useDashboardSummarySync();
  return useSummaryStore();
}

// ---------------------------------------------------------------------------------------------------------------
// Mutation helpers (management screen, import, editor "Save mine as a copy")

/**
 * Create a dashboard from a document (new / template / duplicate / import). The client generates the id; the
 * server makes the name unique. `doc` must already carry fresh ids (remapIds / buildFromTemplate / parseExportFile).
 */
export async function createDashboard(name: string, doc: DashboardDoc, cause: 'new' | 'template' | 'duplicate' | 'import' = 'new', template?: string | null, presetId?: string): Promise<DashboardMeta> {
  const id = presetId ?? newId('d');
  const r = await dashboardsClient.create({ id, name, doc, cause, template: template ?? null });
  notifyDashboardChanged(r.meta.id, r.meta, 'created');
  return r.meta;
}

/**
 * Duplicate a dashboard (§3.3): its saved version with new ids for every section, widget and group; a link to
 * the dashboard itself points to the copy. Name "<name> copy" (made unique by the server).
 */
export async function duplicateDashboard(id: string): Promise<DashboardMeta> {
  const src = await dashboardsClient.get(id);
  const newSelfId = newId('d');
  const { doc } = remapIds(src.saved, { selfId: id, newSelfId });
  const r = await dashboardsClient.create({ id: newSelfId, name: t('{name} copy', { name: src.meta.name }), doc, cause: 'duplicate', template: src.meta.template ?? null });
  notifyDashboardChanged(r.meta.id, r.meta, 'created');
  return r.meta;
}

export async function renameDashboard(id: string, name: string): Promise<DashboardMeta> {
  const r = await dashboardsClient.patch(id, { name });
  notifyDashboardChanged(id, r.meta);
  return r.meta;
}

export async function setDefaultDashboard(id: string): Promise<DashboardMeta> {
  const r = await dashboardsClient.patch(id, { isDefault: true });
  notifyDashboardChanged('*', null);
  return r.meta;
}

/** Soft delete (undo with restoreDashboard within the server's purge window). */
export async function deleteDashboard(id: string): Promise<void> {
  await dashboardsClient.remove(id);
  removeMirror(useAuth.getState().user, id);
  notifyDashboardChanged(id, null, 'deleted');
}

export async function restoreDashboard(id: string): Promise<DashboardMeta> {
  const r = await dashboardsClient.restore(id);
  notifyDashboardChanged(id, r.meta, 'created');
  return r.meta;
}

/** Discard the server draft of a dashboard outside the editor (view-mode notice, card menu). */
export async function discardDashboardDraft(id: string): Promise<{ meta: DashboardMeta; draft: DashboardDoc | null }> {
  const r = await dashboardsClient.discardDraft(id);
  // a local mirror of that draft would otherwise come back on the next editor open (S4); Undo stores the
  // server's copy again and does not need it
  removeMirror(useAuth.getState().user, id);
  notifyDashboardChanged(id, r.meta);
  return r;
}
