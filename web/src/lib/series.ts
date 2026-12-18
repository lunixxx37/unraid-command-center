// History + live: loads /api/history for the range and appends live values from a topic for 1 h.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { useTopic } from './live';
import { t } from '@/i18n';

export type Range = '1h' | '6h' | '24h' | '7d' | '30d';
export const RANGE_MS: Record<Range, number> = { '1h': 3600e3, '6h': 6 * 3600e3, '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };
// Labels are getters so they follow the active language.
export const RANGE_OPTIONS: { value: Range; label: string }[] = [
  { value: '1h', get label() { return t('1 h'); } },
  { value: '24h', get label() { return t('24 h'); } },
  { value: '7d', get label() { return t('7 d'); } },
  { value: '30d', get label() { return t('30 d'); } },
];

type Pt = [number, number | null];
interface HistResp { range: string; since: number | null; series: Record<string, { step: number; points: [number, number | null, number | null, number | null][] }> }

/**
 * @param keys  server series keys (e.g. 'cpu.total')
 * @param topic WebSocket topic for live values (1 h only)
 * @param extract returns one value per key from the topic payload
 */
export function useHistory(keys: string[], range: Range, topic?: string, extract?: (d: any) => Record<string, number | null | undefined>, scale: Record<string, number> = {}) {
  const keyStr = keys.join(',');
  const [data, setData] = useState<Record<string, Pt[]>>({});
  const [step, setStep] = useState(2000);
  const [since, setSince] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const buf = useRef<Record<string, Pt[]>>({});
  const live = range === '1h' && !!topic;
  useEffect(() => {
    if (!keys.length) return;
    let cancelled = false;
    setLoading(true);
    api
      .get<HistResp>(`/history?series=${encodeURIComponent(keyStr)}&range=${range}`)
      .then((r) => {
        if (cancelled) return;
        const out: Record<string, Pt[]> = {};
        let st = 2000;
        for (const k of keys) {
          const s = r.series[k];
          const m = scale[k] ?? 1;
          out[k] = (s?.points ?? []).map((p) => [p[0], p[1] === null ? null : p[1] * m]);
          if (s) st = s.step;
        }
        buf.current = out;
        setData(out);
        setStep(st);
        setSince(r.since);
        setError(null);
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyStr, range]);
  const { data: d, ts } = useTopic<any>(live ? topic! : '__none');
  useEffect(() => {
    if (!live || !d || !ts || !extract) return;
    const vals = extract(d);
    const cutoff = Date.now() - RANGE_MS['1h'];
    const next: Record<string, Pt[]> = {};
    for (const k of keys) {
      const arr = buf.current[k] ?? [];
      const last = arr[arr.length - 1];
      const v = vals[k];
      const m = scale[k] ?? 1;
      const pt: Pt = [ts, v === null || v === undefined ? null : v * m];
      let a = last && last[0] >= ts ? arr : [...arr, pt];
      if (a.length && a[0][0] < cutoff) a = a.filter((p) => p[0] >= cutoff);
      if (a.length > 2000) a = a.slice(-2000);
      next[k] = a;
    }
    buf.current = next;
    setData(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ts]);
  return useMemo(() => ({ data, step, since, loading, error, live }), [data, step, since, loading, error, live]);
}
