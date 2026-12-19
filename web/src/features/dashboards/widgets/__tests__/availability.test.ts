import { describe, expect, it } from 'vitest';
import { Cpu } from 'lucide-react';
import { countsAsUnavailable, firewallMonitored, resolveAvailability, selectGpu } from '../availability';
import type { AvailabilityInput, WidgetType } from '../types';

const def = (type: string, sources: string[], extra: Partial<WidgetType> = {}): WidgetType => ({
  type,
  category: 'system',
  name: type,
  description: '',
  icon: Cpu,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [{ value: 'stat', label: 'Stat' }],
  settings: [],
  sources,
  sourceLabel: '',
  Component: () => null,
  ...extra,
});

type Src = NonNullable<AvailabilityInput['sources']>[number];
const src = (id: string, state: Src['state'], reason?: string): Src => ({ id, state, label: id, reason });
const input = (sources: Src[] | undefined, payloads: Record<string, unknown> = {}, settings: Record<string, unknown> = {}): AvailabilityInput => ({
  sources,
  latest: <T,>(topic: string) => payloads[topic] as T | undefined,
  settings,
  variant: 'stat',
});

const igpuOk = {
  igpu: { name: 'UHD 770', card: 'card0', freq: { act: 300, cur: 300, max: 1500, rp0: 1500 }, busy: 4, rc6: 90, awake: 10, throttle: [], engines: { 'Render/3D': 4 }, enginesState: { state: 'ok' }, sriov: 0 },
  igpuQ: { state: 'ok' },
  igpuTemp: { value: 48, source: 'cpu-package' },
  igpuPower: { state: 'unavailable', reason: 'The integrated GPU has no power counter of its own.' },
  dgpu: { state: 'unavailable', reasonKey: 'gpu.passthrough', name: 'RTX 3060', vm: 'Arch', vmRunning: true },
};
const none = { igpu: null, igpuQ: { state: 'unavailable' }, igpuTemp: { value: null, source: 'cpu-package' }, igpuPower: { state: 'unavailable' }, dgpu: { state: 'unavailable', reasonKey: 'gpu.none', name: null, vm: null } };

describe('resolveAvailability', () => {
  it('is checking while the source list is loading', () => {
    expect(resolveAvailability(def('sys.cpu', ['cpu']), input(undefined)).state).toBe('checking');
  });
  it('general widgets are always available', () => {
    expect(resolveAvailability(def('gen.clock', []), input(undefined)).state).toBe('available');
  });
  it('generic: primary source decides, secondary limits', () => {
    expect(resolveAvailability(def('sys.cpu', ['cpu']), input([src('cpu', 'ok')])).state).toBe('available');
    expect(resolveAvailability(def('sys.cpu', ['cpu']), input([src('cpu', 'stale')])).state).toBe('available');
    expect(resolveAvailability(def('sys.cpu', ['cpu']), input([src('cpu', 'pending')])).state).toBe('checking');
    expect(resolveAvailability(def('x', ['vms']), input([src('vms', 'unavailable', 'libvirt missing')]))).toEqual({ state: 'unavailable', reason: 'libvirt missing' });
    expect(resolveAvailability(def('x', ['vms']), input([src('vms', 'error', 'down')])).state).toBe('error');
    expect(resolveAvailability(def('x', ['cpu', 'power.rapl']), input([src('cpu', 'ok'), src('power.rapl', 'unavailable', 'no RAPL')]))).toEqual({ state: 'limited', reason: 'no RAPL' });
    expect(resolveAvailability(def('x', ['dns.nope']), input([src('cpu', 'ok')])).state).toBe('unavailable');
  });
  it('widget rule wins over built-in rules', () => {
    const own = def('gpu.vram', ['gpu.igpu'], { availability: () => ({ state: 'available' }) });
    expect(resolveAvailability(own, input([])).state).toBe('available');
  });
  it('not-collected GPU values', () => {
    const s = [src('gpu.igpu', 'ok')];
    expect(resolveAvailability(def('gpu.vram', ['gpu.igpu']), input(s, { gpu: igpuOk }))).toMatchObject({ state: 'not-collected', instead: 'sys.ram' });
    expect(resolveAvailability(def('gpu.fan', ['gpu.igpu']), input(s, { gpu: igpuOk })).state).toBe('not-collected');
    const p = resolveAvailability(def('gpu.power', ['gpu.igpu']), input(s, { gpu: igpuOk, power: { pkgW: 30 } }));
    expect(p).toMatchObject({ state: 'not-collected', reason: 'The integrated GPU has no power counter of its own.', instead: 'gen.info' });
    expect(resolveAvailability(def('gpu.power', ['gpu.igpu']), input(s, {})).state).toBe('checking');
  });
  it('GPU usage and passthrough', () => {
    const s = [src('gpu.igpu', 'ok')];
    expect(resolveAvailability(def('gpu.usage', ['gpu.igpu']), input(s, { gpu: igpuOk })).state).toBe('available');
    expect(resolveAvailability(def('gpu.usage', ['gpu.igpu']), input(s, { gpu: igpuOk }, { gpu: 'dgpu' }))).toEqual({ state: 'unavailable', reason: 'Passed through to VM {vm}.', reasonArgs: { vm: 'Arch' } });
    expect(resolveAvailability(def('gpu.usage', ['gpu.igpu']), input(s, { gpu: none }))).toEqual({ state: 'unavailable', reason: 'No GPU is reported by the host.' });
    const noEngines = { ...igpuOk, igpu: { ...igpuOk.igpu, busy: null, engines: null, enginesState: { state: 'unavailable', reason: 'no samples' } } };
    expect(resolveAvailability(def('gpu.usage', ['gpu.igpu']), input(s, { gpu: noEngines }))).toEqual({ state: 'limited', reason: 'no samples' });
  });
  it('GPU temperature substitute', () => {
    const s = [src('gpu.igpu', 'ok')];
    expect(resolveAvailability(def('gpu.temp', ['gpu.igpu']), input(s, { gpu: igpuOk }))).toEqual({ state: 'limited', pill: '= CPU package' });
    expect(resolveAvailability(def('gpu.temp', ['gpu.igpu']), input(s, { gpu: none })).state).toBe('unavailable');
  });
  it('traffic volume and geo', () => {
    const s = [src('docker.api', 'ok'), src('net.volume', 'unavailable'), src('geo', 'unavailable'), src('access.npm', 'ok')];
    expect(resolveAvailability(def('net.distribution', ['docker.api']), input(s, {}, { measure: 'rate' })).state).toBe('available');
    // volumes come from /api/traffic (recorded history), not from per-connection accounting (net.volume)
    expect(resolveAvailability(def('net.distribution', ['docker.api']), input(s, {}, { measure: 'volume' })).state).toBe('available');
    expect(resolveAvailability(def('geo.map', ['geo']), input(s))).toEqual({ state: 'unavailable', reason: 'No Geo-IP database loaded.' });
    const s2 = [src('geo', 'ok'), src('access.npm', 'unavailable')];
    expect(resolveAvailability(def('geo.map', ['geo']), input(s2)).state).toBe('limited');
    expect(resolveAvailability(def('geo.map', ['geo']), input(s2, {}, { direction: 'out' })).state).toBe('available');
    expect(resolveAvailability(def('geo.ips', ['geo']), input(s2)).state).toBe('unavailable');
  });
});

describe('helpers', () => {
  it('counts unavailable sources', () => {
    expect(countsAsUnavailable({ state: 'not-collected' })).toBe(true);
    expect(countsAsUnavailable({ state: 'error' })).toBe(false);
  });
  it('firewall monitoring', () => {
    expect(firewallMonitored(undefined)).toBeUndefined();
    expect(firewallMonitored([{ id: 'logs.firewall', state: 'unavailable' }])).toBe(false);
  });
  it('selects a GPU', () => {
    expect(selectGpu(igpuOk as never, undefined)).toBe('igpu');
    expect(selectGpu(igpuOk as never, 'dgpu')).toBe('dgpu');
    expect(selectGpu(none as never, undefined)).toBeNull();
  });
});
