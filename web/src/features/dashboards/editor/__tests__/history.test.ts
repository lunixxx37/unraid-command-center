import { describe, expect, it } from 'vitest';
import { lookup } from '../../__tests__/fixtures';
import { newDoc, newWidget } from '../../model/defaults';
import type { DashboardDoc } from '../../model/types';
import { COALESCE_MS, GESTURE_MARK, HISTORY_LIMIT, deepEqual, emptyHistory, record, redo, redoName, undo, undoName, type HistoryState } from '../history';
import { moveBy, updateDesign } from '../ops';

function base(): { doc: DashboardDoc; id: string } {
  const doc = newDoc();
  const w = newWidget('sys.cpu');
  doc.sections[0].items = [w];
  doc.layouts.desktop = { [w.id]: { x: 0, y: 0, w: 3, h: 2 } };
  doc.autoArrange = false;
  return { doc, id: w.id };
}

/** Apply a change and record it, like the store does. */
function step(h: HistoryState, doc: DashboardDoc, next: DashboardDoc, name: string, opts: { coalesceKey?: string; now?: number } = {}) {
  return { h: record(h, { doc, selection: [] }, name, opts), doc: next };
}

describe('history', () => {
  it('undo and redo travel between documents and keep names', () => {
    const { doc, id } = base();
    let h = emptyHistory();
    const a = moveBy(doc, [id], 1, 0, { lookup, device: 'desktop' });
    ({ h } = step(h, doc, a, 'Move'));
    expect(undoName(h)).toBe('Move');
    expect(redoName(h)).toBeNull();
    const u = undo(h, { doc: a, selection: [id] })!;
    expect(u.doc).toBe(doc);
    expect(u.name).toBe('Move');
    expect(redoName(u.history)).toBe('Move');
    expect(undo(u.history, { doc: u.doc, selection: [] })).toBeNull();
    const r = redo(u.history, { doc: u.doc, selection: [] })!;
    expect(r.doc).toBe(a);
    expect(r.selection).toEqual([id]);
    expect(undoName(r.history)).toBe('Move');
    expect(redo(r.history, { doc: r.doc, selection: [] })).toBeNull();
  });

  it('a new change clears the redo steps', () => {
    const { doc } = base();
    let h = emptyHistory();
    const a = updateDesign(doc, { radius: 2 });
    ({ h } = step(h, doc, a, 'Radius'));
    const u = undo(h, { doc: a, selection: [] })!;
    const b = updateDesign(u.doc, { gap: 8 });
    const h2 = record(u.history, { doc: u.doc, selection: [] }, 'Gap');
    expect(h2.future).toEqual([]);
    expect(undo(h2, { doc: b, selection: [] })!.doc).toBe(doc);
  });

  it('coalesces continuous input with the same key within 500 ms', () => {
    const { doc } = base();
    let h = emptyHistory();
    let cur = doc;
    for (let i = 1; i <= 5; i++) {
      const next = updateDesign(cur, { radius: i });
      h = record(h, { doc: cur, selection: [] }, 'Change radius', { coalesceKey: 'radius', now: 1000 + i * 100 });
      cur = next;
    }
    expect(h.past).toHaveLength(1);
    expect(undo(h, { doc: cur, selection: [] })!.doc).toBe(doc);
  });

  it('does not coalesce after 500 ms of rest or with another key', () => {
    const { doc } = base();
    let h = emptyHistory();
    h = record(h, { doc, selection: [] }, 'A', { coalesceKey: 'radius', now: 1000 });
    h = record(h, { doc, selection: [] }, 'A', { coalesceKey: 'radius', now: 1000 + COALESCE_MS });
    expect(h.past).toHaveLength(2);
    h = record(h, { doc, selection: [] }, 'B', { coalesceKey: 'gap', now: 1600 });
    expect(h.past).toHaveLength(3);
    h = record(h, { doc, selection: [] }, 'C', { now: 1700 });
    h = record(h, { doc, selection: [] }, 'C', { now: 1750 });
    expect(h.past).toHaveLength(5);
  });

  it('coalesces one pointer gesture regardless of pauses, but not two gestures', () => {
    const { doc } = base();
    const g1 = `bg:focus:1${GESTURE_MARK}`;
    let h = record(emptyHistory(), { doc, selection: [] }, 'Move', { coalesceKey: g1, now: 1000 });
    // the pointer rests for 2 s mid-drag, then moves on
    h = record(h, { doc, selection: [] }, 'Move', { coalesceKey: g1, now: 3000 });
    h = record(h, { doc, selection: [] }, 'Move', { coalesceKey: g1, now: 9000 });
    expect(h.past).toHaveLength(1);
    // the next drag has a fresh key: a new step even right away
    h = record(h, { doc, selection: [] }, 'Move', { coalesceKey: `bg:focus:2${GESTURE_MARK}`, now: 9010 });
    expect(h.past).toHaveLength(2);
  });

  it('undo breaks coalescing', () => {
    const { doc } = base();
    let h = record(emptyHistory(), { doc, selection: [] }, 'A', { coalesceKey: 'k', now: 1000 });
    h = undo(h, { doc, selection: [] })!.history;
    h = record(h, { doc, selection: [] }, 'A', { coalesceKey: 'k', now: 1100 });
    expect(h.past).toHaveLength(1);
    expect(h.future).toHaveLength(0);
  });

  it('keeps at least 100 steps and drops the oldest', () => {
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(100);
    const { doc } = base();
    let h = emptyHistory();
    const docs: DashboardDoc[] = [];
    let cur = doc;
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      docs.push(cur);
      const next = updateDesign(cur, { gap: (i % 8) * 4, radius: i % 25 });
      h = record(h, { doc: cur, selection: [] }, `Step ${i}`, { now: i * 1000 });
      cur = next;
    }
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0].name).toBe('Step 20');
    expect(h.past[0].doc).toBe(docs[20]);
  });

  it('steps share unchanged branches (structural sharing)', () => {
    const { doc, id } = base();
    let h = emptyHistory();
    let cur = doc;
    for (let i = 0; i < 5; i++) {
      const next = moveBy(cur, [id], 1, 0, { lookup, device: 'desktop' });
      h = record(h, { doc: cur, selection: [] }, 'Move', { now: i * 1000 });
      cur = next;
    }
    for (const s of h.past) {
      expect(s.doc.design).toBe(doc.design);
      expect(s.doc.sections).toBe(doc.sections);
      expect(s.doc.presentation).toBe(doc.presentation);
    }
    expect(cur.design).toBe(doc.design);
  });

  it('deepEqual ignores key order and undefined keys', () => {
    expect(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, x: undefined }, { a: 1 })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual([1], { 0: 1 })).toBe(false);
    expect(deepEqual(null, {})).toBe(false);
    const { doc } = base();
    expect(deepEqual(doc, structuredClone(doc))).toBe(true);
    expect(deepEqual(doc, updateDesign(doc, { radius: 1 }))).toBe(false);
  });
});
