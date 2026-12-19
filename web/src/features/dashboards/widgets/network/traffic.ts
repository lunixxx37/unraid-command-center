// /api/traffic for dashboard widgets: range totals, consumers and per-interface volumes (spec §6.4: 6 h · 24 h ·
// 7 d · 30 d; the server returns no totals for 1 h). Shared and de-duplicated per range through useSharedApi.
import { rangeRefreshMs, useSharedApi } from '../../data';
import type { WidgetRange } from '../types';

export interface TrafficResp {
  range: string;
  since: number | null;
  totals: { rx: number | null; tx: number | null };
  /** interface the totals refer to */
  mainIface?: string;
  consumers: { kind: 'container' | 'vm'; name: string; rx: number | null; tx: number | null }[];
  perIface: { name: string; rx: number | null; tx: number | null }[];
  hostNetContainers: string[];
  note: string | null;
}

/** Ranges /api/traffic computes volumes for. */
export const VOLUME_RANGES = ['6h', '24h', '7d', '30d'] as const;

export function hasVolume(range: WidgetRange): boolean {
  return (VOLUME_RANGES as readonly string[]).includes(range);
}

/**
 * Traffic volumes of a range. The response also carries the history of every interface, so it is refreshed
 * at most every 2 minutes (long ranges follow the §6.4 schedule).
 * @param range null = disabled (1 h or a variant that needs no volumes)
 */
export function useTraffic(range: WidgetRange | null) {
  const r = range && hasVolume(range) ? range : null;
  return useSharedApi<TrafficResp>(r ? `/traffic?range=${r}` : null, r ? Math.max(rangeRefreshMs(r), 120_000) : 0);
}

/** Volume of one interface: the range totals for the main interface, else the per-interface volume. */
export function ifaceVolume(tr: TrafficResp | undefined, iface: string | null): { rx: number | null; tx: number | null } {
  if (!tr || !iface) return { rx: null, tx: null };
  const per = tr.perIface.find((p) => p.name === iface);
  if (tr.mainIface === iface || (!tr.mainIface && !per)) return { rx: tr.totals.rx ?? per?.rx ?? null, tx: tr.totals.tx ?? per?.tx ?? null };
  return { rx: per?.rx ?? null, tx: per?.tx ?? null };
}
