// @vitest-environment jsdom
// Widget definitions of the Docker category (spec §7.8) and the container helpers.
import { describe, expect, it } from 'vitest';
import type { Container } from '@/shell/types';
import { DOCKER_WIDGETS } from '../index';
import { chooseContainers, containerKeys, readPick, readSort } from '../shared';
import { checkDefs, checkTemplates } from '../../geo/__tests__/checkDefs';

const TYPES = ['dkr.overview', 'dkr.running', 'dkr.cpu', 'dkr.ram', 'dkr.net', 'dkr.status'];

const ctr = (name: string, cpu: number | null, state = 'running'): Container => ({ name, cpu, state, id: name, health: null, exitCode: null, oomKilled: false } as unknown as Container);

describe('docker widget definitions', () => {
  it('cover the catalogue §7.8 exactly', () => {
    expect(DOCKER_WIDGETS.map((d) => d.type).sort()).toEqual([...TYPES].sort());
  });
  it('are valid (ids, sizes, variants, defaults)', () => {
    checkDefs(DOCKER_WIDGETS, 'docker', ['dkr.']);
  });
  it('know every variant and settings key the templates use', () => {
    expect(checkTemplates(DOCKER_WIDGETS)).toBeGreaterThan(0);
  });
  it('use the template variant ids', () => {
    const v = (t: string) => DOCKER_WIDGETS.find((d) => d.type === t)!.variants.map((x) => x.value);
    expect(v('dkr.status')).toContain('problems-only');
    expect(v('dkr.cpu')).toContain('lines-top-5');
    expect(v('dkr.overview')).toContain('count-only');
  });
  it('offer no actions on containers (read-only settings only)', () => {
    for (const d of DOCKER_WIDGETS) for (const s of d.settings) expect(s.key).not.toMatch(/start|stop|restart|action/i);
  });
});

describe('container helpers', () => {
  it('choose the top containers or the selected ones in stored order', () => {
    const list = [ctr('a', 1), ctr('b', 5), ctr('c', null)];
    expect(chooseContainers(list, {}, (c) => c.cpu).map((c) => c.name)).toEqual(['b', 'a', 'c']);
    expect(chooseContainers(list, { pick: 'selected', containers: ['c', 'x', 'a'] }, (c) => c.cpu).map((c) => c.name)).toEqual(['c', 'a']);
    expect(readPick({ pick: 'selected', containers: [] }).pick).toBe('auto');
  });
  it('names that break the history key rule have no history (§6.6)', () => {
    const r = containerKeys(['plex', 'bad name café'], ['cpu']);
    expect(r.keys).toEqual(['ctr.plex.cpu']);
    expect(r.noHistory).toEqual(['bad name café']);
  });
  it('sort accepts the template value and aliases', () => {
    expect(readSort('cpu')).toBe('cpu');
    expect(readSort('ram')).toBe('mem');
    expect(readSort('bogus')).toBe('cpu');
  });
});
