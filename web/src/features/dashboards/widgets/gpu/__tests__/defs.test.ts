// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { GPU_WIDGETS } from '../index';
import { gpuOptions } from '../shared';
import { checkDefs, NO_DATA } from '../../system/__tests__/defsCheck';

describe('GPU widget definitions', () => {
  it('follow the catalogue (§7.4) and the templates', () => {
    const used = checkDefs(GPU_WIDGETS, 'gpu', 'gpu.', ['gpu.usage', 'gpu.temp', 'gpu.vram', 'gpu.power', 'gpu.fan']);
    expect(used).toBeGreaterThan(0);
  });

  it('use the GPU values the availability resolver reads', () => {
    for (const d of GPU_WIDGETS) {
      const s = d.settings.find((x) => x.key === 'gpu')!;
      expect(s.default).toBe('auto');
    }
    expect(gpuOptions(NO_DATA).map((o) => o.value)).toEqual(['auto', 'igpu', 'dgpu']);
  });

  it('names a passed-through GPU with its VM', () => {
    const payload = { igpu: { name: 'UHD 770' }, igpuQ: { state: 'ok' }, dgpu: { state: 'unavailable', name: 'RTX 3060', vm: 'Arch' } };
    const opts = gpuOptions({ latest: <T,>(topic: string) => (topic === 'gpu' ? (payload as T) : undefined) });
    expect(opts.find((o) => o.value === 'dgpu')!.label).toBe('dGPU · RTX 3060 · VM Arch');
    expect(opts.find((o) => o.value === 'igpu')!.label).toBe('iGPU · UHD 770');
  });

  it('keep the catalogue variant order', () => {
    expect(Object.fromEntries(GPU_WIDGETS.map((d) => [d.type, d.variants.map((v) => v.value)]))).toEqual({
      'gpu.usage': ['compact-stat', 'gauge', 'line-chart', 'engine-bars'],
      'gpu.temp': ['compact-stat', 'gauge', 'line-chart'],
      'gpu.vram': ['progress-bar', 'gauge', 'compact-stat'],
      'gpu.power': ['compact-stat', 'line-chart'],
      'gpu.fan': ['compact-stat', 'gauge'],
    });
  });
});
