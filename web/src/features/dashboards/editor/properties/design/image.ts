// Background image processing in the browser (spec §8.7, CSP G10). The file is checked by its signature
// (PNG, JPEG, WebP; SVG and everything else is refused), decoded, scaled to at most 1920 px on the long edge,
// blurred if a blur is set (baked in with the canvas filter, never a runtime filter on a wall display) and
// re-encoded: JPEG with the quality stepped down from 0.82 until the data URL fits 128 KiB, PNG only for images
// with transparency. WebP is accepted as input but never produced. The result is uploaded once as a same-origin
// asset; the dashboard stores only { asset, width, height, … }.
import { LIMITS } from '../../../model/types';

export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';

/** Longest edge of the processed image (px). */
export const MAX_EDGE = 1920;
/** Length limit of the data URL (§2.3: 128 KiB, measured as the string length). */
export const DATA_URL_LIMIT: number = LIMITS.imageDataUrlBytes;
/** JPEG quality steps, from 0.82 down. */
export const JPEG_QUALITIES: readonly number[] = [0.82, 0.74, 0.66, 0.58, 0.5, 0.42, 0.35];
/**
 * Long-edge steps tried after the lowest quality failed. "At most 1920 px" allows smaller results; this keeps
 * photos usable that would not fit at 1920 px, before the "too large" message appears.
 */
export const EDGE_STEPS: readonly number[] = [1920, 1600, 1280];
/** Largest accepted input file (decoding cost); far above anything that compresses into the limit. */
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;

export type ImageErrorCode = 'type' | 'decode' | 'too-large' | 'input-too-large' | 'canvas';

export class ImageError extends Error {
  constructor(
    public code: ImageErrorCode,
    /** data-URL length of the smallest attempt (too-large) */
    public size?: number,
  ) {
    super(code);
    this.name = 'ImageError';
  }
}

/** File type from the signature bytes (the declared type and the name are not trusted). */
export function sniffImage(b: Uint8Array): ImageType | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/** Size that fits `max` on the long edge, keeping the aspect ratio; never enlarged. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 };
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

export interface EncodeAttempt {
  edge: number;
  quality: number | null;
  dataUrl: string;
}

/**
 * The encoding loop, independent of the canvas: tries every edge step, and per edge every JPEG quality (or PNG
 * once), and returns the first data URL within the limit. Throws ImageError('too-large', smallest size).
 */
export function encodeWithinLimit(encode: (edge: number, quality: number | null) => string, opts: { png: boolean; limit?: number; edges?: readonly number[]; qualities?: readonly number[] }): EncodeAttempt {
  const limit = opts.limit ?? DATA_URL_LIMIT;
  const edges = opts.edges ?? EDGE_STEPS;
  const qualities = opts.png ? [null] : (opts.qualities ?? JPEG_QUALITIES);
  let smallest = Infinity;
  for (const edge of edges) {
    for (const q of qualities) {
      const dataUrl = encode(edge, q);
      if (dataUrl.length <= limit) return { edge, quality: q, dataUrl };
      smallest = Math.min(smallest, dataUrl.length);
    }
  }
  throw new ImageError('too-large', Number.isFinite(smallest) ? smallest : undefined);
}

// ---------------------------------------------------------------------------------------------------------------
// Browser part

export interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  type: ImageType;
  /** release decoder resources */
  close: () => void;
}

/** Luminance extremes of the processed image (for the legibility check against the dim scrim). */
export interface ImageStats {
  /** dark end (10th percentile luminance) */
  dark: { r: number; g: number; b: number };
  /** light end (90th percentile luminance) */
  light: { r: number; g: number; b: number };
}

export interface ProcessedImage {
  dataUrl: string;
  width: number;
  height: number;
  type: 'image/jpeg' | 'image/png';
  /** data-URL length (what the limit measures) */
  size: number;
  stats: ImageStats | null;
}

/** Check and decode a file. */
export async function decodeImageFile(file: Blob): Promise<DecodedImage> {
  if (file.size > MAX_INPUT_BYTES) throw new ImageError('input-too-large');
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const type = sniffImage(head);
  if (!type) throw new ImageError('type');
  const blob = file.type === type ? file : new Blob([file], { type });
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { source: bmp, width: bmp.width, height: bmp.height, type, close: () => bmp.close() };
    } catch {
      /* fall back to an image element */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, type, close: () => undefined };
  } catch {
    throw new ImageError('decode');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Draw the image at w × h, with a baked blur. The image is overscanned by the blur radius, so the edges stay opaque. */
function render(img: DecodedImage, w: number, h: number, blur: number): HTMLCanvasElement {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  if (!ctx) throw new ImageError('canvas');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const b = Math.max(0, blur);
  if (b > 0 && 'filter' in ctx) {
    ctx.filter = `blur(${b.toFixed(1)}px)`;
    const o = b * 2;
    ctx.drawImage(img.source, -o, -o, w + 2 * o, h + 2 * o);
    ctx.filter = 'none';
  } else ctx.drawImage(img.source, 0, 0, w, h);
  return c;
}

/** True when any pixel is not fully opaque (sampled; PNG / WebP inputs only). */
function hasTransparency(c: HTMLCanvasElement): boolean {
  const ctx = c.getContext('2d');
  if (!ctx) return false;
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const stride = Math.max(1, Math.floor(data.length / 4 / 250_000)) * 4;
  for (let i = 3; i < data.length; i += stride) if (data[i] < 255) return true;
  return false;
}

/** Luminance extremes from a small copy of the image. */
export function imageStats(src: CanvasImageSource, w: number, h: number): ImageStats | null {
  const s = fitWithin(w, h, 64);
  const c = canvas(s.w, s.h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx || !s.w) return null;
  ctx.drawImage(src, 0, 0, s.w, s.h);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, s.w, s.h).data;
  } catch {
    return null;
  }
  const px: { r: number; g: number; b: number; l: number }[] = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    px.push({ r, g, b, l: 0.2126 * r + 0.7152 * g + 0.0722 * b });
  }
  if (!px.length) return null;
  px.sort((a, b) => a.l - b.l);
  const at = (q: number) => {
    const p = px[Math.min(px.length - 1, Math.max(0, Math.round(q * (px.length - 1))))];
    return { r: p.r, g: p.g, b: p.b };
  };
  return { dark: at(0.1), light: at(0.9) };
}

/**
 * Process a decoded image with a baked blur (px at 1920 px width). PNG output only when the image has
 * transparency; otherwise JPEG with stepped quality. Throws ImageError('too-large', size) above the limit.
 */
export function processImage(img: DecodedImage, blur: number): ProcessedImage {
  if (!img.width || !img.height) throw new ImageError('decode');
  const cache = new Map<number, HTMLCanvasElement>();
  const at = (edge: number) => {
    let c = cache.get(edge);
    if (!c) {
      const s = fitWithin(img.width, img.height, edge);
      c = render(img, s.w, s.h, blur * (Math.max(s.w, s.h) / MAX_EDGE));
      cache.set(edge, c);
    }
    return c;
  };
  const png = img.type !== 'image/jpeg' && hasTransparency(at(EDGE_STEPS[0]));
  const r = encodeWithinLimit((edge, q) => (png ? at(edge).toDataURL('image/png') : at(edge).toDataURL('image/jpeg', q ?? 0.82)), { png });
  const c = at(r.edge);
  return { dataUrl: r.dataUrl, width: c.width, height: c.height, type: png ? 'image/png' : 'image/jpeg', size: r.dataUrl.length, stats: imageStats(c, c.width, c.height) };
}

/** Stats of an already stored image (same origin, so the canvas is not tainted). */
export async function statsOfUrl(url: string): Promise<ImageStats | null> {
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return imageStats(img, img.naturalWidth, img.naturalHeight);
  } catch {
    return null;
  }
}
