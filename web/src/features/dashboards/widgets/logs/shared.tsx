// Shared pieces of the Logs & Events widgets (spec §7.9): severities, categories and sources of the log pipeline,
// option lists, the availability rule ("any log source delivers"), client-side filtering and the log row.
import type { CSSProperties } from 'react';
import { CATS, normalize } from '@/pages/logs/model';
import * as f from '@/lib/format';
import type { LogRow } from '@/shell/types';
import { peekSharedApi, useSharedApi } from '../../data/api';
import { historyRange, rangeRefreshMs } from '../../data/range';
import type { SourceInfo } from '../../data/sources';
import { firewallMonitored } from '../availability';
import type { Availability, AvailabilityInput, Option, OptionsContext, WidgetRange } from '../types';

// ---------------------------------------------------------------- severities

export const SEV_NAMES = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'] as const;
export type SevName = (typeof SEV_NAMES)[number];
/** Stored severity values (setting "Minimum severity"), index = server severity 0–4. */
export const SEV_KEYS = ['debug', 'info', 'warning', 'error', 'critical'] as const;
export type SevKey = (typeof SEV_KEYS)[number];

export const SEVERITY_OPTIONS: Option[] = [
  { value: 'debug', label: 'DEBUG and above' },
  { value: 'info', label: 'INFO and above' },
  { value: 'warning', label: 'WARNING and above' },
  { value: 'error', label: 'ERROR and above' },
  { value: 'critical', label: 'CRITICAL only' },
];

/** Severity names as options (multi-selects of single severities). */
export const SEVERITY_ITEMS: Option[] = SEV_KEYS.map((k, i) => ({ value: k, label: SEV_NAMES[i] }));

export function sevIndexOf(key: unknown, fallback = 1): number {
  const i = SEV_KEYS.indexOf(key as SevKey);
  return i >= 0 ? i : fallback;
}

// ---------------------------------------------------------------- categories, sources

/** Log categories; "firewall" carries the hint "not monitored" when the server has no firewall log (§7.9). */
export function categoryOptions(_ctx?: OptionsContext): Option[] {
  const sources = peekSharedApi<SourceInfo[]>('/sources');
  const firewall = firewallMonitored(Array.isArray(sources) ? sources : undefined);
  return CATS.map((c) => ({ value: c.key, label: c.label, hint: c.key === 'firewall' && firewall === false ? 'not monitored' : undefined }));
}

/** Origins of log rows (LogRow.source). Labels are technical names. */
export const LOG_SOURCE_OPTIONS: Option[] = [
  { value: 'syslog', label: 'Syslog' },
  { value: 'docker', label: 'Docker' },
  { value: 'npm', label: 'Nginx Proxy Manager' },
  { value: 'unraid-notify', label: 'Unraid notifications' },
  { value: 'commandcenter', label: 'Command Center' },
];

const CAT_KEYS = new Set(CATS.map((c) => c.key));
/** Stored multi-select value → valid category keys (empty = all). */
export function readCategories(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && CAT_KEYS.has(x)) : [];
}
const SOURCE_KEYS = new Set(LOG_SOURCE_OPTIONS.map((o) => o.value));
export function readLogSources(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && SOURCE_KEYS.has(x)) : [];
}

// ---------------------------------------------------------------- availability

/** Sources that feed the log pipeline (the firewall source is "not monitored" by design and not counted). */
export const LOG_SOURCES = ['logs.syslog', 'logs.docker', 'logs.notify', 'logs.npm'];

const usable = (s: string | undefined) => s === 'ok' || s === 'degraded' || s === 'stale';

/**
 * Available as soon as one of `ids` delivers; checking while all known ones are still starting; unavailable only
 * when none of them delivers. Stored rows remain readable, so an error of one source is never an error here.
 */
export function anySourceAvailability(ids: readonly string[]) {
  return (input: AvailabilityInput): Availability => {
    const list = (input.sources ?? []).filter((s) => ids.includes(s.id));
    if (list.some((s) => usable(s.state))) return { state: 'available' };
    if (list.some((s) => s.state === 'pending')) return { state: 'checking' };
    return { state: 'unavailable', reason: list.find((s) => s.reason)?.reason ?? 'No log source is active on this server.' };
  };
}

// ---------------------------------------------------------------- filtering

export interface LogFilter {
  minSev: number;
  cats: string[];
  sources: string[];
  /** lower-cased words, all must occur (message, app, source) */
  words: string[];
}

export function makeFilter(settings: Record<string, unknown>): LogFilter {
  const text = typeof settings.text === 'string' ? settings.text : '';
  return {
    minSev: sevIndexOf(settings.minSeverity, 1),
    cats: readCategories(settings.categories),
    sources: readLogSources(settings.sources),
    words: text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8),
  };
}

/** Client-side filter: several streams with different filters coexist on one socket (no setLogFilter). */
export function rowPasses(r: LogRow, fl: LogFilter): boolean {
  if (r.severity < fl.minSev) return false;
  if (fl.cats.length && !fl.cats.includes(r.category)) return false;
  if (fl.sources.length && !fl.sources.includes(r.source)) return false;
  if (fl.words.length) {
    const hay = `${r.message} ${r.app ?? ''} ${r.source}`.toLowerCase();
    for (const w of fl.words) if (!hay.includes(w)) return false;
  }
  return true;
}

/** Backfill path of GET /api/logs for a filter (stable string, so equal widgets share one request). */
export function backfillPath(fl: LogFilter, limit: number, q: string): string {
  const p = new URLSearchParams();
  p.set('limit', String(limit));
  p.set('minSev', String(fl.minSev));
  if (fl.cats.length) p.set('cat', [...fl.cats].sort().join(','));
  if (fl.sources.length === 1) p.set('source', fl.sources[0]);
  if (q.trim()) p.set('q', q.trim().slice(0, 200));
  return `/logs?${p.toString()}`;
}

/** Merge rows by id (a grouped repeat is re-sent with a higher count), newest first, capped. */
export function mergeRows(a: readonly LogRow[], b: readonly LogRow[], cap: number): LogRow[] {
  const m = new Map<number, LogRow>();
  for (const r of a) m.set(r.id, r);
  for (const r of b) {
    const o = m.get(r.id);
    if (!o || r.count >= o.count) m.set(r.id, r);
  }
  return [...m.values()].sort((x, y) => (y.lastTs ?? y.ts) - (x.lastTs ?? x.ts) || y.id - x.id).slice(0, cap);
}

export interface ShownRow {
  row: LogRow;
  /** rows folded into this one (consecutive similar messages) */
  count: number;
  key: string;
}

/** Folds consecutive similar rows (numbers, addresses, ids stripped) into one with ×n (setting "Group repeats"). */
export function groupRepeats(rows: readonly LogRow[], on: boolean): ShownRow[] {
  const out: ShownRow[] = [];
  let lastKey = '';
  for (const r of rows) {
    const k = on ? `${r.severity}|${normalize(r)}` : '';
    const prev = out[out.length - 1];
    if (on && prev && k === lastKey) {
      prev.count += Math.max(1, r.count);
      continue;
    }
    out.push({ row: r, count: Math.max(1, r.count), key: String(r.id) });
    lastKey = k;
  }
  return out;
}

// ---------------------------------------------------------------- row look

export const SEV_STYLE: Record<string, { label: string; msg: string; edge?: string; bg?: string }> = {
  DEBUG: { label: 'var(--cc-text-4)', msg: 'var(--cc-text-3)' },
  INFO: { label: 'var(--cc-info-text)', msg: 'var(--cc-text-2)' },
  WARNING: { label: 'var(--cc-warn-text)', msg: 'var(--cc-text-1)', edge: 'var(--cc-warn)' },
  ERROR: { label: 'var(--cc-crit-text)', msg: 'var(--cc-text-1)', edge: 'var(--cc-crit)', bg: 'var(--cc-crit-bg)' },
  CRITICAL: { label: 'var(--cc-text-on-accent)', msg: 'var(--cc-text-1)', edge: 'var(--cc-crit)', bg: 'var(--cc-crit-bg)' },
};

export function rowEdgeStyle(sev: string): CSSProperties {
  const s = SEV_STYLE[sev] ?? SEV_STYLE.INFO;
  return { background: s.bg, boxShadow: s.edge ? `inset 2px 0 0 ${s.edge}` : undefined };
}

export function SevLabel({ sev }: { sev: string }) {
  const s = SEV_STYLE[sev] ?? SEV_STYLE.INFO;
  return (
    <span className="text-[0.6875rem] font-medium" style={{ color: s.label }}>
      {sev === 'CRITICAL' ? <span className="rounded-[3px] bg-crit px-1 py-px">{sev}</span> : sev}
    </span>
  );
}

/** Origin shown for a row: app (container, daemon) or the source. */
export const rowOrigin = (r: LogRow) => r.app ?? r.source;

/** Time of a row: time only within the last 24 h, else short date and time. */
export function rowTime(ts: number, now = Date.now()): string {
  return now - ts < 86_400_000 ? f.time(ts) : f.dateTime(ts);
}

/** "Log Center" deep link of a row. */
export const rowLink = (r: LogRow) => `/logs?id=${r.id}`;

// ---------------------------------------------------------------- statistics

export interface LogStats {
  byCat: { category: string; severity: number; n: number }[];
  byApp: { app: string; n: number }[];
  /** 5-minute buckets × severity */
  timeline: { b: number; severity: number; n: number }[];
}

/** GET /api/logs/stats of a period, shared by Critical Errors, Warning Overview and the System Event Timeline. */
export function useLogStats(range: WidgetRange) {
  const r = historyRange(range);
  return useSharedApi<LogStats>(`/logs/stats?range=${r}`, rangeRefreshMs(r));
}
