// @vitest-environment jsdom
// Size and zoom (§6.3 V1 fallback: transform in the editor / Preview, 100 % in view mode, size scale only in
// presentation), the coarse-pointer drag handle, variant-dependent `bare`, the critical glow reported through
// setStatus and the availability action link of the frame.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { newDoc } from '../../model/defaults';
import type { DashboardDoc, WidgetItem } from '../../model/types';
import { DashboardRenderer, sheetScale } from '../DashboardRenderer';
import { actionRoute, isBareWidget } from '../WidgetFrame';
import type { RenderMode } from '../types';

vi.mock('../../widgets/registry', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../widgets/registry')>();
  const React = await import('react');
  const { Puzzle } = await import('lucide-react');
  const base = {
    category: 'general' as const,
    description: 'Test',
    icon: Puzzle,
    size: { w: 6, h: 4, minW: 1, minH: 1 },
    mobileH: 4,
    variants: [
      { value: 'panel', label: 'Panel' },
      { value: 'plain', label: 'Plain' },
    ],
    settings: [],
    sources: [],
    sourceLabel: 'test',
  };
  const crit = {
    ...base,
    type: 'test.crit',
    name: 'Crit test',
    bare: (v: string) => v === 'plain',
    Component: (p: { setStatus?: (s: 'ok' | 'warn' | 'crit' | null) => void }) => {
      React.useEffect(() => p.setStatus?.('crit'), [p]);
      return React.createElement('span', { className: 'crit-body' }, 'down');
    },
  };
  const na = {
    ...base,
    type: 'test.na',
    name: 'NA test',
    availability: () => ({ state: 'unavailable' as const, reason: 'No database', action: { label: 'Open settings', to: '/settings?tab=geo' } }),
    Component: () => null,
  };
  const extra: Record<string, unknown> = { 'test.crit': crit, 'test.na': na };
  return { ...m, getWidgetType: (t: string) => (extra[t] as ReturnType<typeof m.getWidgetType>) ?? m.getWidgetType(t) };
});

// the generic resolver answers 'available' for source-less types before their own rule; the NA test type
// needs its own rule to apply
vi.mock('../../widgets/availability', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../widgets/availability')>();
  return {
    ...m,
    useAvailability: (...args: Parameters<typeof m.useAvailability>) => {
      const a = m.useAvailability(...args);
      const def = args[0];
      return def?.type === 'test.na' && def.availability ? (def.availability({ sources: [], latest: () => undefined, settings: {}, variant: '' }) ?? a) : a;
    },
  };
});

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const w = (id: string, type: string, extra: Partial<WidgetItem> = {}): WidgetItem => ({ kind: 'widget', id, type, title: null, settings: {}, ...extra });

function docWith(items: WidgetItem[], sizeScale = 1): DashboardDoc {
  const doc = newDoc();
  doc.design.sizeScale = sizeScale;
  doc.sections = [{ id: 's_1', title: null, headerStyle: 'hidden', items }];
  doc.layouts.desktop = Object.fromEntries(items.map((it, i) => [it.id, { x: (i * 6) % 12, y: Math.floor(i / 2) * 4, w: 6, h: 4 }]));
  return doc;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(doc: DashboardDoc, mode: RenderMode, extra: Record<string, unknown> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <MemoryRouter>
        <DashboardRenderer doc={doc} mode={mode} width={1280} device="desktop" {...extra} />
      </MemoryRouter>,
    );
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('size and zoom (§6.3 V1 fallback)', () => {
  it('sheetScale: caller zoom except in presentation', () => {
    expect(sheetScale('edit', 0.68)).toBe(0.68);
    expect(sheetScale('preview', 1.25)).toBe(1.25);
    expect(sheetScale('view', undefined)).toBe(1);
    expect(sheetScale('present', 0.5)).toBe(1);
    expect(sheetScale('edit', 0)).toBe(1);
    expect(sheetScale('edit', Number.NaN)).toBe(1);
  });

  it('scales the sheet with a transform in the editor, never with CSS zoom', () => {
    const el = mount(docWith([w('w_1', 'test.crit')], 1.25), 'preview', { zoom: 0.5 });
    const sheet = el.querySelector('.cd-sheet') as HTMLElement;
    expect(sheet.style.transform).toBe('scale(0.5)');
    expect(sheet.style.transformOrigin.replace(/px/g, '')).toBe('0 0');
    expect(sheet.style.getPropertyValue('zoom')).toBe('');
    // the size scale does not change the layout width in the editor (presentation-only)
    expect(sheet.style.width).toBe('1280px');
    expect((el.querySelector('.cd-root') as HTMLElement).style.width).toBe('640px');
  });

  it('renders view mode at 100 % whatever the size scale', () => {
    const el = mount(docWith([w('w_1', 'test.crit')], 1.5), 'view');
    const sheet = el.querySelector('.cd-sheet') as HTMLElement;
    expect(sheet.style.transform).toBe('');
    expect(sheet.style.getPropertyValue('zoom')).toBe('');
    expect(sheet.style.width).toBe('1280px');
    expect(sheet.style.getPropertyValue('--cd-z')).toBe('1');
  });
});

describe('widget frame', () => {
  it('isBareWidget handles boolean and per-variant bare', () => {
    expect(isBareWidget(undefined, 'x')).toBe(false);
    expect(isBareWidget({ bare: true }, 'x')).toBe(true);
    expect(isBareWidget({ bare: undefined }, 'x')).toBe(false);
    expect(isBareWidget({ bare: (v) => v === 'plain' }, 'plain')).toBe(true);
    expect(isBareWidget({ bare: (v) => v === 'plain' }, 'panel')).toBe(false);
  });

  it('renders the variant-dependent bare frame', () => {
    const el = mount(docWith([w('w_p', 'test.crit'), w('w_b', 'test.crit', { variant: 'plain' })]), 'view');
    const panel = el.querySelector('[data-cd-id="w_p"] .cd-fw') as HTMLElement;
    const bare = el.querySelector('[data-cd-id="w_b"] .cd-fw') as HTMLElement;
    expect(panel.dataset.cdBare).toBeUndefined();
    expect(panel.querySelector('.cc-panel')).toBeTruthy();
    expect(bare.dataset.cdBare).toBe('1');
    expect(bare.querySelector('.cc-panel')).toBeNull();
  });

  it('glows critical widgets in presentation only', () => {
    let el = mount(docWith([w('w_p', 'test.crit'), w('w_b', 'test.crit', { variant: 'plain' })]), 'present');
    expect(el.querySelector('[data-cd-id="w_p"] .cc-panel')?.getAttribute('data-glow')).toBe('crit');
    expect(el.querySelector('[data-cd-id="w_b"] .cd-bare')?.getAttribute('data-glow')).toBe('crit');
    expect((el.querySelector('[data-cd-id="w_p"] .cd-fw') as HTMLElement).dataset.cdStatus).toBe('crit');
    act(() => root?.unmount());
    host?.remove();
    el = mount(docWith([w('w_p', 'test.crit')]), 'view');
    expect(el.querySelector('[data-cd-id="w_p"] .cc-panel')?.getAttribute('data-glow')).toBeNull();
  });

  it('shows the availability action as an app link only where the page may navigate', () => {
    let el = mount(docWith([w('w_n', 'test.na')]), 'view');
    const link = el.querySelector('[data-cd-id="w_n"] a.cc-link') as HTMLAnchorElement | null;
    expect(link?.textContent).toBe('Open settings');
    expect(link?.getAttribute('href')).toBe('/settings?tab=geo');
    act(() => root?.unmount());
    host?.remove();
    el = mount(docWith([w('w_n', 'test.na')]), 'present');
    expect(el.querySelector('[data-cd-id="w_n"] a.cc-link')).toBeNull();
  });

  it('actionRoute follows in-app paths only', () => {
    expect(actionRoute({ label: 'x', to: '/settings' })).toBe('/settings');
    expect(actionRoute({ label: 'x', to: '//evil.example' })).toBeUndefined();
    expect(actionRoute({ label: 'x', to: 'https://evil.example' })).toBeUndefined();
    expect(actionRoute({ label: 'x', replaceWith: 'gen.info' })).toBeUndefined();
    expect(actionRoute(undefined)).toBeUndefined();
  });
});
