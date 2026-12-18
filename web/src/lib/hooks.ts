import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

export interface ApiState<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  /** true until the first data arrived (for skeletons). */
  initial: boolean;
  reload: () => void;
  ts: number | null;
}

/** Loads REST data, optionally refreshing periodically. Pauses while the tab is hidden. */
export function useApi<T>(path: string | null, opts: { refreshMs?: number } = {}): ApiState<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const [ts, setTs] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!path) return;
    const ctrl = new AbortController();
    setLoading(true);
    api
      .get<T>(path, ctrl.signal)
      .then((d) => {
        setData(d);
        setError(null);
        setTs(Date.now());
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [path, tick]);
  useEffect(() => {
    if (!opts.refreshMs || !path) return;
    const id = setInterval(() => {
      if (!document.hidden) setTick((t) => t + 1);
    }, opts.refreshMs);
    return () => clearInterval(id);
  }, [opts.refreshMs, path]);
  return { data, error, loading, initial: data === undefined && !error, reload, ts };
}

/** Is the element in the viewport? (pauses charts outside the screen) */
export function useVisible<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [vis, setVis] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVis(e.isIntersecting), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, vis];
}

/** Delayed display (skeleton after 150 ms at the earliest). */
export function useDelayed(active: boolean, ms = 150): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!active) {
      setShow(false);
      return;
    }
    const t = setTimeout(() => setShow(true), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return show;
}

export function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Media query as a hook. */
export function useMedia(q: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setM(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [q]);
  return m;
}

/** Ring buffer for live values of a topic (sparklines). */
export function useLiveSeries(value: number | null | undefined, ts: number | null, max = 60): (number | null)[] {
  const buf = useRef<(number | null)[]>([]);
  const lastTs = useRef<number | null>(null);
  if (ts !== null && ts !== lastTs.current) {
    lastTs.current = ts;
    buf.current = [...buf.current, value ?? null].slice(-max);
  }
  return buf.current;
}
