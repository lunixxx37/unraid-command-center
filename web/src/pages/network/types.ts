import type { SourceQ } from '@/components/ui';
import type { ConnSummary, Iface, PingState } from '@/shell/types';
import { intlLocale } from '@/i18n';

export interface Conn {
  proto: 'tcp' | 'udp';
  state: string;
  dir: 'in' | 'out' | 'local' | 'listen';
  lip: string;
  lport: number;
  rip: string;
  rport: number;
  owner: string;
  ownerKind: 'host' | 'container';
  service: string | null;
  scope: 'lan' | 'public' | 'loopback';
  firstSeen: number;
}
export interface Listen { proto: string; port: number; addr: string; owner: string; service: string | null; hostNs?: boolean }
export interface NetResp { ifaces: Iface[]; ping: Record<string, PingState>; listening: Listen[]; summary: ConnSummary | null; q: Record<string, SourceQ> }
export interface ConnsResp { conns: Conn[]; listening: Listen[]; volume: SourceQ }
export interface ConnsTopic { conns: Conn[]; listening: Listen[]; ts: number }

export const connKey = (c: Conn) => `${c.proto}|${c.lip}:${c.lport}|${c.rip}:${c.rport}|${c.owner}`;

/** Human-readable link speed: 2500 → "2.5 GbE". */
export function linkLabel(mbit: number | null | undefined): string | null {
  if (!mbit) return null;
  if (mbit >= 1000) return `${new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 }).format(mbit / 1000)} GbE`;
  return `${mbit} Mbit/s`;
}
