// Shared helpers for Hardware, VMs and Storage: time range in the URL, raw history with min/max, owner bracket, stat cell.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Lock } from 'lucide-react';
import { api } from '@/lib/api';
import { t } from '@/i18n';
import type { Range } from '@/lib/series';

/** Time range from `?range=` (valid values per page), default 1 h. */
export function useRangeParam(options: { value: Range }[], def: Range = '1h'): [Range, (r: Range) => void] {
  const [sp, setSp] = useSearchParams();
  const raw = sp.get('range') as Range | null;
  const range = raw && options.some((o) => o.value === raw) ? raw : def;
  const set = (r: Range) =>
    setSp(
      (p) => {
        const n = new URLSearchParams(p);
        if (r === def) n.delete('range');
        else n.set('range', r);
        return n;
      },
      { replace: true },
    );
  return [range, set];
}

/** Read/set a URL parameter (null removes it). */
export function useParam(key: string): [string | null, (v: string | null, replace?: boolean) => void] {
  const [sp, setSp] = useSearchParams();
  const set = (v: string | null, replace = false) =>
    setSp(
      (p) => {
        const n = new URLSearchParams(p);
        if (v === null) n.delete(key);
        else n.set(key, v);
        return n;
      },
      { replace },
    );
  return [sp.get(key), set];
}

export type RawPt = [number, number | null, number | null, number | null];
interface HistResp { since: number | null; series: Record<string, { step: number; points: RawPt[] }> }

/** History with min/max (for "Peak 24 h", "Min/max 24 h", sparklines from history). Reloads periodically. */
export function useRawHistory(keys: string[], range: Range, refreshMs = 300_000) {
  const keyStr = keys.join(',');
  const [data, setData] = useState<Record<string, RawPt[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!keys.length) return;
    let cancel = false;
    api
      .get<HistResp>(`/history?series=${encodeURIComponent(keyStr)}&range=${range}`)
      .then((r) => {
        if (cancel) return;
        const out: Record<string, RawPt[]> = {};
        for (const k of keys) out[k] = r.series[k]?.points ?? [];
        setData(out);
        setError(null);
      })
      .catch((e) => !cancel && setError(String(e?.message ?? e)));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyStr, range, tick]);
  useEffect(() => {
    const id = setInterval(() => !document.hidden && setTick((t) => t + 1), refreshMs);
    return () => clearInterval(id);
  }, [refreshMs]);
  return { data, error };
}

/** Min and max over a raw history (null when there are no values). */
export function minMax(pts: RawPt[] | undefined): { min: number | null; max: number | null } {
  let mi: number | null = null, ma: number | null = null;
  for (const p of pts ?? []) {
    const lo = p[2] ?? p[1], hi = p[3] ?? p[1];
    if (lo !== null && (mi === null || lo < mi)) mi = lo;
    if (hi !== null && (ma === null || hi > ma)) ma = hi;
  }
  return { min: mi, max: ma };
}

/** Downsample a raw history to n points (mean per bucket) for sparklines. */
export function downsample(pts: RawPt[] | [number, number | null][] | undefined, n = 48): (number | null)[] {
  if (!pts || !pts.length) return [];
  if (pts.length <= n) return pts.map((p) => p[1]);
  const out: (number | null)[] = [];
  const size = pts.length / n;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * size), b = Math.floor((i + 1) * size);
    let s = 0, c = 0;
    for (let j = a; j < b; j++) {
      const v = pts[j][1];
      if (v !== null) {
        s += v;
        c++;
      }
    }
    out.push(c ? s / c : null);
  }
  return out;
}

/** Owner bracket (§1 feature 4): 11 px label with a 1 px line in the owner colour below. */
export function Bracket({ label, color = 'var(--cc-line-3)', lock, right, onClick, className = '', title }: { label: ReactNode; color?: string; lock?: boolean; right?: ReactNode; onClick?: () => void; className?: string; title?: string }) {
  const inner = (
    <>
      <span className="flex min-w-0 items-center gap-1 text-2xs text-fg-3">
        {lock && <Lock className="size-3 flex-none" aria-label={t('exclusive')} />}
        <span className="truncate">{label}</span>
        {right && <span className="ml-auto flex-none">{right}</span>}
      </span>
      <span className="mt-1 block h-px w-full" style={{ background: color }} />
    </>
  );
  return onClick ? (
    <button type="button" className={`block w-full min-w-0 text-left hover:[&>span:first-child]:text-fg-1 ${className}`} onClick={onClick} title={title}>
      {inner}
    </button>
  ) : (
    <div className={`min-w-0 ${className}`} title={title}>
      {inner}
    </div>
  );
}

/** Stat cell of the header strips: caps label on top, value, sub line. */
export function Stat({ label, children, sub, className = '' }: { label: ReactNode; children: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col justify-center gap-0.5 ${className}`}>
      <span className="label-micro truncate">{label}</span>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">{children}</div>
      {sub && <span className="num truncate text-xs text-fg-3">{sub}</span>}
    </div>
  );
}

/** Row of stat cells separated by hairlines; on mobile a two-column tile grid. */
export function StatRow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-stretch sm:gap-0 sm:[&>*]:border-l sm:[&>*]:border-line-1 sm:[&>*]:px-5 sm:[&>*:first-child]:border-0 sm:[&>*:first-child]:pl-0 ${className}`}>{children}</div>;
}

/** Thread list "2–11, 16" from numbers. */
export function cpuList(ids: number[]): string {
  const s = [...new Set(ids)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j > i ? `${s[i]}–${s[j]}` : String(s[i]));
    i = j;
  }
  return out.join(', ');
}

/** libvirt pin ("2", "16-19", "0,2") → thread numbers. */
export function parsePins(pins: Record<string, string> | null | undefined): number[] {
  const out = new Set<number>();
  for (const v of Object.values(pins ?? {})) {
    for (const part of String(v).split(',')) {
      const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
      if (!m) continue;
      const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
      for (let i = a; i <= b; i++) out.add(i);
    }
  }
  return [...out].sort((a, b) => a - b);
}

export function useMemoKeys(keys: string[]): string[] {
  const k = keys.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => keys, [k]);
}

/** Step for gap detection: in the 1 h window the server returns older parts as 1 min averages and newer parts raw (2 s).
 *  So that 1 min spacing is not hatched as a gap, 60 s is used as the step there. */
export function gapStep(step: number, range: Range): number {
  return range === '1h' ? Math.max(step, 60_000) : step;
}
