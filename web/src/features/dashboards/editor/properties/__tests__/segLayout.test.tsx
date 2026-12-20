// @vitest-environment jsdom
// Segmented choices of the properties panel never cut a label off (Visualization tab, variant "Compact stat with
// sparkline" of CPU Usage): SegField gives every segment an equal share, so a single long label needs segments sized
// to their labels that wrap (segLayout 'wrap'); where not even that fits (long German single words) a Select.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { segFits, segLayout, segRow } from '../controls';

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));

const CPU_EN = ['Compact stat with sparkline', 'Gauge', 'Line chart', 'Bar'];
const CPU_DE = ['Kompakte Kennzahl mit Sparkline', 'Ringanzeige', 'Liniendiagramm', 'Balken'];

describe('segLayout / segRow', () => {
  it('keeps equal segments while the longest label fits its share', () => {
    expect(segLayout(['S', 'M', 'L'], 176)).toBe('equal');
    expect(segLayout(['Theme', 'None', 'Soft', 'Raised'], 288)).toBe('equal');
    expect(segRow(['S', 'M', 'L'])).toEqual({ stacked: false, layout: 'equal' });
  });

  it('sizes the segments to their labels when one long label would be cut off', () => {
    // the case of the video: stacked under "Variant", the long label wraps onto a second line
    expect(segRow(CPU_EN)).toEqual({ stacked: true, layout: 'wrap' });
    // segFits only checks the sum of all labels: it fits beside the label, but an equal third is too narrow
    expect(segFits(['Compact', 'A', 'B'])).toBe(true);
    expect(segRow(['Compact', 'A', 'B'])).toEqual({ stacked: false, layout: 'wrap' });
  });

  it('falls back to a Select (beside the label) when single words cannot fit even wrapped', () => {
    expect(segLayout(CPU_DE, 288)).toBe('select');
    expect(segRow(CPU_DE)).toEqual({ stacked: false, layout: 'select' });
  });
});

type React = typeof import('react');
let React: React;
let act: React['act'];
let root: import('react-dom/client').Root;
let host: HTMLDivElement;

beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  class Obs {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  g.ResizeObserver ??= Obs;
  if (!window.matchMedia)
    window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  React = await import('react');
  act = React.act;
  const client = await import('react-dom/client');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = client.createRoot(host);
});

afterAll(async () => {
  await act(async () => root.unmount());
  host.remove();
  (await import('@/i18n')).setLocale('en');
});

describe('SegField', () => {
  it('wrap: content-sized grid segments whose labels wrap instead of truncating', async () => {
    const { SegField } = await import('../controls');
    const opts = CPU_EN.map((l, i) => ({ value: `v${i}`, label: l }));
    await act(async () => root.render(React.createElement(SegField<string>, { value: 'v3', options: opts, onChange: () => {}, label: 'Variant', wrap: true })));
    const group = host.querySelector('[role="radiogroup"]')!;
    expect(group.className).toMatch(/\bgrid\b/);
    expect(group.className).toContain('auto-cols-auto');
    const long = [...group.querySelectorAll('button')].find((b) => b.textContent === 'Compact stat with sparkline')!;
    expect(long.className).not.toContain('truncate');
    expect(long.className).toContain('whitespace-normal');
    expect(long.style.height).toBe('auto');

    // without wrap: the usual equal segments, unchanged
    await act(async () => root.render(React.createElement(SegField<string>, { value: 'v1', options: opts.slice(1), onChange: () => {}, label: 'Variant' })));
    const eq = host.querySelector('[role="radiogroup"]')!;
    expect(eq.className).toMatch(/\bflex\b/);
    expect(eq.querySelector('button')!.className).toContain('flex-1');
  });
});

describe('Visualization tab: variant of CPU Usage', () => {
  async function renderViz() {
    const { SettingsTab } = await import('../SettingsTab');
    const { mergedSettings, variantOf } = await import('../shared');
    const { getWidgetType } = await import('../../../widgets/registry');
    const { newDoc } = await import('../../../model/defaults');
    const def = getWidgetType('sys.cpu')!;
    const item = { kind: 'widget', id: 'w_000000000000000000000001', type: 'sys.cpu', title: null, settings: {} } as import('../../../model/types').WidgetItem;
    const target = { id: item.id, item, def, settings: mergedSettings(def, item), variant: variantOf(def, item) };
    await act(async () => root.render(React.createElement(SettingsTab, { targets: [target], tab: 'viz', memoryKey: 'seg-test', design: newDoc().design, dashboardId: null })));
  }

  it('shows every variant label in full (segments, the long one wraps)', async () => {
    await renderViz();
    const group = host.querySelector('[role="radiogroup"]')!;
    expect(group).toBeTruthy();
    expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual(CPU_EN);
    for (const b of group.querySelectorAll('button')) expect(b.className).not.toContain('truncate');
    expect(group.className).toContain('auto-cols-auto');
  });

  it('uses a Select where the German labels cannot fit as segments', async () => {
    const i18n = await import('@/i18n');
    act(() => i18n.setLocale('de'));
    await renderViz();
    expect(host.querySelector('[role="radiogroup"]')).toBeNull();
    const select = host.querySelector('[role="combobox"]')!;
    expect(select).toBeTruthy();
    expect(select.textContent).toContain('Kompakte Kennzahl mit Sparkline');
  });
});
