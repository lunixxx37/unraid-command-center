// Limits of the Custom Dashboard feature (spec §2.3). The values mirror LIMITS in
// web/src/features/dashboards/model/types.ts; the server enforces them again.

const KiB = 1024;

export const LIMITS = {
  dashboardsPerUser: 50,
  widgetsPerDashboard: 60,
  sectionsPerDashboard: 12,
  /** UTF-8 bytes of the serialised (normalised) document */
  docBytes: 192 * KiB,
  /** length of the background image data URL (the editor re-encodes to at most 3840 px on the long edge) */
  imageDataUrlBytes: 1024 * KiB,
  versionsKept: 10,
  nameChars: 80,
  titleChars: 120,
  descriptionChars: 140,
  /** serialised JSON of one widget's settings object */
  settingsBytes: 16 * KiB,
  /** nesting depth of a settings object (the object itself counts as 1) */
  settingsDepth: 4,
  /** longest single string inside widget settings (markdown widget) */
  markdownChars: 4000,
  rotationIds: 50,
  customPresets: 20,
  /** design token pins per design */
  pins: 64,
} as const;

/** Per-route request body limits (bytes). The global Fastify limit is 256 KiB; a route-level bodyLimit overrides it. */
export const BODY_LIMITS = {
  doc: 256 * KiB,
  /** the image data URL plus the JSON envelope */
  asset: LIMITS.imageDataUrlBytes + 64 * KiB,
  small: 64 * KiB,
} as const;

/** Soft-deleted dashboards are purged after this time (ms). */
export const SOFT_DELETE_TTL_MS = 7 * 86400e3;
/**
 * Per-user upload quota within ASSET_QUOTA_WINDOW_MS, and the cap of all stored assets (SEC-4). The per-user bytes
 * stay at 1/16 of the total, so one account cannot fill the shared store within days (assets referenced by a
 * document are kept by purge()).
 */
const ASSET_TOTAL_BYTES = 256 * 1024 * KiB;
export const ASSET_QUOTA = {
  windowMs: 24 * 3600e3,
  uploads: 60,
  bytes: ASSET_TOTAL_BYTES / 16,
  totalBytes: ASSET_TOTAL_BYTES,
} as const;
/** Unreferenced assets younger than this are kept (upload happens before the document references it). */
export const ASSET_GRACE_MS = 24 * 3600e3;

/** Id formats (§2.3): prefix + 24 lowercase hex characters. */
export const ID_RE = /^[dswg]_[0-9a-f]{24}$/;
export const DASHBOARD_ID_RE = /^d_[0-9a-f]{24}$/;
export const WIDGET_TYPE_RE = /^[a-z][a-z0-9.-]{1,40}$/;
export const ASSET_HASH_RE = /^[0-9a-f]{64}$/;
