// Shared REST data for dashboard widgets: one request per path no matter how many widgets read it,
// periodic refresh at the shortest interval any mounted reader asks for, paused while the tab is hidden.
import { useMemo } from 'react';
import { api, type ApiError } from '@/lib/api';
import { createSharedCache } from './cache';

export interface SharedApiState<T> {
  data: T | undefined;
  error: ApiError | null;
  /** a request is running (also during background refreshes) */
  loading: boolean;
  /** true until the first response or error arrived (for skeletons) */
  initial: boolean;
  /** time of the last successful response (ms epoch) */
  ts: number | null;
  /** refetch now (shared by all readers of the path) */
  reload: () => void;
}

export interface SharedApiOptions {
  /** cached data older than this is refetched when a reader mounts; default: refreshMs, or 30 s without refresh */
  maxAgeMs?: number;
}

/** JSON answers of the same content keep their previous object (the source list every 30 s, PERF-7). */
const sameJson = (a: unknown, b: unknown): boolean => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};
const cache = createSharedCache<unknown>((path, signal) => api.get<unknown>(path, signal), sameJson);

/**
 * Shared, de-duplicated REST data (the `useApi` contract, shared across widgets).
 * @param path API path without the /api prefix, e.g. '/security'; null = disabled
 * @param refreshMs refresh interval while mounted (0 = none); paused while the tab is hidden
 */
export function useSharedApi<T>(path: string | null, refreshMs = 0, opts: SharedApiOptions = {}): SharedApiState<T> {
  const maxAge = opts.maxAgeMs ?? (refreshMs > 0 ? refreshMs : 30_000);
  const { snap, reload, active } = cache.useEntry(path, Math.max(0, refreshMs), maxAge);
  return useMemo(
    () => ({
      data: snap.data as T | undefined,
      error: snap.error,
      loading: snap.loading,
      initial: active && snap.data === undefined && !snap.error,
      ts: snap.ts,
      reload,
    }),
    [snap, reload, active],
  );
}

/** Cached value of a path without subscribing (undefined when nothing is cached). */
export function peekSharedApi<T>(path: string): T | undefined {
  return cache.peek(path) as T | undefined;
}

/** Refetch a cached path now (e.g. after a write that changes it). No-op when it is not cached. */
export function invalidateSharedApi(path: string): void {
  cache.invalidate(path);
}
