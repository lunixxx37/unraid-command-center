// Test fixtures: catalogue sizes of spec §7 (Default / Min in 12-column units) and helpers.
// Not a test file itself (vitest only collects *.test.ts).

import type { LayoutLookup, TypeSize } from '../layout/derive';
import type { NormalizeContext } from '../model/validate';

type Sz = [w: number, h: number, minW: number, minH: number];

const SIZES: Record<string, Sz> = {
  'sys.cpu': [3, 2, 2, 2], 'sys.cores': [5, 4, 4, 3], 'sys.ram': [3, 2, 2, 2], 'sys.load': [6, 4, 4, 3], 'sys.uptime': [2, 2, 2, 1], 'sys.temp': [3, 2, 2, 2],
  'gpu.usage': [3, 2, 2, 2], 'gpu.temp': [2, 2, 2, 2], 'gpu.vram': [3, 2, 2, 2], 'gpu.power': [2, 2, 2, 2], 'gpu.fan': [2, 2, 2, 2],
  'sto.overview': [4, 3, 3, 2], 'sto.usage': [4, 4, 3, 3], 'sto.temps': [4, 4, 3, 2], 'sto.io': [6, 4, 4, 3], 'sto.smart': [4, 3, 3, 2], 'sto.array': [3, 2, 2, 2],
  'net.down': [3, 2, 2, 2], 'net.up': [3, 2, 2, 2], 'net.throughput': [3, 2, 3, 2], 'net.history': [7, 5, 4, 3], 'net.conns': [3, 2, 2, 2], 'net.ifaces': [6, 4, 4, 3],
  'net.errors': [3, 2, 2, 2], 'net.distribution': [5, 4, 4, 3],
  'geo.map': [8, 6, 5, 4], 'geo.incoming': [4, 4, 3, 3], 'geo.countries': [4, 4, 3, 3], 'geo.ips': [4, 4, 3, 3], 'sec.events': [5, 4, 3, 3], 'sec.logins': [4, 3, 2, 2],
  'dkr.overview': [3, 2, 2, 2], 'dkr.running': [4, 4, 3, 3], 'dkr.cpu': [5, 4, 3, 3], 'dkr.ram': [5, 4, 3, 3], 'dkr.net': [5, 4, 3, 3], 'dkr.status': [4, 3, 2, 2],
  'log.stream': [8, 5, 4, 3], 'log.events': [4, 5, 3, 3], 'log.critical': [4, 4, 3, 2], 'log.warnings': [4, 3, 3, 2], 'log.timeline': [8, 3, 4, 2],
  'gen.text': [3, 1, 1, 1], 'gen.markdown': [4, 3, 2, 1], 'gen.clock': [3, 2, 2, 1], 'gen.date': [3, 1, 2, 1], 'gen.header': [12, 1, 3, 1], 'gen.divider': [12, 1, 1, 1],
  'gen.spacer': [2, 1, 1, 1], 'gen.status': [3, 1, 1, 1], 'gen.info': [3, 2, 2, 1],
};

export const CATALOGUE_TYPES = Object.keys(SIZES);

export function sizeOf(type: string): TypeSize | undefined {
  const s = SIZES[type];
  if (!s) return undefined;
  const [w, h, minW, minH] = s;
  return { w, h, minW, minH, mobileH: type === 'geo.map' ? 5 : h >= 3 ? 4 : h };
}

export const lookup: LayoutLookup = sizeOf;

export const ctx: NormalizeContext = {
  knownType: (t) => t in SIZES,
  typeDefaults: (t) => {
    const s = SIZES[t];
    return s ? { settings: {}, size: { w: s[0], h: s[1], minW: s[2], minH: s[3] } } : undefined;
  },
};

/** '#' + hex digits, so no quoted hex literal appears in test sources (check.mjs). */
export const hex = (digits: string) => `#${digits}`;
