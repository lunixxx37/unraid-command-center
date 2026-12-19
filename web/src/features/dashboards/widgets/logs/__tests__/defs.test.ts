// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { LogRow } from '@/shell/types';
import type { AvailabilityInput } from '../../types';
import { checkDefs, checkTemplates } from '../../general/__tests__/defsCheck';
import { LOG_WIDGETS } from '../index';
import { anySourceAvailability, backfillPath, groupRepeats, LOG_SOURCES, makeFilter, mergeRows, rowPasses } from '../shared';

const TYPES = ['log.stream', 'log.events', 'log.critical', 'log.warnings', 'log.timeline'];
const byType = (t: string) => LOG_WIDGETS.find((w) => w.type === t)!;

const row = (id: number, p: Partial<LogRow> = {}): LogRow => ({
  id,
  ts: 1_000 + id,
  lastTs: 1_000 + id,
  source: 'syslog',
  category: 'system',
  severity: 1,
  sev: 'INFO',
  host: null,
  app: 'kernel',
  message: `message ${id}`,
  count: 1,
  anomaly: 0,
  meta: null,
  ...p,
});

describe('Logs & Events widget definitions (§7.9)', () => {
  it('follow the catalogue and the definition rules', () => {
    checkDefs(LOG_WIDGETS, 'logs', TYPES);
  });

  it('match the variant ids and setting keys of the templates', () => {
    expect(checkTemplates(LOG_WIDGETS)).toBeGreaterThanOrEqual(6);
  });

  it('use the variant ids and keys MODEL relies on', () => {
    expect(byType('log.events').variants.map((v) => v.value)).toEqual(['event-list', 'compact']);
    expect(byType('log.stream').settings.find((s) => s.key === 'minSeverity')).toBeDefined();
    expect(byType('log.events').settings.find((s) => s.key === 'kinds')?.default).toEqual(['alerts', 'containers', 'security', 'logs']);
  });

  it('history widgets offer the log ranges', () => {
    for (const t of ['log.critical', 'log.warnings', 'log.timeline']) expect(byType(t).ranges).toEqual(['1h', '6h', '24h', '7d', '30d']);
    expect(byType('log.stream').ranges).toBeUndefined();
  });
});

describe('availability', () => {
  const input = (sources: AvailabilityInput['sources'], settings: Record<string, unknown> = {}): AvailabilityInput => ({ sources, latest: () => undefined, settings, variant: '' });
  const rule = anySourceAvailability(LOG_SOURCES);
  it('is available when any log source delivers, also if the firewall log is missing', () => {
    expect(rule(input([{ id: 'logs.syslog', state: 'error', label: '' }, { id: 'logs.docker', state: 'ok', label: '' }, { id: 'logs.firewall', state: 'unavailable', label: '' }])).state).toBe('available');
  });
  it('checks while sources start and is unavailable without any', () => {
    expect(rule(input([{ id: 'logs.syslog', state: 'pending', label: '' }])).state).toBe('checking');
    expect(rule(input([])).state).toBe('unavailable');
  });
  it('Recent Events are limited while container events are selected', () => {
    const ok = [{ id: 'logs.syslog', state: 'ok' as const, label: '' }];
    expect(byType('log.events').availability!(input(ok, { kinds: ['alerts', 'containers'] }))?.state).toBe('limited');
    expect(byType('log.events').availability!(input(ok, { kinds: ['alerts'] }))?.state).toBe('available');
  });
});

describe('client-side log filtering (several streams side by side)', () => {
  it('filters by severity, category, source and words', () => {
    const fl = makeFilter({ minSeverity: 'warning', categories: ['docker'], sources: ['docker'], text: 'Exit CODE' });
    expect(rowPasses(row(1, { severity: 3, sev: 'ERROR', category: 'docker', source: 'docker', message: 'container exit code 1' }), fl)).toBe(true);
    expect(rowPasses(row(2, { severity: 1, category: 'docker', source: 'docker', message: 'exit code 1' }), fl)).toBe(false);
    expect(rowPasses(row(3, { severity: 3, category: 'system', source: 'docker', message: 'exit code 1' }), fl)).toBe(false);
    expect(rowPasses(row(4, { severity: 3, category: 'docker', source: 'docker', message: 'exit' }), fl)).toBe(false);
  });

  it('ignores unknown stored categories and sources', () => {
    const fl = makeFilter({ categories: ['nope', 7], sources: 'docker' });
    expect(fl.cats).toEqual([]);
    expect(fl.sources).toEqual([]);
    expect(fl.minSev).toBe(1);
  });

  it('builds a stable backfill path', () => {
    const a = backfillPath(makeFilter({ minSeverity: 'error', categories: ['ssh', 'auth'] }), 150, '');
    const b = backfillPath(makeFilter({ minSeverity: 'error', categories: ['auth', 'ssh'] }), 150, '');
    expect(a).toBe(b);
    expect(a).toBe('/logs?limit=150&minSev=3&cat=auth%2Cssh');
  });

  it('merges re-sent rows by id and keeps the higher count', () => {
    const merged = mergeRows([row(1), row(2)], [row(2, { count: 4, lastTs: 5000 }), row(3)], 10);
    expect(merged.map((r) => r.id)).toEqual([2, 3, 1]);
    expect(merged[0].count).toBe(4);
    expect(mergeRows([row(1), row(2), row(3)], [], 2).map((r) => r.id)).toEqual([3, 2]);
  });

  it('groups consecutive similar rows only when asked', () => {
    const rows = [row(1, { message: 'retry 1 of 5' }), row(2, { message: 'retry 2 of 5' }), row(3, { message: 'done' })];
    expect(groupRepeats(rows, true).map((s) => s.count)).toEqual([2, 1]);
    expect(groupRepeats(rows, false).length).toBe(3);
  });
});