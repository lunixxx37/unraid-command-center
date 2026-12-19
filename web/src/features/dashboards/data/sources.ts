// Shared /api/sources list (health of every data source), refreshed every 30 s for all widgets together.
// Input of the availability resolver (widgets/availability.ts) and of the source footers.
import { useMemo } from 'react';
import { invalidateSharedApi, useSharedApi } from './api';

export type SourceStateName = 'ok' | 'degraded' | 'unavailable' | 'error' | 'stale' | 'pending';

/** One entry of GET /api/sources (server/src/core/source.ts SourceInfo). */
export interface SourceInfo {
  id: string;
  label: string;
  group: string;
  state: SourceStateName;
  /** key of a predefined UI text, e.g. 'gpu.passthrough' */
  reasonKey?: string;
  /** sentence in the server's configured language */
  reason?: string;
  /** technical line */
  detail?: string;
  since: number;
  lastOk?: number;
  intervalMs?: number;
}

export const SOURCES_REFRESH_MS = 30_000;

export interface SourcesState {
  /** undefined until the first answer (availability is 'checking' meanwhile) */
  sources: SourceInfo[] | undefined;
  byId: ReadonlyMap<string, SourceInfo>;
  error: string | null;
  ts: number | null;
  reload: () => void;
}

const EMPTY_MAP: ReadonlyMap<string, SourceInfo> = new Map();

/** Shared source list. All widgets of all mounted dashboards share one request every 30 s. */
export function useSources(): SourcesState {
  const r = useSharedApi<SourceInfo[]>('/sources', SOURCES_REFRESH_MS);
  const list = Array.isArray(r.data) ? r.data : undefined;
  const byId = useMemo(() => (list ? new Map(list.map((s) => [s.id, s])) : EMPTY_MAP), [list]);
  return useMemo(() => ({ sources: list, byId, error: r.error ? r.error.message : null, ts: r.ts, reload: r.reload }), [list, byId, r.error, r.ts, r.reload]);
}

/** Refetch the source list now without subscribing to it (a frame's "Try again", PERF-7). */
export function reloadSources(): void {
  invalidateSharedApi('/sources');
}

/** The source delivers (possibly incompletely). */
export function sourceUsable(s: Pick<SourceInfo, 'state'> | undefined | null): boolean {
  return !!s && (s.state === 'ok' || s.state === 'degraded' || s.state === 'stale');
}
