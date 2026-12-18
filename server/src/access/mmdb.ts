// Minimal MaxMind DB reader (MMDB v2) with positional reads through a page cache.
// The ~130 MB database is not loaded into RAM.
import fs from 'node:fs';
import { LRU } from '../util/misc.js';

const MARKER = Buffer.from([0xab, 0xcd, 0xef, ...Buffer.from('MaxMind.com')]);
const PAGE = 4096;

export class MmdbReader {
  private fd: number;
  private size: number;
  private pages = new LRU<number, Buffer>(3000); // ~12 MB
  meta: any;
  private nodeCount = 0;
  private recordSize = 0;
  private nodeBytes = 0;
  private treeSize = 0;
  private dataStart = 0;
  private ipv4Start = 0;
  private cache = new LRU<string, any>(20000);

  constructor(public file: string) {
    this.fd = fs.openSync(file, 'r');
    this.size = fs.fstatSync(this.fd).size;
    const tailLen = Math.min(this.size, 128 * 1024);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(this.fd, tail, 0, tailLen, this.size - tailLen);
    const idx = tail.lastIndexOf(MARKER);
    if (idx < 0) throw new Error('Not an MMDB file (metadata marker missing)');
    const metaStart = this.size - tailLen + idx + MARKER.length;
    this.meta = this.decode(metaStart, metaStart)[0];
    this.nodeCount = this.meta.node_count;
    this.recordSize = this.meta.record_size;
    this.nodeBytes = (this.recordSize * 2) / 8;
    this.treeSize = this.nodeCount * this.nodeBytes;
    this.dataStart = this.treeSize + 16;
    // IPv4 start node in the IPv6 tree: 96 zero bits
    let node = 0;
    if (this.meta.ip_version === 6) {
      for (let i = 0; i < 96 && node < this.nodeCount; i++) node = this.record(node, 0);
    }
    this.ipv4Start = node;
  }

  close() {
    try {
      fs.closeSync(this.fd);
    } catch { /* ignore */ }
  }

  private bytes(pos: number, len: number): Buffer {
    const first = Math.floor(pos / PAGE);
    const last = Math.floor((pos + len - 1) / PAGE);
    if (first === last) {
      const p = this.page(first);
      return p.subarray(pos - first * PAGE, pos - first * PAGE + len);
    }
    const out = Buffer.alloc(len);
    let o = 0;
    for (let pg = first; pg <= last; pg++) {
      const p = this.page(pg);
      const s = pg === first ? pos - first * PAGE : 0;
      const e = pg === last ? pos + len - pg * PAGE : PAGE;
      p.copy(out, o, s, e);
      o += e - s;
    }
    return out;
  }

  private page(n: number): Buffer {
    let p = this.pages.get(n);
    if (!p) {
      p = Buffer.alloc(PAGE);
      fs.readSync(this.fd, p, 0, PAGE, n * PAGE);
      this.pages.set(n, p);
    }
    return p;
  }

  private record(node: number, bit: number): number {
    const b = this.bytes(node * this.nodeBytes, this.nodeBytes);
    switch (this.recordSize) {
      case 24:
        return bit ? b.readUIntBE(3, 3) : b.readUIntBE(0, 3);
      case 28:
        return bit ? ((b[3] & 0x0f) << 24) | b.readUIntBE(4, 3) : (((b[3] & 0xf0) << 20) | b.readUIntBE(0, 3)) >>> 0;
      case 32:
        return bit ? b.readUInt32BE(4) : b.readUInt32BE(0);
      default:
        throw new Error(`record_size ${this.recordSize} not supported`);
    }
  }

  /** Decodes a data element at pos. base = start of the data section (for pointers). Returns [value, next position]. */
  private decode(pos: number, base: number): [any, number] {
    const cb = this.bytes(pos, 1)[0];
    pos++;
    let type = cb >> 5;
    if (type === 1) {
      const ss = (cb >> 3) & 3;
      const v = cb & 7;
      let ptr: number;
      if (ss === 0) { ptr = (v << 8) | this.bytes(pos, 1)[0]; pos += 1; }
      else if (ss === 1) { const b = this.bytes(pos, 2); ptr = ((v << 16) | (b[0] << 8) | b[1]) + 2048; pos += 2; }
      else if (ss === 2) { const b = this.bytes(pos, 3); ptr = ((v << 24) | (b[0] << 16) | (b[1] << 8) | b[2]) + 526336; pos += 3; }
      else { ptr = this.bytes(pos, 4).readUInt32BE(0); pos += 4; }
      const [val] = this.decode(base + ptr, base);
      return [val, pos];
    }
    if (type === 0) {
      type = 7 + this.bytes(pos, 1)[0];
      pos++;
    }
    let size = cb & 0x1f;
    if (size === 29) { size = 29 + this.bytes(pos, 1)[0]; pos += 1; }
    else if (size === 30) { size = 285 + this.bytes(pos, 2).readUInt16BE(0); pos += 2; }
    else if (size === 31) { size = 65821 + this.bytes(pos, 3).readUIntBE(0, 3); pos += 3; }
    switch (type) {
      case 2: return [this.bytes(pos, size).toString('utf8'), pos + size];
      case 3: return [this.bytes(pos, 8).readDoubleBE(0), pos + 8];
      case 4: return [Buffer.from(this.bytes(pos, size)), pos + size];
      case 5: case 6: case 9: case 10: {
        let n = 0;
        const b = this.bytes(pos, size);
        for (let i = 0; i < size; i++) n = n * 256 + b[i];
        return [n, pos + size];
      }
      case 7: {
        const o: Record<string, any> = {};
        for (let i = 0; i < size; i++) {
          const [k, p1] = this.decode(pos, base);
          const [v, p2] = this.decode(p1, base);
          o[k] = v;
          pos = p2;
        }
        return [o, pos];
      }
      case 8: {
        const b = Buffer.alloc(4);
        this.bytes(pos, size).copy(b, 4 - size);
        return [b.readInt32BE(0), pos + size];
      }
      case 11: {
        const a: any[] = [];
        for (let i = 0; i < size; i++) {
          const [v, p1] = this.decode(pos, base);
          a.push(v);
          pos = p1;
        }
        return [a, pos];
      }
      case 14: return [size !== 0, pos];
      case 15: return [this.bytes(pos, 4).readFloatBE(0), pos + 4];
      default: return [null, pos + size];
    }
  }

  lookup(ip: string): any | null {
    const c = this.cache.get(ip);
    if (c !== undefined) return c;
    const bits = ipToBits(ip);
    if (!bits) return null;
    let node = bits.length === 32 ? this.ipv4Start : 0;
    for (let i = 0; i < bits.length && node < this.nodeCount; i++) node = this.record(node, bits[i]);
    let res: any = null;
    if (node > this.nodeCount) {
      const off = node - this.nodeCount + this.treeSize;
      res = this.decode(off, this.dataStart)[0];
    }
    this.cache.set(ip, res);
    return res;
  }
}

function ipToBits(ip: string): number[] | null {
  if (ip.includes('.') && !ip.includes(':')) {
    const p = ip.split('.').map(Number);
    if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255))) return null;
    const out: number[] = [];
    for (const b of p) for (let i = 7; i >= 0; i--) out.push((b >> i) & 1);
    return out;
  }
  // expand IPv6
  let [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  if (tail === undefined && h.length !== 8) return null;
  const groups = [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    const v = parseInt(g || '0', 16);
    if (!(v >= 0 && v <= 0xffff)) return null;
    for (let i = 15; i >= 0; i--) out.push((v >> i) & 1);
  }
  return out;
}
