// @vitest-environment jsdom
// DashChart data gaps (browser QA): a 24 h history with 1-minute points from 22:56 to 00:13 and again from 15:30
// to 15:43 drew one straight line from 00:13 to 15:30. The history API sends no points (and no nulls) for missing
// time, so the chart has to break the line itself and hatch the gap.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Pt } from '../../../data/history';

let captured: { series: Record<string, unknown>[] } | null = null;
vi.mock('@/components/ui/charts', async (orig) => ({
  ...(await orig<typeof import('@/components/ui/charts')>()),
  hatchPattern: () => 'hatch',
  useEChart: (option: { series: Record<string, unknown>[] }) => {
    captured = option;
    return { ref: { current: null }, chart: { current: null } };
  },
}));

const MIN = 60_000;
const at = (h: number, m: number) => Date.UTC(2026, 11, h >= 22 ? 18 : 19, h, m);

/** 1-minute points from..to (inclusive) */
function minutes(from: number, to: number, v = 5): Pt[] {
  const out: Pt[] = [];
  for (let t = from; t <= to; t += MIN) out.push([t, v]);
  return out;
}

const QA: Pt[] = [...minutes(at(22, 56), at(0, 13)), ...minutes(at(15, 30), at(15, 43), 7)];

describe('findGaps', () => {
  it('finds the gap between 00:13 and 15:30 at a 1-minute step', async () => {
    const { findGaps } = await import('../chart');
    expect(findGaps(QA, MIN)).toEqual([[at(0, 13), at(15, 30)]]);
  });
  it('adds the missing window start when not live', async () => {
    const { findGaps } = await import('../chart');
    const start = at(15, 43) - 86_400_000;
    expect(findGaps(QA, MIN, start)).toEqual([
      [start, at(22, 56)],
      [at(0, 13), at(15, 30)],
    ]);
  });
  it('ignores short pauses and needs a step', async () => {
    const { findGaps } = await import('../chart');
    const pts: Pt[] = [...minutes(at(1, 0), at(1, 10)), ...minutes(at(1, 13), at(1, 20))];
    expect(findGaps(pts, MIN)).toEqual([]);
    expect(findGaps(QA, undefined)).toEqual([]);
  });
  it('ignores null values when measuring gaps', async () => {
    const { findGaps } = await import('../chart');
    const pts: Pt[] = [...minutes(at(1, 0), at(1, 5)), [at(1, 6), null], [at(1, 7), null], ...minutes(at(1, 30), at(1, 35))];
    expect(findGaps(pts, MIN)).toEqual([[at(1, 5), at(1, 30)]]);
  });
  it('sees no gap where 1-minute averages hand over to 2 s raw values (1 h after a restart)', async () => {
    const { findGaps } = await import('../chart');
    const older = minutes(at(1, 0), at(1, 20));
    const raw: Pt[] = [];
    for (let t = at(1, 21) + 30_000; t < at(1, 25); t += 2000) raw.push([t, 4]);
    expect(findGaps([...older, ...raw], 2000)).toEqual([]);
    // a real pause in the raw values is still a gap
    const paused = [...raw.slice(0, 20), ...raw.slice(40)];
    expect(findGaps(paused, 2000)).toEqual([[raw[19][0], raw[40][0]]]);
  });
});

describe('breakGaps', () => {
  it('inserts one null inside the gap so the line breaks', async () => {
    const { breakGaps } = await import('../chart');
    const out = breakGaps(QA, MIN);
    expect(out.length).toBe(QA.length + 1);
    const i = out.findIndex((p) => p[1] === null);
    expect(out[i - 1][0]).toBe(at(0, 13));
    expect(out[i + 1][0]).toBe(at(15, 30));
    expect(out[i][0]).toBeGreaterThan(at(0, 13));
    expect(out[i][0]).toBeLessThan(at(15, 30));
    // order is kept
    for (let k = 1; k < out.length; k++) expect(out[k][0]).toBeGreaterThan(out[k - 1][0]);
  });
  it('returns the same array when there is no gap', async () => {
    const { breakGaps } = await import('../chart');
    const pts = minutes(at(1, 0), at(2, 0));
    expect(breakGaps(pts, MIN)).toBe(pts);
  });
  it('does not add a null where the data already has one', async () => {
    const { breakGaps } = await import('../chart');
    const pts: Pt[] = [...minutes(at(1, 0), at(1, 5)), [at(1, 6), null], ...minutes(at(1, 30), at(1, 35))];
    expect(breakGaps(pts, MIN).filter((p) => p[1] === null)).toHaveLength(1);
  });
});

describe('DashChart with a gap', () => {
  let React: typeof import('react');
  let client: typeof import('react-dom/client');
  beforeAll(async () => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.IS_REACT_ACT_ENVIRONMENT = true;
    class Obs {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    g.ResizeObserver ??= Obs;
    g.IntersectionObserver ??= Obs;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(15, 43) + 20_000);
    React = await import('react');
    client = await import('react-dom/client');
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it('breaks every series in the gap and hatches it on the main series', async () => {
    const { DashChart } = await import('../chart');
    const tx: Pt[] = QA.map(([t, v]) => [t, v === null ? null : v / 2]);
    const el = document.createElement('div');
    const root = client.createRoot(el);
    await React.act(async () => {
      root.render(
        React.createElement(DashChart, {
          series: [
            { key: 'rx', name: 'Download', data: QA, main: true },
            { key: 'tx', name: 'Upload', data: tx, negative: true },
          ],
          range: '24h',
          settings: {},
          mirrored: true,
          stepMs: MIN,
          format: (v: number | null) => String(v),
        }),
      );
    });
    const opt = captured!;
    const [rx, txs] = opt.series as { data: Pt[]; markArea?: { data: { xAxis: number }[][] } }[];
    for (const s of [rx, txs]) {
      const nulls = s.data.filter((p) => p[1] === null);
      expect(nulls).toHaveLength(1);
      expect(nulls[0][0]).toBeGreaterThan(at(0, 13));
      expect(nulls[0][0]).toBeLessThan(at(15, 30));
    }
    // upload is drawn below the zero line, the null stays null
    expect(txs.data.every((p) => p[1] === null || p[1] <= 0)).toBe(true);
    const bands = rx.markArea!.data.map(([a, b]) => [a.xAxis, b.xAxis]);
    expect(bands).toContainEqual([at(0, 13), at(15, 30)]);
    // the missing start of the 24 h window is hatched too
    expect(bands[0][1]).toBe(at(22, 56));
    expect(txs.markArea).toBeUndefined();
    await React.act(async () => root.unmount());
  });
});
