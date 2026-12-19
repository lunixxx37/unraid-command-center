// Quantity formatting with the widget settings Unit and Decimals (spec §5.6.5) on top of lib/format (DS §3.4).
// "Auto" decimals and units reproduce lib/format exactly; explicit settings only change scale, unit or digits.
import * as f from '@/lib/format';
import type { Parts } from '@/lib/format';
import { intlLocale } from '@/i18n';

/**
 * What a number means (input unit in brackets):
 * percent [%] · temp [°C] · ram [bytes, base 1024] · size [bytes, base 1000] · rate [bytes/s, network]
 * · io [bytes/s, disks] · freq [MHz] · power [W] · latency [ms] · count · number (unitless)
 */
export type Quantity = 'percent' | 'temp' | 'ram' | 'size' | 'rate' | 'io' | 'freq' | 'power' | 'latency' | 'count' | 'number';

export type Decimals = 'auto' | 0 | 1 | 2;

export interface FormatOpts {
  /**
   * Unit choice per quantity: rate 'auto' | 'bits' | 'bytes' · temp 'c' | 'f' · ram 'gb' | 'gib'.
   * Anything else = the quantity's default.
   */
  unit?: string;
  decimals?: Decimals;
}

const NONE: Parts = { value: f.DASH, unit: '' };

/** Setting value of Decimals ('auto' | '0' | '1' | '2' or a number) → Decimals. */
export function readDecimals(v: unknown): Decimals {
  const n = typeof v === 'string' ? Number(v) : v;
  return n === 0 || n === 1 || n === 2 ? n : 'auto';
}

/** Fixed number of decimals, locale-aware. */
function fixed(v: number, d: 0 | 1 | 2): string {
  return d === 0 ? f.int(v) : f.dec(v, d);
}

let upTo2Cache: { locale: string; nf: Intl.NumberFormat } | null = null;
/** 0–2 decimals, as many as needed. */
function upTo2(v: number): string {
  const locale = intlLocale();
  if (upTo2Cache?.locale !== locale) upTo2Cache = { locale, nf: new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 }) };
  return upTo2Cache.nf.format(v);
}

/** Auto digits as lib/format uses them for scaled values: ≥ 100 integer, ≥ 10 one decimal, else up to two. */
function autoDigits(v: number): string {
  const a = Math.abs(v);
  return a >= 100 ? f.int(v) : a >= 10 ? f.dec(v, 1) : upTo2(v);
}

/** Scales a value through a unit ladder (base 1000 or 1024). */
function ladder(v: number, base: number, units: string[]): [number, string] {
  let x = Math.abs(v);
  let i = 0;
  while (x >= base && i < units.length - 1) {
    x /= base;
    i++;
  }
  return [v < 0 ? -x : x, units[i]];
}

export function formatParts(v: number | null | undefined, q: Quantity, o: FormatOpts = {}): Parts {
  if (!f.isNum(v)) return NONE;
  const d = o.decimals ?? 'auto';
  switch (q) {
    case 'percent':
      return d === 'auto' ? f.pctParts(v) : { value: fixed(v, d), unit: '%' };
    case 'temp': {
      const fahrenheit = o.unit === 'f';
      const x = fahrenheit ? (v * 9) / 5 + 32 : v;
      return { value: d === 'auto' ? f.int(x) : fixed(x, d), unit: fahrenheit ? '°F' : '°C' };
    }
    case 'ram': {
      const binary = o.unit === 'gib';
      if (d === 'auto') {
        const p = f.ramParts(v);
        return binary ? { value: p.value, unit: p.unit === 'GB' ? 'GiB' : p.unit === 'MB' ? 'MiB' : p.unit } : p;
      }
      const gb = v / 1024 ** 3;
      if (Math.abs(gb) >= 1) return { value: fixed(gb, d), unit: binary ? 'GiB' : 'GB' };
      return { value: fixed(v / 1024 ** 2, d), unit: binary ? 'MiB' : 'MB' };
    }
    case 'size': {
      if (d === 'auto') return f.sizeParts(v);
      const [x, u] = ladder(v, 1000, ['B', 'kB', 'MB', 'GB', 'TB', 'PB']);
      return { value: fixed(x, d), unit: u };
    }
    case 'rate': {
      if (o.unit === 'bytes') {
        const [x, u] = ladder(v, 1000, ['B/s', 'kB/s', 'MB/s', 'GB/s']);
        return { value: d === 'auto' ? autoDigits(x) : fixed(x, d), unit: u };
      }
      if (d === 'auto') return f.rateParts(v);
      const [x, u] = ladder(v * 8, 1000, ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s']);
      return { value: fixed(x, d), unit: u };
    }
    case 'io':
      return d === 'auto' ? f.ioParts(v) : { value: fixed(v / 1e6, d), unit: 'MB/s' };
    case 'freq':
      return d === 'auto' ? f.ghzParts(v) : { value: fixed(v / 1000, d), unit: 'GHz' };
    case 'power':
      return d === 'auto' ? f.wattParts(v) : { value: fixed(v, d), unit: 'W' };
    case 'latency':
      return d === 'auto' ? f.msParts(v) : { value: fixed(v, d), unit: 'ms' };
    case 'count':
      return { value: d === 'auto' ? f.int(v) : fixed(v, d), unit: '' };
    case 'number':
      return { value: d === 'auto' ? autoDigits(v) : fixed(v, d), unit: '' };
  }
}

/** Formatted text with the locale's unit spacing ("77%", "42 °C"). */
export function formatText(v: number | null | undefined, q: Quantity, o?: FormatOpts): string {
  return f.join(formatParts(v, q, o));
}

export interface Formatter {
  parts: (v: number | null | undefined) => Parts;
  text: (v: number | null | undefined) => string;
}

/** Formatter bound to a widget's settings (keys 'unit' and 'decimals' unless given). */
export function formatterFor(q: Quantity, settings: Record<string, unknown>, keys: { unit?: string; decimals?: string } = {}): Formatter {
  const unit = settings[keys.unit ?? 'unit'];
  const o: FormatOpts = { unit: typeof unit === 'string' ? unit : undefined, decimals: readDecimals(settings[keys.decimals ?? 'decimals']) };
  return { parts: (v) => formatParts(v, q, o), text: (v) => formatText(v, q, o) };
}
