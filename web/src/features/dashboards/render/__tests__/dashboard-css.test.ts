// The alias tokens re-declared on the dashboard root (dashboard.css) must equal the alias tokens of tokens.css,
// with the same expressions (§6.2 item 3).
import { describe, expect, it } from 'vitest';
import tokensCss from '@/styles/tokens.css?raw';
import { ALIAS_TOKENS } from '../../model/theme';

/** Declarations of the first top-level block whose selector equals `selector`. */
function block(css: string, selector: string | RegExp): Record<string, string> {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Record<string, string> = {};
  let depth = 0;
  let start = 0;
  let sel = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '{') {
      if (depth === 0) {
        sel = src.slice(start, i).trim();
        start = i + 1;
      }
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) {
        const match = typeof selector === 'string' ? sel === selector : selector.test(sel);
        if (match && !Object.keys(out).length) for (const m of src.slice(start, i).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim().replace(/\s+/g, ' ');
        start = i + 1;
      }
    }
  }
  return out;
}

async function dashboardCss(): Promise<string> {
  // CSS imports are stubbed in vitest (only tokens.css is loaded), so read the file directly
  const fs: { readFileSync: (p: URL, enc: string) => string } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'));
  return fs.readFileSync(new URL('../../dashboard.css', import.meta.url), 'utf8');
}

describe('dashboard.css', () => {
  it('re-declares exactly the alias tokens with the expressions of tokens.css', async () => {
    const css = await dashboardCss();
    const dark = block(tokensCss, /^:root\s*,\s*\[data-theme="dark"\]$/);
    const light = block(tokensCss, '[data-theme="light"]');
    const own = block(css, '.cd-root[data-theme]');
    const ownLight = block(css, '.cd-root[data-theme="light"]');
    const aliases = Object.keys(own).filter((k) => k.startsWith('--cc-')).sort();
    expect(aliases).toEqual([...ALIAS_TOKENS].sort());
    for (const k of ALIAS_TOKENS) expect(own[k], k).toBe(dark[k]);
    // the light block overrides some aliases with its own expressions
    for (const k of ALIAS_TOKENS) if (light[k]) expect(ownLight[k], `light ${k}`).toBe(light[k]);
  });

  it('keeps the image background box behind the sheet and out of pointer handling (§8.7)', async () => {
    const css = (await dashboardCss()).replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (sel: string) => new RegExp(`(?:^|\\})\\s*${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    expect(rule('.cd-bg-img')).toMatch(/z-index:\s*0/);
    expect(rule('.cd-bg-img')).toMatch(/pointer-events:\s*none/);
    expect(rule('.cd-bg-img')).toMatch(/border-radius:\s*inherit/);
    expect(rule('.cd-sheet')).toMatch(/z-index:\s*1/);
    expect(rule('.cd-root')).toMatch(/position:\s*relative/);
  });
});
