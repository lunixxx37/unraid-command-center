// IP helpers: private/public classification, normalisation, hex decoding from /proc/net/tcp.

export function normalizeIp(ip: string): string {
  if (ip.startsWith('::ffff:') && ip.includes('.')) return ip.slice(7);
  return ip;
}

function v4ToInt(ip: string): number | null {
  const p = ip.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const s of p) {
    const v = Number(s);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = (n << 8) + v;
  }
  return n >>> 0;
}

const V4_PRIVATE: [number, number][] = [
  ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['100.64.0.0', 10], ['0.0.0.0', 8], ['224.0.0.0', 4], ['240.0.0.0', 4], ['192.0.0.0', 24], ['198.18.0.0', 15],
].map(([b, m]) => [v4ToInt(b as string)!, m as number]);

export function isIPv4(ip: string) {
  return v4ToInt(ip) !== null;
}

/** true for RFC 1918, loopback, link-local, CGNAT, multicast, ULA etc. – these are never geolocated. */
export function isPrivateIp(ipRaw: string): boolean {
  const ip = normalizeIp(ipRaw);
  const n = v4ToInt(ip);
  if (n !== null) {
    return V4_PRIVATE.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return ((n & mask) >>> 0) === ((base & mask) >>> 0);
    });
  }
  const l = ip.toLowerCase();
  if (l === '::' || l === '::1') return true;
  if (l.startsWith('fe8') || l.startsWith('fe9') || l.startsWith('fea') || l.startsWith('feb')) return true;
  if (l.startsWith('fc') || l.startsWith('fd')) return true; // ULA
  if (l.startsWith('ff')) return true; // multicast
  return false;
}

/** /proc/net/tcp hex address → IP string. */
export function hexToIp(hex: string): string {
  if (hex.length === 8) {
    const b = [6, 4, 2, 0].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return b.join('.');
  }
  // IPv6: 4 groups of 32 bits, each little-endian
  const words: string[] = [];
  for (let g = 0; g < 4; g++) {
    const w = hex.slice(g * 8, g * 8 + 8);
    const le = w.match(/../g)!.reverse().join('');
    words.push(le.slice(0, 4), le.slice(4, 8));
  }
  const full = words.map((w) => w.toLowerCase());
  // ::ffff:a.b.c.d
  if (full.slice(0, 5).every((w) => w === '0000') && full[5] === 'ffff') {
    const a = parseInt(full[6], 16), b = parseInt(full[7], 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return compressV6(full.map((w) => w.replace(/^0+(?=.)/, '')));
}

function compressV6(parts: string[]): string {
  let best = -1, bestLen = 0;
  for (let i = 0; i < parts.length; ) {
    if (parts[i] !== '0') { i++; continue; }
    let j = i;
    while (j < parts.length && parts[j] === '0') j++;
    if (j - i > bestLen) { best = i; bestLen = j - i; }
    i = j;
  }
  if (bestLen < 2) return parts.join(':');
  const head = parts.slice(0, best).join(':');
  const tail = parts.slice(best + bestLen).join(':');
  return `${head}::${tail}`;
}

/** Classifies the remote address of an HTTP request (for the LAN guard). */
export function isLanClient(ip: string): boolean {
  return isPrivateIp(ip);
}
