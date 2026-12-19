// @vitest-environment jsdom
// Smoke test: every System and GPU widget renders every variant at its minimum and default size, with and without
// interaction, from typical payloads (live topics and the history API are faked; canvases are stubbed).
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { WidgetRenderProps, WidgetType } from '../../types';

const fake = vi.hoisted(() => {
  const now = Date.now();
  const thread = (id: number, type: 'P' | 'E', owner: string) => ({ id, type, owner, core: id >> 1, usage: (id * 13) % 100, freqMhz: 3200, maxMhz: 5200, temp: 40 + id });
  const payloads: Record<string, unknown> = {
    cpu: {
      model: 'Intel i5-13500',
      threads: 6,
      total: 23.4,
      user: 10,
      system: 5,
      iowait: 0.4,
      steal: 0,
      perThread: [thread(0, 'P', 'Host'), thread(1, 'P', 'Host'), thread(2, 'P', 'VM Win'), thread(3, 'P', 'VM Win'), thread(4, 'E', 'Host'), thread(5, 'E', 'Host')],
      owners: [
        { label: 'Host', cpus: [0, 1, 4, 5], usage: 20 },
        { label: 'VM Win', cpus: [2, 3], usage: 30 },
      ],
      load: [4.21, 3.5, 2.9],
      uptime: 3 * 86400 + 4 * 3600,
      freq: { avg: 3200, max: 5200 },
      temp: { package: 54, max: 60 },
      power: { pkgW: 38, coreW: 20 },
      powerQ: { state: 'ok' },
      governor: 'powersave',
    },
    mem: { total: 64e9, free: 4e9, available: 20e9, used: 40e9, cache: 16e9, buffers: 1e9, shmem: 1e8, usedPct: 68.7, swapTotal: 0, swapUsed: 0, anonHuge: 0, arc: { size: 8e9, cMax: 16e9, cMin: 1e9, hitRatio: 97 } },
    membudget: {
      total: 64e9,
      used: 40e9,
      available: 20e9,
      cache: 16e9,
      swap: 0,
      usedPct: 68.7,
      committed: 40e9,
      committedPct: 62,
      items: [
        { id: 'vm:win', label: 'VM Win', kind: 'vm', max: 16e9, used: 16e9 },
        { id: 'arc', label: 'ZFS ARC', kind: 'arc', max: 16e9, used: 8e9 },
        { id: 'ctr:db', label: 'db', kind: 'container', max: 8e9, used: 2e9 },
      ],
      thresholds: { warn: 85, crit: 92 },
      note: 'note',
    },
    sensors: {
      sensors: [
        { id: 'coretemp.pkg', chip: 'coretemp', label: 'Package', kind: 'cpu', value: 54 },
        { id: 'nct.b1', chip: 'nct', label: 'Mainboard 1', kind: 'board', value: 41 },
      ],
      fans: { state: 'unavailable' },
    },
    storage: { disks: [{ name: 'disk1', kind: 'hdd', temp: 36, spundown: false }, { name: 'cache', kind: 'nvme', temp: 48, spundown: false }] },
    gpu: {
      igpu: { name: 'UHD 770', card: 'card0', freq: { act: 300, cur: 300, max: 1500, rp0: 1500 }, busy: 12, rc6: 80, awake: 20, throttle: [], engines: { 'Render/3D': 12, Video: 3 }, enginesState: { state: 'ok' }, sriov: 2 },
      igpuQ: { state: 'ok' },
      igpuTemp: { value: 54, source: 'cpu-package' },
      igpuPower: { state: 'unavailable', reason: 'none' },
      dgpu: { state: 'unavailable', reasonKey: 'gpu.passthrough', name: 'RTX 3060', vm: 'Arch', vmRunning: true },
    },
  };
  const history = (path: string) => {
    const keys = decodeURIComponent(/series=([^&]*)/.exec(path)?.[1] ?? '').split(',');
    const series: Record<string, { step: number; points: [number, number, number, number][] }> = {};
    for (const k of keys) series[k] = { step: 60_000, points: Array.from({ length: 30 }, (_, i) => [now - (30 - i) * 60_000, 10 + i, 10 + i, 12 + i]) };
    return { range: '1h', since: null, series };
  };
  return { now, payloads, history };
});

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: (topic: string) => ({ data: fake.payloads[topic], ts: fake.payloads[topic] ? fake.now : null }),
  getLatest: (topic: string) => fake.payloads[topic],
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (path: string) => (path.startsWith('/history') ? fake.history(path) : path.startsWith('/alerts/rules') ? { rules: [] } : {}) },
}));
vi.mock('@/features/dashboards/widgets/common/chart', async (orig) => ({
  ...(await orig<typeof import('../../common/chart')>()),
  DashChart: (p: { series: unknown[] }) => createElement('div', { 'data-chart': p.series.length }),
}));
vi.mock('@/components/ui/Sparkline', async (orig) => ({
  ...(await orig<typeof import('@/components/ui/Sparkline')>()),
  Sparkline: () => createElement('div', { 'data-spark': true }),
}));

const { SYSTEM_WIDGETS } = await import('../index');
const { GPU_WIDGETS } = await import('../../gpu/index');

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  // jsdom has no layout: give every element a box so fitting lists and measured layouts render content.
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
});
afterAll(() => {
  document.body.innerHTML = '';
});

async function render(def: WidgetType, variant: string, size: { w: number; h: number }, interactive: boolean) {
  const settings = Object.fromEntries(def.settings.map((s) => [s.key, s.default]));
  const setLive = vi.fn();
  const props: WidgetRenderProps = {
    item: { kind: 'widget', id: 'w_000000000000000000000001', type: def.type, title: null, settings },
    settings,
    variant,
    range: '1h',
    rangeAdjusted: false,
    interactive,
    navigable: interactive,
    size: { ...size, cols: 12 },
    device: 'desktop',
    availability: { state: 'available' },
    setHeaderExtra: vi.fn(),
    setLive,
  };
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(createElement(MemoryRouter, null, createElement(def.Component, props)));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const html = el.innerHTML;
  await act(async () => root.unmount());
  el.remove();
  return { html, setLive };
}

describe.each([...SYSTEM_WIDGETS, ...GPU_WIDGETS].map((d) => [d.type, d] as const))('%s renders', (_type, def) => {
  it.each(def.variants.map((v) => v.value))('variant %s at min and default size', async (variant) => {
    for (const size of [
      { w: def.size.minW, h: def.size.minH },
      { w: def.size.w, h: def.size.h },
    ]) {
      for (const interactive of [false, true]) {
        const { html, setLive } = await render(def, variant, size, interactive);
        expect(html.length, `${def.type} ${variant} ${size.w}x${size.h}`).toBeGreaterThan(0);
        if (!['gpu.vram', 'gpu.power', 'gpu.fan'].includes(def.type)) expect(setLive).toHaveBeenCalled();
      }
    }
  });
});

describe('content from the payloads', () => {
  const all = () => [...SYSTEM_WIDGETS, ...GPU_WIDGETS];
  const cases: [type: string, variant: string, text: string][] = [
    ['sys.cpu', 'compact-stat-with-sparkline', '23'],
    ['sys.cpu', 'bar', '38'],
    ['sys.ram', 'progress-bar', 'No swap'],
    ['sys.ram', 'budget-bar', 'Committed (maximum per consumer)'],
    ['sys.cores', 'cell-heatmap-with-owner-brackets', 'VM Win'],
    ['sys.load', 'three-values', '4.21'],
    ['sys.uptime', 'both', 'since'],
    ['sys.temp', 'hottest-value-with-source-name', '54'],
    ['sys.temp', 'sensor-list-with-temperature-edge', 'cache (NVMe)'],
    ['gpu.usage', 'compact-stat', '12'],
    ['gpu.usage', 'engine-bars', 'Render/3D'],
    ['gpu.temp', 'compact-stat', '54'],
  ];
  it.each(cases)('%s › %s shows %s', async (type, variant, text) => {
    const def = all().find((d) => d.type === type)!;
    const { html } = await render(def, variant, { w: def.size.w, h: def.size.h + 2 }, true);
    expect(html).toContain(text);
  });
});
