// Image dimensions from the file header, without decoding the pixels (SEC-1). A small file can declare a huge canvas
// (zlib compresses runs of zeros about 1000:1), so an imported image is checked here before anything decodes it.
// Mirrors imageSize() in server/src/dashboards/assets.ts.

/** Largest accepted edge and pixel count of an imported background image (the editor re-encodes to ≤ 1920 px). */
export const MAX_IMAGE_EDGE = 8192;
export const MAX_IMAGE_PIXELS = 16 * 1024 * 1024;

export type HeaderImageType = 'png' | 'jpeg' | 'webp';

/** Width and height read from a PNG IHDR, JPEG SOFn or WebP VP8 / VP8L / VP8X header; null when malformed. */
export function imageHeaderSize(b: Uint8Array, type: HeaderImageType): { w: number; h: number } | null {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (type === 'png') {
    if (b.length < 24 || b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return null;
    return { w: u32be(16), h: u32be(20) };
  }
  if (type === 'webp') {
    if (b.length < 30) return null;
    const fourcc = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (fourcc === 'VP8 ') {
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
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return null;
    let m = b[i + 1];
    while (m === 0xff && i + 2 < b.length) {
      i++;
      m = b[i + 1];
    }
    i += 2;
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
    if (m === 0xd9 || m === 0xda || i + 1 >= b.length) return null;
    const len = u16be(i);
    if (len < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 7 > b.length) return null;
      return { w: u16be(i + 5), h: u16be(i + 3) };
    }
    i += len;
  }
  return null;
}

/** True when the declared size is within the limits (and not zero). */
export function imageSizeAccepted(s: { w: number; h: number } | null): boolean {
  return !!s && s.w >= 1 && s.h >= 1 && s.w <= MAX_IMAGE_EDGE && s.h <= MAX_IMAGE_EDGE && s.w * s.h <= MAX_IMAGE_PIXELS;
}

/** Bytes of a base64 string (atob; throws on invalid input). */
export function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
