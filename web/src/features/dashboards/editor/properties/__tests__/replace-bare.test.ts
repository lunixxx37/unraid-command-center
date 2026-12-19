// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { replacementOf } from '../SourceFooter';
import { isBareItem } from '../shared';
import { getWidgetType } from '../../../widgets/registry';

describe('Replace with … (Availability.action / instead)', () => {
  it('offers the action replacement first, else the "Instead" type of an unavailable widget', () => {
    expect(replacementOf({ state: 'not-collected', instead: 'sys.ram' }, 'gpu.vram')?.type).toBe('sys.ram');
    expect(replacementOf({ state: 'unavailable', instead: 'sys.ram', action: { label: 'x', replaceWith: 'gen.info' } }, 'gpu.power')?.type).toBe('gen.info');
  });
  it('offers nothing for available widgets, for the own type or unknown types', () => {
    expect(replacementOf({ state: 'available', instead: 'sys.ram' }, 'gpu.vram')).toBeUndefined();
    expect(replacementOf({ state: 'limited', instead: 'sys.ram' }, 'gpu.vram')).toBeUndefined();
    expect(replacementOf({ state: 'unavailable', instead: 'gpu.vram' }, 'gpu.vram')).toBeUndefined();
    expect(replacementOf({ state: 'unavailable', instead: 'nope.nope' }, 'gpu.vram')).toBeUndefined();
  });
});

describe('isBareItem (bare as boolean or per variant)', () => {
  it('handles boolean, function and unknown variants', () => {
    expect(isBareItem(undefined, {})).toBe(false);
    expect(isBareItem({ bare: true, variants: [] }, {})).toBe(true);
    const def = { bare: (v: string) => v !== 'panel', variants: [{ value: 'plain', label: 'Plain' }, { value: 'panel', label: 'On panel' }] };
    expect(isBareItem(def, {})).toBe(true);
    expect(isBareItem(def, { variant: 'panel' })).toBe(false);
    expect(isBareItem(def, { variant: 'gone' })).toBe(true);
  });
  it('matches the registered General widgets', () => {
    expect(isBareItem(getWidgetType('gen.spacer'), {})).toBe(true);
    expect(isBareItem(getWidgetType('sys.cpu'), {})).toBe(false);
  });
});
