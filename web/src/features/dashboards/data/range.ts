// Time ranges of dashboard widgets (spec §6.4): supported ranges per source, resolution of the dashboard
// range to the nearest supported one, labels and the refetch schedule for long-running dashboards.
import type { Range } from '@/lib/series';
import { t } from '@/i18n';
import type { WidgetRange } from '../widgets/types';

/** All ranges in ascending order. 'live' is the geo "last hour, streaming" mode and sorts first. */
export const WIDGET_RANGE_ORDER: readonly WidgetRange[] = ['live', '1h', '6h', '24h', '7d', '30d'];

/** Ranges each data source can deliver (§6.4 table). Widgets use these for `WidgetType.ranges` and RANGE_SETTING. */
export const SOURCE_RANGES = {
  /** /api/history: every history chart */
  history: ['1h', '6h', '24h', '7d', '30d'],
  /** /api/traffic totals and volume (no totals at 1 h) */
  traffic: ['6h', '24h', '7d', '30d'],
  /** /api/geo (no 6 h) */
  geo: ['live', '1h', '24h', '7d', '30d'],
  /** /api/security fixed windows */
  security: ['24h', '7d'],
  /** /api/services uptime */
  services: ['24h', '7d', '30d'],
  /** /api/logs and /api/logs/stats */
  logs: ['1h', '6h', '24h', '7d', '30d'],
} as const satisfies Record<string, readonly WidgetRange[]>;

/** Value of a widget's Time range setting: follow the dashboard or a fixed range. */
export type RangeChoice = 'dashboard' | WidgetRange;

export interface ResolvedRange {
  /** range the widget shows and requests */
  range: WidgetRange;
  /** true when the shown range differs from the dashboard range (the frame shows the range pill) */
  adjusted: boolean;
  /**
   * why the range was chosen: 'dashboard' = follows the dashboard range, 'nearest' = the dashboard range is not
   * supported and the nearest supported one is used, 'fixed' = the widget's own Time range setting
   */
  cause: 'dashboard' | 'nearest' | 'fixed';
}

const ORDER_INDEX = new Map(WIDGET_RANGE_ORDER.map((r, i) => [r, i]));

export function isWidgetRange(v: unknown): v is WidgetRange {
  return typeof v === 'string' && ORDER_INDEX.has(v as WidgetRange);
}

/**
 * Range a widget shows (§6.4).
 * @param supported the widget type's `ranges` (undefined = the widget has no time range)
 * @param dashboardRange effective dashboard range (URL ?range=, preview pill or the dashboard default)
 * @param choice the widget's Time range setting ('dashboard' or a fixed range); anything else counts as 'dashboard'
 *
 * An unsupported dashboard range resolves to the next longer supported range; if none is longer, to the longest.
 * 'live' is never chosen as a substitute (it is an explicit mode), unless it is the only supported value.
 */
export function resolveRange(supported: readonly WidgetRange[] | undefined, dashboardRange: Range, choice?: unknown): ResolvedRange {
  if (!supported || !supported.length) return { range: dashboardRange, adjusted: false, cause: 'dashboard' };
  if (isWidgetRange(choice) && supported.includes(choice)) {
    return { range: choice, adjusted: choice !== dashboardRange, cause: 'fixed' };
  }
  if (supported.includes(dashboardRange)) return { range: dashboardRange, adjusted: false, cause: 'dashboard' };
  const candidates = supported.filter((r) => r !== 'live');
  if (!candidates.length) return { range: supported[0], adjusted: true, cause: 'nearest' };
  const want = ORDER_INDEX.get(dashboardRange) ?? 0;
  const sorted = [...candidates].sort((a, b) => (ORDER_INDEX.get(a) ?? 0) - (ORDER_INDEX.get(b) ?? 0));
  const longer = sorted.find((r) => (ORDER_INDEX.get(r) ?? 0) > want);
  return { range: longer ?? sorted[sorted.length - 1], adjusted: true, cause: 'nearest' };
}

/** Range for a history request: 'live' (geo streaming mode) maps to the last hour. */
export function historyRange(r: WidgetRange): Range {
  return r === 'live' ? '1h' : r;
}

/** Localised short label: "1 h", "7 d", "Live". */
export function rangeLabel(r: WidgetRange): string {
  switch (r) {
    case 'live':
      return t('Live');
    case '1h':
      return t('1 h');
    case '6h':
      return t('6 h');
    case '24h':
      return t('24 h');
    case '7d':
      return t('7 d');
    case '30d':
      return t('30 d');
  }
}

/** Tooltip of the range pill for an adjusted range. */
export function rangePillTip(res: ResolvedRange, dashboardRange: Range): string {
  if (res.cause === 'nearest') return t('This widget cannot show {wanted}. It shows {shown}.', { wanted: rangeLabel(dashboardRange), shown: rangeLabel(res.range) });
  return t('This widget shows {shown} instead of the dashboard range.', { shown: rangeLabel(res.range) });
}

/**
 * Refetch interval of range-based data on long-running dashboards (§6.4, G5):
 * 1 h and 6 h / 24 h every 60 s, 7 d every 15 min, 30 d every hour.
 * (1 h history charts are extended live from their topic instead, see data/history.ts.)
 */
export const RANGE_REFRESH_MS: Record<Range, number> = {
  '1h': 60_000,
  '6h': 60_000,
  '24h': 60_000,
  '7d': 15 * 60_000,
  '30d': 60 * 60_000,
};

export function rangeRefreshMs(r: WidgetRange): number {
  return RANGE_REFRESH_MS[historyRange(r)];
}
