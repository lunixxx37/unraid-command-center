// @vitest-environment jsdom
// Surface opacity and glass (Design › Style, §5.6.4, §8.5): the root carries the dashboard defaults, the widget
// wrapper its own overrides, and dashboard.css combines them. jsdom does not resolve var(), so the test resolves
// the surface declarations of dashboard.css against the inline custom properties of the frame's ancestors.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { hex } from '../../__tests__/fixtures';
import { newDoc } from '../../model/defaults';
import type { Appearance, DashboardDoc, Design, GroupItem, WidgetItem } from '../../model/types';
import { DashboardRenderer } from '../DashboardRenderer';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

async function dashboardCss(): Promise<string> {
  // CSS imports are stubbed in vitest and import.meta.url is no file URL under jsdom: read from the web root
  const fs: { readFileSync: (p: string, enc: string) => string } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'));
  const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
  return fs.readFileSync(`${cwd}/src/features/dashboards/dashboard.css`, 'utf8');
}

/** Value of `prop` in the top-level rule whose selector list (whitespace-normalised) equals `selector`. */
function declaration(css: string, selector: string, prop: string): string {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(/(?<=^|\})([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1].trim().replace(/\s+/g, ' ') !== selector) continue;
    const d = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+);`).exec(m[2]);
    if (d) return d[1].trim();
  }
  throw new Error(`no ${prop} in ${selector}`);
}

/** Inline custom property of the element or its nearest ancestor that declares it, or null. */
function lookup(name: string, el: Element | null): string | null {
  for (let e = el; e; e = e.parentElement) {
    const v = (e as HTMLElement).style?.getPropertyValue(name);
    if (v) return v.trim();
  }
  return null;
}

/** Substitutes var(--x, fallback) recursively, like the browser's computed value. */
function resolve(expr: string, el: Element): string {
  let out = '';
  let i = 0;
  while (i < expr.length) {
    const j = expr.indexOf('var(', i);
    if (j < 0) {
      out += expr.slice(i);
      break;
    }
    out += expr.slice(i, j);
    let depth = 0;
    let k = j + 3;
    let comma = -1;
    for (; k < expr.length; k++) {
      if (expr[k] === '(') depth++;
      else if (expr[k] === ')' && --depth === 0) break;
      else if (expr[k] === ',' && depth === 1 && comma < 0) comma = k;
    }
    const name = expr.slice(j + 4, comma < 0 ? k : comma).trim();
    const value = lookup(name, el);
    out += value !== null ? resolve(value, el) : comma >= 0 ? resolve(expr.slice(comma + 1, k).trim(), el) : '<unset>';
    i = k + 1;
  }
  return out;
}

const w = (id: string, appearance?: Appearance): WidgetItem => ({ kind: 'widget', id, type: 'test.unknown', title: 'T', settings: {}, ...(appearance ? { appearance } : {}) });

function fixture(design: Partial<Design>): DashboardDoc {
  const doc = newDoc();
  doc.design = { ...doc.design, ...design };
  const g: GroupItem = { kind: 'group', id: 'g_1', label: 'G', appearance: { opacity: 80 }, members: [w('w_gm'), w('w_go', { opacity: 30 })] };
  doc.sections = [
    {
      id: 's_1',
      title: null,
      headerStyle: 'hidden',
      items: [
        w('w_plain'),
        w('w_colour', { background: hex('204060') }),
        w('w_opaque', { opacity: 100 }),
        w('w_own', { opacity: 40, background: hex('204060') }),
        w('w_clear', { background: 'transparent', opacity: 50 }),
        g,
      ],
    },
  ];
  doc.layouts.desktop = {
    w_plain: { x: 0, y: 0, w: 3, h: 2 },
    w_colour: { x: 3, y: 0, w: 3, h: 2 },
    w_opaque: { x: 6, y: 0, w: 3, h: 2 },
    w_own: { x: 9, y: 0, w: 3, h: 2 },
    w_clear: { x: 0, y: 2, w: 3, h: 2 },
    g_1: { x: 3, y: 2, w: 6, h: 3 },
    w_gm: { x: 0, y: 0, w: 3, h: 2 },
    w_go: { x: 3, y: 0, w: 3, h: 2 },
  };
  return doc;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(doc: DashboardDoc) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <MemoryRouter>
        <DashboardRenderer doc={doc} mode="view" width={1280} device="desktop" />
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

describe('widget surface opacity and glass', () => {
  async function surfaces(design: Partial<Design>) {
    const css = await dashboardCss();
    const bgDecl = declaration(css, '.cd-frame.cc-panel, .cd-fw .cd-surface', 'background');
    const filterDecl = declaration(css, '.cd-frame.cc-panel::before, .cd-fw .cd-surface::before', 'backdrop-filter');
    const el = mount(fixture(design));
    const rootEl = el.querySelector('.cd-root') as HTMLElement;
    const panel = rootEl.style.getPropertyValue('--cc-surface-1').trim();
    expect(panel).toBeTruthy();
    const of = (id: string) => {
      const frame = el.querySelector(`[data-cd-id="${id}"] .cd-fw > .cd-frame.cc-panel`);
      expect(frame, id).toBeTruthy();
      return { bg: resolve(bgDecl, frame!), filter: resolve(filterDecl, frame!) };
    };
    return { of, panel };
  }

  it('applies the dashboard opacity and glass to every surface unless a widget overrides it', async () => {
    const { of, panel } = await surfaces({ surfaceOpacity: 60, glass: 12 });
    const mix = (c: string, op: number) => `color-mix(in srgb, ${c} ${op}%, transparent)`;
    const blur = 'blur(12px) saturate(1.2)';
    expect(of('w_plain')).toEqual({ bg: mix(panel, 60), filter: blur });
    // a custom colour without its own opacity takes the dashboard opacity
    expect(of('w_colour')).toEqual({ bg: mix(hex('204060'), 60), filter: blur });
    // own opacity wins (100 % = opaque, no blur)
    expect(of('w_opaque')).toEqual({ bg: mix(panel, 100), filter: 'none' });
    expect(of('w_own')).toEqual({ bg: mix(hex('204060'), 40), filter: blur });
    // transparent: no surface, no glass
    expect(of('w_clear')).toEqual({ bg: 'transparent', filter: 'none' });
    // group appearance applies to its members; a member's own value wins
    expect(of('w_gm')).toEqual({ bg: mix(panel, 80), filter: blur });
    expect(of('w_go')).toEqual({ bg: mix(panel, 30), filter: blur });
  });

  it('keeps surfaces opaque without blur by default', async () => {
    const { of, panel } = await surfaces({});
    expect(of('w_plain')).toEqual({ bg: `color-mix(in srgb, ${panel} 100%, transparent)`, filter: 'none' });
    expect(of('w_colour').filter).toBe('none');
    // a widget's own opacity still gets the (absent) glass: none
    expect(of('w_own')).toEqual({ bg: `color-mix(in srgb, ${hex('204060')} 40%, transparent)`, filter: 'none' });
  });

  it('blurs only see-through widgets when the dashboard surfaces stay opaque', async () => {
    const { of } = await surfaces({ glass: 6 });
    expect(of('w_plain').filter).toBe('none');
    expect(of('w_own').filter).toBe('blur(6px) saturate(1.2)');
  });
});
