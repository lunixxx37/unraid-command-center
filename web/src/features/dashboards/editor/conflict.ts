// Conflict decisions of §11.5 as pure functions over revisions ("revisions, not clocks").
//
// Server semantics (server/src/dashboards/store.ts): savedRev increases with each Save; draftRev increases with
// each stored draft and is reported as 0 while no draft exists. PUT draft returns 409 when baseDraftRev differs
// from the reported draftRev (never because of savedRev); POST save returns 409 when baseSavedRev differs.

import type { DashboardDoc, DashboardMeta } from '../model/types';
import { deepEqual } from './history';
import type { MirrorRecord } from './mirror';

export type ConflictReason = 'saved-elsewhere' | 'draft-elsewhere';

/** Reason of a 409 / of revision drift: a higher savedRev on the server means it was saved elsewhere. */
export function classifyConflict(localSavedRev: number, server: Pick<DashboardMeta, 'savedRev'>): ConflictReason {
  return server.savedRev > localSavedRev ? 'saved-elsewhere' : 'draft-elsewhere';
}

export type OpenDecision =
  /** use the server document (draft ?? saved); a mirror, if any, is obsolete */
  | { kind: 'server' }
  /** the mirror is ahead and nothing else changed: use it and store it */
  | { kind: 'mirror-store' }
  /** the server draft was changed from another browser since the mirror's base: ask (local draft bar) */
  | { kind: 'mirror-vs-draft' }
  /** the dashboard was saved elsewhere after the mirror's base: "Changed elsewhere" with the mirror loaded */
  | { kind: 'mirror-saved-elsewhere' };

/**
 * What to load when the editor opens (§11.5 table). `server` is the server's current document (draft ?? saved).
 */
export function decideOpen(meta: Pick<DashboardMeta, 'savedRev' | 'draftRev'>, server: DashboardDoc, mirror: MirrorRecord | null): OpenDecision {
  if (!mirror || mirror.stored) return { kind: 'server' };
  if (deepEqual(mirror.doc, server)) return { kind: 'server' };
  if (mirror.savedRev < meta.savedRev) return { kind: 'mirror-saved-elsewhere' };
  if (mirror.savedRev === meta.savedRev && mirror.draftRev === meta.draftRev) return { kind: 'mirror-store' };
  return { kind: 'mirror-vs-draft' };
}

/** Revision drift seen in the summary poll / a broadcast while editing: only a newer save is a conflict. */
export function detectRemoteSave(localSavedRev: number, remote: Pick<DashboardMeta, 'savedRev'> | undefined): boolean {
  return !!remote && remote.savedRev > localSavedRev;
}
