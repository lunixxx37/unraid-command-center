// Content-addressed image assets for dashboard backgrounds (spec §8.7).
// The browser processes the image and uploads it once as a data URL; the server checks the file signature,
// stores the bytes under their sha256 and serves them from the same origin (CSP img-src 'self').
import { createHash } from 'node:crypto';
import { stmt } from '../db/db.js';
import { LIMITS, ASSET_HASH_RE } from './limits.js';

export type AssetType = 'image/jpeg' | 'image/png' | 'image/webp';

const DATA_URL_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/** Detects JPEG / PNG / WebP from the first bytes. Everything else (SVG, GIF, HTML, …) is rejected. */
export function sniffImage(b: Uint8Array): AssetType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  )
    return 'image/webp';
  return null;
}

/** Largest accepted edge and pixel count of a background image (the editor re-encodes to ≤ 3840 px). */
export const MAX_IMAGE_EDGE = 8192;
export const MAX_IMAGE_PIXELS = 16 * 1024 * 1024;

/**
 * Reads width and height from the image header without decoding it (PNG IHDR, JPEG SOFn, WebP VP8 / VP8L / VP8X).
 * Returns null when the header is missing or malformed.
 */
export function imageSize(b: Uint8Array, type: AssetType): { w: number; h: number } | null {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (type === 'image/png') {
    // signature (8) + chunk length (4) + 'IHDR' (4) + width (4) + height (4)
    if (b.length < 24 || b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return null;
    return { w: u32be(16), h: u32be(20) };
  }
  if (type === 'image/webp') {
    if (b.length < 30) return null;
    const fourcc = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (fourcc === 'VP8 ') {
      // frame tag (3) + start code 9d 01 2a + 14-bit width / height
      if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
      return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff };
    }
    if (fourcc === 'VP8L') {
      if (b[20] !== 0x2f) return null;
      const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (fourcc === 'VP8X') return { w: u24le(24) + 1, h: u24le(27) + 1 };
    return null;
  }
  // JPEG: walk the marker segments up to the first SOFn (baseline, progressive, lossless, arithmetic)
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return null;
    let m = b[i + 1];
    while (m === 0xff && i + 2 < b.length) {
      i++;
      m = b[i + 1];
    }
    i += 2;
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue; // markers without a length
    if (m === 0xd9 || m === 0xda || i + 1 >= b.length) return null; // end of image / start of scan before a frame
    const len = u16be(i);
    if (len < 2) return null;
    const sof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (sof) {
      if (i + 7 > b.length) return null;
      return { w: u16be(i + 5), h: u16be(i + 3) };
    }
    i += len;
  }
  return null;
}

export type DecodeResult = { ok: true; bytes: Buffer; type: AssetType; width: number; height: number } | { ok: false; error: 'too_large' | 'invalid' | 'unsupported' | 'dimensions' };

/** Decodes and checks an image data URL. The type is taken from the signature, not from the declared MIME type. */
export function decodeDataUrl(v: unknown): DecodeResult {
  if (typeof v !== 'string') return { ok: false, error: 'invalid' };
  if (v.length > LIMITS.imageDataUrlBytes) return { ok: false, error: 'too_large' };
  const m = DATA_URL_RE.exec(v);
  if (!m) return { ok: false, error: v.startsWith('data:image/') ? 'unsupported' : 'invalid' };
  // strict base64: the regex already rejected foreign characters; the length must be a multiple of 4
  if (m[2].length % 4 !== 0) return { ok: false, error: 'invalid' };
  const bytes = Buffer.from(m[2], 'base64');
  const type = sniffImage(bytes);
  if (!type) return { ok: false, error: 'unsupported' };
  // a small file can declare a huge canvas (decompression bomb): check the header dimensions
  const size = imageSize(bytes, type);
  if (!size || size.w < 1 || size.h < 1) return { ok: false, error: 'invalid' };
  if (size.w > MAX_IMAGE_EDGE || size.h > MAX_IMAGE_EDGE || size.w * size.h > MAX_IMAGE_PIXELS) return { ok: false, error: 'dimensions' };
  return { ok: true, bytes, type, width: size.w, height: size.h };
}

export function hashBytes(b: Uint8Array): string {
  return createHash('sha256').update(b).digest('hex');
}

/** Stores the bytes (idempotent) and returns the asset descriptor. */
export function putAsset(bytes: Buffer, type: AssetType, now = Date.now()): { hash: string; bytes: number; type: AssetType } {
  const hash = hashBytes(bytes);
  stmt('INSERT INTO dashboard_assets(hash,type,bytes,created) VALUES(?,?,?,?) ON CONFLICT(hash) DO UPDATE SET created=excluded.created').run(hash, type, bytes, now);
  return { hash, bytes: bytes.length, type };
}

export function getAsset(hash: string): { type: AssetType; bytes: Buffer } | null {
  if (!ASSET_HASH_RE.test(hash)) return null;
  const r = stmt('SELECT type, bytes FROM dashboard_assets WHERE hash=?').get(hash) as { type: string; bytes: Uint8Array } | undefined;
  if (!r) return null;
  // re-check the stored type against the bytes so a tampered row can never be served as something else
  const type = sniffImage(r.bytes);
  if (!type) return null;
  return { type, bytes: Buffer.from(r.bytes) };
}

/** Total bytes of all stored assets (global cap, SEC-4). */
export function assetBytesTotal(): number {
  const r = stmt('SELECT COALESCE(SUM(length(bytes)), 0) AS n FROM dashboard_assets').get() as { n: number } | undefined;
  return Number(r?.n ?? 0);
}

export function assetExists(hash: string): boolean {
  return !!stmt('SELECT 1 AS x FROM dashboard_assets WHERE hash=?').get(hash);
}
