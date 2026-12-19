// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { CpuThread, Disk, Sensor } from '@/shell/types';
import { SYSTEM_WIDGETS } from '../index';
import { buildRows } from '../cores';
import { DEFAULT_SENSORS, resolveSensors, sensorOptions } from '../temp';
import { longDuration } from '../uptime';
import { checkDefs, NO_DATA } from './defsCheck';

describe('System widget definitions', () => {
  it('follow the catalogue (§7.3) and the templates', () => {
    const used = checkDefs(SYSTEM_WIDGETS, 'system', 'sys.', ['sys.cpu', 'sys.cores', 'sys.ram', 'sys.load', 'sys.uptime', 'sys.temp']);
    expect(used).toBeGreaterThan(0);
  });

  it('keep the variant order of the catalogue (first = default)', () => {
    const first = Object.fromEntries(SYSTEM_WIDGETS.map((d) => [d.type, d.variants[0].value]));
    expect(first).toEqual({
      'sys.cpu': 'compact-stat-with-sparkline',
      'sys.cores': 'cell-heatmap-with-owner-brackets',
      'sys.ram': 'progress-bar',
      'sys.load': 'line-chart',
      'sys.uptime': 'duration',
      'sys.temp': 'hottest-value-with-source-name',
    });
    expect(SYSTEM_WIDGETS.find((d) => d.type === 'sys.uptime')!.variants.map((v) => v.value)).toContain('both');
  });

  it('offer the default sensors without live data', () => {
    const values = sensorOptions(NO_DATA).map((o) => o.value);
    for (const k of DEFAULT_SENSORS) expect(values).toContain(k);
  });
});

const thread = (id: number, type: 'P' | 'E', owner: string): CpuThread => ({ id, type, owner, core: id >> 1, usage: id * 5, freqMhz: 3000, maxMhz: 5000, temp: 50 });

describe('sys.cores grouping', () => {
  const threads = [thread(0, 'P', 'Host'), thread(1, 'P', 'Host'), thread(2, 'P', 'VM Win'), thread(3, 'E', 'Host'), thread(4, 'E', 'Host')];
  it('splits P/E rows and groups consecutive owners', () => {
    const rows = buildRows(threads, true, true);
    expect(rows.map((r) => r.type)).toEqual(['P', 'E']);
    expect(rows[0].groups.map((g) => [g.owner, g.threads.length])).toEqual([
      ['Host', 2],
      ['VM Win', 1],
    ]);
  });
  it('one row and one group without split and grouping', () => {
    const rows = buildRows(threads, false, false);
    expect(rows).toHaveLength(1);
    expect(rows[0].groups).toHaveLength(1);
    expect(rows[0].groups[0].threads).toHaveLength(5);
  });
});

describe('sys.temp sensors', () => {
  const sensors: Sensor[] = [
    { id: 'coretemp.pkg', chip: 'coretemp', label: 'Package', kind: 'cpu', value: 54 },
    { id: 'nct.b1', chip: 'nct', label: 'Mainboard 1', kind: 'board', value: 38 },
    { id: 'nct.b2', chip: 'nct', label: 'Mainboard 2', kind: 'board', value: 41 },
  ];
  const disks = [
    { name: 'disk1', kind: 'hdd', temp: 36 },
    { name: 'cache', kind: 'nvme', temp: 48 },
  ] as Disk[];
  it('resolves the automatic entries and their history keys', () => {
    const rows = resolveSensors(['cpu', 'disk.max', 'board.max', 'disk:disk1', 'gone'], sensors, disks);
    expect(rows.map((r) => [r.value, r.hist])).toEqual([
      [54, 'cpu.temp'],
      [48, 'disk.cache.temp'],
      [41, 'temp.nct.b2'],
      [36, 'disk.disk1.temp'],
      [null, 'temp.gone'],
    ]);
    expect(rows[4].missing).toBe(true);
  });
});

describe('sys.uptime long format', () => {
  it('names up to three units', () => {
    expect(longDuration(3 * 86400 + 4 * 3600 + 12 * 60)).toBe('3 days 4 hours 12 minutes');
    expect(longDuration(3600 + 60)).toBe('1 hour 1 minute');
    expect(longDuration(42)).toBe('42 seconds');
    expect(longDuration(null)).toBe('–');
  });
});
