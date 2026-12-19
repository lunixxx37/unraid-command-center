import { describe, expect, it } from 'vitest';
import { DATA_URL_LIMIT, EDGE_STEPS, ImageError, JPEG_QUALITIES, encodeWithinLimit, fitWithin, sniffImage } from '../design/image';

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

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
    expect(fitWithin(3840, 2160, 1920)).toEqual({ w: 1920, h: 1080 });
    expect(fitWithin(1000, 4000, 1920)).toEqual({ w: 480, h: 1920 });
  });
  it('never enlarges', () => {
    expect(fitWithin(800, 600, 1920)).toEqual({ w: 800, h: 600 });
  });
  it('handles empty sizes', () => {
    expect(fitWithin(0, 100, 1920)).toEqual({ w: 0, h: 0 });
  });
});

describe('encodeWithinLimit', () => {
  it('steps the JPEG quality down from 0.82 until the data URL fits', () => {
    const tried: (number | null)[] = [];
    const r = encodeWithinLimit(
      (_edge, q) => {
        tried.push(q);
        return 'x'.repeat(q !== null && q <= 0.58 ? 1000 : 5000);
      },
      { png: false, limit: 2000 },
    );
    expect(tried).toEqual([0.82, 0.74, 0.66, 0.58]);
    expect(r).toMatchObject({ edge: EDGE_STEPS[0], quality: 0.58 });
  });
  it('tries a smaller edge only after the lowest quality failed', () => {
    const calls: [number, number | null][] = [];
    const r = encodeWithinLimit(
      (edge, q) => {
        calls.push([edge, q]);
        return 'x'.repeat(edge <= 1600 ? 10 : 99999);
      },
      { png: false, limit: 100 },
    );
    expect(calls.length).toBe(JPEG_QUALITIES.length + 1);
    expect(r.edge).toBe(1600);
  });
  it('encodes PNG once per edge', () => {
    const calls: (number | null)[] = [];
    expect(() => encodeWithinLimit((_e, q) => (calls.push(q), 'x'.repeat(500)), { png: true, limit: 100 })).toThrow(ImageError);
    expect(calls).toEqual(EDGE_STEPS.map(() => null));
  });
  it('reports the smallest attempt when nothing fits', () => {
    let n = 0;
    try {
      encodeWithinLimit(() => 'x'.repeat(300_000 - n++ * 1000), { png: false });
      throw new Error('expected a failure');
    } catch (e) {
      expect(e).toBeInstanceOf(ImageError);
      expect((e as ImageError).code).toBe('too-large');
      expect((e as ImageError).size).toBe(300_000 - (n - 1) * 1000);
    }
  });
  it('uses the 128 KiB data-URL limit by default', () => {
    expect(DATA_URL_LIMIT).toBe(128 * 1024);
    const r = encodeWithinLimit(() => 'x'.repeat(DATA_URL_LIMIT), { png: false });
    expect(r.quality).toBe(0.82);
  });
});
