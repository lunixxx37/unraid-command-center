// Shared live tail of 1 h histories (PERF-6): appended once per payload, merged once per version, trimmed
// against a new base.
import { describe, expect, it } from 'vitest';
import { appendTail, mergeTail } from '../history';

const newTail = () => ({ refs: 1, lastTs: 0, pts: {}, version: 0, listeners: new Set<() => void>(), merged: null, trimmedFor: null });

describe('live tail', () => {
  it('appends a payload once and merges it after the base', () => {
    const now = 10_000_000;
    const tl = newTail();
    const base = { series: { a: { avg: [[now - 4000, 1]], max: [[now - 4000, 2]] } }, step: 2000, since: null } as Parameters<typeof mergeTail>[1];
    expect(appendTail(tl, ['a'], now - 2000, { a: 5 }, now)).toBe(true);
    // a second reader seeing the same payload adds nothing
    expect(appendTail(tl, ['a'], now - 2000, { a: 5 }, now)).toBe(false);
    const m1 = mergeTail(tl, base, ['a'], now);
    expect(m1.a.avg).toEqual([[now - 4000, 1], [now - 2000, 5]]);
    expect(m1.a.max).toEqual([[now - 4000, 2], [now - 2000, 5]]);
    // memoised per version
    expect(mergeTail(tl, base, ['a'], now)).toBe(m1);
    appendTail(tl, ['a'], now, { a: 6 }, now);
    expect(mergeTail(tl, base, ['a'], now)).not.toBe(m1);
  });

  it('drops tail points a new base already covers', () => {
    const now = 10_000_000;
    const tl = newTail();
    appendTail(tl, ['a'], now - 2000, { a: 5 }, now);
    appendTail(tl, ['a'], now, { a: 6 }, now);
    const base = { series: { a: { avg: [[now - 2000, 5]], max: [[now - 2000, 5]] } }, step: 2000, since: null } as Parameters<typeof mergeTail>[1];
    const m = mergeTail(tl, base, ['a'], now);
    expect(m.a.avg).toEqual([[now - 2000, 5], [now, 6]]);
    expect((tl.pts as Record<string, unknown[]>).a).toHaveLength(1);
  });
});
