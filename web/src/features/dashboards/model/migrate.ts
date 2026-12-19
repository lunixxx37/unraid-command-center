// Format migrations of the dashboard document. Every stored or imported document passes migrate() before
// normalizeDoc(). A document of version n is lifted step by step to DASHBOARD_FORMAT_VERSION. Migrations work on
// plain JSON and never trust the input (normalizeDoc validates the result).

import { DASHBOARD_FORMAT, DASHBOARD_FORMAT_VERSION } from './types';

export type JsonObject = { [key: string]: unknown };

export type MigrateResult =
  | { ok: true; raw: JsonObject; from: number }
  | { ok: false; reason: 'not-object' | 'no-format' | 'invalid-version' | 'newer'; version?: number };

/** Migration from version n to n + 1, keyed by n. Version 1 is the first format: nothing to migrate yet. */
const MIGRATIONS: Record<number, (doc: JsonObject) => JsonObject> = {};

export function isPlainObject(v: unknown): v is JsonObject {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Check format marker and version and lift the document to the current version. */
export function migrate(raw: unknown): MigrateResult {
  if (!isPlainObject(raw)) return { ok: false, reason: 'not-object' };
  const format = Object.prototype.hasOwnProperty.call(raw, 'format') ? raw.format : undefined;
  if (format !== DASHBOARD_FORMAT) return { ok: false, reason: 'no-format' };
  const v = Object.prototype.hasOwnProperty.call(raw, 'v') ? raw.v : undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return { ok: false, reason: 'invalid-version' };
  if (v > DASHBOARD_FORMAT_VERSION) return { ok: false, reason: 'newer', version: v };
  let doc = raw;
  for (let n = v; n < DASHBOARD_FORMAT_VERSION; n++) {
    const step = MIGRATIONS[n];
    if (!step) return { ok: false, reason: 'invalid-version', version: v };
    doc = { ...step(doc), v: n + 1 };
  }
  return { ok: true, raw: doc, from: v };
}
