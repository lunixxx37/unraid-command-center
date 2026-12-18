// Parsers for /proc/net/dev and /proc/net/{tcp,tcp6,udp,udp6}.
import { hexToIp } from '../util/ip.js';

export interface NetDevRow { name: string; rxBytes: number; rxPackets: number; rxErrs: number; rxDrop: number; txBytes: number; txPackets: number; txErrs: number; txDrop: number }

export function parseNetDev(text: string): NetDevRow[] {
  const out: NetDevRow[] = [];
  for (const line of text.split('\n').slice(2)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const name = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().split(/\s+/).map(Number);
    out.push({ name, rxBytes: v[0], rxPackets: v[1], rxErrs: v[2], rxDrop: v[3], txBytes: v[8], txPackets: v[9], txErrs: v[10], txDrop: v[11] });
  }
  return out;
}

export const TCP_STATES: Record<string, string> = {
  '01': 'ESTABLISHED', '02': 'SYN_SENT', '03': 'SYN_RECV', '04': 'FIN_WAIT1', '05': 'FIN_WAIT2', '06': 'TIME_WAIT', '07': 'CLOSE',
  '08': 'CLOSE_WAIT', '09': 'LAST_ACK', '0A': 'LISTEN', '0B': 'CLOSING', '0C': 'NEW_SYN_RECV',
};

export interface SockRow { proto: 'tcp' | 'udp'; lip: string; lport: number; rip: string; rport: number; state: string; inode: string; uid: number }

export function parseSockets(text: string, proto: 'tcp' | 'udp'): SockRow[] {
  const out: SockRow[] = [];
  const lines = text.split('\n');
  for (let k = 1; k < lines.length; k++) {
    const p = lines[k].trim().split(/\s+/);
    if (p.length < 10) continue;
    const [la, lp] = p[1].split(':');
    const [ra, rp] = p[2].split(':');
    out.push({
      proto,
      lip: hexToIp(la), lport: parseInt(lp, 16),
      rip: hexToIp(ra), rport: parseInt(rp, 16),
      state: proto === 'tcp' ? TCP_STATES[p[3]] ?? p[3] : p[3] === '07' ? 'UNCONN' : p[3] === '01' ? 'ESTABLISHED' : p[3],
      uid: Number(p[7]),
      inode: p[9],
    });
  }
  return out;
}
