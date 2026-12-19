// Availability resolver (spec §6.5, §7.2): decides per widget instance whether it can show data.
//
// Order: 'checking' while /api/sources has not answered → the widget type's own rule (WidgetType.availability)
// → the built-in rules of §6.5 (GPU, VRAM, fan, power, geo) → the generic source check.
// Reason sentences are English source strings with {placeholders} (translated by the frame); sentences that come
// from the server's quality fields are passed through as they are. Nothing here is specific to one server.
import { useMemo } from 'react';
import { getLatest, useTopic } from '@/lib/live';
import type { GpuData } from '@/shell/types';
import { useSources, type SourceInfo } from '../data/sources';
import type { Availability, AvailabilityInput, WidgetType } from './types';

type InputSource = NonNullable<AvailabilityInput['sources']>[number];
type GpuPayload = Partial<Omit<GpuData, 'dgpu'>> & {
  dgpu?: Partial<GpuData['dgpu']> & { name?: string | null; vm?: string | null; vmRunning?: boolean };
};
interface PowerPayload { pkgW?: number | null }

export const AVAILABLE: Availability = { state: 'available' };
export const CHECKING: Availability = { state: 'checking' };

/** States counted by "n unavailable sources" (canvas footer, cards, templates). */
export function countsAsUnavailable(a: Availability): boolean {
  return a.state === 'unavailable' || a.state === 'not-collected';
}

/** The frame shows the hatched block instead of the widget content. */
export function blocksContent(a: Availability): boolean {
  return a.state === 'unavailable' || a.state === 'not-collected' || a.state === 'error' || a.state === 'checking';
}

/** Sources whose quality is carried by a WebSocket payload the rules below read (re-evaluate on payload change). */
const RULE_TOPICS: Record<string, readonly string[]> = {
  'gpu.usage': ['gpu'],
  'gpu.temp': ['gpu'],
  'gpu.power': ['gpu', 'power'],
};

const usable = (state: string | undefined) => state === 'ok' || state === 'degraded' || state === 'stale';
const findSource = (input: AvailabilityInput, id: string): InputSource | undefined => input.sources?.find((s) => s.id === id);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

// ---------------------------------------------------------------- GPU

export type GpuChoice = 'igpu' | 'dgpu';

/** GPUs the host reports (for the GPU select of the GPU widgets). Passed-through cards are listed too. */
export function knownGpus(gpu: GpuPayload | undefined): { value: GpuChoice; name: string; vm: string | null }[] {
  const out: { value: GpuChoice; name: string; vm: string | null }[] = [];
  if (!gpu) return out;
  if (gpu.igpu) out.push({ value: 'igpu', name: gpu.igpu.name, vm: null });
  if (gpu.dgpu && (gpu.dgpu.name || gpu.dgpu.vm || usable(gpu.dgpu.state))) out.push({ value: 'dgpu', name: gpu.dgpu.name ?? '', vm: gpu.dgpu.vm ?? null });
  return out;
}

/** GPU a widget shows: the setting 'gpu' if it names a known GPU, else the first one with telemetry. */
export function selectGpu(gpu: GpuPayload | undefined, setting: unknown): GpuChoice | null {
  if (!gpu) return null;
  if (setting === 'igpu' && gpu.igpu) return 'igpu';
  if (setting === 'dgpu' && gpu.dgpu) return 'dgpu';
  if (gpu.igpu && usable(gpu.igpuQ?.state)) return 'igpu';
  if (gpu.dgpu && usable(gpu.dgpu.state)) return 'dgpu';
  if (gpu.dgpu?.vm) return 'dgpu';
  return gpu.igpu ? 'igpu' : null;
}

function passedThrough(gpu: GpuPayload): Availability | undefined {
  const vm = str(gpu.dgpu?.vm);
  if (vm) return { state: 'unavailable', reason: 'Passed through to VM {vm}.', reasonArgs: { vm } };
  // no VM name known: a generic sentence instead of a made-up placeholder (§7.2 honesty, R7)
  if (gpu.dgpu?.reasonKey === 'gpu.passthrough') return { state: 'unavailable', reason: 'The GPU is passed through to a VM.' };
  return undefined;
}

function gpuUsage(input: AvailabilityInput): Availability {
  const gpu = input.latest<GpuPayload>('gpu');
  if (!gpu) return CHECKING;
  const which = selectGpu(gpu, input.settings.gpu);
  if (which === 'dgpu') {
    if (usable(gpu.dgpu?.state)) return AVAILABLE;
    return passedThrough(gpu) ?? { state: 'unavailable', reason: 'No GPU is reported by the host.' };
  }
  if (which === 'igpu' && gpu.igpu && usable(gpu.igpuQ?.state)) {
    // Utilisation comes from the engine sampler; without it only frequency and RC6 are known.
    const eng = gpu.igpu.enginesState;
    if (eng?.state === 'error') return { state: 'error', reason: eng.reason ?? 'The GPU engine sampler is not responding.' };
    if (eng?.state === 'unavailable') return { state: 'limited', reason: eng.reason ?? 'GPU utilisation is not measured.' };
    if (gpu.igpuQ?.state === 'degraded') return { state: 'limited', reason: gpu.igpuQ.reason };
    return AVAILABLE;
  }
  if (gpu.igpuQ?.state === 'error') return { state: 'error', reason: gpu.igpuQ.reason };
  return passedThrough(gpu) ?? { state: 'unavailable', reason: 'No GPU is reported by the host.' };
}

function gpuTemp(input: AvailabilityInput): Availability {
  const gpu = input.latest<GpuPayload>('gpu');
  if (!gpu) return CHECKING;
  const which = selectGpu(gpu, input.settings.gpu);
  if (which === 'dgpu') {
    const pt = passedThrough(gpu);
    if (pt) return pt;
  }
  const temp = gpu.igpuTemp;
  if (temp && typeof temp.value === 'number') {
    // The integrated GPU has no sensor of its own; the collector reports the CPU package as substitute.
    if (temp.source === 'cpu-package') return { state: 'limited', pill: '= CPU package' };
    return AVAILABLE;
  }
  if (!which) return { state: 'unavailable', reason: 'No GPU is reported by the host.' };
  return { state: 'unavailable', reason: 'No temperature sensor is reported for this GPU.' };
}

function gpuPower(input: AvailabilityInput): Availability {
  const gpu = input.latest<GpuPayload>('gpu');
  if (!gpu) return CHECKING;
  const q = gpu.igpuPower;
  if (q && usable(q.state)) return AVAILABLE;
  const pkg = input.latest<PowerPayload>('power')?.pkgW;
  return {
    state: 'not-collected',
    reason: q?.reason ?? 'The Command Center does not collect GPU power yet.',
    // CPU package power is the related value that exists (§7.4).
    instead: typeof pkg === 'number' ? 'gen.info' : undefined,
  };
}

// ---------------------------------------------------------------- Network, geo

// net.distribution has no built-in rule: its volume measure comes from /api/traffic, which integrates the recorded
// history of containers, VMs and interfaces. The `net.volume` source ("volume per connection", conntrack accounting)
// is not involved, so its absence must not mark the widget limited (G-j). The widget's own rule checks Docker / VMs.

/** Geo widgets need the Geo-IP database; proxy-access based views also need the proxy access log. */
function geo(input: AvailabilityInput, needsAccessLog: boolean, accessLogOptional: boolean): Availability | undefined {
  const db = findSource(input, 'geo');
  if (db && !usable(db.state)) {
    if (db.state === 'error') return { state: 'error', reason: db.reason };
    if (db.state === 'pending') return CHECKING;
    return { state: 'unavailable', reason: 'No Geo-IP database loaded.' };
  }
  if (!needsAccessLog) return undefined;
  const log = findSource(input, 'access.npm');
  if (log && !usable(log.state)) {
    if (log.state === 'pending') return CHECKING;
    const a: Availability = { state: accessLogOptional ? 'limited' : 'unavailable', reason: 'No proxy access log is configured.' };
    return log.state === 'error' && !accessLogOptional ? { state: 'error', reason: log.reason } : a;
  }
  return undefined;
}

// ---------------------------------------------------------------- rule table

/** Direction setting of geo widgets: templates store 'inbound' | 'outbound' | 'both' (spec §7); 'out' is accepted too. */
function isOutboundOnly(direction: unknown): boolean {
  return direction === 'outbound' || direction === 'out';
}

const RULES: Record<string, (input: AvailabilityInput) => Availability | undefined> = {
  'gpu.usage': gpuUsage,
  'gpu.temp': gpuTemp,
  'gpu.vram': () => ({ state: 'not-collected', reason: 'The Command Center does not collect video memory yet.', instead: 'sys.ram' }),
  'gpu.power': gpuPower,
  // sensors.fans holds system fans only and is deliberately not used as a substitute.
  'gpu.fan': () => ({ state: 'not-collected', reason: 'The Command Center does not collect GPU fan speed yet.' }),
  // Inbound views are built from proxy accesses and direct connections: without the access log they are partial.
  'geo.map': (i) => geo(i, !isOutboundOnly(i.settings.direction), true),
  'geo.incoming': (i) => geo(i, true, true),
  'geo.countries': (i) => geo(i, !isOutboundOnly(i.settings.direction), true),
  // Basis "conspicuous addresses" comes from the security analysis and needs neither.
  'geo.ips': (i) => (i.settings.basis === 'security' || i.settings.basis === 'conspicuous' ? undefined : geo(i, true, false)),
};

/** Generic check (§6.5 last row): the first listed source is required, further ones only limit the widget. */
function generic(def: WidgetType, input: AvailabilityInput): Availability {
  const list = input.sources ?? [];
  let limited: Availability | undefined;
  for (let i = 0; i < def.sources.length; i++) {
    const s = list.find((x) => x.id === def.sources[i]);
    const primary = i === 0;
    if (!s) {
      // Not registered on this server (e.g. an instance-specific source that does not exist here).
      if (primary) return { state: 'unavailable', reason: 'This data source does not exist on this server.' };
      continue;
    }
    switch (s.state) {
      case 'ok':
      case 'stale': // staleness is shown by the frame from the live timestamps
        break;
      case 'pending':
        if (primary) return CHECKING;
        break;
      case 'degraded':
        limited ??= { state: 'limited', reason: s.reason };
        break;
      case 'unavailable':
        if (primary) return { state: 'unavailable', reason: s.reason ?? 'The data source is not available on this server.' };
        limited ??= { state: 'limited', reason: s.reason };
        break;
      case 'error':
        if (primary) return { state: 'error', reason: s.reason };
        limited ??= { state: 'limited', reason: s.reason };
        break;
    }
  }
  return limited ?? AVAILABLE;
}

/**
 * State of one widget instance (§6.5). Pure: re-run it whenever the source list or a payload changes
 * (`useAvailability` does that).
 */
export function resolveAvailability(def: WidgetType, input: AvailabilityInput): Availability {
  // Widgets without a data source (General widgets) never wait and are never unavailable.
  const rule = RULES[def.type];
  if (!def.sources.length && !def.availability && !rule) return AVAILABLE;
  // Never flash "unavailable" while loading.
  if (input.sources === undefined) return CHECKING;
  const own = def.availability?.(input);
  if (own) return own;
  const builtIn = rule?.(input);
  if (builtIn) return builtIn;
  return generic(def, input);
}

/** Logs category "firewall" / Security check "Firewall": monitored at all? undefined while unknown. */
export function firewallMonitored(sources: readonly Pick<SourceInfo, 'id' | 'state'>[] | undefined): boolean | undefined {
  if (!sources) return undefined;
  const s = sources.find((x) => x.id === 'logs.firewall');
  return !!s && usable(s.state);
}

/**
 * Hook for the frame: resolves availability with the shared source list and re-evaluates on source changes and
 * on payloads the type's rule reads (GPU quality fields).
 */
export function useAvailability(def: WidgetType | undefined, settings: Record<string, unknown>, variant: string): Availability {
  const { sources } = useSources();
  const topics = (def && RULE_TOPICS[def.type]) ?? [];
  // Fixed number of hook calls; unused slots subscribe to a placeholder topic (as lib/series does).
  const a = useTopic<unknown>(topics[0] ?? '__none');
  const b = useTopic<unknown>(topics[1] ?? '__none');
  return useMemo(
    () => (def ? resolveAvailability(def, { sources, latest: getLatest, settings, variant }) : AVAILABLE),
    // a.ts / b.ts: re-run when the payloads the rule reads change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [def, sources, settings, variant, a.ts, b.ts],
  );
}
