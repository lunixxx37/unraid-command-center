// Shared helpers of the Docker widgets (spec §7.8): the live `docker` topic with the widget's update interval,
// container selection settings, sticky "Auto top N" selection and per-container history (key rule §6.6).
// Container states and sorting are reused from pages/docker/model (read only). Docker widgets never act on
// containers.
import { useMemo, useRef } from 'react';
import type { SourceQ } from '@/components/ui';
import type { Container } from '@/shell/types';
import { netOf, sortContainers, stateOf, type SortKey } from '@/pages/docker/model';
import { historyKey, useSharedHistory, type Pt } from '../../data';
import { readEnum, readStrings, SECTION } from '../common';
import { forVariants } from '../common/settings';
import type { Option, OptionsContext, SettingDef, WidgetRange } from '../types';

export interface DockerPayload {
  containers: Container[];
  q?: SourceQ;
}

export { netOf, sortContainers, stateOf, type SortKey };

/** Topic `docker` delivers every 2 s (spec §6.5 table, analysis-data). */
export const DOCKER_MS = 2000;

/** Container names of the latest `docker` payload, for Select options. Names are data and are not translated. */
export function containerOptions(ctx: OptionsContext): Option[] {
  const list = ctx.latest<DockerPayload>('docker')?.containers ?? [];
  return [...list].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.name, label: c.name }));
}

export type ContainerPick = 'auto' | 'selected';

/**
 * Container choice: 'auto' (top N by the widget's measure) or the selected containers. Stored as two keys so every
 * value keeps its type (`pick` string, `containers` string array).
 */
export function containerSettings(opts: { autoLabel?: string; variants?: readonly string[]; max?: number } = {}): SettingDef[] {
  const when = forVariants(opts.variants);
  const selected: SettingDef['when'] = (s, v) => (when ? when(s, v) : true) && s.pick === 'selected';
  return [
    {
      key: 'pick',
      tab: 'data',
      section: SECTION.source,
      label: 'Containers',
      control: {
        kind: 'segmented',
        options: [
          { value: 'auto', label: opts.autoLabel ?? 'Auto top N' },
          { value: 'selected', label: 'Selected' },
        ],
      },
      default: 'auto',
      when,
    },
    { key: 'containers', tab: 'data', section: SECTION.source, label: 'Selected containers', control: { kind: 'multi', options: containerOptions, max: opts.max }, default: [], when: selected },
  ];
}

export function readPick(s: Record<string, unknown>): { pick: ContainerPick; names: string[] } {
  const names = readStrings(s.containers);
  const pick = readEnum<ContainerPick>(s.pick, ['auto', 'selected'], 'auto');
  return { pick: pick === 'selected' && names.length ? 'selected' : 'auto', names };
}

/**
 * The chosen containers: the selected ones in their stored order (missing ones dropped), or all containers ranked by
 * `measure` (largest first). Stopped containers without a value rank last.
 */
export function chooseContainers(list: readonly Container[], s: Record<string, unknown>, measure: (c: Container) => number | null): Container[] {
  const { pick, names } = readPick(s);
  if (pick === 'selected') {
    const by = new Map(list.map((c) => [c.name, c]));
    return names.map((n) => by.get(n)).filter((c): c is Container => !!c);
  }
  return [...list].sort((a, b) => (measure(b) ?? -1) - (measure(a) ?? -1) || a.name.localeCompare(b.name));
}

/**
 * Keeps a set of names stable for `ms` (Auto top N of a chart): the chosen series do not jump at every update, so
 * the history request stays shared and cached. Returns the same array instance while unchanged.
 */
export function useStickyNames(names: readonly string[], ms = 60_000): string[] {
  const ref = useRef<{ names: string[]; key: string; at: number }>({ names: [], key: '', at: 0 });
  const key = names.join('\u0000');
  const now = Date.now();
  const cur = ref.current;
  if (key !== cur.key && (!cur.key || ms <= 0 || now - cur.at > ms || cur.names.length !== names.length)) ref.current = { names: [...names], key, at: now };
  return ref.current.names;
}

/** Per-container history keys `ctr.<name>.<suffix>`; names that break the key rule have none (§6.6). */
export function containerKeys(names: readonly string[], suffixes: readonly string[]): { keys: string[]; byName: Record<string, Record<string, string | null>>; noHistory: string[] } {
  const keys: string[] = [];
  const byName: Record<string, Record<string, string | null>> = {};
  const noHistory: string[] = [];
  for (const n of names) {
    byName[n] = {};
    for (const s of suffixes) {
      const k = historyKey('ctr.', n, `.${s}`);
      byName[n][s] = k;
      if (k) keys.push(k);
      else if (!noHistory.includes(n)) noHistory.push(n);
    }
  }
  return { keys, byName, noHistory };
}

/**
 * Shared history of the given containers for a range; 1 h is extended live from the `docker` topic.
 * `value` maps a container to the live value of a suffix.
 */
export function useContainerHistory(names: readonly string[], suffixes: readonly string[], range: WidgetRange, value: (c: Container, suffix: string) => number | null, enabled: boolean) {
  const { keys, byName, noHistory } = useMemo(() => containerKeys(names, suffixes), [names, suffixes]);
  const valueRef = useRef(value);
  valueRef.current = value;
  const extract = useMemo(
    () => (p: DockerPayload) => {
      const out: Record<string, number | null> = {};
      for (const c of p.containers ?? []) {
        const ks = byName[c.name];
        if (!ks) continue;
        for (const s of suffixes) {
          const k = ks[s];
          if (k) out[k] = valueRef.current(c, s);
        }
      }
      return out;
    },
    [byName, suffixes],
  );
  const h = useSharedHistory<DockerPayload>(keys, range, { topic: 'docker', extract, enabled: enabled && keys.length > 0 });
  const seriesOf = (name: string, suffix: string): Pt[] => {
    const k = byName[name]?.[suffix];
    return k ? h.series[k]?.avg ?? [] : [];
  };
  return { ...h, seriesOf, noHistoryNames: noHistory };
}

/** Uptime in seconds of a running container. */
export const uptimeOf = (c: Container, now: number) => (c.state === 'running' && c.startedAt ? Math.max(0, (now - c.startedAt) / 1000) : null);

/** Problem states of "Problems only": crashed, unhealthy, restarting. */
export function isProblem(c: Container): boolean {
  const st = stateOf(c);
  return st.group === 'error';
}

/** Dot tone of a container for StatusMatrix / StatusLead. */
export function matrixTone(c: Container): 'ok' | 'off' | 'crit' | 'warn' {
  const st = stateOf(c);
  if (st.group === 'error') return st.tone === 'warn' || st.tone === 'info' ? 'warn' : 'crit';
  return st.group === 'running' ? 'ok' : 'off';
}

export const SORT_OPTIONS: Option[] = [
  { value: 'cpu', label: 'CPU' },
  { value: 'mem', label: 'RAM' },
  { value: 'net', label: 'Network' },
  { value: 'name', label: 'Name' },
  { value: 'uptime', label: 'Uptime' },
];
/** Stored sort values; 'ram' and 'network' are accepted as aliases. */
export function readSort(v: unknown): SortKey {
  if (v === 'ram') return 'mem';
  if (v === 'network') return 'net';
  return readEnum<SortKey>(v, ['cpu', 'mem', 'net', 'name', 'uptime'], 'cpu');
}
