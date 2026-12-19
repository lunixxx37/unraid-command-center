// "Update interval" setting (spec §5.6.5): throttles how often a widget redraws. It never makes data arrive
// faster than the source delivers; it only holds values back.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getLatest, useLiveMeta, useStream } from '@/lib/live';

/** Stored values of the Update interval setting. */
export type IntervalChoice = 'live' | '5s' | '10s' | '30s' | '60s';
export const INTERVAL_CHOICES: readonly IntervalChoice[] = ['live', '5s', '10s', '30s', '60s'];
export const INTERVAL_MS: Record<IntervalChoice, number> = { live: 0, '5s': 5_000, '10s': 10_000, '30s': 30_000, '60s': 60_000 };

/** Setting value → throttle in ms (0 = as delivered). Unknown values count as 'live'. */
export function intervalMs(v: unknown): number {
  return typeof v === 'string' && v in INTERVAL_MS ? INTERVAL_MS[v as IntervalChoice] : typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Returns `value`, but changes it at most once per `ms` (leading edge, plus a trailing update so the last value
 * is never lost). ms ≤ 0 passes the value through unchanged.
 */
export function useThrottledValue<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const lastAt = useRef(0);
  const latest = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  latest.current = value;

  useEffect(() => {
    if (ms <= 0) return;
    // The value at mount is already shown: it must not use up the leading edge, otherwise the first real
    // change (e.g. the first topic payload after mount) waits a whole interval (QA Q7: up to 30 s of skeleton).
    if (Object.is(value, shownRef.current)) return;
    const now = Date.now();
    const wait = lastAt.current + ms - now;
    if (wait <= 0) {
      lastAt.current = now;
      setShown(value);
    } else if (!timer.current) {
      timer.current = setTimeout(() => {
        timer.current = null;
        lastAt.current = Date.now();
        setShown(latest.current);
      }, wait);
    }
  }, [value, ms]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return ms <= 0 ? value : shown;
}

/**
 * `useTopic` with the widget's Update interval applied. Data and timestamp stay consistent with each other.
 *
 * The host component re-renders only when the shown value changes (PERF-3): payloads arrive through a stream
 * handler that does not render, and the value is published on the leading edge of each interval plus a trailing
 * update, so the last value is never lost. ms ≤ 0 publishes every payload (like useTopic). The first payload is
 * never held back: a widget must not keep its skeleton for a whole interval.
 * @param interval the setting value ('live', '5s', …) or a number of ms
 */
export function useThrottledTopic<T>(topic: string, interval: unknown): { data: T | undefined; ts: number | null } {
  const ms = intervalMs(interval);
  const msRef = useRef(ms);
  msRef.current = ms;
  const initial = (): { data: T | undefined; ts: number | null } => {
    const d = getLatest<T>(topic);
    // the store does not expose the time of its latest value: count it as just received
    return { data: d, ts: d === undefined ? null : Date.now() };
  };
  const shown = useRef<{ data: T | undefined; ts: number | null } | null>(null);
  const topicRef = useRef(topic);
  if (shown.current === null || topicRef.current !== topic) {
    topicRef.current = topic;
    shown.current = initial();
  }
  const lastAt = useRef(0);
  const pending = useRef<{ data: T | undefined; ts: number | null } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useRef<(() => void) | null>(null);

  const publish = (snap: { data: T | undefined; ts: number | null }) => {
    shown.current = snap;
    lastAt.current = Date.now();
    notify.current?.();
  };

  useStream<T>(topic, (d, ts) => {
    if (topicRef.current !== topic) return;
    // a paused stream keeps the shown value (useTopic does not update while paused either)
    if (useLiveMeta.getState().state === 'paused') return;
    const snap = { data: d, ts };
    const wait = msRef.current <= 0 || shown.current?.data === undefined ? 0 : lastAt.current + msRef.current - Date.now();
    if (wait <= 0) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      publish(snap);
      return;
    }
    pending.current = snap;
    if (!timer.current)
      timer.current = setTimeout(() => {
        timer.current = null;
        const p = pending.current;
        pending.current = null;
        if (p) publish(p);
      }, wait);
  });

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    },
    [topic],
  );

  const subscribe = useCallback((l: () => void) => {
    notify.current = l;
    return () => {
      if (notify.current === l) notify.current = null;
    };
  }, []);
  return useSyncExternalStore(subscribe, () => shown.current!);
}
