// Common settings of data widgets (spec §5.6.5, §7.1): chart style, colours, time range, update interval,
// unit, decimals, format and thresholds, plus typed readers for stored values.
// Labels, sections and help texts are English source strings; the properties panel applies t().
import type { ColorValue } from '../../model/types';
import type { Option, SettingDef, WidgetRange } from '../types';
import { INTERVAL_CHOICES, INTERVAL_MS, type IntervalChoice } from '../../data/throttle';
import { defaultSeriesColor } from './colors';

// ---------------------------------------------------------------- section names (PropSection headings)

export const SECTION = {
  source: 'Source',
  time: 'Time',
  format: 'Format',
  chart: 'Chart',
  colours: 'Colours',
  scale: 'Y scale',
  thresholds: 'Thresholds',
} as const;

type When = SettingDef['when'];

/** `when` predicate: only for the given variants (undefined = always). */
export function forVariants(variants?: readonly string[]): When {
  if (!variants) return undefined;
  return (_s, v) => variants.includes(v);
}

function both(a: When, b: When): When {
  if (!a) return b;
  if (!b) return a;
  return (s, v) => a(s, v) && b(s, v);
}

// ---------------------------------------------------------------- readers

export function readNumber(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
export function readBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}
export function readString(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}
export function readEnum<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}
/** Multi-select values: string array, other entries dropped. */
export function readStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

// ---------------------------------------------------------------- chart style

export type LegendMode = 'off' | 'header' | 'below';
export type YScaleMode = 'auto' | 'fixed';

export interface ChartStyle {
  /** px, main series; other series 0.25 px thinner */
  lineWidth: number;
  fill: boolean;
  smooth: boolean;
  legend: LegendMode;
  grid: boolean;
  animate: boolean;
  yScale: YScaleMode;
  yMin: number | null;
  yMax: number | null;
}

export const CHART_DEFAULTS: ChartStyle = { lineWidth: 1.75, fill: true, smooth: true, legend: 'header', grid: true, animate: true, yScale: 'auto', yMin: null, yMax: null };

export interface ChartSettingsOptions {
  /** chart variants these settings apply to (undefined = every variant) */
  variants?: readonly string[];
  /** default overrides, e.g. { legend: 'off' } for single-series charts */
  defaults?: Partial<ChartStyle>;
  /** offer the Y scale settings (default true; off for percent charts with a fixed 0–100 axis) */
  yScale?: boolean;
  /** offer the Legend setting (default true) */
  legend?: boolean;
}

const LEGEND_OPTIONS: Option[] = [
  { value: 'off', label: 'Off' },
  { value: 'header', label: 'Header' },
  { value: 'below', label: 'Below' },
];
const YSCALE_OPTIONS: Option[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'fixed', label: 'Fixed' },
];

/** Standard chart settings (§7.1): line thickness, fill, smooth, legend, grid, animate, Y scale. */
export function chartSettings(o: ChartSettingsOptions = {}): SettingDef[] {
  const d = { ...CHART_DEFAULTS, ...o.defaults };
  const when = forVariants(o.variants);
  const fixedScale = both(when, (s) => s.yScale === 'fixed');
  const out: SettingDef[] = [
    { key: 'lineWidth', tab: 'viz', section: SECTION.chart, label: 'Line thickness', control: { kind: 'slider', min: 1, max: 4, step: 0.25, unit: 'px' }, default: d.lineWidth, when },
    { key: 'fill', tab: 'viz', section: SECTION.chart, label: 'Fill area', control: { kind: 'toggle' }, default: d.fill, when },
    { key: 'smooth', tab: 'viz', section: SECTION.chart, label: 'Smooth lines', control: { kind: 'toggle' }, default: d.smooth, when },
    { key: 'grid', tab: 'viz', section: SECTION.chart, label: 'Grid lines', control: { kind: 'toggle' }, default: d.grid, when },
    { key: 'animate', tab: 'viz', section: SECTION.chart, label: 'Animate updates', control: { kind: 'toggle' }, default: d.animate, when },
  ];
  if (o.legend !== false) out.push({ key: 'legend', tab: 'viz', section: SECTION.chart, label: 'Legend', control: { kind: 'segmented', options: LEGEND_OPTIONS }, default: d.legend, when });
  if (o.yScale !== false) {
    out.push(
      { key: 'yScale', tab: 'viz', section: SECTION.scale, label: 'Y scale', control: { kind: 'segmented', options: YSCALE_OPTIONS }, default: d.yScale, when },
      { key: 'yMin', tab: 'viz', section: SECTION.scale, label: 'Minimum', control: { kind: 'stepper', min: -1e12, max: 1e12, step: 1 }, default: d.yMin ?? 0, when: fixedScale },
      { key: 'yMax', tab: 'viz', section: SECTION.scale, label: 'Maximum', control: { kind: 'stepper', min: -1e12, max: 1e12, step: 1 }, default: d.yMax ?? 100, when: fixedScale },
    );
  }
  return out;
}

/** The standard chart settings for every variant (widgets add `...CHART_SETTINGS`). */
export const CHART_SETTINGS: SettingDef[] = chartSettings();

/** Stored chart settings → ChartStyle (missing or invalid values fall back to the defaults). */
export function readChartStyle(s: Record<string, unknown>, defaults: Partial<ChartStyle> = {}): ChartStyle {
  const d = { ...CHART_DEFAULTS, ...defaults };
  const yScale = readEnum<YScaleMode>(s.yScale, ['auto', 'fixed'], d.yScale);
  return {
    lineWidth: readNumber(s.lineWidth, d.lineWidth, 1, 4),
    fill: readBool(s.fill, d.fill),
    smooth: readBool(s.smooth, d.smooth),
    legend: readEnum<LegendMode>(s.legend, ['off', 'header', 'below'], d.legend),
    grid: readBool(s.grid, d.grid),
    animate: readBool(s.animate, d.animate),
    yScale,
    yMin: yScale === 'fixed' ? readNumber(s.yMin, d.yMin ?? 0) : null,
    yMax: yScale === 'fixed' ? readNumber(s.yMax, d.yMax ?? 100) : null,
  };
}

// ---------------------------------------------------------------- colours

export interface ColorSlot {
  /** series key; stored as setting `colors.<key>` */
  key: string;
  /** English label of the colour field, e.g. 'Download' */
  label: string;
  /** default reference; omitted = by position (Primary, Secondary, palette 3…) */
  default?: ColorValue;
}

/** Setting key of a series colour. */
export const colorKey = (seriesKey: string) => `colors.${seriesKey}`;

/**
 * One colour field per series (§5.6.5 "Colours"). Fixed meanings are the defaults: download = Primary,
 * upload = Secondary. For dynamic series (top N containers) use numbered slots: `colorSlots(5)`.
 */
export function colorSettings(slots: readonly ColorSlot[], variants?: readonly string[]): SettingDef[] {
  const when = forVariants(variants);
  return slots.map((s, i) => ({ key: colorKey(s.key), tab: 'viz', section: SECTION.colours, label: s.label, control: { kind: 'color' }, default: s.default ?? defaultSeriesColor(i), when }));
}

/** Numbered colour slots '1'…'n' labelled "Series 1"… for widgets whose series are chosen at runtime. */
export function colorSlots(n: number): ColorSlot[] {
  return Array.from({ length: n }, (_, i) => ({ key: String(i + 1), label: `Series ${i + 1}` }));
}

/** Stored colour of a series: `colors.<key>`, else the numbered slot of its position, else undefined (= default). */
export function readSeriesColor(s: Record<string, unknown>, seriesKey: string, index: number): ColorValue | undefined {
  const v = s[colorKey(seriesKey)] ?? s[colorKey(String(index + 1))];
  return typeof v === 'string' && v ? v : undefined;
}

// ---------------------------------------------------------------- time range, interval

/** Time range setting (§6.4). 'dashboard' is always offered in addition to the supported ranges. */
export function rangeSetting(ranges: readonly WidgetRange[], variants?: readonly string[]): SettingDef {
  return { key: 'range', tab: 'data', section: SECTION.time, label: 'Time range', control: { kind: 'range', ranges: [...ranges] }, default: 'dashboard', when: forVariants(variants) };
}
/** Alias in the naming of the architecture document. */
export const RANGE_SETTING = rangeSetting;

const INTERVAL_LABEL: Record<IntervalChoice, string> = { live: 'Live', '5s': '5 s', '10s': '10 s', '30s': '30 s', '60s': '1 min' };

/** Help sentence naming the source interval (English source strings, one per common interval). */
function intervalHelp(sourceMs?: number): string {
  if (!sourceMs) return 'Limits how often the widget redraws. It never updates faster than the source delivers.';
  if (sourceMs < 60_000) return `The source delivers a new value every ${Math.round(sourceMs / 1000)} s.`;
  return `The source delivers a new value every ${Math.round(sourceMs / 60_000)} min.`;
}

/**
 * Update interval (§5.6.5): throttles redraws. Choices not slower than the source are disabled.
 * @param sourceMs the source's delivery interval (e.g. 2000 for topic 'cpu')
 */
export function intervalSetting(sourceMs?: number, variants?: readonly string[]): SettingDef {
  const options: Option[] = INTERVAL_CHOICES.map((c) => ({ value: c, label: INTERVAL_LABEL[c], disabled: c !== 'live' && !!sourceMs && INTERVAL_MS[c] <= sourceMs }));
  return { key: 'interval', tab: 'data', section: SECTION.time, label: 'Update interval', help: intervalHelp(sourceMs), control: { kind: 'select', options }, default: 'live', when: forVariants(variants) };
}
export const INTERVAL_SETTING = intervalSetting;

// ---------------------------------------------------------------- unit, decimals, format

export type UnitKind = 'rate' | 'temp' | 'ram';

const UNIT_OPTIONS: Record<UnitKind, { options: Option[]; default: string }> = {
  rate: {
    options: [
      { value: 'auto', label: 'Auto' },
      { value: 'bits', label: 'bit/s' },
      { value: 'bytes', label: 'B/s' },
    ],
    default: 'auto',
  },
  temp: {
    options: [
      { value: 'c', label: '°C' },
      { value: 'f', label: '°F' },
    ],
    default: 'c',
  },
  ram: {
    options: [
      { value: 'gb', label: 'GB' },
      { value: 'gib', label: 'GiB' },
    ],
    default: 'gb',
  },
};

/** Unit setting (key 'unit') for quantities with a unit choice; values are understood by common/format.ts. */
export function unitSetting(kind: UnitKind, variants?: readonly string[]): SettingDef {
  const u = UNIT_OPTIONS[kind];
  return { key: 'unit', tab: 'data', section: SECTION.format, label: 'Unit', control: kind === 'rate' ? { kind: 'select', options: u.options } : { kind: 'segmented', options: u.options }, default: u.default, when: forVariants(variants) };
}
export const UNIT_SETTING = unitSetting;

const DECIMAL_OPTIONS: Option[] = [
  { value: 'auto', label: 'Auto' },
  { value: '0', label: '0' },
  { value: '1', label: '1' },
  { value: '2', label: '2' },
];

/** Decimals (key 'decimals'): Auto follows DS §3.4. */
export function decimalsSetting(variants?: readonly string[]): SettingDef {
  return { key: 'decimals', tab: 'data', section: SECTION.format, label: 'Decimals', control: { kind: 'segmented', options: DECIMAL_OPTIONS }, default: 'auto', when: forVariants(variants) };
}
export const DECIMALS_SETTING = decimalsSetting;

/** Format (key 'format'): one select per quantity, e.g. Percent · Absolute. */
export function formatSetting(options: Option[], def: string, variants?: readonly string[]): SettingDef {
  return { key: 'format', tab: 'data', section: SECTION.format, label: 'Format', control: options.length <= 4 ? { kind: 'segmented', options } : { kind: 'select', options }, default: def, when: forVariants(variants) };
}
export const FORMAT_SETTING = formatSetting;

// ---------------------------------------------------------------- thresholds

/** Stored threshold pair; null = not set. */
export interface ThresholdValue {
  warn: number | null;
  crit: number | null;
}

export interface ThresholdSettingOptions {
  key?: string;
  label?: string;
  unit?: string;
  min?: number;
  max?: number;
  /**
   * Default pair. null = "from the alert rule" (resolve with `useThresholds(settings, key, ruleMetric)`),
   * e.g. CPU Usage defaults to the rule's values.
   */
  default?: ThresholdValue | null;
  variants?: readonly string[];
  help?: string;
}

/** Warning / critical thresholds, drawn as dashed lines (charts) or ticks (bars, gauges). */
export function thresholdSetting(o: ThresholdSettingOptions = {}): SettingDef {
  return {
    key: o.key ?? 'thresholds',
    tab: 'viz',
    section: SECTION.thresholds,
    label: o.label ?? 'Thresholds',
    help: o.help,
    control: { kind: 'threshold', unit: o.unit, min: o.min, max: o.max },
    default: o.default === undefined ? null : o.default,
    when: forVariants(o.variants),
  };
}
export const THRESHOLD_SETTING = thresholdSetting;

/**
 * Stored thresholds → { warn?, crit? }. Accepts `{ warn, crit }` objects and `[warn, crit]` tuples
 * (tolerant of the UI control's value shape); null/undefined = unset.
 */
export function readThresholds(v: unknown): { warn?: number; crit?: number } | null {
  if (v === null || v === undefined) return null;
  let warn: unknown;
  let crit: unknown;
  if (Array.isArray(v)) [warn, crit] = v;
  else if (typeof v === 'object') ({ warn, crit } = v as { warn?: unknown; crit?: unknown });
  else return null;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
  return { warn: num(warn), crit: num(crit) };
}

/** Thresholds as lines for DashChart. */
export function thresholdLines(th: { warn?: number; crit?: number } | null): { value: number; tone: 'warn' | 'crit' }[] {
  if (!th) return [];
  const out: { value: number; tone: 'warn' | 'crit' }[] = [];
  if (th.warn !== undefined) out.push({ value: th.warn, tone: 'warn' });
  if (th.crit !== undefined) out.push({ value: th.crit, tone: 'crit' });
  return out;
}

// ---------------------------------------------------------------- data source instances

/**
 * Options of a Source select: the instances that exist now, plus selected ones that no longer exist,
 * labelled "<name> · missing" (spec §5.6.5). Instance names are data, not translated.
 * @param missingLabel already translated label builder, e.g. (n) => t('{name} · missing', { name: n })
 */
export function instanceOptions(current: readonly Option[], selected: unknown, missingLabel: (name: string) => string, auto?: Option): Option[] {
  const have = new Set(current.map((o) => o.value));
  const sel = Array.isArray(selected) ? selected : selected === undefined || selected === null ? [] : [selected];
  const missing = sel.filter((v): v is string => typeof v === 'string' && v !== auto?.value && !have.has(v));
  return [...(auto ? [auto] : []), ...current, ...missing.map((v) => ({ value: v, label: missingLabel(v), hint: 'missing' }))];
}
