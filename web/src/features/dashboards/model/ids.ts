// Identifiers of dashboards, sections, widgets and groups (spec §2.3).
// 12 random bytes from crypto.getRandomValues, written as 24 lowercase hex characters after a type prefix.
// crypto.randomUUID and crypto.subtle are deliberately not used: they do not exist over plain HTTP (G2).

export type IdPrefix = 'd' | 's' | 'w' | 'g';

/** Form of every id; the server checks the same pattern. */
export const ID_RE = /^[dswg]_[0-9a-f]{24}$/;

const PREFIX_RE: Record<IdPrefix, RegExp> = {
  d: /^d_[0-9a-f]{24}$/,
  s: /^s_[0-9a-f]{24}$/,
  w: /^w_[0-9a-f]{24}$/,
  g: /^g_[0-9a-f]{24}$/,
};

const HEX = '0123456789abcdef';

/** New id, e.g. newId('w') → 'w_3f9c…' (24 hex). Accepts 'w' or 'w_'. */
export function newId(prefix: IdPrefix | `${IdPrefix}_`): string {
  const p = prefix.charAt(0) as IdPrefix;
  if (!(p in PREFIX_RE)) throw new Error(`newId: unknown prefix ${prefix}`);
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let out = `${p}_`;
  for (const b of bytes) out += HEX[b >> 4] + HEX[b & 15];
  return out;
}

/** True when `v` is a well-formed id (optionally of the given type). */
export function isId(v: unknown, prefix?: IdPrefix): v is string {
  if (typeof v !== 'string') return false;
  return prefix ? PREFIX_RE[prefix].test(v) : ID_RE.test(v);
}
