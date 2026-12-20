// @vitest-environment jsdom
// Overview edit mode: the gear/hide cluster (.ov-tools) sits in the top right corner of every widget. While it is
// shown, the panel header and the KPI header row must end before it, so status badges ("Normal", "74 %", "Link 2.5 GbE",
// "Array started", "1 crashed") shift left instead of being covered. Outside edit mode the headers stay unchanged.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { IconButton, Pill } from '@/components/ui';
import { KpiTile } from '../kit';

// ---------- CSS geometry ----------
interface Rule { sel: string; at: string; decl: Record<string, string> }

/** Flat list of style rules with the at-rules (@layer, @media) they are nested in. */
function parse(css: string): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '{') {
      // text after the last ';' (skips top-level statements such as @import)
      stack.push((src.slice(start, i).split(';').pop() ?? '').trim());
      start = i + 1;
    } else if (src[i] === '}') {
      const sel = stack.pop() ?? '';
      if (!sel.startsWith('@')) {
        const decl: Record<string, string> = {};
        for (const m of src.slice(start, i).matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) decl[m[1]] = m[2].trim();
        out.push({ sel, at: stack.filter((s) => s.startsWith('@')).join(' '), decl });
      }
      start = i + 1;
    }
  }
  return out;
}

async function readCss(rel: string): Promise<Rule[]> {
  // CSS imports are stubbed in vitest (only tokens.css is loaded), so read the files directly
  const fs: { readFileSync: (p: URL, enc: string) => string } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'));
  return parse(fs.readFileSync(new URL(rel, import.meta.url), 'utf8'));
}

const ROOT_PX = 16;

/** Evaluates a length (rem/px, calc with + - * / and var()) to px. */
function px(expr: string, vars: Record<string, string> = {}): number {
  let s = expr;
  for (let n = 0; n < 10 && s.includes('var('); n++) {
    s = s.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]+))?\)/g, (_, k: string, fb?: string) => {
      const v = vars[k] ?? fb;
      if (v === undefined) throw new Error(`unresolved ${k}`);
      return `(${v})`;
    });
  }
  const toks = s.replace(/calc/g, '').match(/\d*\.?\d+(?:rem|px)?|[-+*/()]/g) ?? [];
  let i = 0;
  const atom = (): number => {
    const tk = toks[i++];
    if (tk === '(') {
      const v = sum();
      i++;
      return v;
    }
    if (tk === '-') return -atom();
    const m = /^([\d.]+)(rem|px)?$/.exec(tk ?? '');
    if (!m) throw new Error(`cannot evaluate "${expr}"`);
    return parseFloat(m[1]) * (m[2] === 'rem' ? ROOT_PX : 1);
  };
  const prod = (): number => {
    let v = atom();
    while (toks[i] === '*' || toks[i] === '/') v = toks[i++] === '*' ? v * atom() : v / atom();
    return v;
  };
  const sum = (): number => {
    let v = prod();
    while (toks[i] === '+' || toks[i] === '-') v = toks[i++] === '+' ? v + prod() : v - prod();
    return v;
  };
  return sum();
}

const one = (rules: Rule[], sel: string, at = '') => {
  const r = rules.find((x) => x.sel === sel && x.at === at);
  if (!r) throw new Error(`no rule "${sel}" in "${at}"`);
  return r.decl;
};
const varsOf = (decl: Record<string, string>) => Object.fromEntries(Object.entries(decl).filter(([k]) => k.startsWith('--')));

describe('overview.css edit tools', () => {
  it('reserves header space that clears the tool cluster for one and two buttons, fine and coarse pointers', async () => {
    const ov = await readCss('../overview.css');
    const app = await readCss('../../../styles/app.css');
    const btnFine = px(one(app, '.cc-iconbtn', '@layer components').width);
    const btnCoarse = px(one(app, '.cc-iconbtn, .cc-btn', '@layer components @media (pointer: coarse)')['min-width']);
    const border = px(one(app, '.cc-panel', '@layer components').border.split(/\s+/)[0]);
    const tools = one(ov, '.ov-tools');
    const base = varsOf(one(ov, '.ov-item'));
    const two = varsOf(one(ov, '.ov-item:has(> .ov-tools > :nth-child(2))'));
    const coarse = varsOf(one(ov, '.ov-item', '@media (pointer: coarse)'));
    const headPad = one(ov, '.ov-item:has(> .ov-tools) > .cc-panel > .cc-panel-head')['padding-right'];
    const kpiPad = one(ov, '.ov-item:has(> .ov-tools) .ov-kpi-head')['padding-right'];
    const KPI_SIDE = 16; // KpiTile grid: px-4

    for (const [pointer, btn, ptrVars] of [['fine', btnFine, {}], ['coarse', btnCoarse, coarse]] as const) {
      for (const [n, nVars] of [[1, {}], [2, two]] as const) {
        const vars = { ...base, ...ptrVars, ...nVars };
        const label = `${pointer} pointer, ${n} button(s)`;
        // the token for the button size matches the real .cc-iconbtn
        expect(px('var(--ov-tool)', vars), label).toBe(btn);
        // width the cluster covers, measured from the widget's right edge
        const cluster = px(tools.right, vars) + 2 * px(tools.padding, vars) + n * btn + (n - 1) * px(tools.gap, vars);
        const headEnd = border + px(headPad, vars);
        const kpiEnd = border + KPI_SIDE + px(kpiPad, vars);
        expect(headEnd, `panel header, ${label}`).toBeGreaterThan(cluster);
        expect(kpiEnd, `KPI header, ${label}`).toBeGreaterThan(cluster);
        // ... but not much more than one inset of air plus the border
        expect(headEnd - cluster, `panel header air, ${label}`).toBeLessThanOrEqual(px(tools.right, vars) + border);
        expect(kpiEnd - cluster, `KPI header air, ${label}`).toBeLessThanOrEqual(px(tools.right, vars) + border);
      }
    }
  });

  it('changes header padding only while the tool cluster is shown (non-edit layout unchanged)', async () => {
    const ov = await readCss('../overview.css');
    const headerRules = ov.filter((r) => /\.cc-panel-head|\.ov-kpi-head/.test(r.sel) && Object.keys(r.decl).some((k) => k.startsWith('padding')));
    expect(headerRules.length).toBe(2);
    for (const r of headerRules) expect(r.sel).toContain('.ov-item:has(> .ov-tools)');
  });
});

// ---------- Markup hooks the CSS relies on ----------
describe('edit tools markup', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function mount(node: ReactNode) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
    return host;
  }

  it('KPI tile: the badge sits in the header row that reserves the space', () => {
    const el = mount(<KpiTile label="CPU · i5-13500" pill={<Pill tone="ok">Normal</Pill>} value={<span>38 %</span>} />);
    const head = el.querySelector('.ov-kpi-head');
    expect(head).not.toBeNull();
    expect(head?.textContent).toContain('CPU · i5-13500');
    expect(head?.querySelector('.cc-pill')?.textContent).toBe('Normal');
  });

  it('every tool button is one direct child of the cluster (the two-button rule counts children)', () => {
    const el = mount(
      <div className="ov-item">
        <div className="ov-tools">
          <IconButton label="Settings">S</IconButton>
          <IconButton label="Hide" tone="danger">X</IconButton>
        </div>
      </div>,
    );
    const tools = el.querySelector('.ov-item > .ov-tools');
    expect(tools?.children.length).toBe(2);
    expect([...(tools?.children ?? [])].every((c) => c.tagName === 'BUTTON')).toBe(true);
  });
});
