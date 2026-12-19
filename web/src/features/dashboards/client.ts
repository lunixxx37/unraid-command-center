// Typed REST client for Custom Dashboards (contract: api-types.ts, server: server/src/dashboards/routes.ts).
//
// It follows lib/api.ts (same-origin cookie, x-csrf-token from useAuth for writes, ApiError, session-expired
// handling) but keeps the 4xx error body (ApiErrorBody): a 409 conflict carries the server's current meta, which
// the editor needs for §11.5. It also supports `keepalive` for the draft flush when the page is hidden / closed.

import { ApiError, useAuth } from '@/lib/api';
import { t } from '@/i18n';
import type {
  ApiErrorBody,
  AssetReq,
  AssetResp,
  CreateReq,
  CreateResp,
  DeleteResp,
  DiscardResp,
  DraftReq,
  DraftResp,
  GetResp,
  ListResp,
  PatchReq,
  PatchResp,
  PrefsResp,
  SaveReq,
  SaveResp,
  SummaryResp,
  VersionResp,
  VersionsResp,
} from './api-types';
import type { DashboardMeta, DashboardPrefs } from './model/types';

/** GET /api/dashboards/deleted → soft-deleted dashboards that can still be restored (server keeps them 7 days), newest
 *  deletion first. Metadata only. */
export interface DeletedResp { items: (DashboardMeta & { widgets: number; deletedAt: number; purgeAt: number })[] }

/** ApiError with the parsed error body of the server. status 0 = network error (server unreachable). */
export class DashboardApiError extends ApiError {
  constructor(
    status: number,
    message: string,
    public body: ApiErrorBody,
  ) {
    super(status, message);
  }
  get isNetwork(): boolean {
    return this.status === 0;
  }
  get isConflict(): boolean {
    return this.status === 409 && this.body.error === 'conflict';
  }
  get isSessionExpired(): boolean {
    return this.status === 401;
  }
  /** server meta delivered with a conflict */
  get meta(): DashboardMeta | undefined {
    return this.body.meta;
  }
}

/** Map any thrown value to a DashboardApiError (AbortError is rethrown untouched by the caller). */
export function toDashboardError(e: unknown): DashboardApiError {
  if (e instanceof DashboardApiError) return e;
  if (e instanceof ApiError) return new DashboardApiError(e.status, e.message, { error: e.message });
  const msg = e instanceof Error ? e.message : String(e);
  return new DashboardApiError(0, msg, { error: msg });
}

function asErrorBody(data: unknown, status: number): ApiErrorBody {
  if (data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string') {
    const d = data as Record<string, unknown>;
    const body: ApiErrorBody = { error: d.error as string };
    if (typeof d.message === 'string') body.message = d.message;
    if (d.meta && typeof d.meta === 'object') body.meta = d.meta as DashboardMeta;
    if (Array.isArray(d.issues)) body.issues = (d.issues as unknown[]).filter((i): i is { path: string; message: string } => !!i && typeof i === 'object' && typeof (i as { path?: unknown }).path === 'string' && typeof (i as { message?: unknown }).message === 'string');
    return body;
  }
  return { error: typeof data === 'string' && data ? data.slice(0, 200) : `HTTP ${status}` };
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** fetch keepalive (draft flush on hide / close; browsers cap all pending keepalive bodies at 64 KiB) */
  keepalive?: boolean;
}

async function request<T>(method: string, path: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') {
    const csrf = useAuth.getState().csrf;
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  let r: Response;
  try {
    r = await fetch(`/api${path}`, {
      method,
      headers,
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      credentials: 'same-origin',
      signal: opts.signal,
      keepalive: opts.keepalive,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    const message = t('Server unreachable');
    throw new DashboardApiError(0, message, { error: 'network', message });
  }
  if (r.status === 401) {
    useAuth.getState().set({ user: null, csrf: null });
    const message = t('Session expired. Please sign in again.');
    throw new DashboardApiError(401, message, { error: 'unauthorized', message });
  }
  const ct = r.headers.get('content-type') ?? '';
  const data: unknown = ct.includes('application/json') ? await r.json().catch(() => null) : await r.text().catch(() => '');
  if (!r.ok) {
    const eb = asErrorBody(data, r.status);
    throw new DashboardApiError(r.status, eb.message ?? eb.error, eb);
  }
  return data as T;
}

const enc = encodeURIComponent;

/** Serialised size in bytes of a request body (keepalive budget, §11.2). */
export function bodyBytes(body: unknown): number {
  return new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)).length;
}

/** The latest running PUT /dashboards/prefs (reads wait for it). */
let prefsWrite: Promise<unknown> | null = null;

export const dashboardsClient = {
  /** GET /api/dashboards/summary (shell: nav dot, palette, revision poll) */
  summary: (signal?: AbortSignal) => request<SummaryResp>('GET', '/dashboards/summary', undefined, { signal }),
  /** GET /api/dashboards (management screen: meta + saved documents) */
  list: (signal?: AbortSignal) => request<ListResp>('GET', '/dashboards', undefined, { signal }),
  get: (id: string, signal?: AbortSignal) => request<GetResp>('GET', `/dashboards/${enc(id)}`, undefined, { signal }),
  create: (req: CreateReq) => request<CreateResp>('POST', '/dashboards', req),
  storeDraft: (id: string, req: DraftReq | string, opts?: RequestOptions) => request<DraftResp>('PUT', `/dashboards/${enc(id)}/draft`, req, opts),
  /** With `baseDraftRev` the server answers 409 when another browser stored a draft meanwhile. */
  discardDraft: (id: string, opts?: { baseDraftRev?: number }) =>
    request<DiscardResp>('DELETE', `/dashboards/${enc(id)}/draft${opts?.baseDraftRev !== undefined ? `?baseDraftRev=${opts.baseDraftRev}` : ''}`),
  save: (id: string, req: SaveReq) => request<SaveResp>('POST', `/dashboards/${enc(id)}/save`, req),
  patch: (id: string, req: PatchReq) => request<PatchResp>('PATCH', `/dashboards/${enc(id)}`, req),
  remove: (id: string) => request<DeleteResp>('DELETE', `/dashboards/${enc(id)}`),
  /** GET /api/dashboards/deleted ("Recently deleted" on the management screen) */
  deleted: (signal?: AbortSignal) => request<DeletedResp>('GET', '/dashboards/deleted', undefined, { signal }),
  restore: (id: string) => request<{ ok: true; meta: DashboardMeta }>('POST', `/dashboards/${enc(id)}/restore`, {}),
  versions: (id: string, signal?: AbortSignal) => request<VersionsResp>('GET', `/dashboards/${enc(id)}/versions`, undefined, { signal }),
  version: (id: string, vid: number, signal?: AbortSignal) => request<VersionResp>('GET', `/dashboards/${enc(id)}/versions/${enc(String(vid))}`, undefined, { signal }),
  uploadAsset: (req: AssetReq) => request<AssetResp>('POST', '/dashboards/assets', req),
  /** URL of a stored background image (served same-origin, immutable) */
  assetUrl: (hash: string) => `/api/dashboards/assets/${enc(hash)}`,
  /** Waits for a running prefs PUT first, so a read right after a change (Start rotation) sees it (R1). */
  getPrefs: async (signal?: AbortSignal) => {
    while (prefsWrite) await prefsWrite;
    return request<PrefsResp>('GET', '/dashboards/prefs', undefined, { signal });
  },
  putPrefs: (prefs: DashboardPrefs) => {
    const p = request<PrefsResp>('PUT', '/dashboards/prefs', prefs);
    // the caller handles the error; the tracked copy never rejects (no unhandled rejection)
    const tracked: Promise<unknown> = p.catch(() => undefined).finally(() => {
      if (prefsWrite === tracked) prefsWrite = null;
    });
    prefsWrite = tracked;
    return p;
  },
};

export type DashboardsClient = typeof dashboardsClient;

/** Short user-facing reason of an error (server message if present). */
export function errorMessage(e: unknown): string {
  const err = toDashboardError(e);
  if (err.body.message) return err.body.message;
  if (err.isNetwork) return t('Server unreachable');
  if (err.status === 413) return t('The dashboard is too large to store.');
  if (err.body.error === 'invalid' && err.body.issues?.length) return t('The server rejected the dashboard ({path}).', { path: err.body.issues[0].path });
  return err.message || t('Request failed');
}
