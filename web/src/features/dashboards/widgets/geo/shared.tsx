// Shared helpers of the Geo & Security widgets (spec §7.7, §6.4–§6.6): period and direction settings, the shared
// /api/geo and /api/security requests, frame reporting hooks and a small bucket bar chart.
// Map, marks and the response types are reused from pages/geo (read only).
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { hatchPattern, seriesColor, useEChart } from '@/components/ui';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import { useLocale } from '@/i18n';
import type { GeoDir, GeoRange, GeoResp } from '@/pages/geo/types';
import type { SecEvent } from '@/pages/security/events';
import { isWidgetRange, rangeRefreshMs, resolveRange, SOURCE_RANGES, useSharedApi } from '../../data';
import { readEnum, readNumber, readStrings, SECTION } from '../common';
import type { Option, SettingDef, WidgetRange, WidgetRenderProps } from '../types';

// ---------------------------------------------------------------- frame reporting

/**
 * Sets the frame's header extra whenever one of `deps` changes and clears it on unmount. The setter is kept in a
 * ref, so an unstable setter never causes an update loop.
 */
export function useHeaderExtra(set: WidgetRenderProps['setHeaderExtra'], node: ReactNode, deps: readonly unknown[]): void {
  const ref = useRef(set);
  ref.current = set;
  const nodeRef = useRef(node);
  nodeRef.current = node;
  useEffect(() => {
    ref.current(nodeRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => () => ref.current(null), []);
}

/** Reports live freshness to the frame (live dot / stale) when it changes. */
export function useReportLive(set: WidgetRenderProps['setLive'], live: boolean, ts: number | null, intervalMs?: number): void {
  const ref = useRef(set);
  ref.current = set;
  useEffect(() => {
    ref.current({ live, ts, intervalMs });
  }, [live, ts, intervalMs]);
}

/** Navigation that only works when the widget may leave the page (`navigable`, §6.1). */
export function useGo(navigable: boolean): ((to: string) => void) | undefined {
  const nav = useNavigate();
  return useMemo(() => (navigable ? (to: string) => nav(to) : undefined), [navigable, nav]);
}

/** Wrapper of every widget's content: ignores the pointer when the widget is not interactive (editor, previews). */
export function Content({ interactive, className = '', children }: { interactive: boolean; className?: string; children: ReactNode }) {
  return <div className={`@container relative flex h-full min-h-0 w-full min-w-0 flex-col ${interactive ? '' : 'pointer-events-none select-none'} ${className}`}>{children}</div>;
}

// ---------------------------------------------------------------- settings

export type Direction = 'inbound' | 'outbound' | 'both';
export const DIRECTIONS: readonly Direction[] = ['inbound', 'outbound', 'both'];
const DIRECTION_OPTIONS: Option[] = [
  { value: 'inbound', label: 'Inbound' },
  { value: 'outbound', label: 'Outbound' },
  { value: 'both', label: 'Both' },
];

/** Direction setting (key 'direction'): 'inbound' | 'outbound' | 'both' (the values of the templates and §6.5 rules). */
export function directionSetting(def: Direction = 'inbound', when?: SettingDef['when']): SettingDef {
  return { key: 'direction', tab: 'data', section: SECTION.source, label: 'Direction', control: { kind: 'segmented', options: DIRECTION_OPTIONS }, default: def, when };
}

/** Stored direction → /api/geo `dir`. 'in' / 'out' are accepted too. */
export function readDirection(v: unknown): Direction {
  if (v === 'out') return 'outbound';
  if (v === 'in') return 'inbound';
  return readEnum<Direction>(v, DIRECTIONS, 'inbound');
}
export const apiDir = (d: Direction): GeoDir => (d === 'outbound' ? 'out' : d === 'both' ? 'both' : 'in');

/**
 * Period setting (key 'period', as stored by the templates): 'dashboard' or a fixed range of the source.
 * The control is the generic range control, so 'Dashboard' is offered in addition.
 */
export function periodSetting(ranges: readonly WidgetRange[], when?: SettingDef['when']): SettingDef {
  return { key: 'period', tab: 'data', section: SECTION.time, label: 'Period', control: { kind: 'range', ranges: [...ranges] }, default: 'dashboard', when };
}

/**
 * Range a geo or security widget shows: its own fixed period if set and supported, else the frame's resolved range
 * (already the nearest supported one, §6.4), else the nearest supported one of the frame's range.
 */
export function effectivePeriod(settings: Record<string, unknown>, frameRange: WidgetRange, supported: readonly WidgetRange[]): WidgetRange {
  const p = settings.period ?? settings.range;
  if (isWidgetRange(p) && supported.includes(p)) return p;
  if (supported.includes(frameRange)) return frameRange;
  return resolveRange(supported, frameRange === 'live' ? '1h' : frameRange).range;
}

/** Number of rows / entries (stepper). */
export function countSetting(key: string, label: string, def: number, min: number, max: number, when?: SettingDef['when']): SettingDef {
  return { key, tab: 'data', section: SECTION.source, label, control: { kind: 'stepper', min, max, step: 1 }, default: def, when };
}
export const readCount = (v: unknown, def: number, min: number, max: number) => Math.round(readNumber(v, def, min, max));

/** Multi-select of fixed choices; returns the selected values that are allowed (all when nothing valid is stored). */
export function readChoice<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  const s = readStrings(v).filter((x): x is T => (allowed as readonly string[]).includes(x));
  return Array.isArray(v) ? s : [...allowed];
}

// ---------------------------------------------------------------- data

export const GEO_RANGES: WidgetRange[] = [...SOURCE_RANGES.geo];
export const SECURITY_RANGES: WidgetRange[] = [...SOURCE_RANGES.security];

const toGeoRange = (r: WidgetRange): GeoRange => (r === '6h' ? '24h' : r);

/** Refresh of /api/geo: live and 1 h every 30 s (as the Geo page), longer periods by the dashboard schedule. */
export function geoRefreshMs(r: WidgetRange): number {
  return r === 'live' || r === '1h' ? 30_000 : rangeRefreshMs(r);
}

/** Shared /api/geo request (one request per period and direction, however many widgets read it). */
export function useGeo(range: WidgetRange, dir: Direction, enabled = true) {
  const r = toGeoRange(range);
  const res = useSharedApi<GeoResp>(enabled ? `/geo?range=${r}&dir=${apiDir(dir)}` : null, geoRefreshMs(r));
  // A response for another direction may still be cached under a shared path; never mix them.
  const data = res.data && res.data.dir === apiDir(dir) ? res.data : undefined;
  return { ...res, data };
}

export type CheckLevel = 'ok' | 'watch' | 'act' | 'unavailable';
export interface SecCheck { id: string; label: string; value: number | null; level: CheckLevel; hint: string }
/** GET /api/security (server/src/security/engine.ts › securityOverview). */
export interface SecData {
  state: 'calm' | 'watch' | 'act';
  checks: SecCheck[];
  suspicious: { ip: string; n: number; scanner: number; failed: number; denied: number; last: number; country: string | null; cc: string | null; city: string | null; lan: boolean }[];
  frequent: { ip: string; kind: string; n: number; paths: number; last: number }[];
  timeline: { b: number; kind: string; n: number }[];
  recent: SecEvent[];
  sshLogins: { ts: number; ip: string | null; detail: string; level: 'info' | 'warn' | 'crit' }[];
  ports: { proto: string; port: number; owner: string | null; first: number; last: number; isNew: boolean; open: boolean }[];
  note: string;
}

/** Shared /api/security (30 s, as the Security page). */
export function useSecurity(enabled = true) {
  return useSharedApi<SecData>(enabled ? '/security' : null, 30_000);
}

/** Tunnel addresses from the settings (rows of these addresses read "via tunnel (source unknown)"). */
export function useTunnelIps(enabled = true): Set<string> {
  const s = useSharedApi<{ server?: { tunnelIps?: string[] } }>(enabled ? '/settings' : null, 0, { maxAgeMs: 300_000 });
  return useMemo(() => new Set(s.data?.server?.tunnelIps ?? []), [s.data]);
}

/** Key of a security event for de-duplication (§6.6: time, kind, address). */
export const secKey = (e: Pick<SecEvent, 'ts' | 'kind' | 'ip'>) => `${e.ts}|${e.kind}|${e.ip ?? ''}`;

/**
 * Merges backfill and live events (newest first), de-duplicated by (time, kind, address) and capped.
 * Live events may repeat (the topic replays its latest value on subscribe) and may be older than the backfill.
 */
export function mergeEvents(backfill: readonly SecEvent[], live: readonly SecEvent[], cap = 200): SecEvent[] {
  const seen = new Set<string>();
  const out: SecEvent[] = [];
  for (const e of [...live, ...backfill]) {
    const k = secKey(e);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  out.sort((a, b) => b.ts - a.ts);
  return out.slice(0, cap);
}

// ---------------------------------------------------------------- bucket bars

export interface BucketSeries {
  key: string;
  /** translated or data name; escaped before it reaches the tooltip */
  name: string;
  /** CSS variable (var(--cc-…)), series number, or 'hatch' (origin hidden) */
  color: string | number;
  data: number[];
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Stacked bars over time buckets (timeline bars by kind). Tooltip only when interactive; all text in the tooltip is
 * escaped. Fills its container height.
 */
export function BucketBars({ buckets, bucketMs, series, interactive, ariaLabel, mirroredKeys }: { buckets: number[]; bucketMs: number; series: BucketSeries[]; interactive: boolean; ariaLabel: string; mirroredKeys?: string[] }) {
  const th = useChartTheme();
  const locale = useLocale();
  const option = useMemo(() => {
    const label = (ts: number) => (bucketMs >= 86400e3 ? f.dateShort(ts) : bucketMs >= 3 * 3600e3 ? `${f.dateShort(ts)} ${f.timeShort(ts)}` : f.timeShort(ts));
    const mirrored = new Set(mirroredKeys ?? []);
    return {
      animation: !reducedMotion(),
      animationDuration: 300,
      grid: { left: 2, right: 4, top: 6, bottom: 2, containLabel: true },
      tooltip: {
        show: interactive,
        trigger: 'axis',
        confine: true,
        transitionDuration: 0,
        axisPointer: { type: 'shadow', shadowStyle: { color: th.line1 } },
        backgroundColor: th.surface3,
        borderWidth: 0,
        padding: [8, 10],
        extraCssText: `border-radius:7px;box-shadow:0 12px 32px -8px rgb(0 0 0 / .7), 0 0 0 1px ${th.line2};`,
        formatter: (ps: { dataIndex: number; seriesName: string; value: number; color: unknown; seriesId: string }[]) => {
          if (!ps.length) return '';
          const ts = buckets[ps[0].dataIndex];
          const head = bucketMs >= 86400e3 ? f.dateShort(ts) : `${f.dateShort(ts)} · ${f.timeShort(ts)}–${f.timeShort(ts + bucketMs)}`;
          const rows = ps
            .filter((p) => p.value)
            .map((p) => `<div class="cc-ctip-r"><i style="background:${typeof p.color === 'string' ? esc(p.color) : esc(th.text3)}"></i><span>${esc(p.seriesName)}</span><b>${esc(f.count(Math.abs(p.value)))}</b></div>`)
            .join('');
          return `<div class="cc-ctip"><div class="cc-ctip-h">${esc(head)}</div>${rows}</div>`;
        },
      },
      xAxis: { type: 'category', data: buckets.map(label), axisLine: { lineStyle: { color: th.line2 } }, axisTick: { show: false }, axisLabel: { color: th.text3, fontFamily: th.fontMono, fontSize: 10, hideOverlap: true } },
      yAxis: { type: 'value', minInterval: 1, splitNumber: 2, axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { color: th.grid } }, axisLabel: { color: th.text3, fontFamily: th.fontMono, fontSize: 10, formatter: (v: number) => f.count(Math.abs(v)) } },
      series: series.map((s, i) => {
        const hatch = s.color === 'hatch';
        return {
          id: s.key,
          name: s.name,
          type: 'bar',
          stack: mirrored.has(s.key) ? 'b' : 'a',
          barMaxWidth: 14,
          barGap: mirrored.size ? '-100%' : undefined,
          data: mirrored.has(s.key) ? s.data.map((v) => -v) : s.data,
          itemStyle: hatch ? { color: { image: hatchPattern(th.naHatch), repeat: 'repeat' }, borderColor: th.line3, borderWidth: 1 } : { color: seriesColor(th, s.color, i), borderRadius: 0 },
          emphasis: { disabled: true },
          silent: !interactive,
        };
      }),
    };
    // locale: axis labels follow the language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [th, buckets, bucketMs, series, interactive, locale, mirroredKeys]);
  const { ref } = useEChart(option, [option], { notMerge: true });
  return <div ref={ref} role="img" aria-label={ariaLabel} className="h-full min-h-12 w-full" />;
}

/** Bucket helpers of the Security page's trend chart (reused). */
export { bucketOf, bucketRange } from '@/pages/services/StackedBars';
