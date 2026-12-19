// @vitest-environment jsdom
// Smoke test: every Storage and Network widget renders every variant at its default and minimum size, with live
// payloads and REST answers of a typical server, interactive and inert, without throwing or logging errors.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import type { WidgetRenderProps, WidgetType } from '../../types';
import { stubBrowser } from './checkDefs';

const NOW = Date.now();

const iface = (name: string, kind: string, extra: Record<string, unknown> = {}) => ({ name, kind, vm: null, rx: 125_000, tx: 25_000, rxTotal: 1e9, txTotal: 2e8, rxErrs: 1, txErrs: 0, rxDrop: 3, txDrop: 0, speedMbit: null, util: null, ...extra });
const disk = (name: string, role: string, extra: Record<string, unknown> = {}) => ({
  name, device: `sd${name.length}${name}`, kind: 'hdd', role, model: 'M', serial: 'S', size: 4e12, status: 'DISK_OK', color: 'green-on', spundown: false, temp: 36, tempState: 'ok', reads: 1, writes: 1, errors: 0,
  fs: 'xfs', fsStatus: 'Mounted', fsSize: 4e12, fsFree: 1e12, fsUsed: 3e12, fsProfile: null, warnPct: 80, critPct: 90, pool: null, io: { read: 1000, write: 2000, util: 4 },
  smart: { kind: 'ata', health: 'ok', issues: [], powerOnHours: 20000, wear: null }, ...extra,
});
const STORAGE = {
  array: { state: 'STARTED', fsState: 'Started', disabled: 0, invalid: 0, missing: 0, moverActive: true },
  parity: { running: true, action: 'check', progressPct: 42.5, rate: 150e6, etaSec: 7200, errors: 0, lastStart: NOW - 86400e3 * 7, lastEnd: NOW - 86400e3 * 6.8, lastExit: 0, correcting: false, pausedOrStopped: false },
  disks: [
    disk('parity', 'Parity', { fsSize: null, fsUsed: null, fsFree: null, fs: null }),
    disk('disk1', 'Data'),
    disk('disk2', 'Data', { fsUsed: 3.6e12, fsFree: 0.4e12, spundown: true, temp: null, smart: { kind: 'ata', health: 'warn', issues: ['reallocated'], powerOnHours: 30000, wear: null } }),
    disk('cache', 'Cache', { kind: 'nvme', pool: 'cache', temp: 48, smart: { kind: 'nvme', health: 'ok', issues: [], powerOnHours: 9000, wear: 12 } }),
    disk('flash', 'Flash', { kind: 'flash', temp: null, smart: null, fsSize: 32e9, fsUsed: 1e9, fsFree: 31e9 }),
  ],
  pools: { cache: 'ONLINE' },
  shares: [
    { name: 'appdata', comment: '', useCache: 'only', pool: 'cache', free: 5e11, used: null, color: 'green' },
    { name: 'media', comment: '', useCache: 'yes', pool: 'cache', free: 1e12, used: 2e12, color: 'yellow' },
  ],
};
const TOPICS: Record<string, unknown> = {
  net: {
    main: 'eth0',
    ifaces: [iface('eth0', 'physical', { speedMbit: 1000, util: 1.2 }), iface('br0', 'bridge'), iface('docker0', 'docker-bridge'), iface('vnet0', 'vm', { vm: 'win<b>11</b>' }), iface('lo', 'loopback')],
    veth: { count: 2, rx: 100, tx: 50 },
    serverIp: '192.0.2.10',
  },
  'conns.summary': { total: 12, inbound: 4, outbound: 8, public: 5, namespaces: 3, volume: { state: 'unavailable', reason: 'conntrack accounting is off.' } },
  conns: {
    ts: NOW,
    listening: [],
    conns: [
      { proto: 'tcp', state: 'ESTABLISHED', dir: 'in', lip: '192.0.2.10', lport: 443, rip: '198.51.100.7', rport: 51000, owner: 'Host', ownerKind: 'host', service: 'nginx', scope: 'public', firstSeen: NOW - 60_000 },
      { proto: 'tcp', state: 'ESTABLISHED', dir: 'out', lip: '192.0.2.10', lport: 40000, rip: '2001:db8::1', rport: 443, owner: 'plex', ownerKind: 'container', service: null, scope: 'lan', firstSeen: NOW - 5_000 },
    ],
  },
  docker: {
    containers: [
      { name: 'plex', state: 'running', netShared: false, netRx: 5_000_000, netTx: 400_000 },
      { name: 'unifi', state: 'running', netShared: true, netRx: null, netTx: null },
      { name: 'db', state: 'running', netShared: false, netRx: 1_000, netTx: 2_000 },
    ],
  },
  vms: { vms: [{ name: 'win11', running: true, netRx: 2000, netTx: 1000 }] },
  storage: STORAGE,
  diskio: { sd6parity: { read: 0, write: 0, util: 0 }, sd5disk1: { read: 5e6, write: 1e6, util: 30 }, sd5disk2: { read: 0, write: 0, util: 0 }, sd5cache: { read: 2e5, write: 9e5, util: 3 }, sd5flash: { read: 0, write: 0, util: 0 } },
};

function apiAnswer(path: string): unknown {
  if (path.startsWith('/history')) {
    const keys = decodeURIComponent(/series=([^&]+)/.exec(path)![1]).split(',');
    const pts = (k: number) => Array.from({ length: 30 }, (_, i) => [NOW - (30 - i) * 60_000, i % 7 === 0 ? null : 1000 * (i + k), null, 1500 * (i + k)]);
    return { range: '24h', since: NOW - 86400e3 * 3, series: Object.fromEntries(keys.map((k, i) => [k, { step: 60_000, points: pts(i) }])) };
  }
  if (path.startsWith('/traffic'))
    return {
      range: '24h', since: null, series: {}, totals: { rx: 5e10, tx: 1e10 }, mainIface: 'eth0',
      consumers: [{ kind: 'container', name: 'plex', rx: 3e10, tx: 2e9 }, { kind: 'vm', name: 'win11', rx: 1e9, tx: 1e9 }],
      perIface: [{ name: 'eth0', rx: 5e10, tx: 1e10 }, { name: 'br0', rx: 4e10, tx: 9e9 }],
      hostNetContainers: ['unifi'], note: null,
    };
  if (path === '/network') return { ifaces: [iface('veth12ab', 'container'), iface('veth34cd', 'container', { rx: 9_000_000 })], ping: {}, listening: [], summary: null, q: {} };
  if (path === '/network/connections') return { conns: [], listening: [], volume: { state: 'unavailable' } };
  if (path === '/sources') return [];
  return {};
}

vi.mock('@/lib/live', () => ({
  useTopic: (topic: string) => ({ data: TOPICS[topic], ts: TOPICS[topic] ? NOW : null }),
  useStream: () => undefined,
  getLatest: (topic: string) => TOPICS[topic],
  useIsStale: () => false,
  useNowCoarse: () => NOW,
  useLiveMeta: Object.assign(() => 'open', { getState: () => ({ set: () => undefined }) }),
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (path: string) => apiAnswer(path), post: async () => ({}), put: async () => ({}), del: async () => ({}) },
}));
vi.mock('@/components/ui/charts', async (orig) => ({
  ...(await orig<typeof import('@/components/ui/charts')>()),
  useEChart: () => ({ ref: { current: null }, chart: { current: null } }),
}));

let defs: WidgetType[] = [];
let React: typeof import('react');
let client: typeof import('react-dom/client');
const errors: unknown[][] = [];
const origError = console.error;

beforeAll(async () => {
  stubBrowser();
  const g = globalThis as unknown as Record<string, unknown>;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  class Obs {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  g.ResizeObserver ??= Obs;
  g.IntersectionObserver ??= Obs;
  // layout: every element is 480 × 300 px (lists fit ~10 rows of 30 px)
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 300 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 480 });
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  console.error = (...a: unknown[]) => {
    errors.push(a);
  };
  React = await import('react');
  client = await import('react-dom/client');
  defs = [...(await import('../index')).NETWORK_WIDGETS, ...(await import('../../storage/index')).STORAGE_WIDGETS];
});
afterAll(() => {
  console.error = origError;
});

const EXTRA: Record<string, Record<string, unknown>[]> = {
  'net.down': [{ subline: 'none' }, { iface: 'gone0' }],
  'net.throughput': [{ mode: 'combined', showErrors: true }],
  'net.history': [{ totals: true, peakLine: true, zoomStrip: true }],
  'net.conns': [{ scope: 'external', sort: 'port' }],
  'net.ifaces': [{ veth: true, columns: ['link', 'rx', 'tx', 'util', 'errors', 'drops', 'spark'] }, { kinds: ['vm'] }],
  'net.errors': [{ count: 'opened', ifaces: ['eth0', 'gone0'] }],
  'net.distribution': [{ measure: 'volume' }, { by: 'vms' }, { by: 'interfaces', measure: 'volume' }, { entries: 3 }],
  'sto.overview': [{ showFree: true, pools: ['cache'] }],
  'sto.usage': [{ scope: 'pools', sort: 'fill' }, { scope: 'shares' }, { selection: ['disk1', 'nope'] }],
  'sto.temps': [{ unit: 'f', disks: ['cache'] }],
  'sto.io': [{ mode: 'per-device' }, { devices: ['disk1'] }],
  'sto.smart': [{ powerOnHours: true, wear: true }],
  'sto.array': [{ mover: false, lastCheck: false }],
};

async function renderOnce(def: WidgetType, variant: string, settings: Record<string, unknown>, size: { w: number; h: number }, interactive: boolean, range: WidgetRenderProps['range']) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = client.createRoot(el);
  const defaults = Object.fromEntries(def.settings.map((s) => [s.key, s.default]));
  const props: WidgetRenderProps = {
    item: { kind: 'widget', id: 'w_test', type: def.type, title: null, settings },
    settings: { ...defaults, ...settings },
    variant,
    range,
    rangeAdjusted: false,
    interactive,
    navigable: interactive,
    size: { ...size, cols: 12 },
    device: 'desktop',
    availability: { state: 'available' },
    setHeaderExtra: () => undefined,
    setLive: () => undefined,
  };
  const C = def.Component as ComponentType<WidgetRenderProps>;
  await React.act(async () => {
    root.render(React.createElement(C, props));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
  const html = el.innerHTML;
  await React.act(async () => root.unmount());
  el.remove();
  return html;
}

describe('storage and network widgets render', () => {
  it('every variant at default and minimum size, interactive and inert, with extra setting combinations', async () => {
    let runs = 0;
    for (const def of defs) {
      const combos = [{}, ...(EXTRA[def.type] ?? [])];
      for (const v of def.variants)
        for (const s of combos)
          for (const [size, interactive, range] of [
            [{ w: def.size.w, h: def.size.h }, true, '24h'],
            [{ w: def.size.minW, h: def.size.minH }, false, '1h'],
          ] as const) {
            const where = `${def.type} ${v.value} ${JSON.stringify(s)} ${size.w}x${size.h}`;
            let html = '';
            try {
              html = await renderOnce(def, v.value, s, size, interactive, range);
            } catch (e) {
              throw new Error(`${where}: ${(e as Error).stack}`);
            }
            expect(html.length, where).toBeGreaterThan(0);
            // user/data text is rendered as text, never as markup
            expect(html, where).not.toContain('<b>11</b>');
            runs++;
          }
    }
    expect(errors.map((e) => String(e[0]).slice(0, 300))).toEqual([]);
    expect(runs).toBeGreaterThan(100);
  }, 60_000);

  it('shows the data of the payloads', async () => {
    const def = (type: string) => defs.find((d) => d.type === type)!;
    const html = (type: string, variant: string, s: Record<string, unknown> = {}, size?: { w: number; h: number }) => renderOnce(def(type), variant, s, size ?? { w: def(type).size.w, h: def(type).size.h }, true, '24h');
    expect(await html('net.down', 'compact-stat')).toContain('Mbit/s');
    expect(await html('net.down', 'compact-stat')).toContain('Peak');
    expect(await html('net.down', 'gauge')).toContain('1 GbE');
    expect(await html('net.history', 'mirrored-areas', { totals: true })).toContain('50');
    expect(await html('net.conns', 'table', {}, { w: 6, h: 4 })).toContain('198.51.100.7');
    expect(await html('net.conns', 'table', {}, { w: 3, h: 2 })).toContain('12');
    expect(await html('net.ifaces', 'table', { veth: true })).toContain('veth34cd');
    expect(await html('net.errors', 'counters')).toContain('eth0');
    expect(await html('net.distribution', 'top-list')).toContain('plex');
    expect(await html('net.distribution', 'top-list')).toContain('unifi');
    expect(await html('net.distribution', 'donut', { measure: 'volume' })).toContain('plex');
    expect(await html('sto.usage', 'bar-list')).toContain('no usage (parity)');
    expect(await html('sto.temps', 'list')).toContain('spun down');
    expect(await html('sto.array', 'state-with-parity-progress')).toContain('Parity check running');
    expect(await html('sto.smart', 'disk-list-with-pills')).toContain('SMART warning');
    expect(await html('sto.overview', 'fill-bars')).toContain('cache');
    expect(await html('sto.io', 'bars-per-device')).toContain('disk1');
  });
});
