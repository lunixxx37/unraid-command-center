// Undo / redo history of the editor (spec §11.2). Pure functions over immutable documents.
//
// - One user action = one step. A step stores the document *before* the action (and the selection at that
//   time) together with the action's name; redo steps store the document that undo replaced.
// - Documents are immutable and produced with structural sharing (editor/ops.ts), so a step keeps only the
//   changed branches; unchanged branches are the same objects in every step.
// - Continuous input with the same coalesce key (slider drag, colour drag, typing) merges into one step as
//   long as consecutive changes are less than COALESCE_MS apart. A key that ends in GESTURE_MARK belongs to one
//   pointer gesture (a drag, one fresh key per gesture) and merges regardless of time, so pausing mid-drag does
//   not split the drag into two steps.
// - At least LIMITS.undoSteps (100) steps are kept; older steps are dropped.

import { LIMITS, type DashboardDoc, type ItemId } from '../model/types';
import type { HistoryStep } from './store-types';

export const COALESCE_MS = 500;
/** Suffix of a coalesce key that stands for one pointer gesture: merges without the COALESCE_MS limit. */
export const GESTURE_MARK = '#gesture';
export const HISTORY_LIMIT: number = LIMITS.undoSteps;

export interface HistoryState {
  past: HistoryStep[];
  future: HistoryStep[];
  /** key and time of the last recorded change, for coalescing */
  coalesce: { key: string; at: number } | null;
}

export interface Snapshot {
  doc: DashboardDoc;
  selection: ItemId[];
}

export function emptyHistory(): HistoryState {
  return { past: [], future: [], coalesce: null };
}

export interface RecordOptions {
  coalesceKey?: string;
  /** ms epoch of the change (injectable for tests) */
  now?: number;
  limit?: number;
}

/**
 * Record a change. `before` is the state before the change. Returns the new history (redo steps are dropped).
 * With a coalesce key equal to the previous change's key and less than COALESCE_MS since that change, no new
 * step is added: the existing step already holds the state before the whole continuous input. Keys ending in
 * GESTURE_MARK merge regardless of the time since the previous change.
 */
export function record(h: HistoryState, before: Snapshot, name: string, opts: RecordOptions = {}): HistoryState {
  const now = opts.now ?? Date.now();
  const key = opts.coalesceKey;
  if (key && h.coalesce && h.coalesce.key === key && (key.endsWith(GESTURE_MARK) || now - h.coalesce.at < COALESCE_MS) && h.past.length > 0) {
    return { past: h.past, future: h.future.length ? [] : h.future, coalesce: { key, at: now } };
  }
  const limit = Math.max(1, opts.limit ?? HISTORY_LIMIT);
  const step: HistoryStep = { name, doc: before.doc, selection: before.selection };
  const past = h.past.length >= limit ? [...h.past.slice(h.past.length - limit + 1), step] : [...h.past, step];
  return { past, future: [], coalesce: key ? { key, at: now } : null };
}

export interface Travel {
  history: HistoryState;
  doc: DashboardDoc;
  selection: ItemId[];
  /** name of the step that was undone / redone */
  name: string;
}

/** Undo the last step; null when there is nothing to undo. */
export function undo(h: HistoryState, current: Snapshot): Travel | null {
  const step = h.past[h.past.length - 1];
  if (!step) return null;
  return {
    history: { past: h.past.slice(0, -1), future: [...h.future, { name: step.name, doc: current.doc, selection: current.selection }], coalesce: null },
    doc: step.doc,
    selection: step.selection,
    name: step.name,
  };
}

/** Redo the last undone step; null when there is nothing to redo. */
export function redo(h: HistoryState, current: Snapshot): Travel | null {
  const step = h.future[h.future.length - 1];
  if (!step) return null;
  return {
    history: { past: [...h.past, { name: step.name, doc: current.doc, selection: current.selection }], future: h.future.slice(0, -1), coalesce: null },
    doc: step.doc,
    selection: step.selection,
    name: step.name,
  };
}

/** Name of the step Undo would revert ("Undo: <step>"), or null. */
export function undoName(h: Pick<HistoryState, 'past'>): string | null {
  return h.past[h.past.length - 1]?.name ?? null;
}

/** Name of the step Redo would apply, or null. */
export function redoName(h: Pick<HistoryState, 'future'>): string | null {
  return h.future[h.future.length - 1]?.name ?? null;
}

/**
 * Structural deep equality of JSON-like values. Identical references short-circuit, so comparing two
 * structurally shared documents only walks the branches that differ. Object key order is ignored.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    if (a.length !== bb.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], bb[i])) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  // undefined-valued keys are equivalent to missing keys (JSON semantics)
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(bo, k)) return false;
    if (!deepEqual(ao[k], bo[k])) return false;
  }
  return true;
}
