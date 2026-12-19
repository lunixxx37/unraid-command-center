// REST contract between web and server for Custom Dashboards (CONTRACT FILE).
// All routes are under /api, require a session, non-GET requires x-csrf-token (handled by lib/api.ts).
// Storage is per user. Server module: server/src/dashboards/.

import type { DashboardDoc, DashboardMeta, DashboardPrefs } from './model/types';

/** GET /api/dashboards/summary → for the shell (nav dot, palette) and the 30 s revision poll. No documents. */
export interface SummaryResp { items: (DashboardMeta & { widgets: number })[] }

/** GET /api/dashboards → management screen: metadata + saved document (for blueprint and counts). */
export interface ListResp { items: (DashboardMeta & { saved: DashboardDoc })[] }

/** GET /api/dashboards/:id */
export interface GetResp { meta: DashboardMeta; saved: DashboardDoc; draft: DashboardDoc | null }

/** POST /api/dashboards  (create, duplicate, import, template). Client generates id (d_ + 24 hex). Name made unique by server ("Name 2"). bodyLimit 256 KiB. */
export interface CreateReq { id: string; name: string; doc: DashboardDoc; template?: string | null; cause?: 'new' | 'template' | 'duplicate' | 'import' }
export interface CreateResp { meta: DashboardMeta }

/** PUT /api/dashboards/:id/draft  bodyLimit 256 KiB. 409 { error:'conflict', meta } if baseDraftRev ≠ current draftRev (another browser stored a draft) unless force. */
export interface DraftReq { doc: DashboardDoc; baseSavedRev: number; baseDraftRev: number; force?: boolean }
export interface DraftResp { meta: DashboardMeta }

/** DELETE /api/dashboards/:id/draft → discard draft. Returns { meta, draft } where draft is the removed doc (for undo toast). */
export interface DiscardResp { meta: DashboardMeta; draft: DashboardDoc | null }

/** POST /api/dashboards/:id/save  bodyLimit 256 KiB. Draft becomes saved; version entry created; draft cleared.
 *  409 { error:'conflict', meta } if baseSavedRev ≠ current savedRev unless force. */
export interface SaveReq { doc: DashboardDoc; baseSavedRev: number; force?: boolean; cause?: string }
export interface SaveResp { meta: DashboardMeta }

/** PATCH /api/dashboards/:id  rename / set default / reorder. */
export interface PatchReq { name?: string; isDefault?: boolean }
export interface PatchResp { meta: DashboardMeta }

/** DELETE /api/dashboards/:id → soft delete (purged after 7 days by maintain()). POST /api/dashboards/:id/restore undoes it. */
export interface DeleteResp { ok: true }

/** GET /api/dashboards/:id/versions → newest first, max 10 */
export interface VersionsResp { items: { id: number; savedAt: number; rev: number; widgets: number; cause: string | null }[] }
/** GET /api/dashboards/:id/versions/:vid */
export interface VersionResp { doc: DashboardDoc; savedAt: number; rev: number }

/** POST /api/dashboards/assets  body { dataUrl } (JPEG/PNG/WebP, ≤ 1 MiB data-URL), bodyLimit 1 MiB + 64 KiB.
 *  Server checks the file signature, stores by sha256 of the bytes. GET /api/dashboards/assets/:hash serves it
 *  (content type from signature, nosniff, immutable cache). */
export interface AssetReq { dataUrl: string }
export interface AssetResp { hash: string; bytes: number; type: 'image/jpeg' | 'image/png' | 'image/webp' }

/** GET/PUT /api/dashboards/prefs */
export type PrefsResp = DashboardPrefs;

/** Error body of 4xx: { error: string; message?: string; meta?: DashboardMeta; issues?: { path: string; message: string }[] } */
export interface ApiErrorBody { error: string; message?: string; meta?: DashboardMeta; issues?: { path: string; message: string }[] }
