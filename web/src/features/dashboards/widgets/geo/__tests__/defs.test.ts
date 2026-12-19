// @vitest-environment jsdom
// Widget definitions of the Geo & Security category (spec §7.7) and the stream helpers (§6.6).
import { describe, expect, it } from 'vitest';
import { GEO_SECURITY_WIDGETS } from '../index';
import { mergeEvents, readDirection, apiDir, effectivePeriod, GEO_RANGES, SECURITY_RANGES } from '../shared';
import { countryRows } from '../Countries';
import { mergeIncoming } from '../Incoming';
import { mapPoints } from '../GeoMap';
import type { GeoResp } from '@/pages/geo/types';
import { checkDefs, checkTemplates } from './checkDefs';

const TYPES = ['geo.map', 'geo.incoming', 'geo.countries', 'geo.ips', 'sec.events', 'sec.logins'];

describe('geo & security widget definitions', () => {
  it('cover the catalogue §7.7 exactly', () => {
    expect(GEO_SECURITY_WIDGETS.map((d) => d.type).sort()).toEqual([...TYPES].sort());
  });
  it('are valid (ids, sizes, variants, defaults)', () => {
    checkDefs(GEO_SECURITY_WIDGETS, 'geo-security', ['geo.', 'sec.']);
  });
  it('know every variant and settings key the templates use', () => {
    expect(checkTemplates(GEO_SECURITY_WIDGETS)).toBeGreaterThan(0);
  });
  it('use the variant ids of the templates and the §6.5 setting values', () => {
    const get = (t: string) => GEO_SECURITY_WIDGETS.find((d) => d.type === t)!;
    expect(get('geo.map').variants.map((v) => v.value)).toEqual(['compact', 'full']);
    expect(get('sec.events').variants[0].value).toBe('event-list');
    expect(get('sec.logins').variants.map((v) => v.value)).toContain('bars-per-hour');
    const dir = get('geo.map').settings.find((s) => s.key === 'direction')!;
    expect(dir.control.kind === 'segmented' && dir.control.options.map((o) => o.value)).toEqual(['inbound', 'outbound', 'both']);
    const basis = get('geo.ips').settings.find((s) => s.key === 'basis')!;
    expect(basis.control.kind === 'segmented' && basis.control.options.map((o) => o.value)).toEqual(['proxy', 'conspicuous']);
    expect(get('geo.map').ranges).toEqual(GEO_RANGES);
    expect(get('sec.events').ranges).toEqual(SECURITY_RANGES);
  });
  it('geo.ips "conspicuous" depends on the security source only', () => {
    const def = GEO_SECURITY_WIDGETS.find((d) => d.type === 'geo.ips')!;
    const latest = () => undefined;
    const ok = def.availability!({ sources: [{ id: 'security', state: 'ok', label: 'x' }], latest, settings: { basis: 'conspicuous' }, variant: 'list' });
    expect(ok?.state).toBe('available');
    const na = def.availability!({ sources: [{ id: 'security', state: 'unavailable', label: 'x', reason: 'r' }], latest, settings: { basis: 'conspicuous' }, variant: 'list' });
    expect(na?.state).toBe('unavailable');
    expect(def.availability!({ sources: [], latest, settings: { basis: 'proxy' }, variant: 'list' })).toBeUndefined();
  });
});

describe('helpers', () => {
  it('direction values map to the API', () => {
    expect(apiDir(readDirection('inbound'))).toBe('in');
    expect(apiDir(readDirection('outbound'))).toBe('out');
    expect(apiDir(readDirection('both'))).toBe('both');
    expect(apiDir(readDirection('out'))).toBe('out');
    expect(apiDir(readDirection(undefined))).toBe('in');
  });
  it('period: own fixed period, else the frame range, else the nearest supported one', () => {
    expect(effectivePeriod({ period: '7d' }, '24h', GEO_RANGES)).toBe('7d');
    expect(effectivePeriod({ period: 'dashboard' }, '1h', GEO_RANGES)).toBe('1h');
    expect(effectivePeriod({ period: 'dashboard' }, '6h', GEO_RANGES)).toBe('24h');
    expect(effectivePeriod({}, '1h', SECURITY_RANGES)).toBe('24h');
    expect(effectivePeriod({ period: '30d' }, '24h', SECURITY_RANGES)).toBe('24h');
  });
  it('security events are de-duplicated by (time, kind, address), newest first', () => {
    const a = { ts: 1000, kind: 'scanner', ip: '1.2.3.4', detail: 'x', level: 'warn' as const };
    const b = { ts: 2000, kind: 'login_failed', ip: '5.6.7.8', detail: 'y', level: 'warn' as const };
    const replay = { ...b, detail: 'y (replayed)' };
    const out = mergeEvents([a, b], [replay, b]);
    expect(out.map((e) => e.ts)).toEqual([2000, 1000]);
    // same time and address but another kind is a different event
    expect(mergeEvents([a], [{ ...a, kind: 'auth_4xx' }])).toHaveLength(2);
  });
  it('incoming rows merge backfill and live without duplicates and filter kinds', () => {
    const d = { recent: [{ ts: 10, ip: '1.1.1.1', kind: 'http', host: 'h', method: 'GET', path: '/', status: 200, city: null, country: 'X', cc: 'XX', acc: 2 }, { ts: 9, ip: '2.2.2.2', kind: 'tunnel', host: null, method: null, path: null, status: null, city: null, country: null, cc: null, acc: null }] } as unknown as GeoResp;
    const live = [{ ts: 10, ip: '1.1.1.1', kind: 'http' as const, host: 'h', path: '/', port: null, city: null, country: 'X', cc: 'XX', acc: 2 }];
    expect(mergeIncoming(d, live, new Set(['http', 'tunnel', 'direct']))).toHaveLength(2);
    expect(mergeIncoming(d, live, new Set(['tunnel'])).map((r) => r.kind)).toEqual(['tunnel']);
  });
  it('country rows follow the direction', () => {
    const d = { topCountries: [{ cc: 'DE', country: 'Germany', http: 5, direct: 1 }, { cc: 'US', country: 'United States', http: 9, direct: 0 }], outTopCountries: [{ cc: 'NL', country: 'Netherlands', n: 4 }] } as unknown as GeoResp;
    expect(countryRows(d, 'inbound').map((r) => r.cc)).toEqual(['US', 'DE']);
    expect(countryRows(d, 'outbound').map((r) => r.cc)).toEqual(['NL']);
    expect(countryRows(d, 'both')).toHaveLength(3);
  });
  it('the map never places tunnel accesses and honours the markers shown', () => {
    const d = {
      geo: { loaded: true },
      tunnel: 50,
      http: [{ lat: 1, lon: 2, city: 'A', country: 'B', cc: 'BB', acc: 1, n: 3, last: 1, ips: 1 }, { lat: 3, lon: 4, city: null, country: 'C', cc: 'CC', acc: 2, n: 2, last: 1, ips: 1 }],
      direct: [{ lat: 5, lon: 6, city: 'D', country: 'E', cc: 'EE', acc: 1, n: 1, last: 1, ips: 1, sightings: 1, owners: null }],
      outbound: [{ lat: 7, lon: 8, city: 'F', country: 'G', cc: 'GG', acc: 1, n: 1, last: 1, ips: 2, sightings: 1, first: 1, owners: 'x', vpn: 0 }],
    } as unknown as GeoResp;
    const all = new Set(['http', 'direct', 'approx', 'outbound'] as const);
    expect(mapPoints(d, 'inbound', all).map((p) => p.kind).sort()).toEqual(['direct', 'http', 'http']);
    expect(mapPoints(d, 'both', all)).toHaveLength(4);
    expect(mapPoints(d, 'inbound', new Set(['http'] as const))).toHaveLength(1);
    expect(mapPoints({ ...d, geo: { loaded: false } } as unknown as GeoResp, 'both', all)).toHaveLength(0);
  });
});
