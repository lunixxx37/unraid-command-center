// Shared helpers of the System and GPU widgets (W-SYS): live reporting to the frame, header extras, size helpers,
// tooltips that respect the `interactive` flag, element measuring and sparkline history.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Pill, Tip } from '@/components/ui';
import { t } from '@/i18n';
import { useSharedHistory } from '../../data/history';
import { intervalMs } from '../../data/throttle';
import type { WidgetRenderProps } from '../types';
import { readDecimals, type FormatOpts } from '../common/format';

/** Grid cells normalised to the 12-column desktop grid (catalogue sizes are 12-column). */
export function cells12(size: WidgetRenderProps['size']): { w: number; h: number } {
  const cols = size.cols > 0 ? size.cols : 12;
  return { w: (size.w * 12) / cols, h: size.h };
}

/**
 * Reports live freshness to the frame whenever it changes. `intervalMs` is the source interval, raised to the
 * widget's Update interval so a throttled widget is not shown as stale.
 */
export function useLiveReport(setLive: WidgetRenderProps['setLive'], live: boolean, ts: number | null, sourceMs: number, intervalSetting?: unknown) {
  const ref = useRef(setLive);
  ref.current = setLive;
  const ms = Math.max(sourceMs, intervalMs(intervalSetting));
  useEffect(() => {
    ref.current({ live, ts, intervalMs: ms });
  }, [live, ts, ms]);
}

/**
 * Sets a header extra node while `sig` is unchanged; cleared on unmount or when `node` becomes null.
 * The setter is read from a ref so a frame that passes a new function on every render cannot loop.
 */
export function useHeaderNode(setHeaderExtra: WidgetRenderProps['setHeaderExtra'], node: ReactNode, sig: string) {
  const ref = useRef(setHeaderExtra);
  ref.current = setHeaderExtra;
  const nodeRef = useRef(node);
  nodeRef.current = node;
  useEffect(() => {
    const set = ref.current;
    if (nodeRef.current === null || nodeRef.current === undefined || nodeRef.current === false) return;
    set(nodeRef.current);
    return () => set(null);
  }, [sig]);
}

/** Tooltip only where the content is interactive (§6.1). */
export function MaybeTip({ on, content, children }: { on: boolean; content: ReactNode; children: ReactElement }) {
  return on && content ? <Tip content={content}>{children}</Tip> : children;
}

/** Measured content box in px (ResizeObserver). */
export function useBox<T extends HTMLElement = HTMLDivElement>(): [(el: T | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<T | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const calc = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, box];
}

/** Root font size in px of an element (rem conversion for measured boxes). */
export function remPx(el?: Element | null): number {
  if (typeof getComputedStyle === 'undefined') return 16;
  return parseFloat(getComputedStyle(el ?? document.documentElement).fontSize) || 16;
}

/**
 * Sparkline values of one history key: the last `n` points of the shared 1 h history, extended live from the
 * topic. Shares the request with every other widget asking for the same key and range.
 */
export function useSparkHistory<P>(key: string | null, topic: string, extract: (p: P) => number | null | undefined, enabled: boolean, n = 60): (number | null)[] {
  const ex = useRef(extract);
  ex.current = extract;
  const keys = useMemo(() => (key && enabled ? [key] : []), [key, enabled]);
  const h = useSharedHistory<P>(keys, '1h', {
    topic,
    extract: (p) => (key ? { [key]: ex.current(p) } : {}),
    enabled: enabled && !!key,
  });
  const pts = key ? h.series[key]?.avg : undefined;
  return useMemo(() => (pts ? pts.slice(-n).map((p) => p[1]) : []), [pts, n]);
}

/** Status word pill for a threshold tone (Normal · High · Critical), as on the Overview KPI tiles. */
export function TonePill({ tone, children }: { tone: 'ok' | 'warn' | 'crit'; children?: ReactNode }) {
  const word = tone === 'crit' ? t('Critical') : tone === 'warn' ? t('High') : t('Normal');
  return <Pill tone={tone}>{children ?? word}</Pill>;
}

/** Tone incl. 'ok' for a value against thresholds (null when there is no value). */
export function toneOf(v: number | null | undefined, th: { warn?: number; crit?: number }): 'ok' | 'warn' | 'crit' | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  if (th.crit !== undefined && v >= th.crit) return 'crit';
  if (th.warn !== undefined && v >= th.warn) return 'warn';
  return 'ok';
}

/** Gauge ring size in rem that fits a measured box (leaves room for a sub-line below). */
export function ringRem(box: { w: number; h: number }, rem: number, reserveRem = 0): number {
  if (!box.w || !box.h) return 4.5;
  const px = Math.min(box.w, box.h - reserveRem * rem);
  return Math.max(3, Math.min(9, px / rem));
}

/** Unit and Decimals settings → BigValue format options. */
export function formatOpts(s: Record<string, unknown>, unitKey = 'unit'): FormatOpts {
  const unit = s[unitKey];
  return { unit: typeof unit === 'string' ? unit : undefined, decimals: readDecimals(s.decimals) };
}
