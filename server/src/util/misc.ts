export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const now = () => Date.now();

export class LRU<K, V> {
  private m = new Map<K, V>();
  constructor(private max: number) {}
  get(k: K): V | undefined {
    const v = this.m.get(k);
    if (v !== undefined) {
      this.m.delete(k);
      this.m.set(k, v);
    }
    return v;
  }
  has(k: K) {
    return this.m.has(k);
  }
  set(k: K, v: V) {
    if (this.m.has(k)) this.m.delete(k);
    this.m.set(k, v);
    if (this.m.size > this.max) this.m.delete(this.m.keys().next().value as K);
  }
  get size() {
    return this.m.size;
  }
}

/** Ring buffer for in-memory time series. */
export class Ring<T> {
  private buf: T[] = [];
  constructor(private cap: number) {}
  push(v: T) {
    this.buf.push(v);
    if (this.buf.length > this.cap) this.buf.splice(0, this.buf.length - this.cap);
  }
  toArray() {
    return this.buf.slice();
  }
  last(): T | undefined {
    return this.buf[this.buf.length - 1];
  }
  get length() {
    return this.buf.length;
  }
}

export function round(n: number | null | undefined, d = 1): number | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

export function parseRangeList(spec: string): number[] {
  const out: number[] = [];
  for (const part of spec.split(',')) {
    const [a, b] = part.split('-').map((x) => Number(x.trim()));
    if (Number.isNaN(a)) continue;
    if (b === undefined || Number.isNaN(b)) out.push(a);
    else for (let i = a; i <= b; i++) out.push(i);
  }
  return out;
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return (e as any).code ? `${(e as any).code}: ${e.message}` : e.message;
  return String(e);
}

/** Simple fingerprint for log grouping: normalises numbers, IPs, hex and path IDs. */
export function fingerprint(s: string): string {
  const norm = s
    .replace(/\b[0-9a-f]{12,}\b/gi, '#')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '<ip>')
    .replace(/\b[0-9a-f:]{6,}\b/gi, '#')
    .replace(/\d+/g, 'N')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
  let h = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
