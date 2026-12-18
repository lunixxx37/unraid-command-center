// Traffic helpers: integrate volume from rate histories (1 h only, in the browser, marked as estimate).
export type HistPoint = [number, number | null, number | null, number | null];
export interface HistSeries { step: number; points: HistPoint[] }
export interface TrafficResp {
  range: string;
  since: number | null;
  series: Record<string, HistSeries>;
  totals: { rx: number | null; tx: number | null };
  consumers: { kind: 'container' | 'vm'; name: string; rx: number | null; tx: number | null }[];
  perIface: { name: string; rx: number | null; tx: number | null }[];
  hostNetContainers: string[];
  note: string | null;
}

/** Distance to the next point; gaps over 90 s do not count (no filling). */
function spans(ts: number[], step: number): number[] {
  return ts.map((t, i) => {
    const next = ts[i + 1];
    const dt = next !== undefined ? next - t : step;
    return dt > 0 && dt <= Math.max(90000, step * 1.5) ? dt : 0;
  });
}

/** Volume in bytes from rates (bytes/s); null if there is not a single sample. */
export function integrate(points: [number, number | null][] | undefined, step: number): number | null {
  if (!points?.length) return null;
  const dts = spans(points.map((p) => p[0]), step);
  let sum = 0, any = false;
  points.forEach((p, i) => {
    if (p[1] === null) return;
    any = true;
    sum += (p[1] * dts[i]) / 1000;
  });
  return any ? sum : null;
}

/** Key figures of a rate history: peak (from maxima), mean (time-weighted), coverage. */
export function stats(s: HistSeries | undefined) {
  if (!s?.points.length) return { peak: null as number | null, peakTs: null as number | null, avg: null as number | null, vol: null as number | null };
  let peak: number | null = null, peakTs: number | null = null;
  for (const p of s.points) {
    const v = p[3] ?? p[1];
    if (v !== null && (peak === null || v > peak)) {
      peak = v;
      peakTs = p[0];
    }
  }
  const pairs = s.points.map((p) => [p[0], p[1]] as [number, number | null]);
  const dts = spans(pairs.map((p) => p[0]), s.step);
  let sum = 0, cov = 0;
  pairs.forEach((p, i) => {
    if (p[1] === null || !dts[i]) return;
    sum += (p[1] * dts[i]) / 1000;
    cov += dts[i];
  });
  return { peak, peakTs, avg: cov ? sum / (cov / 1000) : null, vol: cov ? sum : null };
}

export const pairs = (s: HistSeries | undefined): [number, number | null][] => (s?.points ?? []).map((p) => [p[0], p[1]]);

/** Same time buckets for all series (stacked charts need aligned points). */
export function rebucket(points: [number, number | null][], from: number, to: number, n = 180): [number, number | null][] {
  const w = Math.max(1, (to - from) / n);
  const acc = new Map<number, { s: number; c: number }>();
  for (const [ts, v] of points) {
    if (v === null || ts < from || ts > to) continue;
    const b = from + Math.floor((ts - from) / w) * w;
    const x = acc.get(b) ?? { s: 0, c: 0 };
    x.s += v;
    x.c++;
    acc.set(b, x);
  }
  const out: [number, number | null][] = [];
  for (let i = 0; i < n; i++) {
    const b = from + i * w;
    const x = acc.get(b);
    out.push([b, x ? x.s / x.c : null]);
  }
  return out;
}
