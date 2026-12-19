// Local mirror of the editor draft in localStorage (spec §11.2, §11.5): "the mirror is the guarantee that nothing
// is lost". Written when input rests (300 ms after the last change, or on pointer release via flush), never on
// every frame. One key per user and dashboard, so two users of one browser never see each other's drafts.
// The mirror holds the document without image data (the background is an asset reference) plus the revisions it
// is based on, so a later visit can decide whether it is ahead of the server (§11.5 "revisions, not clocks").

import type { DashboardDoc } from '../model/types';

export const MIRROR_PREFIX = 'ucc.cd.draft.';
export const MIRROR_REST_MS = 300;

export interface MirrorRecord {
  v: 1;
  id: string;
  /** dashboard name at the time of writing (for "kept locally" listings) */
  name: string;
  doc: DashboardDoc;
  /** savedRev the draft is based on */
  savedRev: number;
  /** server draftRev the draft was last stored as / based on (0 = no server draft) */
  draftRev: number;
  /** true when this exact document is stored on the server */
  stored: boolean;
  /** ms epoch of the last local change */
  at: number;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Key of a user's mirror of one dashboard: ucc.cd.draft.<user id>.<dashboard id> */
export function mirrorKey(userId: string, id: string): string {
  return `${MIRROR_PREFIX}${encodeURIComponent(userId)}.${id}`;
}

function isRecord(v: unknown): v is MirrorRecord {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return r.v === 1 && typeof r.id === 'string' && !!r.doc && typeof r.doc === 'object' && Number.isSafeInteger(r.savedRev) && Number.isSafeInteger(r.draftRev) && typeof r.stored === 'boolean' && typeof r.at === 'number';
}

export function readMirror(userId: string | null, id: string): MirrorRecord | null {
  const s = storage();
  if (!s || !userId) return null;
  try {
    const raw = s.getItem(mirrorKey(userId, id));
    if (!raw) return null;
    const v = JSON.parse(raw) as unknown;
    return isRecord(v) && v.id === id ? v : null;
  } catch {
    return null;
  }
}

/** Write a mirror; false when storage is unavailable or full. */
export function writeMirror(userId: string | null, rec: MirrorRecord): boolean {
  const s = storage();
  if (!s || !userId) return false;
  try {
    s.setItem(mirrorKey(userId, rec.id), JSON.stringify(rec));
    return true;
  } catch {
    return false;
  }
}

export function removeMirror(userId: string | null, id: string): void {
  const s = storage();
  if (!s || !userId) return;
  try {
    s.removeItem(mirrorKey(userId, id));
  } catch {
    /* ignore */
  }
}

/** Update fields of an existing mirror (e.g. after the draft was stored). */
export function patchMirror(userId: string | null, id: string, patch: Partial<Pick<MirrorRecord, 'savedRev' | 'draftRev' | 'stored' | 'name'>>): void {
  const rec = readMirror(userId, id);
  if (rec) writeMirror(userId, { ...rec, ...patch });
}

/** All mirrors of a user (management screen: drafts kept locally when the list cannot be loaded, §3.4). */
export function listMirrors(userId: string | null): MirrorRecord[] {
  const s = storage();
  if (!s || !userId) return [];
  const prefix = `${MIRROR_PREFIX}${encodeURIComponent(userId)}.`;
  const out: MirrorRecord[] = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const rec = readMirror(userId, k.slice(prefix.length));
      if (rec) out.push(rec);
    }
  } catch {
    /* ignore */
  }
  return out.sort((a, b) => b.at - a.at);
}

/**
 * Debounced writer: `schedule(produce)` writes `produce()` after MIRROR_REST_MS without another schedule;
 * `flush()` writes a pending record now (pointer release, page hide); `cancel()` drops it.
 */
export function createMirrorWriter(delayMs = MIRROR_REST_MS) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: (() => { userId: string | null; rec: MirrorRecord } | null) | null = null;
  const run = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const p = pending;
    pending = null;
    const r = p?.();
    if (r) writeMirror(r.userId, r.rec);
  };
  return {
    schedule(produce: () => { userId: string | null; rec: MirrorRecord } | null) {
      pending = produce;
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, delayMs);
    },
    flush: run,
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
    },
    get pending() {
      return pending !== null;
    },
  };
}

/** Mirrors older than this are dropped when the editor starts (SEC-7); a stored one after a day. */
export const MIRROR_MAX_AGE_MS = 30 * 86400e3;
const STORED_MIRROR_MAX_AGE_MS = 86400e3;

/** Remove a user's mirrors that are stale: stored on the server and older than a day, or older than 30 days. */
export function expireMirrors(userId: string | null, now = Date.now()): number {
  let n = 0;
  for (const rec of listMirrors(userId)) {
    const age = now - rec.at;
    if (age > MIRROR_MAX_AGE_MS || (rec.stored && age > STORED_MIRROR_MAX_AGE_MS)) {
      removeMirror(userId, rec.id);
      n++;
    }
  }
  return n;
}

/**
 * Remove everything the Custom Dashboard keeps in this browser for a user (sign-out, SEC-7): draft mirrors,
 * recent colours and collapsed sections. Layout choices without content (view, sort, panel pins) stay.
 */
export function clearDashboardLocalData(userId: string | null): void {
  const s = storage();
  if (!s) return;
  const prefixes = ['ucc.cd.recent.', 'ucc.cd.collapsed.'];
  if (userId) prefixes.push(`${MIRROR_PREFIX}${encodeURIComponent(userId)}.`);
  try {
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && prefixes.some((p) => k.startsWith(p))) keys.push(k);
    }
    for (const k of keys) s.removeItem(k);
  } catch {
    /* ignore */
  }
}
