// Availability of every widget type for the library (spec §5.3 "Availability in the library"): the shared
// resolver of §6.5 applied to each type with its default settings and default variant. Re-evaluated when the
// source list or the GPU / power payloads (read by the GPU rules) change; results are kept referentially stable
// per type so memoised tiles re-render only when their own state changes.

import { useMemo, useRef } from 'react';
import { getLatest, useTopic } from '@/lib/live';
import { useSources } from '../../data/sources';
import { knownGpus, resolveAvailability } from '../../widgets/availability';
import { WIDGETS, widgetTypeDefaults } from '../../widgets/registry';
import type { Availability } from '../../widgets/types';

const sig = (a: Availability) => `${a.state}|${a.reason ?? ''}|${a.pill ?? ''}|${a.instead ?? ''}|${JSON.stringify(a.reasonArgs ?? null)}`;

export interface TypeAvailability {
  byType: ReadonlyMap<string, Availability>;
  /** the host reports an integrated GPU and no dedicated one ("integrated GPU only") */
  igpuOnly: boolean;
  /** source list not loaded yet */
  loading: boolean;
}

export function useTypeAvailability(): TypeAvailability {
  const { sources } = useSources();
  const gpu = useTopic<unknown>('gpu');
  const power = useTopic<unknown>('power');
  const cache = useRef(new Map<string, { s: string; a: Availability }>());
  // GPU payloads arrive every few seconds; only a change of a resolved state produces a new map
  const prev = useRef<TypeAvailability | null>(null);

  return useMemo(() => {
    let changed = !prev.current;
    const byType = new Map<string, Availability>();
    for (const def of WIDGETS) {
      const d = widgetTypeDefaults(def.type);
      const a = resolveAvailability(def, { sources, latest: getLatest, settings: d?.settings ?? {}, variant: def.variants[0]?.value ?? '' });
      const s = sig(a);
      const hit = cache.current.get(def.type);
      if (hit && hit.s === s) byType.set(def.type, hit.a);
      else {
        cache.current.set(def.type, { s, a });
        byType.set(def.type, a);
        changed = true;
      }
    }
    const gpus = knownGpus(getLatest('gpu'));
    const igpuOnly = gpus.length > 0 && gpus.every((g) => g.value === 'igpu');
    const loading = sources === undefined;
    if (!changed && prev.current && prev.current.igpuOnly === igpuOnly && prev.current.loading === loading) return prev.current;
    const next = { byType, igpuOnly, loading };
    prev.current = next;
    return next;
    // gpu.ts / power.ts: the GPU rules read these payloads through getLatest
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, gpu.ts, power.ts]);
}
