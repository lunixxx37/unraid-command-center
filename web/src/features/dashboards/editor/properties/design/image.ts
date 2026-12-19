// Background image processing in the browser (spec §8.7, CSP G10). The file is checked by its signature
// (PNG, JPEG, WebP; SVG and everything else is refused), decoded, scaled to at most 3840 px on the long edge
// (smaller images are never enlarged), blurred if a blur is set (baked in with the canvas filter, never a runtime
// filter on a wall display) and re-encoded within the 1 MiB data-URL limit:
//   - opaque images: WebP when the browser can encode it, otherwise JPEG, with the quality stepped down from 0.86;
//   - images with transparency: PNG, and when the PNG does not fit, WebP with alpha (if the browser encodes WebP).
// Only after the lowest quality failed is the next smaller long edge tried (3840 → 3200 → … → 1280). The result is
// uploaded once as a same-origin asset; the dashboard stores only { asset, width, height, … }.
import { LIMITS } from '../../../model/types';

export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';
/** Formats the pipeline produces. */
export type OutputType = 'image/jpeg' | 'image/webp' | 'image/png';

/** Longest edge of the processed image (px); smaller images keep their size. */
export const MAX_EDGE = 3840;
/** The baked blur is defined in px at this long edge (1920 px wide), so documents keep their look at any output size. */
export const BLUR_REFERENCE_EDGE = 1920;
/** Length limit of the data URL (§2.3: 1 MiB, measured as the string length). */
export const DATA_URL_LIMIT: number = LIMITS.imageDataUrlBytes;
/** Quality steps of the lossy formats (WebP, JPEG), from 0.86 down. */
export const QUALITIES: readonly number[] = [0.86, 0.8, 0.74, 0.68, 0.6, 0.52, 0.44];
/** @deprecated use QUALITIES (the steps apply to WebP and JPEG alike) */
export const JPEG_QUALITIES: readonly number[] = QUALITIES;
/**
 * Long-edge steps tried after the lowest quality failed. "At most 3840 px" allows smaller results; this keeps
 * photos usable that would not fit at full size, before the "too large" message appears.
 */
export const EDGE_STEPS: readonly number[] = [3840, 3200, 2560, 1920, 1600, 1280];
/** Largest accepted input file (decoding cost); far above anything that compresses into the limit. */
export const MAX_INPUT_BYTES = 40 * 1024 * 1024;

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

/** One encoding of a canvas: a format and its quality (null = lossless PNG). */
export interface EncodeStep {
  type: OutputType;
  quality: number | null;
}

export interface EncodeAttempt {
  edge: number;
  type: OutputType;
  quality: number | null;
  dataUrl: string;
}

/**
 * Encodings tried per edge, in order. Opaque images: the lossy format (WebP when the browser encodes it, else
 * JPEG) with every quality step. Images with transparency: PNG once, then WebP with alpha when available.
 */
export function encodeSteps(opts: { alpha: boolean; webp: boolean; qualities?: readonly number[] }): EncodeStep[] {
  const qualities = opts.qualities ?? QUALITIES;
  if (opts.alpha) return [{ type: 'image/png', quality: null }, ...(opts.webp ? qualities.map((q) => ({ type: 'image/webp' as const, quality: q })) : [])];
  const type: OutputType = opts.webp ? 'image/webp' : 'image/jpeg';
  return qualities.map((q) => ({ type, quality: q }));
}

/**
 * The encoding loop, independent of the canvas: tries every edge step, and per edge every encoding step, and
 * returns the first data URL within the limit. A data URL of another type than requested (a browser that does not
 * encode it falls back to PNG) is skipped. Throws ImageError('too-large', smallest size).
 */
export function encodeWithinLimit(encode: (edge: number, step: EncodeStep) => string, opts: { steps: readonly EncodeStep[]; limit?: number; edges?: readonly number[] }): EncodeAttempt {
  const limit = opts.limit ?? DATA_URL_LIMIT;
  const edges = opts.edges ?? EDGE_STEPS;
  let smallest = Infinity;
  for (const edge of edges) {
    for (const step of opts.steps) {
      const dataUrl = encode(edge, step);
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith(`data:${step.type}`)) continue;
      if (dataUrl.length <= limit) return { edge, type: step.type, quality: step.quality, dataUrl };
      smallest = Math.min(smallest, dataUrl.length);
    }
  }
  throw new ImageError('too-large', Number.isFinite(smallest) ? smallest : undefined);
}

/** Blur radius (px) at an output long edge, for a blur defined at BLUR_REFERENCE_EDGE. */
export function scaledBlur(blur: number, longEdge: number): number {
  return Math.max(0, blur) * (longEdge / BLUR_REFERENCE_EDGE);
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
  type: OutputType;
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

let webpSupport: boolean | null = null;

/** True when the browser's canvas encodes WebP (checked once with a 1 × 1 canvas). */
export function canEncodeWebP(): boolean {
  if (webpSupport !== null) return webpSupport;
  try {
    const url = canvas(1, 1).toDataURL('image/webp', 0.8);
    webpSupport = typeof url === 'string' && url.startsWith('data:image/webp');
  } catch {
    webpSupport = false;
  }
  return webpSupport;
}

/** Forget the cached WebP check (tests). */
export function resetEncoderSupport(): void {
  webpSupport = null;
}

/**
 * Process a decoded image with a baked blur (px at 1920 px width; the radius is scaled with the output size).
 * Opaque images become WebP (or JPEG without WebP support) with stepped quality; images with transparency PNG, or
 * WebP with alpha when the PNG is too large. Throws ImageError('too-large', size) above the limit.
 */
export function processImage(img: DecodedImage, blur: number): ProcessedImage {
  if (!img.width || !img.height) throw new ImageError('decode');
  const cache = new Map<number, HTMLCanvasElement>();
  const at = (edge: number) => {
    let c = cache.get(edge);
    if (!c) {
      // one large canvas at a time (a 3840 px canvas holds about 33 MB of pixels)
      for (const old of cache.values()) old.width = 0;
      cache.clear();
      const s = fitWithin(img.width, img.height, edge);
      c = render(img, s.w, s.h, scaledBlur(blur, Math.max(s.w, s.h)));
      cache.set(edge, c);
    }
    return c;
  };
  // edges at or above the image size all give the original size: try that size once
  const full = Math.max(img.width, img.height);
  const edges = EDGE_STEPS.filter((e, i) => i === 0 || e < full);
  const alpha = img.type !== 'image/jpeg' && hasTransparency(at(edges[0]));
  const steps = encodeSteps({ alpha, webp: canEncodeWebP() });
  const r = encodeWithinLimit((edge, step) => (step.quality === null ? at(edge).toDataURL(step.type) : at(edge).toDataURL(step.type, step.quality)), { steps, edges });
  const c = at(r.edge);
  return { dataUrl: r.dataUrl, width: c.width, height: c.height, type: r.type, size: r.dataUrl.length, stats: imageStats(c, c.width, c.height) };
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
