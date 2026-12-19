// @vitest-environment jsdom
// Smoke test of the renderer structure: theme root, sections, groups with bracket, hidden items, unknown types.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { newDoc } from '../../model/defaults';
import type { DashboardDoc, GroupItem, WidgetItem } from '../../model/types';
import { DashboardRenderer } from '../DashboardRenderer';
import type { RenderMode } from '../types';
import { WIDGETS } from '../../widgets/registry';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const w = (id: string, type = 'test.unknown', extra: Partial<WidgetItem> = {}): WidgetItem => ({ kind: 'widget', id, type, title: null, settings: {}, ...extra });

function fixture(): DashboardDoc {
  const doc = newDoc();
  const g: GroupItem = { kind: 'group', id: 'g_1', label: 'GPU', members: [w('w_m1'), w('w_m2')] };
  doc.sections = [
    { id: 's_1', title: 'Network', headerStyle: 'rule', collapsible: true, items: [w('w_1', 'test.unknown', { title: 'Mine <b>x</b>' }), g, w('w_hidden')] },
    { id: 's_2', title: null, headerStyle: 'hidden', items: [] },
  ];
  doc.layouts.desktop = {
    w_1: { x: 0, y: 0, w: 4, h: 2 },
    g_1: { x: 4, y: 0, w: 6, h: 3 },
    w_m1: { x: 0, y: 0, w: 3, h: 2 },
    w_m2: { x: 3, y: 0, w: 3, h: 2 },
    w_hidden: { x: 0, y: 4, w: 2, h: 2, hidden: true },
  };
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

describe('DashboardRenderer', () => {
  it('renders the theme root with base, preset and tokens', () => {
    const el = mount(fixture(), 'view');
    const r = el.querySelector('.cd-root') as HTMLElement;
    expect(r).toBeTruthy();
    expect(r.dataset.theme).toBe('dark');
    expect(r.dataset.cdPreset).toBe('midnight');
    expect(r.style.getPropertyValue('--cc-bg-1')).toBeTruthy();
    expect(r.querySelector(':scope > .cd-tips')).toBeTruthy();
  });

  it('renders sections, a group with bracket, unknown placeholders; hides empty sections and hidden items in view', () => {
    const el = mount(fixture(), 'view');
    expect(el.querySelectorAll('.cd-section')).toHaveLength(1);
    expect(el.querySelector('.cd-sec-title')?.textContent).toBe('Network');
    expect(el.querySelector('.cd-bracket-label')?.textContent).toBe('GPU');
    expect(el.querySelectorAll('[data-cd-unknown="1"]')).toHaveLength(3);
    expect(el.querySelector('[data-cd-id="w_hidden"]')).toBeNull();
    // user text is rendered as text, never as markup
    expect(el.querySelector('.cd-frame b')).toBeNull();
    expect(el.textContent).toContain('Mine <b>x</b>');
  });

  it('shows the empty section zone and hidden outlines in the editor', () => {
    const regs: string[] = [];
    const el = mount(fixture(), 'edit', { showHidden: true, edit: { scale: 1, onLayoutCommit: () => {} }, registerItemEl: (id: string, node: HTMLElement | null) => node && regs.push(id) });
    expect(el.querySelectorAll('.cd-section')).toHaveLength(2);
    expect(el.querySelector('.cd-empty-zone')).toBeTruthy();
    expect(el.querySelector('.cd-hidden-outline')).toBeTruthy();
    expect(regs.sort()).toEqual(['g_1', 'w_1', 'w_m1', 'w_m2']);
  });

  it('frames a registered widget: type name as title, no error, description as meta', () => {
    const def = WIDGETS.find((d) => !d.sources.length && !d.bare && !d.availability);
    if (!def) return; // no source-less widget registered yet
    const doc = fixture();
    doc.sections = [{ id: 's_1', title: null, headerStyle: 'hidden', items: [w('w_k', def.type, { description: 'About it', header: 'shown' })] }];
    doc.layouts.desktop = { w_k: { x: 0, y: 0, w: Math.max(def.size.w, 3), h: Math.max(def.size.h, 2) } };
    const el = mount(doc, 'preview');
    const fw = el.querySelector(`.cd-fw[data-cd-type="${def.type}"]`);
    expect(fw).toBeTruthy();
    expect(fw?.getAttribute('data-cd-unknown')).toBeNull();
    expect(fw?.querySelector('.cc-panel-title')?.textContent).toBe(def.name);
    expect(fw?.querySelector('.cc-panel-meta')?.textContent).toBe('About it');
    expect(el.textContent).not.toContain('This widget could not be displayed');
    // Preview is not navigable: no header arrow
    expect(fw?.querySelector('[aria-label="Open details"]')).toBeNull();
  });

  it('collapses a collapsible section per viewer', () => {
    const el = mount(fixture(), 'view');
    const btn = el.querySelector('.cd-sec-toggle') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    act(() => btn.click());
    expect(el.querySelector('.cd-section')?.getAttribute('data-cd-collapsed')).toBe('1');
    expect(el.querySelector('.cd-grid-wrap')).toBeNull();
    act(() => btn.click());
    expect(el.querySelector('.cd-grid-wrap')).toBeTruthy();
  });
});
