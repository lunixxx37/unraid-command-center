// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DATA_URL_LIMIT,
  EDGE_STEPS,
  ImageError,
  MAX_EDGE,
  QUALITIES,
  canEncodeWebP,
  encodeSteps,
  encodeWithinLimit,
  fitWithin,
  processImage,
  resetEncoderSupport,
  scaledBlur,
  sniffImage,
  type DecodedImage,
  type EncodeStep,
} from '../design/image';

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
const url = (type: string, n: number) => `data:${type};base64,${'x'.repeat(Math.max(0, n - type.length - 13))}`;
const jpeg = (n: number) => url('image/jpeg', n);
const JPEG_STEPS = encodeSteps({ alpha: false, webp: false });

describe('sniffImage', () => {
  it('recognises PNG, JPEG and WebP by their signature', () => {
    expect(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffImage(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe('image/webp');
  });
  it('refuses SVG, GIF and anything else', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(sniffImage(svg)).toBeNull();
    expect(sniffImage(new TextEncoder().encode('GIF89a......'))).toBeNull();
    expect(sniffImage(new Uint8Array([]))).toBeNull();
    // RIFF container that is not WebP (e.g. WAV)
    expect(sniffImage(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45))).toBeNull();
  });
});

describe('fitWithin', () => {
  it('scales the long edge down to the maximum and keeps the ratio', () => {
    expect(fitWithin(7680, 4320, MAX_EDGE)).toEqual({ w: 3840, h: 2160 });
    expect(fitWithin(3840, 2160, 1920)).toEqual({ w: 1920, h: 1080 });
    expect(fitWithin(1000, 4000, 1920)).toEqual({ w: 480, h: 1920 });
  });
  it('never enlarges', () => {
    expect(fitWithin(800, 600, MAX_EDGE)).toEqual({ w: 800, h: 600 });
  });
  it('handles empty sizes', () => {
    expect(fitWithin(0, 100, 1920)).toEqual({ w: 0, h: 0 });
  });
});

describe('encodeSteps', () => {
  it('uses WebP for opaque images when the browser encodes it, else JPEG', () => {
    expect(encodeSteps({ alpha: false, webp: true }).map((s) => s.type)).toEqual(QUALITIES.map(() => 'image/webp'));
    expect(JPEG_STEPS.map((s) => s.type)).toEqual(QUALITIES.map(() => 'image/jpeg'));
    expect(JPEG_STEPS[0].quality).toBe(0.86);
  });
  it('tries PNG first for images with transparency, then WebP with alpha', () => {
    expect(encodeSteps({ alpha: true, webp: false })).toEqual([{ type: 'image/png', quality: null }]);
    const s = encodeSteps({ alpha: true, webp: true });
    expect(s[0]).toEqual({ type: 'image/png', quality: null });
    expect(s.slice(1).every((x) => x.type === 'image/webp' && x.quality !== null)).toBe(true);
  });
});

describe('encodeWithinLimit', () => {
  it('steps the quality down from 0.86 until the data URL fits', () => {
    const tried: (number | null)[] = [];
    const r = encodeWithinLimit(
      (_edge, s) => {
        tried.push(s.quality);
        return jpeg(s.quality !== null && s.quality <= 0.68 ? 1000 : 5000);
      },
      { steps: JPEG_STEPS, limit: 2000 },
    );
    expect(tried).toEqual([0.86, 0.8, 0.74, 0.68]);
    expect(r).toMatchObject({ edge: EDGE_STEPS[0], quality: 0.68, type: 'image/jpeg' });
  });
  it('tries a smaller edge only after the lowest quality failed', () => {
    const calls: [number, number | null][] = [];
    const r = encodeWithinLimit(
      (edge, s) => {
        calls.push([edge, s.quality]);
        return jpeg(edge <= 3200 ? 10 : 99999);
      },
      { steps: JPEG_STEPS, limit: 100 },
    );
    expect(calls.length).toBe(QUALITIES.length + 1);
    expect(r.edge).toBe(3200);
  });
  it('encodes PNG once per edge, then falls back to WebP with alpha at the same edge', () => {
    const calls: EncodeStep[] = [];
    const steps = encodeSteps({ alpha: true, webp: true });
    const r = encodeWithinLimit(
      (_e, s) => {
        calls.push(s);
        return url(s.type, s.type === 'image/png' ? 500 : s.quality! <= 0.8 ? 50 : 500);
      },
      { steps, limit: 100 },
    );
    expect(calls.map((c) => c.type)).toEqual(['image/png', 'image/webp', 'image/webp']);
    expect(r).toMatchObject({ edge: EDGE_STEPS[0], type: 'image/webp', quality: 0.8 });
  });
  it('fails for PNG-only images after every edge', () => {
    const calls: (number | null)[] = [];
    expect(() => encodeWithinLimit((_e, s) => (calls.push(s.quality), url('image/png', 500)), { steps: encodeSteps({ alpha: true, webp: false }), limit: 100 })).toThrow(ImageError);
    expect(calls).toEqual(EDGE_STEPS.map(() => null));
  });
  it('skips a data URL of another type (a browser falling back to PNG)', () => {
    const r = encodeWithinLimit((_e, s) => (s.quality === 0.86 ? url('image/png', 10) : url(s.type, 10)), { steps: encodeSteps({ alpha: false, webp: true }), limit: 100 });
    expect(r).toMatchObject({ type: 'image/webp', quality: 0.8 });
  });
  it('reports the smallest attempt when nothing fits', () => {
    let n = 0;
    try {
      encodeWithinLimit(() => jpeg(DATA_URL_LIMIT + 300_000 - n++ * 1000), { steps: JPEG_STEPS });
      throw new Error('expected a failure');
    } catch (e) {
      expect(e).toBeInstanceOf(ImageError);
      expect((e as ImageError).code).toBe('too-large');
      expect((e as ImageError).size).toBe(DATA_URL_LIMIT + 300_000 - (n - 1) * 1000);
    }
  });
  it('uses the 1 MiB data-URL limit by default', () => {
    expect(DATA_URL_LIMIT).toBe(1024 * 1024);
    const r = encodeWithinLimit(() => jpeg(DATA_URL_LIMIT), { steps: JPEG_STEPS });
    expect(r.quality).toBe(0.86);
  });
});

describe('scaledBlur', () => {
  it('keeps the blur defined at 1920 px and scales it with the output size', () => {
    expect(scaledBlur(8, 1920)).toBe(8);
    expect(scaledBlur(8, 3840)).toBe(16);
    expect(scaledBlur(8, 960)).toBe(4);
    expect(scaledBlur(-2, 1920)).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// processImage with a fake canvas (jsdom has no canvas): the encoded size depends on the pixel count and quality.

interface FakeCanvasOpts {
  webp: boolean;
  alpha?: boolean;
  /** data-URL length per pixel at quality 1 */
  bytesPerPixel: number;
}

function fakeCanvas(o: FakeCanvasOpts) {
  const filters: string[] = [];
  const encoded: { type: string; quality: number | undefined; w: number; h: number }[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const c = this;
    return {
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      set filter(v: string) {
        if (v !== 'none') filters.push(v);
      },
      get filter() {
        return 'none';
      },
      drawImage() {},
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(Math.max(1, w * h) * 4).fill(200);
        if (!o.alpha) for (let i = 3; i < data.length; i += 4) data[i] = 255;
        return { data, width: c.width, height: c.height };
      },
    } as unknown as CanvasRenderingContext2D;
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement, type?: string, quality?: unknown) {
    const t = type === 'image/webp' && !o.webp ? 'image/png' : (type ?? 'image/png');
    const q = typeof quality === 'number' ? quality : 1;
    encoded.push({ type: t, quality: typeof quality === 'number' ? quality : undefined, w: this.width, h: this.height });
    return url(t, Math.round(this.width * this.height * o.bytesPerPixel * (t === 'image/png' ? 1 : q)));
  });
  return { filters, encoded };
}

const decoded = (w: number, h: number, type: DecodedImage['type'] = 'image/jpeg'): DecodedImage => ({ source: {} as CanvasImageSource, width: w, height: h, type, close: () => undefined });

describe('processImage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetEncoderSupport();
  });

  it('produces WebP at up to 3840 px when the browser encodes WebP', () => {
    const f = fakeCanvas({ webp: true, bytesPerPixel: 0.1 });
    expect(canEncodeWebP()).toBe(true);
    const r = processImage(decoded(6000, 4000), 0);
    expect(r.type).toBe('image/webp');
    expect(r.width).toBe(3840);
    expect(r.height).toBe(2560);
    expect(r.size).toBeLessThanOrEqual(DATA_URL_LIMIT);
    expect(f.encoded.at(-1)?.quality).toBe(0.86);
  });

  it('falls back to JPEG without WebP support', () => {
    fakeCanvas({ webp: false, bytesPerPixel: 0.1 });
    expect(processImage(decoded(1600, 900), 0).type).toBe('image/jpeg');
  });

  it('never enlarges a small image and tries its own size once', () => {
    const f = fakeCanvas({ webp: true, bytesPerPixel: 10 });
    expect(() => processImage(decoded(1000, 500), 0)).toThrow(ImageError);
    const sizes = [...new Set(f.encoded.filter((e) => e.w > 1).map((e) => e.w))];
    // 1000 px (own size, instead of 3840 / 3200 / 2560 / 1920 / 1600 / 1280 which would all be 1000 px)
    expect(sizes).toEqual([1000]);
  });

  it('steps down the edge for large photos before giving up', () => {
    // 0.25 bytes per pixel at q 0.44: 3200 × 1800 ≈ 1.44 MB, 2560 × 1440 ≈ 0.92 MB
    fakeCanvas({ webp: true, bytesPerPixel: 0.25 / 0.44 });
    const r = processImage(decoded(3840, 2160), 0);
    expect(r.width).toBe(2560);
  });

  it('keeps PNG for transparent images and falls back to WebP with alpha', () => {
    fakeCanvas({ webp: true, alpha: true, bytesPerPixel: 0.05 });
    expect(processImage(decoded(1200, 800, 'image/png'), 0).type).toBe('image/png');
    vi.restoreAllMocks();
    fakeCanvas({ webp: true, alpha: true, bytesPerPixel: 0.6 });
    const r = processImage(decoded(1920, 1080, 'image/png'), 0);
    expect(r.type).toBe('image/webp');
    expect(r.width).toBe(1920);
  });

  it('scales the baked blur with the output size (defined at 1920 px)', () => {
    const f = fakeCanvas({ webp: true, bytesPerPixel: 0.01 });
    processImage(decoded(3840, 2160), 6);
    expect(f.filters).toContain('blur(12.0px)');
  });
});
