// Generic shared, reference-counted request cache used by useSharedApi and useSharedHistory.
//
// - One entry per key; one request in flight per entry, shared by every reader.
// - Each mounted reader states the refresh interval it wants; the entry refreshes at the shortest one.
// - Refreshes pause while the tab is hidden; on return everything that became due is fetched.
// - Entries without readers are kept for a grace period (remounts during drag, device switch, mode change)
//   and then evicted (a running request is aborted).
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { ApiError } from '@/lib/api';

export interface CacheSnapshot<D> {
  data: D | undefined;
  error: ApiError | null;
  /** a request is running (also during background refreshes) */
  loading: boolean;
  /** time of the last successful response (ms epoch) */
  ts: number | null;
}

interface Entry<D> {
  key: string;
  snap: CacheSnapshot<D>;
  listeners: Set<() => void>;
  /** wanted refresh interval per mounted reader (0 = none) */
  readers: Map<symbol, number>;
  inflight: AbortController | null;
  /** time the last request finished (success or error); 0 = never */
  doneAt: number;
  idleSince: number | null;
}

export interface SharedCache<D> {
  /**
   * Subscribe a component to `key` (null = disabled).
   * @param refreshMs interval this reader wants (0 = no periodic refresh)
   * @param maxAgeMs cached data older than this is refetched when the reader mounts
   */
  useEntry(key: string | null, refreshMs: number, maxAgeMs: number): { snap: CacheSnapshot<D>; reload: () => void; active: boolean };
  peek(key: string): D | undefined;
  invalidate(key: string): void;
}

const GRACE_MS = 60_000;
const TICK_MS = 5_000;
const noopUnsubscribe = () => {};

/** All caches share one ticker and one visibility listener. */
const caches = new Set<{ tick: () => boolean }>();
let ticker: ReturnType<typeof setInterval> | null = null;
function runTicks() {
  let any = false;
  for (const c of caches) if (c.tick()) any = true;
  if (!any && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}
function ensureTicker() {
  if (!ticker) ticker = setInterval(runTicks, TICK_MS);
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) runTicks();
  });
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  return new ApiError(0, err instanceof Error ? err.message : String(err));
}

/**
 * @param equal optional comparison of an old and a new answer; equal answers keep the old object
 */
export function createSharedCache<D>(load: (key: string, signal: AbortSignal) => Promise<D>, equal: (a: D, b: D) => boolean = () => false): SharedCache<D> {
  const entries = new Map<string, Entry<D>>();
  const EMPTY: CacheSnapshot<D> = { data: undefined, error: null, loading: false, ts: null };

  const emit = (e: Entry<D>, patch: Partial<CacheSnapshot<D>>) => {
    e.snap = { ...e.snap, ...patch };
    for (const l of e.listeners) l();
  };

  // One notification per request outcome (PERF-7): the loading flag of a background refresh is recorded without
  // notifying (readers already show data), and the result carries `loading: false` in the same snapshot.
  const fetchEntry = (e: Entry<D>) => {
    if (e.inflight) return;
    const ctrl = new AbortController();
    e.inflight = ctrl;
    if (e.snap.data === undefined && !e.snap.error) emit(e, { loading: true });
    else e.snap = { ...e.snap, loading: true };
    const done = () => {
      e.inflight = null;
      e.doneAt = Date.now();
    };
    load(e.key, ctrl.signal)
      .then((data) => {
        if (e.inflight !== ctrl) return;
        done();
        // an unchanged answer keeps the previous object, so memoised readers see nothing new
        const same = e.snap.data !== undefined && equal(e.snap.data, data);
        emit(e, { data: same ? e.snap.data : data, error: null, ts: e.doneAt, loading: false });
      })
      .catch((err: unknown) => {
        if (e.inflight !== ctrl) return;
        done();
        if (err instanceof Error && err.name === 'AbortError') emit(e, { loading: false });
        else emit(e, { error: toApiError(err), loading: false });
      });
  };

  const refreshOf = (e: Entry<D>) => {
    let ms = 0;
    for (const v of e.readers.values()) if (v > 0 && (ms === 0 || v < ms)) ms = v;
    return ms;
  };

  /** Returns true while the cache holds entries (keeps the shared ticker alive). */
  const tick = () => {
    const now = Date.now();
    for (const [key, e] of entries) {
      if (!e.readers.size) {
        if (e.idleSince !== null && now - e.idleSince > GRACE_MS) {
          e.inflight?.abort();
          e.inflight = null;
          entries.delete(key);
        }
        continue;
      }
      const ms = refreshOf(e);
      if (ms > 0 && !document.hidden && !e.inflight && now - e.doneAt >= ms) fetchEntry(e);
    }
    return entries.size > 0;
  };
  caches.add({ tick });

  const getEntry = (key: string): Entry<D> => {
    let e = entries.get(key);
    if (!e) {
      e = { key, snap: EMPTY, listeners: new Set(), readers: new Map(), inflight: null, doneAt: 0, idleSince: null };
      entries.set(key, e);
    }
    ensureTicker();
    return e;
  };

  function useEntry(key: string | null, refreshMs: number, maxAgeMs: number) {
    const entry = useMemo(() => (key === null ? null : getEntry(key)), [key]);

    useEffect(() => {
      if (!entry) return;
      // The entry may have been evicted between render and commit: put it back.
      if (entries.get(entry.key) !== entry) entries.set(entry.key, entry);
      ensureTicker();
      const id = Symbol('reader');
      entry.readers.set(id, refreshMs);
      entry.idleSince = null;
      const fresh = entry.snap.ts !== null && Date.now() - entry.doneAt < maxAgeMs;
      if (!fresh && !entry.inflight) fetchEntry(entry);
      return () => {
        entry.readers.delete(id);
        if (!entry.readers.size) entry.idleSince = Date.now();
      };
    }, [entry, refreshMs, maxAgeMs]);

    const subscribe = useCallback(
      (l: () => void) => {
        if (!entry) return noopUnsubscribe;
        entry.listeners.add(l);
        return () => {
          entry.listeners.delete(l);
        };
      },
      [entry],
    );
    const snap = useSyncExternalStore(subscribe, () => entry?.snap ?? EMPTY);
    const reload = useCallback(() => {
      if (entry) fetchEntry(entry);
    }, [entry]);
    return { snap, reload, active: entry !== null };
  }

  return {
    useEntry,
    peek: (key) => entries.get(key)?.snap.data,
    invalidate: (key) => {
      const e = entries.get(key);
      if (!e) return;
      e.inflight?.abort();
      e.inflight = null;
      fetchEntry(e);
    },
  };
}
