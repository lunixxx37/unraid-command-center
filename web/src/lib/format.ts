// Central formatting (DESIGN §3.4): locale-aware numbers and dates, narrow no-break space before units.
import { intlLocale, onLocaleChange, getLocale } from '@/i18n';
export const NNBSP = ' ';
export const DASH = '–';

const nfCache = new Map<string, Intl.NumberFormat>();
const nf = (min: number, max: number) => {
  const k = `${min}.${max}`;
  let f = nfCache.get(k);
  if (!f) nfCache.set(k, (f = new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: min, maximumFractionDigits: max })));
  return f;
};
// Shortcuts resolve lazily so a language switch takes effect immediately.
const NF0 = { format: (v: number) => nf(0, 0).format(v) };
const NF1 = { format: (v: number) => nf(1, 1).format(v) };
const NF2 = { format: (v: number) => nf(2, 2).format(v) };
const NF01 = { format: (v: number) => nf(0, 1).format(v) };

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export interface Parts { value: string; unit: string }
const p = (value: string, unit = ''): Parts => ({ value, unit });
const none: Parts = { value: DASH, unit: '' };

export function int(v: number | null | undefined): string {
  return isNum(v) ? NF0.format(v) : DASH;
}
export function dec(v: number | null | undefined, d = 1): string {
  return isNum(v) ? nf(d, d).format(v) : DASH;
}

/** Percent: one decimal below 10, otherwise integer; table=true always one decimal. */
export function pctParts(v: number | null | undefined, table = false): Parts {
  if (!isNum(v)) return none;
  return p(table || Math.abs(v) < 10 ? NF1.format(v) : NF0.format(v), '%');
}
export function tempParts(v: number | null | undefined): Parts {
  return isNum(v) ? p(NF0.format(v), '°C') : none;
}
/** RAM: base 1024, labelled "GB", one decimal. */
export function ramParts(bytes: number | null | undefined): Parts {
  if (!isNum(bytes)) return none;
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return p(NF1.format(gb), 'GB');
  const mb = bytes / 1024 ** 2;
  return p(mb >= 10 ? NF0.format(mb) : NF1.format(mb), 'MB');
}
/** Disks/volume: base 1000, three significant digits. */
export function sizeParts(bytes: number | null | undefined): Parts {
  if (!isNum(bytes)) return none;
  const units = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let v = Math.abs(bytes), i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  const s = v >= 100 ? NF0.format(v) : v >= 10 ? NF01.format(Math.round(v * 10) / 10) : nf(0, 2).format(Math.round(v * 100) / 100);
  return p((bytes < 0 ? '-' : '') + s, units[i]);
}
/** Network rate: bytes/s → bit/s, base 1000. */
export function rateParts(bytesPerSec: number | null | undefined): Parts {
  if (!isNum(bytesPerSec)) return none;
  let v = bytesPerSec * 8;
  const units = ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s'];
  let i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return p(v >= 100 ? NF0.format(v) : v >= 10 ? NF1.format(v) : nf(0, 2).format(v), units[i]);
}
/** Disk I/O: MB/s, base 1000. */
export function ioParts(bytesPerSec: number | null | undefined): Parts {
  if (!isNum(bytesPerSec)) return none;
  const mb = bytesPerSec / 1e6;
  if (mb < 0.1 && bytesPerSec > 0) return p(NF0.format(bytesPerSec / 1000), 'kB/s');
  return p(mb >= 100 ? NF0.format(mb) : NF1.format(mb), 'MB/s');
}
export function ghzParts(mhz: number | null | undefined): Parts {
  return isNum(mhz) ? p(NF2.format(mhz / 1000), 'GHz') : none;
}
export function wattParts(w: number | null | undefined): Parts {
  return isNum(w) ? p(NF0.format(w), 'W') : none;
}
export function msParts(ms: number | null | undefined): Parts {
  return isNum(ms) ? p(ms < 10 ? NF1.format(ms) : NF0.format(ms), 'ms') : none;
}

// English writes 77%, German 77 % (narrow no-break space); all other units get the narrow space in both.
export const join = (x: Parts) => (x.unit ? `${x.value}${x.unit === '%' && getLocale() === 'en' ? '' : NNBSP}${x.unit}` : x.value);
export const pct = (v: number | null | undefined, table = false) => join(pctParts(v, table));
export const temp = (v: number | null | undefined) => join(tempParts(v));
export const ram = (v: number | null | undefined) => join(ramParts(v));
export const size = (v: number | null | undefined) => join(sizeParts(v));
export const rate = (v: number | null | undefined) => join(rateParts(v));
export const io = (v: number | null | undefined) => join(ioParts(v));
export const ghz = (v: number | null | undefined) => join(ghzParts(v));
export const watt = (v: number | null | undefined) => join(wattParts(v));
export const ms = (v: number | null | undefined) => join(msParts(v));

/** Duration in seconds → two largest units ("9 h 42 min", "3 d 4 h", "48 s"). */
export function duration(sec: number | null | undefined): string {
  if (!isNum(sec) || sec < 0) return DASH;
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  if (d > 0) return `${d}${NNBSP}${getLocale() === 'de' ? 'T' : 'd'} ${h}${NNBSP}h`;
  if (h > 0) return `${h}${NNBSP}h ${m}${NNBSP}min`;
  if (m > 0) return `${m}${NNBSP}min${s && m < 10 ? ` ${s}${NNBSP}s` : ''}`;
  return `${s}${NNBSP}s`;
}

const dfCache = new Map<string, Intl.DateTimeFormat>();
const df = (key: string, o: Intl.DateTimeFormatOptions) => {
  let f = dfCache.get(key);
  if (!f) dfCache.set(key, (f = new Intl.DateTimeFormat(intlLocale(), o)));
  return f;
};
const TF = { format: (v: number) => df('t', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(v) };
const TFM = { format: (v: number) => df('tm', { hour: '2-digit', minute: '2-digit', hour12: false }).format(v) };
const DF = { format: (v: number) => df('d', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(v) };
const DFS = { format: (v: number) => df('ds', { weekday: 'short', day: '2-digit', month: '2-digit' }).format(v) };
const DFT = { format: (v: number) => df('dt', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(v) };
onLocaleChange(() => {
  nfCache.clear();
  dfCache.clear();
});

export const time = (ts: number | null | undefined) => (isNum(ts) ? TF.format(ts) : DASH);
export const timeShort = (ts: number | null | undefined) => (isNum(ts) ? TFM.format(ts) : DASH);
export const date = (ts: number | null | undefined) => (isNum(ts) ? DF.format(ts) : DASH);
export const dateShort = (ts: number | null | undefined) => (isNum(ts) ? DFS.format(ts) : DASH);
export const dateTime = (ts: number | null | undefined) => (isNum(ts) ? DFT.format(ts) : DASH);

/** Relative up to 24 h ("2 min ago"), then date and time. */
export function relative(ts: number | null | undefined, now = Date.now()): string {
  if (!isNum(ts)) return DASH;
  const d = Math.round((now - ts) / 1000);
  const de = getLocale() === 'de';
  if (d < 0) return `in ${duration(-d)}`;
  if (d < 10) return de ? 'gerade eben' : 'just now';
  if (d < 86400) return de ? `vor ${duration(d)}` : `${duration(d)} ago`;
  return dateTime(ts);
}

export const count = (n: number | null | undefined) => (isNum(n) ? NF0.format(n) : DASH);
export const times = (n: number) => `×${NF0.format(n)}`;
