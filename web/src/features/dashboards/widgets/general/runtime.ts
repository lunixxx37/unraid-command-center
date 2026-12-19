// Small runtime helpers shared by the Logs & Events and General widgets (W-GEN): live reporting to the frame,
// header extras, DOM colours from stored colour values, navigation that respects `navigable`.
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useLiveMeta } from '@/lib/live';
import type { ColorValue } from '../../model/types';
import type { WidgetRenderProps } from '../types';
import { normalizeFixedColor } from '../common/colors';

type SetLive = WidgetRenderProps['setLive'];
type SetHeaderExtra = WidgetRenderProps['setHeaderExtra'];

/**
 * Reports live freshness to the frame without a re-render storm: the timestamp is passed on at most once per
 * `max(intervalMs, 5 s)` (staleness is "older than 3 intervals", so this never makes a fresh widget look stale).
 * @param ts time of the last payload (null = stream without a fixed interval: no staleness by time)
 */
export function useLiveReport(setLive: SetLive, live: boolean, ts: number | null, intervalMs?: number): void {
  const ref = useRef(setLive);
  ref.current = setLive;
  const last = useRef<{ live: boolean; ts: number | null; interval?: number } | null>(null);
  useEffect(() => {
    const prev = last.current;
    const step = Math.max(intervalMs ?? 0, 5000);
    const due = !prev || prev.live !== live || prev.interval !== intervalMs || (prev.ts === null) !== (ts === null) || (ts !== null && prev.ts !== null && ts - prev.ts >= step);
    if (!due) return;
    last.current = { live, ts, interval: intervalMs };
    ref.current({ live, ts, intervalMs });
  }, [live, ts, intervalMs]);
}

/**
 * Puts a node into the frame header (right of the title). `sig` describes the node's content: the header is only
 * updated when it changes, and cleared on unmount.
 */
export function useHeaderSlot(setHeaderExtra: SetHeaderExtra, node: ReactNode, sig: string): void {
  const setRef = useRef(setHeaderExtra);
  setRef.current = setHeaderExtra;
  const nodeRef = useRef(node);
  nodeRef.current = node;
  useEffect(() => {
    setRef.current(nodeRef.current ?? null);
  }, [sig]);
  useEffect(() => () => setRef.current(null), []);
}

/** Navigation that does nothing when the content must not leave the page (§6.1 `navigable`). */
export function useWidgetNav(navigable: boolean): (to: string) => void {
  const nav = useNavigate();
  return useCallback(
    (to: string) => {
      if (navigable) nav(to);
    },
    [nav, navigable],
  );
}

/** Calls `reload` after the WebSocket reconnected (append topics have no replay: backfill again). */
export function useReloadOnReconnect(reload: () => void): void {
  const at = useLiveMeta((s) => s.reconnectedAt);
  const ref = useRef(reload);
  ref.current = reload;
  useEffect(() => {
    if (at) ref.current();
  }, [at]);
}

const ROLE_VAR: Record<string, string> = {
  background: 'var(--cc-bg-1)',
  panel: 'var(--cc-surface-1)',
  border: 'var(--cc-line-1)',
  text: 'var(--cc-text-1)',
  primary: 'var(--cc-series-1)',
  secondary: 'var(--cc-series-2)',
  accent: 'var(--cd-highlight, var(--cc-accent))',
};

/**
 * CSS colour for DOM-rendered content from a stored colour value (§5.6.4): references become CSS variables of the
 * dashboard theme scope, fixed colours are normalised. Invalid or empty values return `fallback`.
 */
export function cssColor(value: ColorValue | unknown, fallback: string): string {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return fallback;
  if (v.startsWith('role:')) return ROLE_VAR[v.slice(5)] ?? fallback;
  if (v.startsWith('series:')) {
    const n = Number(v.slice(7));
    return Number.isInteger(n) && n >= 1 && n <= 10 ? `var(--cc-series-${n})` : fallback;
  }
  return normalizeFixedColor(v) ?? fallback;
}

/** Accent of General widgets: the widget's Appearance accent, else the dashboard highlight (Accent role). */
export function accentOf(item: WidgetRenderProps['item']): string {
  return cssColor(item.appearance?.accent, ROLE_VAR.accent);
}
