// @vitest-environment jsdom
// Smoke test: every Logs & Events and General widget renders every variant at its minimum and default size, with
// and without interaction, from typical payloads (live topics, streams and REST are faked; charts are stubbed).
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { WidgetRenderProps, WidgetType } from '../../types';

const fake = vi.hoisted(() => {
  const now = Date.now();
  const log = (id: number, severity: number, p: Record<string, unknown> = {}) => ({
    id,
    ts: now - id * 60_000,
    lastTs: now - id * 60_000,
    source: 'syslog',
    category: 'system',
    severity,
    sev: ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'][severity],
    host: null,
    app: 'kernel',
    message: `log message ${id}`,
    count: id === 1 ? 3 : 1,
    anomaly: 0,
    meta: null,
    ...p,
  });
  const payloads: Record<string, unknown> = {
    status: { name: 'tower', ip: '192.168.1.10', version: '7.3.1', uptime: 50_239, system: 'ok', cpuTemp: 37, gpuTemp: { value: 37, source: 'cpu-package' }, containers: { running: 27, total: 32 }, connections: 91, alerts: { crit: 0, warn: 0, info: 0 }, parity: null, arrayState: 'STARTED', sourceErrors: 0, serverTime: now, tz: 'Europe/Berlin' },
    cpu: { total: 23.4, load: [4.21, 3.5, 2.9], temp: { package: 54, max: 60 }, power: { pkgW: 38, coreW: 20 } },
    mem: { total: 64e9, used: 40e9, usedPct: 68.7 },
    storage: {
      disks: [
        { name: 'disk1', kind: 'hdd', role: 'data', temp: 36, spundown: false, fsSize: 8e12, fsUsed: 6e12, warnPct: null, critPct: null },
        { name: 'cache', kind: 'nvme', role: 'cache', temp: 48, spundown: false, fsSize: 1e12, fsUsed: 2e11, warnPct: 70, critPct: 90 },
      ],
      parity: { running: false, lastStart: now - 3 * 3600e3, lastEnd: now - 3600e3 },
    },
    docker: { containers: [{ name: 'plex', state: 'running', health: null, exitCode: null, oomKilled: false, mem: 2e9, memLimit: 8e9, startedAt: now - 3600e3, status: 'Up 1 hour' }] },
    net: { main: 'eth0', ifaces: [{ name: 'eth0', kind: 'physical', rx: 1.2e6, tx: 3e5 }] },
    ping: { inet: { label: 'Internet', host: '1.1.1.1', rtt: 12.3, loss: 0, ts: now } },
    services: { services: [{ id: 'unraid:ssh', name: 'SSH', group: 'Unraid', target: 'x', kind: 'tcp', ok: true, ms: 3.3, error: null, failStreak: 0, lastChange: now, everOk: true, lastOk: now }] },
  };
  const rest = (path: string): unknown => {
    if (path.startsWith('/logs/stats'))
      return {
        byCat: [
          { category: 'docker', severity: 2, n: 4 },
          { category: 'ssh', severity: 2, n: 2 },
          { category: 'system', severity: 3, n: 5 },
        ],
        byApp: [],
        timeline: [
          { b: Math.floor((now - 600_000) / 300_000) * 300_000, severity: 2, n: 3 },
          { b: Math.floor((now - 300_000) / 300_000) * 300_000, severity: 3, n: 1 },
        ],
      };
    if (path.startsWith('/logs')) {
      const sev = /minSev=(\d)/.exec(path)?.[1];
      if (path.includes('sev=WARNING')) return { rows: [log(2, 2, { category: 'docker', message: 'warning row' })] };
      if (path.includes('sev=ERROR') || path.includes('sev=CRITICAL')) return { rows: [log(1, 3, { message: 'disk failed' })] };
      return { rows: [log(1, 3, { message: 'disk failed' }), log(2, 2, { message: 'warning row' }), log(3, Number(sev ?? 1), { message: 'info row' })] };
    }
    if (path.startsWith('/alerts/rules')) return { rules: [] };
    if (path.startsWith('/alerts')) return { active: [{ id: 1, rule_id: 'crash', subject: 'x', level: 'crit', title: 'Container crashed: x', detail: 'Exit code 1', value: 1, started: now - 60_000, ended: null, acked: null, archived: null, notified: null }], history: [] };
    if (path.startsWith('/sources')) return [{ id: 'logs.syslog', label: 'Syslog', group: 'Logs', state: 'ok', since: now }];
    if (path.startsWith('/services')) return { uptime: { availability: { 'unraid:ssh': 99.5 } } };
    if (path.startsWith('/history')) {
      const keys = decodeURIComponent(/series=([^&]*)/.exec(path)?.[1] ?? '').split(',');
      return { range: '1h', since: null, series: Object.fromEntries(keys.map((k) => [k, { step: 60_000, points: Array.from({ length: 10 }, (_, i) => [now - (10 - i) * 60_000, 10 + i, 10 + i, 12 + i]) }])) };
    }
    return {};
  };
  return { now, payloads, rest };
});

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: (topic: string) => ({ data: fake.payloads[topic], ts: fake.payloads[topic] ? fake.now : null }),
  useStream: () => {},
  getLatest: (topic: string) => fake.payloads[topic],
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: { get: async (path: string) => fake.rest(path) },
}));
vi.mock('@/components/ui/charts', async (orig) => ({
  ...(await orig<typeof import('@/components/ui/charts')>()),
  useEChart: () => ({ ref: { current: null }, chart: { current: null } }),
}));
vi.mock('@/components/ui/Sparkline', async (orig) => ({
  ...(await orig<typeof import('@/components/ui/Sparkline')>()),
  Sparkline: () => createElement('div', { 'data-spark': true }),
}));

const { GENERAL_WIDGETS } = await import('../index');
const { LOG_WIDGETS } = await import('../../logs/index');
const ALL = [...LOG_WIDGETS, ...GENERAL_WIDGETS];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
});
afterAll(() => {
  document.body.innerHTML = '';
});

async function render(def: WidgetType, variant: string, size: { w: number; h: number }, interactive: boolean, extra: Record<string, unknown> = {}) {
  const settings = { ...Object.fromEntries(def.settings.map((s) => [s.key, s.default])), ...extra };
  const setLive = vi.fn();
  const setHeaderExtra = vi.fn();
  const props: WidgetRenderProps = {
    item: { kind: 'widget', id: 'w_000000000000000000000001', type: def.type, title: null, settings },
    settings,
    variant,
    range: '24h',
    rangeAdjusted: false,
    interactive,
    navigable: interactive,
    size: { ...size, cols: 12 },
    device: 'desktop',
    availability: { state: 'available' },
    setHeaderExtra,
    setLive,
  };
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(createElement(MemoryRouter, null, createElement(def.Component, props)));
  });
  for (let i = 0; i < 3; i++)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  const html = el.innerHTML;
  await act(async () => root.unmount());
  el.remove();
  return { html, setLive, setHeaderExtra };
}

describe.each(ALL.map((d) => [d.type, d] as const))('%s renders', (_type, def) => {
  it.each(def.variants.map((v) => v.value))('variant %s at min and default size', async (variant) => {
    for (const size of [
      { w: def.size.minW, h: def.size.minH },
      { w: def.size.w, h: def.size.h },
    ]) {
      for (const interactive of [false, true]) {
        const { html } = await render(def, variant, size, interactive);
        if (def.type !== 'gen.text' && def.type !== 'gen.markdown') expect(html.length, `${def.type} ${variant} ${size.w}x${size.h}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('content from the payloads', () => {
  const cases: [type: string, variant: string, text: string, settings?: Record<string, unknown>][] = [
    ['log.stream', 'with-source-column', 'disk failed'],
    ['log.stream', 'wrapped-messages', 'warning row', { minSeverity: 'warning' }],
    ['log.events', 'event-list', 'Container crashed: x'],
    ['log.critical', 'list', 'disk failed'],
    ['log.critical', 'count', '5'],
    ['log.warnings', 'bars-by-category', 'Docker'],
    ['log.warnings', 'list', 'warning row'],
    ['gen.text', 'plain', 'Hello &lt;b&gt;', { text: 'Hello <b>' }],
    ['gen.markdown', 'on-panel', '<strong', { content: '**bold**' }],
    // "On panel" paints the shared widget surface (dashboard opacity and glass, §8.5)
    ['gen.text', 'on-panel', 'cd-surface', { text: 'Hi' }],
    ['gen.header', 'title-with-host-name-and-system-status', 'tower'],
    ['gen.header', 'title-with-subtitle', 'Sub', { title: 'Main', subtitle: 'Sub' }],
    ['gen.divider', 'with-label', 'Area', { label: 'Area' }],
    ['gen.spacer', 'empty', 'cd-spacer'],
    ['gen.status', 'tile', 'All normal'],
    ['gen.status', 'pill', 'Started', { subject: 'array' }],
    ['gen.status', 'dot-with-label', 'Not found: nope', { subject: 'container', container: 'nope' }],
    ['gen.status', 'tile', '99.5', { subject: 'service', service: 'unraid:ssh' }],
    ['gen.info', 'value', '23'],
    ['gen.info', 'value', 'Not found: sdx', { metric: 'disk-temp', disk: 'sdx' }],
    ['gen.info', 'value-with-sparkline', 'data-spark', { metric: 'memory' }],
    ['gen.info', 'static-text', 'Rack 2', { text: 'Rack 2' }],
    ['gen.date', 'long', '20'],
  ];
  it.each(cases)('%s › %s shows %s', async (type, variant, text, settings) => {
    const def = ALL.find((d) => d.type === type)!;
    const { html } = await render(def, variant, { w: def.size.w, h: def.size.h + 2 }, true, settings);
    expect(html).toContain(text);
  });

  it('the live widgets report to the frame, the header gets the count pill', async () => {
    const info = await render(ALL.find((d) => d.type === 'gen.info')!, 'value', { w: 3, h: 2 }, true);
    expect(info.setLive).toHaveBeenCalledWith(expect.objectContaining({ live: true, intervalMs: 2000 }));
    const crit = await render(ALL.find((d) => d.type === 'log.critical')!, 'list', { w: 4, h: 4 }, true);
    expect(crit.setHeaderExtra).toHaveBeenCalled();
  });

  it('markdown links are inert in the editor', async () => {
    const def = ALL.find((d) => d.type === 'gen.markdown')!;
    const view = await render(def, 'plain', { w: 4, h: 3 }, true, { content: '[x](https://example.org)' });
    expect(view.html).toContain('href="https://example.org/"');
    const edit = await render(def, 'plain', { w: 4, h: 3 }, false, { content: '[x](https://example.org)' });
    expect(edit.html).not.toContain('href');
  });
});
