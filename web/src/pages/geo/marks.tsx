// Marks for the access types in legend, lists and table (shape + colour, never colour alone).
import * as f from '@/lib/format';
import { t } from '@/i18n';

export type MarkKind = 'http' | 'direct' | 'approx' | 'tunnel' | 'lan' | 'out' | 'outApprox';

export function KindMark({ kind, size = 0.625 }: { kind: MarkKind; size?: number }) {
  const st = { width: `${size}rem`, height: `${size}rem` };
  if (kind === 'tunnel') return <span className="hatch-strong inline-block flex-none rounded-[2px]" style={{ ...st, boxShadow: 'inset 0 0 0 1px var(--cc-line-3)' }} aria-hidden />;
  if (kind === 'lan') return <span className="inline-block flex-none rounded-[2px]" style={{ ...st, boxShadow: 'inset 0 0 0 1px var(--cc-line-3)' }} aria-hidden />;
  return (
    <svg viewBox="0 0 10 10" className="flex-none" style={st} aria-hidden>
      {kind === 'http' && <circle cx="5" cy="5" r="4.4" fill="var(--cc-map-http)" />}
      {kind === 'direct' && <rect x="1.9" y="1.9" width="6.2" height="6.2" transform="rotate(45 5 5)" fill="var(--cc-map-direct)" />}
      {kind === 'approx' && <circle cx="5" cy="5" r="3.9" fill="none" stroke="var(--cc-map-approx)" strokeWidth="1.4" />}
      {kind === 'out' && <path d="M5 0.9 9.4 9.1H0.6Z" fill="var(--cc-map-outbound)" />}
      {kind === 'outApprox' && (
        <>
          <circle cx="5" cy="5" r="4.3" fill="none" stroke="var(--cc-map-outbound)" strokeWidth="1" opacity="0.6" />
          <path d="M5 2.6 7.3 6.9H2.7Z" fill="none" stroke="var(--cc-map-outbound)" strokeWidth="1" />
        </>
      )}
    </svg>
  );
}

/** English source labels; translate with kindLabel() at render time. */
export const KIND_LABEL: Record<MarkKind, string> = {
  http: 'HTTP via reverse proxy',
  direct: 'Direct network connection',
  approx: 'Approximate location (country only)',
  tunnel: 'Origin hidden (tunnel)',
  lan: 'LAN, never geolocated',
  out: 'Outbound connection',
  outApprox: 'Outbound, country only',
};
export const kindLabel = (k: MarkKind) => t(KIND_LABEL[k]);

export function place(city: string | null, country: string | null, cc: string | null, acc: number | null): string {
  if (acc === 2 || !city) return country ?? cc ?? '–';
  return `${city}, ${cc ?? country ?? ''}`.replace(/, $/, '');
}
export function accWord(acc: number | null): string {
  return acc === 1 ? t('City') : acc === 2 ? t('Country only · centroid') : '–';
}
export function ago(ts: number | null | undefined): string {
  if (!ts) return '–';
  return Date.now() - ts < 86400e3 ? f.time(ts) : f.dateTime(ts);
}
export function dbStand(epoch: number | null | undefined, version: string | null | undefined): string {
  if (epoch) {
    const d = new Date(epoch);
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  return version ?? '–';
}
export const isActive = (last: number | null | undefined) => !!last && Date.now() - last < 15000;
