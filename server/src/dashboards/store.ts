// Persistence of Custom Dashboards (spec §2.3, §3.3, §11). All functions are scoped to one user and expect
// documents that already passed validateDoc().
//
// Revisions (§11.5):
// - saved_rev increases with each Save (create = 1).
// - draft_rev is an internal counter that only ever increases, so a new draft never reuses a number of an
//   earlier one (no ABA problem between browsers). The API reports draftRev = 0 while no draft exists, as the
//   contract says ("0 = no draft"); conflict checks compare against that reported value.
import { stmt, tx, getSetting, setSetting } from '../db/db.js';
import { L } from '../i18n.js';
import { LIMITS, DASHBOARD_ID_RE, SOFT_DELETE_TTL_MS, ASSET_GRACE_MS } from './limits.js';
import { countWidgets, validatePrefs } from './validate.js';
import type { DashboardDoc, DashboardMeta, DashboardPrefs, Issue } from './types.js';

interface Row {
  id: string;
  user_id: number;
  name: string;
  is_default: number;
  saved: string;
  saved_rev: number;
  saved_at: number;
  draft: string | null;
  draft_rev: number;
  draft_at: number | null;
  created: number;
  template: string | null;
  deleted_at: number | null;
  sort: number;
}
type MetaRow = Omit<Row, 'saved' | 'draft'> & { has_draft: number };

export type Fail = { ok: false; status: 400 | 404 | 409; error: string; message?: string; meta?: DashboardMeta; issues?: Issue[] };
export type Result<T> = ({ ok: true } & T) | Fail;

export type CreateCause = 'new' | 'template' | 'duplicate' | 'import';

const META_COLS = 'id,user_id,name,is_default,saved_rev,saved_at,draft_rev,draft_at,created,template,deleted_at,sort,(draft IS NOT NULL) AS has_draft';
const TEMPLATE_RE = /^[\w-]{1,40}$/;
const CAUSE_RE = /^[a-z][a-z0-9._-]{0,39}$/;

const notFound = (): Fail => ({ ok: false, status: 404, error: 'not_found', message: L('Dashboard not found.', 'Dashboard nicht gefunden.') });

export function toMeta(r: MetaRow | Row): DashboardMeta {
  const hasDraft = 'has_draft' in r ? !!r.has_draft : r.draft !== null;
  return {
    id: r.id,
    name: r.name,
    isDefault: !!r.is_default,
    savedRev: r.saved_rev,
    draftRev: hasDraft ? r.draft_rev : 0,
    hasDraft,
    created: r.created,
    savedAt: r.saved_at,
    draftAt: hasDraft ? r.draft_at : null,
    template: r.template,
  };
}

function metaRow(userId: number, id: string): MetaRow | undefined {
  return stmt(`SELECT ${META_COLS} FROM dashboards WHERE id=? AND user_id=? AND deleted_at IS NULL`).get(id, userId) as MetaRow | undefined;
}
function fullRow(userId: number, id: string): Row | undefined {
  return stmt('SELECT * FROM dashboards WHERE id=? AND user_id=? AND deleted_at IS NULL').get(id, userId) as Row | undefined;
}
function metaOf(userId: number, id: string): DashboardMeta {
  return toMeta(metaRow(userId, id)!);
}
const parse = (s: string): DashboardDoc => JSON.parse(s) as DashboardDoc;

// ---------- reading ----------

// widget counts of saved documents, keyed by dashboard id and valid for one saved_rev
const widgetCache = new Map<string, { rev: number; n: number }>();
function widgetsOf(id: string, rev: number): number {
  const c = widgetCache.get(id);
  if (c && c.rev === rev) return c.n;
  const r = stmt('SELECT saved FROM dashboards WHERE id=?').get(id) as { saved: string } | undefined;
  let n = 0;
  try {
    n = r ? countWidgets(parse(r.saved)) : 0;
  } catch {
    /* unreadable document: count 0 */
  }
  widgetCache.set(id, { rev, n });
  return n;
}

/** Metadata + widget count of all live dashboards (cheap; used by the 30 s poll). */
export function listSummary(userId: number): (DashboardMeta & { widgets: number })[] {
  const rows = stmt(`SELECT ${META_COLS} FROM dashboards WHERE user_id=? AND deleted_at IS NULL ORDER BY sort, created`).all(userId) as unknown as MetaRow[];
  return rows.map((r) => ({ ...toMeta(r), widgets: widgetsOf(r.id, r.saved_rev) }));
}

/** Metadata + saved document of all live dashboards. */
export function listFull(userId: number): (DashboardMeta & { saved: DashboardDoc })[] {
  const rows = stmt('SELECT * FROM dashboards WHERE user_id=? AND deleted_at IS NULL ORDER BY sort, created').all(userId) as unknown as Row[];
  return rows.map((r) => ({ ...toMeta(r), saved: parse(r.saved) }));
}

export function getOne(userId: number, id: string): { meta: DashboardMeta; saved: DashboardDoc; draft: DashboardDoc | null } | null {
  const r = fullRow(userId, id);
  if (!r) return null;
  return { meta: toMeta(r), saved: parse(r.saved), draft: r.draft === null ? null : parse(r.draft) };
}

/** Ids of the user's live dashboards. */
export function liveIds(userId: number): Set<string> {
  const rows = stmt('SELECT id FROM dashboards WHERE user_id=? AND deleted_at IS NULL').all(userId) as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

// ---------- names ----------

/** Returns `name`, or "name 2", "name 3", … if a live dashboard of the user already has it (case-insensitive). */
export function uniqueName(userId: number, name: string, excludeId: string | null = null): string {
  const rows = stmt('SELECT id, name FROM dashboards WHERE user_id=? AND deleted_at IS NULL').all(userId) as { id: string; name: string }[];
  const taken = new Set(rows.filter((r) => r.id !== excludeId).map((r) => r.name.toLocaleLowerCase()));
  if (!taken.has(name.toLocaleLowerCase())) return name;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const candidate = `${name.slice(0, LIMITS.nameChars - suffix.length).trimEnd()}${suffix}`;
    if (!taken.has(candidate.toLocaleLowerCase())) return candidate;
  }
}

function isNameTaken(userId: number, name: string, excludeId: string): boolean {
  return uniqueName(userId, name, excludeId) !== name;
}

// ---------- writing ----------

function addVersion(id: string, rev: number, at: number, doc: string, cause: string | null) {
  stmt('INSERT INTO dashboard_versions(dashboard_id,rev,saved_at,doc,cause) VALUES(?,?,?,?,?)').run(id, rev, at, doc, cause);
  stmt('DELETE FROM dashboard_versions WHERE dashboard_id=? AND id NOT IN (SELECT id FROM dashboard_versions WHERE dashboard_id=? ORDER BY id DESC LIMIT ?)').run(id, id, LIMITS.versionsKept);
}

function hasDefault(userId: number): boolean {
  return !!stmt('SELECT 1 AS x FROM dashboards WHERE user_id=? AND is_default=1 AND deleted_at IS NULL').get(userId);
}

function liveCount(userId: number): number {
  return (stmt('SELECT COUNT(*) AS n FROM dashboards WHERE user_id=? AND deleted_at IS NULL').get(userId) as { n: number }).n;
}

const limitFail = (): Fail => ({
  ok: false,
  status: 400,
  error: 'limit',
  message: L('You can have at most {max} dashboards.', 'Es sind höchstens {max} Dashboards möglich.', { max: LIMITS.dashboardsPerUser }),
});

export interface CreateInput {
  id: string;
  name: string;
  doc: DashboardDoc;
  template?: string | null;
}

/** Creates a dashboard. The name is made unique; the first dashboard of a user becomes the default. */
export function create(userId: number, input: CreateInput, now = Date.now()): Result<{ meta: DashboardMeta }> {
  if (!DASHBOARD_ID_RE.test(input.id)) return { ok: false, status: 400, error: 'invalid', issues: [{ path: 'id', message: L('Invalid dashboard id.', 'Ungültige Dashboard-Kennung.') }] };
  const template = input.template == null ? null : TEMPLATE_RE.test(input.template) ? input.template : undefined;
  if (template === undefined) return { ok: false, status: 400, error: 'invalid', issues: [{ path: 'template', message: L('Invalid template id.', 'Ungültige Vorlagen-Kennung.') }] };
  return tx(() => {
    if (stmt('SELECT 1 AS x FROM dashboards WHERE id=?').get(input.id))
      return { ok: false, status: 400, error: 'id_taken', message: L('A dashboard with this id already exists.', 'Ein Dashboard mit dieser Kennung existiert bereits.') } satisfies Fail;
    if (liveCount(userId) >= LIMITS.dashboardsPerUser) return limitFail();
    const name = uniqueName(userId, input.name);
    const sort = (stmt('SELECT COALESCE(MAX(sort), 0) AS s FROM dashboards WHERE user_id=?').get(userId) as { s: number }).s + 1;
    const doc = JSON.stringify(input.doc);
    stmt('INSERT INTO dashboards(id,user_id,name,is_default,saved,saved_rev,saved_at,draft,draft_rev,draft_at,created,template,deleted_at,sort) VALUES(?,?,?,?,?,1,?,NULL,0,NULL,?,?,NULL,?)').run(
      input.id,
      userId,
      name,
      hasDefault(userId) ? 0 : 1,
      doc,
      now,
      now,
      template,
      sort,
    );
    addVersion(input.id, 1, now, doc, null);
    return { ok: true, meta: metaOf(userId, input.id) } as const;
  });
}

/**
 * Stores the draft. 409 when another browser stored a draft since `baseDraftRev`, unless forced.
 * A draft that equals the saved document (e.g. after undoing back to it) is not kept: the draft is cleared, so the
 * dashboard reports "saved" (hasDraft false, draftRev 0) instead of an unsaved draft without changes.
 */
export function storeDraft(userId: number, id: string, doc: DashboardDoc, baseDraftRev: number, force: boolean, now = Date.now()): Result<{ meta: DashboardMeta }> {
  return tx(() => {
    const r = fullRow(userId, id);
    if (!r) return notFound();
    const meta = toMeta(r);
    if (!force && baseDraftRev !== meta.draftRev) return { ok: false, status: 409, error: 'conflict', meta } satisfies Fail;
    const text = JSON.stringify(doc);
    if (text === r.saved) stmt('UPDATE dashboards SET draft=NULL, draft_rev=draft_rev+1, draft_at=NULL WHERE id=?').run(id);
    else stmt('UPDATE dashboards SET draft=?, draft_rev=draft_rev+1, draft_at=? WHERE id=?').run(text, now, id);
    return { ok: true, meta: metaOf(userId, id) } as const;
  });
}

/**
 * Removes the draft and returns it (for the undo toast). With `baseDraftRev`, 409 when the reported draftRev
 * differs (a draft another browser stored meanwhile is never dropped silently).
 */
export function discardDraft(userId: number, id: string, baseDraftRev?: number): Result<{ meta: DashboardMeta; draft: DashboardDoc | null }> {
  return tx(() => {
    const r = fullRow(userId, id);
    if (!r) return notFound();
    if (baseDraftRev !== undefined) {
      const meta = toMeta(r);
      if (baseDraftRev !== meta.draftRev) return { ok: false, status: 409, error: 'conflict', meta } satisfies Fail;
    }
    stmt('UPDATE dashboards SET draft=NULL, draft_at=NULL WHERE id=?').run(id);
    return { ok: true, meta: metaOf(userId, id), draft: r.draft === null ? null : parse(r.draft) } as const;
  });
}

/**
 * Publishes `doc` as the saved version, records a version entry (last 10 kept) and clears the draft.
 * A cause starting with 'before-' (e.g. 'before-reset-template') describes the state that is being replaced: it is
 * written to the entry of the previous saved version, so "Saved versions" shows that one as "Before reset to
 * template" (§3.3, §11.4).
 */
export function saveDoc(userId: number, id: string, doc: DashboardDoc, baseSavedRev: number, force: boolean, cause: string | null, now = Date.now()): Result<{ meta: DashboardMeta }> {
  const c = cause && CAUSE_RE.test(cause) ? cause : null;
  return tx(() => {
    const r = metaRow(userId, id);
    if (!r) return notFound();
    if (!force && baseSavedRev !== r.saved_rev) return { ok: false, status: 409, error: 'conflict', meta: toMeta(r) } satisfies Fail;
    const rev = r.saved_rev + 1;
    const text = JSON.stringify(doc);
    if (c && c.startsWith('before-')) {
      const marked = stmt('UPDATE dashboard_versions SET cause=? WHERE dashboard_id=? AND rev=?').run(c, id, r.saved_rev);
      if (!marked.changes) {
        const prev = fullRow(userId, id);
        if (prev) addVersion(id, r.saved_rev, r.saved_at, prev.saved, c);
      }
    }
    stmt('UPDATE dashboards SET saved=?, saved_rev=?, saved_at=?, draft=NULL, draft_at=NULL WHERE id=?').run(text, rev, now, id);
    addVersion(id, rev, now, text, c && c.startsWith('before-') ? null : c);
    return { ok: true, meta: metaOf(userId, id) } as const;
  });
}

export interface PatchInput {
  name?: string;
  isDefault?: boolean;
}

/**
 * Rename and/or set as default. A duplicate name is rejected (the rename field validates inline).
 * `isDefault: false` is ignored: exactly one default exists while any dashboard exists (§3.3); the default
 * moves by setting another dashboard as default.
 */
export function patch(userId: number, id: string, input: PatchInput): Result<{ meta: DashboardMeta; renamed: boolean; defaulted: boolean }> {
  return tx(() => {
    const r = metaRow(userId, id);
    if (!r) return notFound();
    let renamed = false;
    let defaulted = false;
    if (input.name !== undefined && input.name !== r.name) {
      if (isNameTaken(userId, input.name, id)) return { ok: false, status: 400, error: 'name_taken', message: L('A dashboard with this name already exists.', 'Ein Dashboard mit diesem Namen existiert bereits.') } satisfies Fail;
      stmt('UPDATE dashboards SET name=? WHERE id=?').run(input.name, id);
      renamed = true;
    }
    if (input.isDefault === true && !r.is_default) {
      stmt('UPDATE dashboards SET is_default=0 WHERE user_id=? AND is_default=1').run(userId);
      stmt('UPDATE dashboards SET is_default=1 WHERE id=?').run(id);
      defaulted = true;
    }
    return { ok: true, meta: metaOf(userId, id), renamed, defaulted } as const;
  });
}

/** Promotes the first live dashboard (list order) to default when the user has none. */
function ensureDefault(userId: number) {
  if (hasDefault(userId)) return;
  const next = stmt('SELECT id FROM dashboards WHERE user_id=? AND deleted_at IS NULL ORDER BY sort, created LIMIT 1').get(userId) as { id: string } | undefined;
  if (next) stmt('UPDATE dashboards SET is_default=1 WHERE id=?').run(next.id);
}

/** Soft delete: hidden from every list at once, purged by purge() after SOFT_DELETE_TTL_MS. */
export function softDelete(userId: number, id: string, now = Date.now()): Result<{ name: string; nextDefault: string | null }> {
  return tx(() => {
    const r = metaRow(userId, id);
    if (!r) return notFound();
    stmt('UPDATE dashboards SET deleted_at=?, is_default=0 WHERE id=?').run(now, id);
    widgetCache.delete(id);
    let nextDefault: string | null = null;
    if (r.is_default) {
      ensureDefault(userId);
      nextDefault = (stmt('SELECT id FROM dashboards WHERE user_id=? AND is_default=1 AND deleted_at IS NULL').get(userId) as { id: string } | undefined)?.id ?? null;
    }
    return { ok: true, name: r.name, nextDefault } as const;
  });
}

/** Undoes a soft delete. The name is made unique again; the dashboard becomes default if none exists. */
export function restore(userId: number, id: string): Result<{ meta: DashboardMeta }> {
  return tx(() => {
    const r = stmt('SELECT id, name, deleted_at FROM dashboards WHERE id=? AND user_id=?').get(id, userId) as { id: string; name: string; deleted_at: number | null } | undefined;
    if (!r) return notFound();
    if (r.deleted_at !== null) {
      if (liveCount(userId) >= LIMITS.dashboardsPerUser) return limitFail();
      stmt('UPDATE dashboards SET deleted_at=NULL, name=? WHERE id=?').run(uniqueName(userId, r.name, id), id);
      ensureDefault(userId);
    }
    return { ok: true, meta: metaOf(userId, id) } as const;
  });
}

export type DeletedMeta = DashboardMeta & { widgets: number; deletedAt: number; purgeAt: number };

/**
 * Soft-deleted dashboards of the user that can still be restored ("Recently deleted"), newest deletion first.
 * Rows past the retention time that maintain() has not purged yet are left out.
 */
export function listDeleted(userId: number, now = Date.now()): DeletedMeta[] {
  const rows = stmt(`SELECT ${META_COLS} FROM dashboards WHERE user_id=? AND deleted_at IS NOT NULL AND deleted_at >= ? ORDER BY deleted_at DESC LIMIT ?`).all(
    userId,
    now - SOFT_DELETE_TTL_MS,
    LIMITS.dashboardsPerUser,
  ) as unknown as MetaRow[];
  return rows.map((r) => ({ ...toMeta(r), isDefault: false, widgets: widgetsOf(r.id, r.saved_rev), deletedAt: r.deleted_at!, purgeAt: r.deleted_at! + SOFT_DELETE_TTL_MS }));
}

// ---------- versions ----------

export function listVersions(userId: number, id: string): { id: number; savedAt: number; rev: number; widgets: number; cause: string | null }[] | null {
  if (!metaRow(userId, id)) return null;
  const rows = stmt('SELECT id, rev, saved_at, doc, cause FROM dashboard_versions WHERE dashboard_id=? ORDER BY id DESC LIMIT ?').all(id, LIMITS.versionsKept) as {
    id: number;
    rev: number;
    saved_at: number;
    doc: string;
    cause: string | null;
  }[];
  return rows.map((v) => {
    let widgets = 0;
    try {
      widgets = countWidgets(parse(v.doc));
    } catch {
      /* unreadable: 0 */
    }
    return { id: v.id, savedAt: v.saved_at, rev: v.rev, widgets, cause: v.cause };
  });
}

export function getVersion(userId: number, id: string, vid: number): { doc: DashboardDoc; savedAt: number; rev: number } | null {
  if (!metaRow(userId, id)) return null;
  const v = stmt('SELECT rev, saved_at, doc FROM dashboard_versions WHERE id=? AND dashboard_id=?').get(vid, id) as { rev: number; saved_at: number; doc: string } | undefined;
  return v ? { doc: parse(v.doc), savedAt: v.saved_at, rev: v.rev } : null;
}

// ---------- preferences ----------

const prefsKey = (userId: number) => `dashprefs.${userId}`;
export const DEFAULT_PREFS: DashboardPrefs = { rotation: { ids: [], intervalS: 30 }, customPresets: [] };

/** Stored preferences; rotation ids of deleted dashboards are left out. */
export function getPrefs(userId: number): DashboardPrefs {
  const stored = getSetting<unknown>(prefsKey(userId), null);
  if (stored === null) return structuredClone(DEFAULT_PREFS);
  const r = validatePrefs(stored, liveIds(userId));
  return r.ok ? r.value : structuredClone(DEFAULT_PREFS);
}

export function setPrefs(userId: number, prefs: DashboardPrefs) {
  setSetting(prefsKey(userId), prefs);
}

// ---------- maintenance ----------

/**
 * Hourly maintenance: purges soft-deleted dashboards (with their versions) after SOFT_DELETE_TTL_MS and assets
 * that no dashboard, draft or version references any more (older than ASSET_GRACE_MS, because an upload
 * precedes the draft that references it). Only the background image of a document (design.background.asset)
 * counts as a reference, so hashes pasted elsewhere (e.g. into text widget content) cannot keep assets alive.
 */
export function purge(now = Date.now()): { dashboards: number; assets: number } {
  const old = stmt('SELECT id FROM dashboards WHERE deleted_at IS NOT NULL AND deleted_at < ?').all(now - SOFT_DELETE_TTL_MS) as { id: string }[];
  if (old.length)
    tx(() => {
      for (const { id } of old) {
        stmt('DELETE FROM dashboard_versions WHERE dashboard_id=?').run(id);
        stmt('DELETE FROM dashboards WHERE id=?').run(id);
        widgetCache.delete(id);
      }
    });
  let assets = 0;
  const candidates = stmt('SELECT hash FROM dashboard_assets WHERE created < ?').all(now - ASSET_GRACE_MS) as { hash: string }[];
  if (!candidates.length) return { dashboards: old.length, assets };
  const bgAsset = (col: string) => `CASE WHEN json_valid(${col}) THEN json_extract(${col}, '$.design.background.asset') END`;
  const refs = stmt(
    `SELECT ${bgAsset('saved')} AS a FROM dashboards UNION SELECT ${bgAsset('draft')} FROM dashboards UNION SELECT ${bgAsset('doc')} FROM dashboard_versions`,
  ).all() as { a: unknown }[];
  const referenced = new Set(refs.map((r) => r.a).filter((a): a is string => typeof a === 'string'));
  for (const { hash } of candidates) {
    if (!referenced.has(hash)) {
      stmt('DELETE FROM dashboard_assets WHERE hash=?').run(hash);
      assets++;
    }
  }
  return { dashboards: old.length, assets };
}
