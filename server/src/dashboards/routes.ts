// REST routes for Custom Dashboards (contract: web/src/features/dashboards/api-types.ts).
// Session, LAN gate, origin and CSRF checks come from the global onRequest hook in api/routes.ts; every
// handler here only works on rows of req.session.userId.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { L } from '../i18n.js';
import { ASSET_QUOTA, BODY_LIMITS, DASHBOARD_ID_RE, LIMITS } from './limits.js';
import { cleanName, docAsset, validateDoc, validatePrefs } from './validate.js';
import { assetBytesTotal, assetExists, decodeDataUrl, getAsset, hashBytes as hashOf, MAX_IMAGE_EDGE, putAsset } from './assets.js';
import * as store from './store.js';
import type { Fail } from './store.js';
import type { DashboardDoc, Issue } from './types.js';

export type AuditFn = (req: FastifyRequest, action: string, target: string, result: string) => void;

type IdParams = { id: string };
const CREATE_CAUSES = ['new', 'template', 'duplicate', 'import'] as const;

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isRev = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function userId(req: FastifyRequest): number {
  // the global hook guarantees a session for every /api route that is not public
  return req.session!.userId;
}

function sendFail(reply: FastifyReply, f: Fail) {
  const body: Record<string, unknown> = { error: f.error };
  if (f.message) body.message = f.message;
  if (f.meta) body.meta = f.meta;
  if (f.issues) body.issues = f.issues;
  return reply.code(f.status).send(body);
}

function invalid(reply: FastifyReply, issues: Issue[]) {
  return reply.code(400).send({ error: 'invalid', message: L('The request contains invalid data.', 'Die Anfrage enthält ungültige Daten.'), issues });
}

/** Recent uploads per user (in memory; a restart only resets the window). */
const uploads = new Map<number, { at: number; bytes: number }[]>();

/** Records an upload; false when the user's quota for the window is used up (SEC-4). */
export function takeUploadQuota(uid: number, bytes: number, now = Date.now()): boolean {
  const recent = (uploads.get(uid) ?? []).filter((u) => now - u.at < ASSET_QUOTA.windowMs);
  const used = recent.reduce((n, u) => n + u.bytes, 0);
  if (recent.length >= ASSET_QUOTA.uploads || used + bytes > ASSET_QUOTA.bytes) {
    uploads.set(uid, recent);
    return false;
  }
  recent.push({ at: now, bytes });
  uploads.set(uid, recent);
  return true;
}

/** Test hook: forget all recorded uploads. */
export function resetUploadQuota(): void {
  uploads.clear();
}

const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not_found', message: L('Dashboard not found.', 'Dashboard nicht gefunden.') });

/** Validates `body.doc` incl. the existence of a referenced background asset. Sends 400 and returns null on failure. */
function readDoc(reply: FastifyReply, raw: unknown): DashboardDoc | null {
  const r = validateDoc(raw);
  if (!r.ok) {
    invalid(reply, r.issues.map((i) => ({ path: i.path ? `doc.${i.path}` : 'doc', message: i.message })));
    return null;
  }
  const asset = docAsset(r.value);
  if (asset && !assetExists(asset)) {
    invalid(reply, [{ path: 'doc.design.background.asset', message: L('The background image does not exist on this server. Upload it again.', 'Das Hintergrundbild existiert auf diesem Server nicht. Bitte erneut hochladen.') }]);
    return null;
  }
  return r.value;
}

export function registerDashboardRoutes(app: FastifyInstance, audit: AuditFn) {
  // ---------- collection ----------
  app.get('/api/dashboards/summary', async (req) => ({ items: store.listSummary(userId(req)) }));
  app.get('/api/dashboards', async (req) => ({ items: store.listFull(userId(req)) }));
  /** "Recently deleted": soft-deleted dashboards that POST /:id/restore can still bring back (meta only). */
  app.get('/api/dashboards/deleted', async (req) => ({ items: store.listDeleted(userId(req)) }));

  app.post('/api/dashboards', { bodyLimit: BODY_LIMITS.doc }, async (req, reply) => {
    const b = req.body;
    if (!isObj(b)) return invalid(reply, [{ path: '', message: L('Expected an object.', 'Erwartet: Objekt.') }]);
    const name = cleanName(b.name);
    if (name === null) return invalid(reply, [{ path: 'name', message: L('The name is empty or too long.', 'Der Name ist leer oder zu lang.') }]);
    const cause = b.cause === undefined || b.cause === null ? 'new' : (CREATE_CAUSES as readonly unknown[]).includes(b.cause) ? (b.cause as (typeof CREATE_CAUSES)[number]) : null;
    if (cause === null) return invalid(reply, [{ path: 'cause', message: L('Unknown cause.', 'Unbekannter Anlass.') }]);
    if (b.template !== undefined && b.template !== null && typeof b.template !== 'string') return invalid(reply, [{ path: 'template', message: L('Expected a string.', 'Erwartet: Text.') }]);
    const doc = readDoc(reply, b.doc);
    if (!doc) return reply;
    const r = store.create(userId(req), { id: String(b.id ?? ''), name, doc, template: (b.template as string | null | undefined) ?? null });
    if (!r.ok) return sendFail(reply, r);
    if (cause === 'import') audit(req, 'dashboard.import', r.meta.name, 'ok');
    return { meta: r.meta };
  });

  // ---------- preferences ----------
  app.get('/api/dashboards/prefs', async (req) => store.getPrefs(userId(req)));
  app.put('/api/dashboards/prefs', { bodyLimit: BODY_LIMITS.small }, async (req, reply) => {
    const uid = userId(req);
    const r = validatePrefs(req.body, store.liveIds(uid));
    if (!r.ok) return invalid(reply, r.issues);
    store.setPrefs(uid, r.value);
    return r.value;
  });

  // ---------- assets ----------
  app.post('/api/dashboards/assets', { bodyLimit: BODY_LIMITS.asset }, async (req, reply) => {
    const d = decodeDataUrl(isObj(req.body) ? req.body.dataUrl : undefined);
    if (!d.ok) {
      const message =
        d.error === 'too_large'
          ? L('The image is larger than {max} KiB.', 'Das Bild ist größer als {max} KiB.', { max: LIMITS.imageDataUrlBytes / 1024 })
          : d.error === 'unsupported'
            ? L('Only JPEG, PNG and WebP images are accepted.', 'Nur JPEG-, PNG- und WebP-Bilder sind erlaubt.')
            : d.error === 'dimensions'
              ? L('The image is larger than {max} pixels per side.', 'Das Bild ist größer als {max} Pixel pro Seite.', { max: MAX_IMAGE_EDGE })
              : L('Expected an image data URL.', 'Erwartet: Bild als Data-URL.');
      return reply.code(d.error === 'too_large' || d.error === 'dimensions' ? 413 : 400).send({ error: d.error, message });
    }
    if (!assetExists(hashOf(d.bytes))) {
      // only new images count against the quota; re-uploading a stored image is free
      if (assetBytesTotal() + d.bytes.length > ASSET_QUOTA.totalBytes)
        return reply.code(507).send({ error: 'storage_full', message: L('The image storage of dashboards is full.', 'Der Bildspeicher der Dashboards ist voll.') });
      if (!takeUploadQuota(userId(req), d.bytes.length))
        return reply.code(429).send({ error: 'quota', message: L('Too many images uploaded. Try again later.', 'Zu viele Bilder hochgeladen. Bitte später erneut versuchen.') });
    }
    const a = putAsset(d.bytes, d.type);
    return { ...a, width: d.width, height: d.height };
  });
  app.get<{ Params: { hash: string } }>('/api/dashboards/assets/:hash', async (req, reply) => {
    const a = getAsset(req.params.hash);
    if (!a) return reply.code(404).send({ error: 'not_found', message: L('Image not found.', 'Bild nicht gefunden.') });
    return reply
      .header('Content-Type', a.type)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .header('Content-Disposition', 'inline')
      .send(a.bytes);
  });

  // ---------- single dashboard ----------
  app.get<{ Params: IdParams }>('/api/dashboards/:id', async (req, reply) => {
    const r = DASHBOARD_ID_RE.test(req.params.id) ? store.getOne(userId(req), req.params.id) : null;
    return r ?? notFound(reply);
  });

  app.patch<{ Params: IdParams }>('/api/dashboards/:id', { bodyLimit: BODY_LIMITS.small }, async (req, reply) => {
    if (!DASHBOARD_ID_RE.test(req.params.id)) return notFound(reply);
    const b = req.body;
    if (!isObj(b)) return invalid(reply, [{ path: '', message: L('Expected an object.', 'Erwartet: Objekt.') }]);
    const input: store.PatchInput = {};
    if (b.name !== undefined) {
      const name = cleanName(b.name);
      if (name === null) return invalid(reply, [{ path: 'name', message: L('The name is empty or too long.', 'Der Name ist leer oder zu lang.') }]);
      input.name = name;
    }
    if (b.isDefault !== undefined) {
      if (typeof b.isDefault !== 'boolean') return invalid(reply, [{ path: 'isDefault', message: L('Expected true or false.', 'Erwartet: true oder false.') }]);
      input.isDefault = b.isDefault;
    }
    const r = store.patch(userId(req), req.params.id, input);
    if (!r.ok) return sendFail(reply, r);
    if (r.defaulted) audit(req, 'dashboard.default', r.meta.name, 'ok');
    return { meta: r.meta };
  });

  app.delete<{ Params: IdParams }>('/api/dashboards/:id', async (req, reply) => {
    if (!DASHBOARD_ID_RE.test(req.params.id)) return notFound(reply);
    const r = store.softDelete(userId(req), req.params.id);
    if (!r.ok) return sendFail(reply, r);
    audit(req, 'dashboard.delete', r.name, 'ok');
    return { ok: true };
  });

  app.post<{ Params: IdParams }>('/api/dashboards/:id/restore', async (req, reply) => {
    if (!DASHBOARD_ID_RE.test(req.params.id)) return notFound(reply);
    const r = store.restore(userId(req), req.params.id);
    if (!r.ok) return sendFail(reply, r);
    audit(req, 'dashboard.restore', r.meta.name, 'ok');
    return { ok: true, meta: r.meta };
  });

  // ---------- draft / save ----------
  app.put<{ Params: IdParams }>('/api/dashboards/:id/draft', { bodyLimit: BODY_LIMITS.doc }, async (req, reply) => {
    if (!DASHBOARD_ID_RE.test(req.params.id)) return notFound(reply);
    const b = req.body;
    if (!isObj(b)) return invalid(reply, [{ path: '', message: L('Expected an object.', 'Erwartet: Objekt.') }]);
    if (!isRev(b.baseDraftRev)) return invalid(reply, [{ path: 'baseDraftRev', message: L('Expected a revision number.', 'Erwartet: Revisionsnummer.') }]);
    // baseSavedRev is part of the contract but a draft never conflicts on it (§11.5 "Keep my draft"); only its form is checked
    if (b.baseSavedRev !== undefined && !isRev(b.baseSavedRev)) return invalid(reply, [{ path: 'baseSavedRev', message: L('Expected a revision number.', 'Erwartet: Revisionsnummer.') }]);
    const doc = readDoc(reply, b.doc);
    if (!doc) return reply;
    const r = store.storeDraft(userId(req), req.params.id, doc, b.baseDraftRev, b.force === true);
    if (!r.ok) return sendFail(reply, r);
    return { meta: r.meta };
  });

  app.delete<{ Params: IdParams; Querystring: { baseDraftRev?: string } }>('/api/dashboards/:id/draft', async (req, reply) => {
    if (!DASHBOARD_ID_RE.test(req.params.id)) return notFound(reply);
    // optional revision check: ?baseDraftRev=<n> drops the draft only when it is still that one
    const q = req.query?.baseDraftRev;
    let base: number | undefined;
    if (q !== undefined) {
      base = Number(q);
      if (!/^\d+$/.test(String(q)) || !isRev(base)) return invalid(reply, [{ path: 'baseDraftRev', message: L('Expected a revision number.', 'Erwartet: Revisionsnummer.') }]);
    }
    const r = store.discardDraft(userId(req), req.params.id, base);
    if (!r.ok) return sendFail(reply, r);
    return { meta: r.meta, draft: r.draft };
  });

  app.post<{ Params: IdParams }>('/api/dashboards/:id/save', { bodyLimit: BODY_LIMITS.doc }, async (req, reply) => {
    if (!DASHBOARD_ID_RE.test(req.params.id)) return notFound(reply);
    const b = req.body;
    if (!isObj(b)) return invalid(reply, [{ path: '', message: L('Expected an object.', 'Erwartet: Objekt.') }]);
    if (!isRev(b.baseSavedRev)) return invalid(reply, [{ path: 'baseSavedRev', message: L('Expected a revision number.', 'Erwartet: Revisionsnummer.') }]);
    if (b.cause !== undefined && b.cause !== null && typeof b.cause !== 'string') return invalid(reply, [{ path: 'cause', message: L('Expected a string.', 'Erwartet: Text.') }]);
    const doc = readDoc(reply, b.doc);
    if (!doc) return reply;
    const force = b.force === true;
    const r = store.saveDoc(userId(req), req.params.id, doc, b.baseSavedRev, force, (b.cause as string | null | undefined) ?? null);
    if (!r.ok) return sendFail(reply, r);
    audit(req, 'dashboard.save', r.meta.name, force ? `ok (rev ${r.meta.savedRev}, forced)` : `ok (rev ${r.meta.savedRev})`);
    return { meta: r.meta };
  });

  // ---------- versions ----------
  app.get<{ Params: IdParams }>('/api/dashboards/:id/versions', async (req, reply) => {
    const items = DASHBOARD_ID_RE.test(req.params.id) ? store.listVersions(userId(req), req.params.id) : null;
    return items ? { items } : notFound(reply);
  });
  app.get<{ Params: IdParams & { vid: string } }>('/api/dashboards/:id/versions/:vid', async (req, reply) => {
    const vid = Number(req.params.vid);
    const v = DASHBOARD_ID_RE.test(req.params.id) && Number.isSafeInteger(vid) && vid > 0 ? store.getVersion(userId(req), req.params.id, vid) : null;
    return v ?? reply.code(404).send({ error: 'not_found', message: L('Version not found.', 'Version nicht gefunden.') });
  });
}
