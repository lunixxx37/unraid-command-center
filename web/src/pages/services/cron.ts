// Cron expressions (5 fields) → readable text and next runs. Handles the Unraid trick
// `[[ $(date +%e) -le 7 ]]` (first week of the month only, e.g. parity check).
import { t, getLocale } from '@/i18n';

interface Parsed { min: Set<number>; hour: Set<number>; dom: Set<number>; mon: Set<number>; dow: Set<number>; domAny: boolean; dowAny: boolean; firstWeek: boolean; raw: string[] }

function field(s: string, lo: number, hi: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of s.split(',')) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part.trim());
    if (!m) return null;
    const step = m[4] ? Number(m[4]) : 1;
    let a = lo, b = hi;
    if (m[1] !== '*') {
      a = Number(m[2]);
      b = m[3] !== undefined ? Number(m[3]) : m[4] ? hi : a;
    }
    if (a < lo || b > hi || step < 1) return null;
    for (let i = a; i <= b; i += step) out.add(i === 7 && hi === 7 ? 0 : i);
  }
  return out;
}

export function parseCron(expr: string, command = ''): Parsed | null {
  const raw = expr.trim().split(/\s+/);
  if (raw.length !== 5) return null;
  const min = field(raw[0], 0, 59), hour = field(raw[1], 0, 23), dom = field(raw[2], 1, 31), mon = field(raw[3], 1, 12), dow = field(raw[4], 0, 7);
  if (!min || !hour || !dom || !mon || !dow) return null;
  return { min, hour, dom, mon, dow, domAny: raw[2] === '*', dowAny: raw[4] === '*', firstWeek: /date \+%e\)?\s*-le\s*7/.test(command), raw };
}

function dayMatches(p: Parsed, d: Date): boolean {
  if (!p.mon.has(d.getMonth() + 1)) return false;
  if (p.firstWeek && d.getDate() > 7) return false;
  const domOk = p.dom.has(d.getDate()), dowOk = p.dow.has(d.getDay());
  if (p.domAny && p.dowAny) return true;
  if (p.domAny) return dowOk;
  if (p.dowAny) return domOk;
  return domOk || dowOk;
}

/** Next runs after `from` (at most `n`, searching up to 400 days ahead). */
export function nextRuns(p: Parsed, from: number, n = 1): number[] {
  const out: number[] = [];
  const hours = [...p.hour].sort((a, b) => a - b), mins = [...p.min].sort((a, b) => a - b);
  const d = new Date(from);
  d.setSeconds(0, 0);
  const start = d.getTime();
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 400 && out.length < n; i++) {
    if (dayMatches(p, d)) {
      for (const h of hours) {
        for (const m of mins) {
          const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
          if (t > start) {
            out.push(t);
            if (out.length >= n) return out;
          }
        }
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** Runs within a window (for the timeline). */
export function runsBetween(p: Parsed, from: number, to: number, max = 50): number[] {
  return nextRuns(p, from - 60000, max).filter((t) => t >= from && t <= to);
}

// Labels are resolved at call time so they follow the active language.
const wdPlural = () => [t('Sundays'), t('Mondays'), t('Tuesdays'), t('Wednesdays'), t('Thursdays'), t('Fridays'), t('Saturdays')];
const wdShort = () => [t('Sun'), t('Mon'), t('Tue'), t('Wed'), t('Thu'), t('Fri'), t('Sat')];
const wdOne = () => [t('Sunday'), t('Monday'), t('Tuesday'), t('Wednesday'), t('Thursday'), t('Friday'), t('Saturday')];
const monShort = () => [t('Jan'), t('Feb'), t('Mar'), t('Apr'), t('May'), t('Jun'), t('Jul'), t('Aug'), t('Sep'), t('Oct'), t('Nov'), t('Dec')];
const pad = (n: number) => String(n).padStart(2, '0');
/** Day of month as an ordinal: 1st, 2nd … in English, 1., 2. … in German. */
function ordinal(d: number): string {
  if (getLocale() === 'de') return `${d}.`;
  const r10 = d % 10, r100 = d % 100;
  const suf = r10 === 1 && r100 !== 11 ? 'st' : r10 === 2 && r100 !== 12 ? 'nd' : r10 === 3 && r100 !== 13 ? 'rd' : 'th';
  return `${d}${suf}`;
}

/** Runs more than 24 times a day? (relevant for the timeline) */
export function isFrequent(p: Parsed): boolean {
  return p.hour.size * p.min.size > 24;
}

export function describeCron(p: Parsed): string {
  const [rm, rh] = p.raw;
  // Minute intervals
  if (rh === '*' && p.domAny && p.dowAny && p.raw[3] === '*') {
    if (rm === '*') return t('every minute');
    const step = /^\*\/(\d+)$/.exec(rm);
    if (step) return step[1] === '1' ? t('every minute') : t('every {n} min', { n: step[1] });
    if (p.min.size === 1) return t('hourly at minute {m}', { m: [...p.min][0] });
  }
  const times =
    p.hour.size * p.min.size <= 4
      ? [...p.hour].sort((a, b) => a - b).flatMap((h) => [...p.min].sort((a, b) => a - b).map((m) => `${pad(h)}:${pad(m)}`)).join(', ')
      : rh.startsWith('*/') ? t('every {n} h', { n: rh.slice(2) }) : t('{n}× daily', { n: p.hour.size });
  const MON = monShort();
  const months = p.raw[3] === '*' ? '' : t('in {months}', { months: [...p.mon].sort((a, b) => a - b).map((m) => MON[m - 1]).join(', ') });
  const days = [...p.dow].sort((a, b) => a - b);
  const short = wdShort();
  const doms = [...p.dom].sort((a, b) => a - b).map(ordinal).join(', ');
  let when: string;
  if (p.firstWeek && !p.dowAny && days.length === 1) when = t('on the first {day}', { day: wdOne()[days[0]] });
  else if (!p.dowAny && p.domAny) when = days.length === 1 ? wdPlural()[days[0]] : days.map((d) => short[d]).join(', ');
  else if (!p.domAny && p.dowAny) when = months ? t('on the {days}', { days: doms }) : t('on the {days} of every month', { days: doms });
  else if (p.domAny && p.dowAny) when = months ? '' : t('daily');
  else when = t('on the {days} or {weekdays}', { days: doms, weekdays: days.map((d) => short[d]).join(', ') });
  return [months ? `${when}${when ? ' ' : ''}${months}` : when, times].filter(Boolean).join(' · ');
}

/** Readable name derived from file name and command. */
export function cronName(file: string, command: string): string {
  const base = file.replace(/\.cron$/, '');
  const last = command.trim().split(/\s+/).filter((w) => !/^[>&2]|\/dev\/null/.test(w)).pop() ?? '';
  const known: Record<string, string> = {
    mover: t('Mover'),
    'parity-check': t('Parity check'),
    'docker-update': t('Docker update check'),
    monitor: t('Unraid monitor'),
    'plugin-check': t('Plugin update check'),
    'unraid-check': t('Unraid update check'),
  };
  if (base === 'cpu_governor') return t('CPU governor {mode}', { mode: last });
  if (base === 'cpu_turbo_boost') return last === 'off' ? t('Turbo off') : last === 'on' ? t('Turbo on') : t('Turbo {mode}', { mode: last });
  if (base.startsWith('scrub_')) return t('ZFS scrub {pool}', { pool: base.slice(6) });
  return known[base] ?? base;
}
