// Shared history for dashboard charts (spec §6.4, §6.6).
//
// - Requests are de-duplicated by (range, sorted key set): widgets asking for the same series share one
//   request and one cache entry.
// - A request carries at most 64 keys (server limit); larger sets are split and merged.
// - Ranges above 1 h refetch on a schedule (6 h / 24 h every 60 s, 7 d every 15 min, 30 d every hour), so a
//   wall display never shows a frozen chart. 1 h is extended live from a WebSocket topic (like lib/series
//   useHistory) and only resynchronised occasionally; without a topic it refetches every 60 s.
// - Unlike useHistory, the per-bucket maximum is kept (peak lines, peak values).
// - Keys that the server would reject (non-ASCII names etc.) are not requested and reported in `noHistory`.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import { useLiveMeta, useStream } from '@/lib/live';
import { RANGE_MS, type Range } from '@/lib/series';
import type { WidgetRange } from '../widgets/types';
import { createSharedCache } from './cache';
import { historyRange, RANGE_REFRESH_MS } from './range';

/** One point: [timestamp ms, value | null (gap)]. */
export type Pt = [number, number | null];

export interface HistorySeries {
  /** bucket average (raw values at 1 h) */
  avg: Pt[];
  /** bucket maximum (equals avg for raw values) */
  max: Pt[];
}

/** Key rule of GET /api/history (server/src/api/routes.ts). `\w` without the u flag is ASCII only. */
export const HISTORY_KEY_RE = /^[\w.:\- /]{1,120}$/;
/** Keys per request accepted by the server. */
export const HISTORY_MAX_KEYS = 64;

export function isHistoryKey(key: string): boolean {
  return HISTORY_KEY_RE.test(key);
}

/** Sanitised history key for a name, or null when the name cannot have history (§6.6). */
export function historyKey(prefix: string, name: string, suffix = ''): string | null {
  const k = `${prefix}${name}${suffix}`;
  return isHistoryKey(k) ? k : null;
}

export interface SharedHistoryOptions<P = unknown> {
  /** WebSocket topic whose payloads extend a 1 h history live */
  topic?: string;
  /** one value per key from a topic payload (required for live extension) */
  extract?: (payload: P) => Record<string, number | null | undefined>;
  /** multiplier per key, applied to avg and max (e.g. bytes → bits) */
  scale?: Record<string, number>;
  /** false = do not load (e.g. a live-only variant is shown) */
  enabled?: boolean;
}

export interface SharedHistoryResult {
  /** per valid key; empty arrays while loading or when the server has no data for the key */
  series: Record<string, HistorySeries>;
  /** distance between points in ms (gap detection) */
  step: number;
  /** oldest timestamp of the history store, if known */
  since: number | null;
  /** true until the first response for this key set arrived */
  loading: boolean;
  error: string | null;
  /** requested keys that cannot have history (rejected by the key rule); show "No history for this name" */
  noHistory: string[];
  /** the series are extended live from the topic */
  live: boolean;
  /** time of the last successful response */
  fetchedAt: number | null;
  /** refetch now */
  reload: () => void;
}

interface HistResp {
  range: string;
  since: number | null;
  series: Record<string, { step: number; points: [number, number | null, number | null, number | null][] }>;
}

interface Loaded {
  series: Record<string, HistorySeries>;
  step: number;
  since: number | null;
}

/** 1 h histories that are extended live only resynchronise rarely (fills gaps, e.g. after a reconnect). */
const LIVE_RESYNC_MS = 10 * 60_000;
/** Maximum age of a cached 1 h base when a live reader mounts. */
const LIVE_MOUNT_MAX_AGE_MS = 15_000;
/** Live tail cap per key (≈ 1 h of 2 s values). */
const LIVE_CAP = 2000;

function chunks<T>(arr: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function loadHistory(cacheKey: string, signal: AbortSignal): Promise<Loaded> {
  const sep = cacheKey.indexOf('|');
  const range = cacheKey.slice(0, sep) as Range;
  const keys = cacheKey.slice(sep + 1).split(',');
  const parts = await Promise.all(
    chunks(keys, HISTORY_MAX_KEYS).map((c) => api.get<HistResp>(`/history?series=${encodeURIComponent(c.join(','))}&range=${range}`, signal)),
  );
  const series: Record<string, HistorySeries> = {};
  let step = 0;
  let since: number | null = null;
  for (const r of parts) {
    if (r.since !== null && (since === null || r.since < since)) since = r.since;
    for (const [k, s] of Object.entries(r.series ?? {})) {
      const pts = s.points ?? [];
      series[k] = {
        avg: pts.map((p) => [p[0], p[1]]),
        max: pts.map((p) => [p[0], p[3] ?? p[1]]),
      };
      // Prefer the step of a series that has data (unknown keys report a placeholder step).
      if (!step || pts.length) step = s.step;
    }
  }
  for (const k of keys) series[k] ??= { avg: [], max: [] };
  return { series, step: step || (range === '1h' ? 2000 : 60_000), since };
}

const cache = createSharedCache<Loaded>(loadHistory);
const EMPTY_SERIES: Record<string, HistorySeries> = {};

// ---------------------------------------------------------------------------------------------------------------
// Shared live tails (PERF-6): one tail per (key set, topic), appended in place once per payload however many
// widgets read it, and merged with the fetched base once per version (not once per reader).

interface LiveTail {
  refs: number;
  lastTs: number;
  pts: Record<string, Pt[]>;
  version: number;
  listeners: Set<() => void>;
  /** merge result of the latest (base, version) */
  merged: { loaded: Loaded; version: number; series: Record<string, HistorySeries> } | null;
  /** base the tail was last trimmed against */
  trimmedFor: Loaded | null;
}

const tails = new Map<string, LiveTail>();

function tailFor(key: string): LiveTail {
  let tl = tails.get(key);
  if (!tl) {
    tl = { refs: 0, lastTs: 0, pts: {}, version: 0, listeners: new Set(), merged: null, trimmedFor: null };
    tails.set(key, tl);
  }
  return tl;
}

function acquireTail(key: string): LiveTail {
  const tl = tailFor(key);
  tl.refs++;
  return tl;
}

function releaseTail(key: string, tl: LiveTail): void {
  if (--tl.refs <= 0 && tails.get(key) === tl) tails.delete(key);
}

/** Append one payload to a tail (the first reader that sees a payload does it for all). Exported for tests. */
export function appendTail(tl: LiveTail, keys: readonly string[], ts: number, vals: Record<string, number | null | undefined>, now = Date.now()): boolean {
  if (ts <= tl.lastTs) return false;
  tl.lastTs = ts;
  const cutoff = now - RANGE_MS['1h'];
  for (const k of keys) {
    const v = vals[k];
    let arr = tl.pts[k];
    if (!arr) tl.pts[k] = arr = [];
    arr.push([ts, typeof v === 'number' && Number.isFinite(v) ? v : null]);
    if (arr[0][0] < cutoff || arr.length > LIVE_CAP) {
      let drop = 0;
      while (drop < arr.length && (arr[drop][0] < cutoff || arr.length - drop > LIVE_CAP)) drop++;
      arr.splice(0, drop);
    }
  }
  tl.version++;
  for (const l of tl.listeners) l();
  return true;
}

/** Base + tail for every key (memoised on the tail per base and version). Exported for tests. */
export function mergeTail(tl: LiveTail, loaded: Loaded, keys: readonly string[], now = Date.now()): Record<string, HistorySeries> {
  if (tl.merged && tl.merged.loaded === loaded && tl.merged.version === tl.version) return tl.merged.series;
  // a new base: tail points it already covers are dropped once
  if (tl.trimmedFor !== loaded) {
    tl.trimmedFor = loaded;
    for (const k of Object.keys(tl.pts)) {
      const avg = loaded.series[k]?.avg;
      const lastBase = avg?.length ? avg[avg.length - 1][0] : 0;
      const arr = tl.pts[k];
      let drop = 0;
      while (drop < arr.length && arr[drop][0] <= lastBase) drop++;
      if (drop) arr.splice(0, drop);
    }
  }
  const cutoff = now - RANGE_MS['1h'];
  const out: Record<string, HistorySeries> = {};
  for (const k of keys) {
    const base = loaded.series[k] ?? { avg: [], max: [] };
    let avg = base.avg;
    let max = base.max;
    const lastBase = avg.length ? avg[avg.length - 1][0] : 0;
    const tail = tl.pts[k] ?? [];
    let from = 0;
    while (from < tail.length && tail[from][0] <= lastBase) from++;
    if (from < tail.length) {
      const add = tail.slice(from);
      avg = avg.concat(add);
      max = max.concat(add);
    }
    if (avg.length && avg[0][0] < cutoff) {
      avg = avg.filter((p) => p[0] >= cutoff);
      max = max.filter((p) => p[0] >= cutoff);
    }
    out[k] = { avg, max };
  }
  tl.merged = { loaded, version: tl.version, series: out };
  return out;
}

/**
 * Shared history of several keys for a range.
 * @param keys server series keys (order irrelevant; duplicates ignored)
 * @param range widget range ('live' = last hour)
 */
export function useSharedHistory<P = unknown>(keys: readonly string[], range: WidgetRange, opts: SharedHistoryOptions<P> = {}): SharedHistoryResult {
  const enabled = opts.enabled !== false;
  const r = historyRange(range);

  // Split into requestable and rejected keys; the cache key is order independent.
  const keyStr = keys.join('\u0000');
  const { valid, noHistory, sortedKey } = useMemo(() => {
    const uniq = [...new Set(keys)];
    const v = uniq.filter(isHistoryKey);
    return { valid: v, noHistory: uniq.filter((k) => !isHistoryKey(k)), sortedKey: [...v].sort().join(',') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyStr]);

  const live = enabled && r === '1h' && !!opts.topic && !!opts.extract && valid.length > 0;
  const refreshMs = r === '1h' ? (live ? LIVE_RESYNC_MS : RANGE_REFRESH_MS['1h']) : RANGE_REFRESH_MS[r];
  const cacheKey = enabled && valid.length ? `${r}|${sortedKey}` : null;
  const tailKey = live && cacheKey ? `${cacheKey}|${opts.topic}` : null;
  // A tail only collects while some reader is mounted, so a reader that starts a tail needs a recent base: refetch
  // on mount unless the cached base is a few seconds old (widgets mounting together still share one request).
  // A reader that joins a running tail can use the normal interval.
  const tailRunning = !!tailKey && (tails.get(tailKey)?.refs ?? 0) > 0;
  const maxAgeMs = live && !tailRunning ? LIVE_MOUNT_MAX_AGE_MS : refreshMs;
  const { snap, reload, active } = cache.useEntry(cacheKey, refreshMs, maxAgeMs);

  // ---- live tail (1 h): values appended from the topic after the last fetched point, shared by all readers ----
  const extractRef = useRef(opts.extract);
  extractRef.current = opts.extract;
  const tailRef = useRef<{ key: string; tl: LiveTail } | null>(null);
  if (tailKey && tailRef.current?.key !== tailKey) {
    // the shared tail (created here, referenced by the effect below, so render and effect see the same object)
    tailRef.current = { key: tailKey, tl: tailFor(tailKey) };
  }
  useEffect(() => {
    if (!tailKey) return;
    const tl = acquireTail(tailKey);
    if (tailRef.current?.tl !== tl) tailRef.current = { key: tailKey, tl };
    return () => releaseTail(tailKey, tl);
  }, [tailKey]);
  const validRef = useRef(valid);
  validRef.current = valid;
  useStream<P>(live ? opts.topic! : '__none', (payload, ts) => {
    const extract = extractRef.current;
    const cur = tailRef.current;
    if (!live || !cur || cur.key !== tailKey || !extract || payload === undefined) return;
    // a paused stream adds nothing (useTopic does not update while paused either)
    if (useLiveMeta.getState().state === 'paused') return;
    if (ts <= cur.tl.lastTs) return;
    appendTail(cur.tl, validRef.current, ts, extract(payload));
  });
  const tl = tailKey ? (tailRef.current?.tl ?? null) : null;
  const subscribeTail = useCallback(
    (l: () => void) => {
      if (!tl) return () => undefined;
      tl.listeners.add(l);
      return () => {
        tl.listeners.delete(l);
      };
    },
    [tl],
  );
  const tailRev = useSyncExternalStore(subscribeTail, () => tl?.version ?? 0);

  // ---- merge base + tail, apply scale ----
  const scaleKey = opts.scale ? JSON.stringify(opts.scale) : '';
  const scaleRef = useRef(opts.scale);
  scaleRef.current = opts.scale;
  const loaded = snap.data;
  const series = useMemo(() => {
    if (!loaded) return EMPTY_SERIES;
    const scale = scaleRef.current ?? {};
    const merged = live && tl ? mergeTail(tl, loaded, valid) : null;
    const out: Record<string, HistorySeries> = {};
    for (const k of valid) {
      const base = merged?.[k] ?? loaded.series[k] ?? { avg: [], max: [] };
      let avg = base.avg;
      let max = base.max;
      const m = scale[k];
      if (m !== undefined && m !== 1) {
        const sc = (p: Pt): Pt => [p[0], p[1] === null ? null : p[1] * m];
        avg = avg.map(sc);
        max = max.map(sc);
      }
      out[k] = { avg, max };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, tailRev, tl, live, scaleKey, sortedKey]);

  return useMemo(
    () => ({
      series,
      step: loaded?.step ?? (r === '1h' ? 2000 : 60_000),
      since: loaded?.since ?? null,
      loading: active && !loaded && !snap.error,
      error: snap.error ? snap.error.message : null,
      noHistory,
      live,
      fetchedAt: snap.ts,
      reload,
    }),
    [series, loaded, r, active, snap.error, snap.ts, noHistory, live, reload],
  );
}
