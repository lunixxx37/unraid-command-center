import { describe, expect, it } from 'vitest';
import tokensCss from '@/styles/tokens.css?raw';
import { hex } from '../../__tests__/fixtures';
import { contrast, isValidColor } from '../color';
import { defaultDesign } from '../defaults';
import { BUILTIN_PRESET_IDS, PRESETS, applyPreset, extractStyle, getPreset, isPresetEdited, presetCharacter, presetStyle } from '../presets';
import { ALIAS_TOKENS, NEVER_WRITTEN, PIN_SOURCES, contrastChecks, deriveTheme, setRole } from '../theme';
import type { Design } from '../types';

/** Alias tokens of tokens.css: custom properties of the base theme blocks whose value refers to another token. */
function aliasTokensFromCss(css: string): string[] {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = new Set<string>();
  let depth = 0;
  let selector = '';
  let start = 0;
  for (let i = 0; i < noComments.length; i++) {
    const c = noComments[i];
    if (c === '{') {
      if (depth === 0) {
        selector = noComments.slice(start, i).trim();
        start = i + 1;
      }
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) {
        const body = noComments.slice(start, i);
        // top-level theme blocks only: ':root' (dark, also ':root, [data-theme="dark"]') and the light block
        if (!selector.startsWith('@') && /:root|\[data-theme=/.test(selector) && !/data-(density|motion|glass|kiosk)/.test(selector)) {
          for (const m of body.matchAll(/(--cc-[\w-]+)\s*:\s*([^;]+);/g)) if (/var\(--cc-/.test(m[2])) out.add(m[1]);
        }
        start = i + 1;
      }
    }
  }
  return [...out].sort();
}

const OPAQUE = /^#[0-9a-f]{6}$/;
const RGBA = /^rgb\(\d{1,3} \d{1,3} \d{1,3} \/ [\d.]+\)$/;

const designs = (): Design[] => [
  ...BUILTIN_PRESET_IDS.map((id) => defaultDesign(id)),
  { ...defaultDesign(), roles: { background: hex('ffffff'), panel: hex('eeeeee'), border: hex('cccccc'), text: hex('111111'), primary: hex('ff0000'), secondary: hex('00ff00'), accent: hex('0000ff') }, base: 'light', pins: {} },
  { ...defaultDesign(), roles: { ...defaultDesign().roles, primary: 'rgb(200 200 200 / 0.5)' }, shadow: 3, font: 'system-serif' },
];

describe('deriveTheme', () => {
  it('never writes protected tokens', () => {
    for (const d of designs()) {
      const vars = deriveTheme(d);
      for (const k of Object.keys(vars)) {
        expect(NEVER_WRITTEN, k).not.toContain(k);
        expect(ALIAS_TOKENS, k).not.toContain(k);
        expect(k).toMatch(/^--(cc|cd)-/);
        expect(k).not.toMatch(/^--cc-(ok|warn|crit|info|off)(-|$)|^--cc-na-|^--cc-temp-|^--cc-series-([3-9]|10)$/);
      }
    }
  });

  it('even pins cannot write protected tokens', () => {
    const d = { ...defaultDesign(), pins: { '--cc-ok': hex('ff00ff'), '--cc-na-hatch': hex('ff00ff'), '--cc-series-3': hex('ff00ff'), '--cc-map-http': hex('ff00ff') } };
    const vars = deriveTheme(d);
    expect(vars['--cc-ok']).toBeUndefined();
    expect(vars['--cc-na-hatch']).toBeUndefined();
    expect(vars['--cc-series-3']).toBeUndefined();
    expect(vars['--cc-map-http']).toBeUndefined();
  });

  it('writes concrete colours only (no var(), no color-mix())', () => {
    for (const d of designs()) {
      for (const [k, v] of Object.entries(deriveTheme(d))) {
        expect(v, k).not.toMatch(/var\(|color-mix|calc\(/);
        if (/^--cc-(bg|surface|line|grid|text|accent|series|heat|map|raster|ambient)|^--cd-highlight/.test(k)) {
          expect(OPAQUE.test(v) || RGBA.test(v), `${k}: ${v}`).toBe(true);
        }
      }
    }
  });

  it('chart tokens are opaque #rrggbb', () => {
    for (const d of designs()) {
      const v = deriveTheme(d);
      for (const k of ['--cc-series-1', '--cc-series-2', '--cc-text-1', '--cc-text-2', '--cc-text-3', '--cc-accent', '--cc-surface-1', '--cc-heat-0', '--cc-heat-3', '--cc-heat-6']) {
        expect(v[k], k).toMatch(OPAQUE);
      }
    }
  });

  it('Midnight Dark equals the app dark tokens for the role colours and pins', () => {
    const v = deriveTheme(defaultDesign('midnight'));
    expect(v['--cc-bg-1']).toBe(hex('090d13'));
    expect(v['--cc-surface-1']).toBe(hex('0f151d'));
    expect(v['--cc-text-1']).toBe(hex('e9eef5'));
    expect(v['--cc-text-2']).toBe(hex('aab5c5'));
    expect(v['--cc-text-3']).toBe(hex('7c899b'));
    expect(v['--cc-accent']).toBe(hex('4fd8eb'));
    expect(v['--cc-series-1']).toBe(hex('4fd8eb'));
    expect(v['--cc-series-2']).toBe(hex('a78bfa'));
    expect(v['--cc-accent-bg']).toBe('rgb(79 216 235 / 0.12)');
    expect(v['--cc-radius-lg']).toBe('10px');
    expect(v['--cc-radius-md']).toBe('7px');
    expect(v['--cc-radius-sm']).toBe('5px');
    expect(v['--cc-gap']).toBe('0.75rem');
    expect(v['--cc-page-pad']).toBe('1.25rem');
    expect(v['--cd-highlight']).toBe(hex('9fb3c8'));
  });

  it('text-3 reaches 4.5 : 1 on Panel without pins', () => {
    for (const d of designs()) {
      const v = deriveTheme({ ...d, pins: {} });
      expect(contrast(v['--cc-text-3'], v['--cc-surface-1'])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('text-on-accent picks the ink with the higher contrast', () => {
    const light = deriveTheme({ ...defaultDesign('minimal-dark') }); // primary is a light grey
    const dark = deriveTheme({ ...defaultDesign(), roles: { ...defaultDesign().roles, primary: hex('1a237e') } });
    expect(contrast(light['--cc-text-on-accent'], light['--cc-accent'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['--cc-text-on-accent'], dark['--cc-accent'])).toBeGreaterThanOrEqual(4.5);
    expect(light['--cc-text-on-accent']).not.toBe(dark['--cc-text-on-accent']);
  });

  it('pins win until the source role changes', () => {
    const d = defaultDesign('cyber-blue');
    expect(deriveTheme(d)['--cc-text-2']).toBe(hex('a9b8da'));
    const changed = setRole(d, 'text', hex('ffffff'));
    expect(changed.pins?.['--cc-text-2']).toBeUndefined();
    expect(changed.pins?.['--cc-text-3']).toBeUndefined();
    expect(deriveTheme(changed)['--cc-text-2']).not.toBe(hex('a9b8da'));
    // a role the pin does not derive from keeps it
    expect(setRole(d, 'secondary', hex('ffffff')).pins?.['--cc-text-2']).toBe(hex('a9b8da'));
  });

  it('every pinnable token is written by deriveTheme', () => {
    const v = deriveTheme(defaultDesign());
    for (const k of Object.keys(PIN_SOURCES)) expect(v[k], k).toBeDefined();
  });

  it('shadow intensity 0 removes panel shadows', () => {
    expect(deriveTheme({ ...defaultDesign(), shadow: 0 })['--cc-shadow-panel']).toBe('none');
    expect(deriveTheme({ ...defaultDesign(), shadow: 2 })['--cc-shadow-panel']).not.toBe('none');
  });
});

describe('alias tokens', () => {
  it('ALIAS_TOKENS equals the alias tokens of tokens.css', () => {
    expect([...ALIAS_TOKENS].sort()).toEqual(aliasTokensFromCss(tokensCss));
  });
});

describe('presets', () => {
  it('has the seven presets of §8.3 in order', () => {
    expect(PRESETS.map((p) => p.name)).toEqual(['Midnight Dark', 'Cyber Blue', 'Aurora', 'Minimal Dark', 'High Contrast', 'Clean Light', 'NOC Command Center']);
  });

  it('carries the table values', () => {
    const p = (id: string) => getPreset(id)!;
    expect(p('midnight').style.roles.primary).toBe(hex('4fd8eb'));
    expect(p('cyber-blue').background).toEqual({ kind: 'gradient', from: 'role:background', to: hex('0a1430'), angle: 165 });
    expect(p('aurora').background).toEqual({ kind: 'gradient', from: 'role:background', to: hex('0b1020'), angle: 135 });
    expect(p('aurora').style.titleStyle).toBe('sentence');
    expect(p('aurora').style.gap).toBe(16);
    expect(p('aurora').style.outer).toBe(24);
    expect(p('minimal-dark').style.shadow).toBe(0);
    expect(p('high-contrast').style.borderWidth).toBe(2);
    expect(p('high-contrast').style.sizeScale).toBe(1.12);
    expect(p('high-contrast').style.roles.secondary).toBe(hex('c4b5fd'));
    expect(p('clean-light').style.base).toBe('light');
    expect(p('clean-light').style.rasterDots).toBe(true);
    expect(p('noc').style.sizeScale).toBe(1.25);
    expect(p('noc').style.outer).toBe(16);
    expect(p('noc').style.pins).toEqual({ '--cc-text-2': hex('9fc0bc'), '--cc-text-3': hex('6e918d') });
    for (const preset of PRESETS) {
      for (const v of Object.values(preset.style.roles)) expect(isValidColor(v)).toBe(true);
      expect(Object.keys(preset.style.pins ?? {}).sort()).toEqual(['--cc-text-2', '--cc-text-3']);
      expect(presetCharacter(preset.id).length).toBeGreaterThan(0);
    }
  });

  it('apply keeps layout values and an image background, replaces style', () => {
    const d: Design = {
      ...defaultDesign('midnight'),
      width: 'constrained',
      maxWidth: 1920,
      sidebar: 'hidden',
      foldGuide: '16:9',
      sectionSpacing: 40,
      background: { kind: 'image', asset: 'a'.repeat(64), width: 100, height: 100, fit: 'cover', position: 'center', dim: 55, blur: 0 },
    };
    const a = applyPreset(d, 'aurora');
    expect(a.preset).toBe('aurora');
    expect(a.radius).toBe(14);
    expect(a.width).toBe('constrained');
    expect(a.maxWidth).toBe(1920);
    expect(a.sidebar).toBe('hidden');
    expect(a.foldGuide).toBe('16:9');
    expect(a.sectionSpacing).toBe(40);
    expect(a.background.kind).toBe('image');
    expect(applyPreset(defaultDesign(), 'cyber-blue').background.kind).toBe('gradient');
    expect(applyPreset(applyPreset(defaultDesign(), 'cyber-blue'), 'midnight').background.kind).toBe('solid');
    expect(applyPreset(d, 'nope')).toBe(d);
  });

  it('detects edits', () => {
    const d = defaultDesign('aurora');
    expect(isPresetEdited(d)).toBe(false);
    expect(isPresetEdited({ ...d, radius: 2 })).toBe(true);
    expect(isPresetEdited(setRole(d, 'primary', hex('ff0000')))).toBe(true);
  });

  it('applies custom presets', () => {
    const custom = [{ id: 'mine', name: 'Mine', design: { ...defaultDesign('noc'), radius: 3 } }];
    const a = applyPreset(defaultDesign(), 'custom:mine', custom);
    expect(a.preset).toBe('custom:mine');
    expect(a.radius).toBe(3);
    expect(a.sizeScale).toBe(1.25);
    expect(isPresetEdited(a, custom)).toBe(false);
  });

  it('treats surface opacity and glass as Style values (built-in presets: 100 % / no glass)', () => {
    for (const p of PRESETS) expect('surfaceOpacity' in p.style || 'glass' in p.style).toBe(false);
    const d: Design = { ...defaultDesign('midnight'), surfaceOpacity: 60, glass: 12 };
    expect('surfaceOpacity' in defaultDesign() || 'glass' in defaultDesign()).toBe(false);
    // edited; absent equals the default value
    expect(isPresetEdited(d)).toBe(true);
    expect(isPresetEdited({ ...defaultDesign('midnight'), glass: 2 })).toBe(true);
    expect(isPresetEdited({ ...defaultDesign('midnight'), surfaceOpacity: 100, glass: 0 })).toBe(false);
    // applying a built-in preset resets them (no keys)
    const a = applyPreset(d, 'aurora');
    expect('surfaceOpacity' in a || 'glass' in a).toBe(false);
    expect(isPresetEdited(a)).toBe(false);
    // extractStyle carries them; absent values have no key
    expect(extractStyle(d)).toMatchObject({ surfaceOpacity: 60, glass: 12 });
    const plain = extractStyle(defaultDesign());
    expect('surfaceOpacity' in plain || 'glass' in plain).toBe(false);
    // custom presets: applied with their values, or reset when they have none
    const custom = [
      { id: 'frost', name: 'Frost', design: extractStyle(d) },
      { id: 'flat', name: 'Flat', design: extractStyle(defaultDesign('noc')) },
    ];
    expect(presetStyle('custom:frost', custom)).toMatchObject({ surfaceOpacity: 60, glass: 12 });
    const f = applyPreset(defaultDesign(), 'custom:frost', custom);
    expect(f).toMatchObject({ surfaceOpacity: 60, glass: 12 });
    expect(isPresetEdited(f, custom)).toBe(false);
    expect(isPresetEdited({ ...f, surfaceOpacity: 55 }, custom)).toBe(true);
    const flat = applyPreset(f, 'custom:flat', custom);
    expect('surfaceOpacity' in flat || 'glass' in flat).toBe(false);
    expect(JSON.parse(JSON.stringify(flat))).toEqual(flat);
  });

  it('contrast checks of every preset pass', () => {
    for (const id of BUILTIN_PRESET_IDS) {
      for (const c of contrastChecks(defaultDesign(id))) expect(c.ok, `${id} ${c.id} ${c.ratio}`).toBe(true);
    }
  });
});
