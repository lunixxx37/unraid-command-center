// Data of the management screen and view mode (module-level, survives remounts and mode switches, G4):
// - the dashboard list (GET /api/dashboards: meta + saved document, for blueprints and counts) and the user's prefs
//   (rotation membership, own presets);
// - a per-dashboard cache of GET /api/dashboards/:id for view mode, so switching dashboards or returning from the
//   editor shows the last known version at once and refreshes underneath.
import { create } from 'zustand';
import { useAuth } from '@/lib/api';
import type { GetResp, ListResp } from '../api-types';
import { dashboardsClient, errorMessage, type DeletedResp } from '../client';
import type { DashboardPrefs } from '../model/types';

export type ListItem = ListResp['items'][number];
/** soft-deleted dashboard that can still be restored (server keeps it 7 days) */
export type DeletedItem = DeletedResp['items'][number];

interface ListState {
  items: ListItem[] | null;
  loading: boolean;
  error: string | null;
  prefs: DashboardPrefs | null;
  /** "Recently deleted" (null until the first answer; a failed request keeps the last list) */
  deleted: DeletedItem[] | null;
  /** card that flashes once (duplicate, import) */
  flash: string | null;
  /** ids shown first in the grid until the next manual sort change (new imports / duplicates) */
  pinned: string[];
  load: () => Promise<void>;
  setFlash: (id: string | null, pinFirst?: boolean) => void;
  /** optimistic local patch of one item (rename, default) before the reload confirms it */
  patchItem: (id: string, patch: Partial<ListItem>) => void;
  setPrefs: (p: DashboardPrefs) => void;
}

let inflight: Promise<void> | null = null;
let again = false;

export const useDashboardList = create<ListState>((set, get) => ({
  items: null,
  loading: false,
  error: null,
  prefs: null,
  deleted: null,
  flash: null,
  pinned: [],
  load: () => {
    if (inflight) {
      again = true;
      return inflight;
    }
    set({ loading: true });
    inflight = (async () => {
      try {
        do {
          again = false;
          const [list, prefs, deleted] = await Promise.all([
            dashboardsClient.list(),
            dashboardsClient.getPrefs().catch(() => null),
            dashboardsClient.deleted().catch(() => null),
          ]);
          set({ items: list.items, loading: false, error: null, prefs: prefs ?? get().prefs, deleted: deleted?.items ?? get().deleted });
        } while (again);
      } catch (e) {
        set({ loading: false, error: errorMessage(e) });
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  },
  setFlash: (id, pinFirst) => {
    set((s) => ({ flash: id, pinned: id && pinFirst ? [id, ...s.pinned.filter((x) => x !== id)] : s.pinned }));
    if (id)
      setTimeout(() => {
        if (get().flash === id) set({ flash: null });
      }, 700);
  },
  patchItem: (id, patch) => set((s) => ({ items: s.items?.map((x) => (x.id === id ? { ...x, ...patch } : x)) ?? null })),
  setPrefs: (p) => set({ prefs: p }),
}));

export function reloadDashboardList(): Promise<void> {
  return useDashboardList.getState().load();
}

// ---------------------------------------------------------------------------------------------------------------
// View-mode document cache

export interface CachedDashboard {
  data: GetResp | null;
  loading: boolean;
  /** status 404 → not found (deleted or wrong id) */
  notFound: boolean;
  error: string | null;
  /** increments whenever a newer saved version replaced the shown one (drives the cross-fade) */
  swaps: number;
}

interface DocCacheState {
  byId: Record<string, CachedDashboard>;
  fetch: (id: string) => Promise<void>;
  /** put a known response (e.g. after discarding a draft) */
  put: (id: string, data: GetResp) => void;
}

const EMPTY: CachedDashboard = { data: null, loading: false, notFound: false, error: null, swaps: 0 };
const docInflight = new Map<string, Promise<void>>();

export const useDashboardDocs = create<DocCacheState>((set, get) => ({
  byId: {},
  fetch: (id) => {
    const running = docInflight.get(id);
    if (running) return running;
    const cur = get().byId[id] ?? EMPTY;
    set((s) => ({ byId: { ...s.byId, [id]: { ...cur, loading: true } } }));
    const p = (async () => {
      try {
        const data = await dashboardsClient.get(id);
        const prev = get().byId[id] ?? EMPTY;
        const swapped = !!prev.data && prev.data.meta.savedRev !== data.meta.savedRev;
        set((s) => ({ byId: { ...s.byId, [id]: { data, loading: false, notFound: false, error: null, swaps: prev.swaps + (swapped ? 1 : 0) } } }));
      } catch (e) {
        const status = (e as { status?: number }).status;
        const prev = get().byId[id] ?? EMPTY;
        // a 404 (deleted in another tab, not this user's dashboard) drops the cached document, so it is not shown any more
        set((s) => ({ byId: { ...s.byId, [id]: { ...prev, data: status === 404 ? null : prev.data, loading: false, notFound: status === 404, error: status === 404 ? null : errorMessage(e) } } }));
      } finally {
        docInflight.delete(id);
      }
    })();
    docInflight.set(id, p);
    return p;
  },
  put: (id, data) => set((s) => ({ byId: { ...s.byId, [id]: { ...(s.byId[id] ?? EMPTY), data, loading: false, notFound: false, error: null } } })),
}));

export function useCachedDashboard(id: string | null): CachedDashboard {
  return useDashboardDocs((s) => (id ? (s.byId[id] ?? EMPTY) : EMPTY));
}

// ---------------------------------------------------------------------------------------------------------------
// A different user signs in (SEC-2): nothing of the previous user's list or documents may stay in memory.

let lastUser = useAuth.getState().user;
useAuth.subscribe((a) => {
  if (a.user === lastUser || a.user === null) return;
  const prev = lastUser;
  lastUser = a.user;
  if (prev === null && !useDashboardList.getState().items && !Object.keys(useDashboardDocs.getState().byId).length) return;
  useDashboardList.setState({ items: null, loading: false, error: null, prefs: null, deleted: null, flash: null, pinned: [] });
  useDashboardDocs.setState({ byId: {} });
});
