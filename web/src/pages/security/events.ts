// Security events: label per kind and grouping of similar entries (e.g. many new ports at once).
import { t, intlLocale } from '@/i18n';

export interface SecEvent { ts: number; kind: string; ip: string | null; detail: string; level: 'info' | 'warn' | 'crit' }

export function kindLabel(k: string): string {
  switch (k) {
    case 'login_ok': return t('login');
    case 'login_failed': return t('failed login');
    case 'scanner': return t('scanner');
    case 'auth_4xx': return '401/403';
    case 'new_port': return t('port');
    default: return k;
  }
}

/** Day and month only (e.g. 18/12 or 18.12.), following the active locale. */
export const dayMonth = (ts: number) => new Intl.DateTimeFormat(intlLocale(), { day: '2-digit', month: '2-digit' }).format(ts);

// Server-generated event texts are localised; match them language-independently.
/** "TCP 8080" from a new-port event text. */
export const portOf = (detail: string) => /\b((?:tcp|udp)6? \d+)\b/i.exec(detail)?.[1]?.toUpperCase() ?? null;
/** Request path from a scanner event text ("…: GET /path → host"). */
export const scannerPath = (detail: string) => /:\s*[A-Z]{3,7}\s+(\S+)/.exec(detail)?.[1] ?? null;
/** Whether a login event text describes a failed login (German or English server texts). */
export const isFailedLogin = (detail: string) => /fehlgeschlagen|failed/i.test(detail);

export interface SecGroup { ts: number; kind: string; level: SecEvent['level']; title: string; ip: string | null; count: number; query: string }

/** Merge consecutive events of the same kind within one minute (ports: list, otherwise identical text). */
export function groupEvents(list: SecEvent[]): SecGroup[] {
  const out: SecGroup[] = [];
  let ports: string[] = [];
  for (const e of list) {
    const last = out[out.length - 1];
    if (last && last.kind === e.kind && Math.abs(last.ts - e.ts) < 60000 && (e.kind === 'new_port' || last.title === e.detail)) {
      last.count++;
      if (e.kind === 'new_port') {
        const p = portOf(e.detail);
        if (p) ports.push(p);
        last.title = t('New listening ports: {ports}', { ports: `${ports.slice(0, 6).join(', ')}${ports.length > 6 ? ' …' : ''}` });
      }
      if (e.level === 'crit' || (e.level === 'warn' && last.level === 'info')) last.level = e.level;
      continue;
    }
    ports = [];
    if (e.kind === 'new_port') {
      const p = portOf(e.detail);
      if (p) ports.push(p);
    }
    out.push({ ts: e.ts, kind: e.kind, level: e.level, title: e.detail, ip: e.ip, count: 1, query: e.kind === 'new_port' ? t('listening port') : e.detail.slice(0, 60) });
  }
  return out;
}
