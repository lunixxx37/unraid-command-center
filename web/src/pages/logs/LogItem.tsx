// Log row (DESIGN §6.12): time · severity (with icon) · source · message · counter. Two lines on mobile.
import { memo, type ReactNode } from 'react';
import { Info, TriangleAlert, OctagonAlert } from 'lucide-react';
import { Tip } from '@/components/ui';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { LogRow } from '@/shell/types';

const STYLE: Record<string, { label: string; msg: string; edge?: string; bg?: string; icon?: typeof Info }> = {
  DEBUG: { label: 'var(--cc-text-4)', msg: 'var(--cc-text-3)' },
  INFO: { label: 'var(--cc-info-text)', msg: 'var(--cc-text-2)', icon: Info },
  WARNING: { label: 'var(--cc-warn-text)', msg: 'var(--cc-text-1)', edge: 'var(--cc-warn)', icon: TriangleAlert },
  ERROR: { label: 'var(--cc-crit-text)', msg: 'var(--cc-text-1)', edge: 'var(--cc-crit)', bg: 'var(--cc-crit-bg)', icon: OctagonAlert },
  CRITICAL: { label: 'var(--cc-text-on-accent)', msg: 'var(--cc-text-1)', edge: 'var(--cc-crit)', bg: 'var(--cc-crit-bg)' },
};

export function SevLabel({ sev }: { sev: string }) {
  const s = STYLE[sev] ?? STYLE.INFO;
  const I = s.icon;
  if (sev === 'CRITICAL')
    return (
      <span className="inline-flex items-center rounded-[3px] bg-crit px-1 font-sans text-[0.625rem] font-semibold leading-4 tracking-[0.06em]" style={{ color: s.label }}>
        CRITICAL
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 font-sans text-[0.625rem] font-semibold leading-4 tracking-[0.06em]" style={{ color: s.label }}>
      {I && <I className="size-3" strokeWidth={2} aria-hidden />}
      {sev}
    </span>
  );
}

export function AnomalyTag({ r }: { r: LogRow }) {
  if (!r.anomaly) return null;
  const why: string[] = Array.isArray(r.meta?.anomaly) ? r.meta.anomaly : [];
  return (
    <Tip content={why.length ? why.join(' · ') : t('The message rate of this source is well above its learned baseline.')}>
      <span className="mr-1.5 inline-flex rounded-[3px] px-1 font-sans text-[0.625rem] font-medium uppercase leading-4 tracking-[0.05em]" style={{ color: 'var(--cc-series-2)', boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--cc-series-2) 45%, transparent)' }}>
        {t('unusual')}
      </span>
    </Tip>
  );
}

export function highlight(text: string, terms: string[]): ReactNode {
  const ts = terms.filter((x) => x.length > 0);
  if (!ts.length) return text;
  const re = new RegExp(`(${ts.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return text.split(re).map((p, i) => (i % 2 ? <mark key={i} className="rounded-[2px] bg-accent-bg px-px text-accent-fg">{p}</mark> : p));
}

interface Props {
  r: LogRow;
  terms: string[];
  selected?: boolean;
  isNew?: boolean;
  mobile?: boolean;
  onClick: () => void;
}

export const LogItem = memo(function LogItem({ r, terms, selected, isNew, mobile, onClick }: Props) {
  useLocale(); // memoised: re-render when the language changes
  const s = STYLE[r.sev] ?? STYLE.INFO;
  const shadow = [s.edge ? `inset 2px 0 0 ${s.edge}` : selected ? 'inset 2px 0 0 var(--cc-accent)' : '', r.sev === 'CRITICAL' ? 'inset 0 0 0 1px var(--cc-crit-line)' : ''].filter(Boolean).join(', ');
  const style = { background: selected ? 'var(--cc-accent-bg)' : s.bg, boxShadow: shadow || undefined };
  const src = r.app ?? r.source;
  const count =
    r.count > 1 ? (
      <Tip content={t('{n} identical messages · first {first} · last {last}', { n: f.count(r.count), first: f.time(r.ts), last: f.time(r.lastTs) })}>
        <span className="num rounded-[3px] bg-surface-3 px-1 text-2xs font-medium leading-4 text-fg-2">{f.times(r.count)}</span>
      </Tip>
    ) : (
      <span />
    );
  const msg = (
    <>
      <AnomalyTag r={r} />
      {highlight(r.message, terms)}
    </>
  );
  if (mobile)
    return (
      <div role="row" aria-selected={selected} tabIndex={-1} onClick={onClick} className={`flex h-full cursor-pointer flex-col justify-start gap-0.5 overflow-hidden border-b border-line-1 px-3 py-1.5 font-mono text-xs hover:bg-surface-2 ${isNew ? 'cc-enter' : ''}`} style={style}>
        <div className="flex items-center gap-2">
          <span className="num text-fg-3">{f.time(r.ts)}</span>
          <SevLabel sev={r.sev} />
          <span className="min-w-0 flex-1 truncate text-fg-3">{src}</span>
          {count}
        </div>
        <div className="line-clamp-2 break-all leading-4" style={{ color: s.msg, fontWeight: r.sev === 'CRITICAL' ? 500 : 400 }}>
          {msg}
        </div>
      </div>
    );
  return (
    <div
      role="row"
      aria-selected={selected}
      onClick={onClick}
      className={`grid h-full cursor-pointer grid-cols-[5.25rem_4.75rem_7.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 font-mono text-sm hover:bg-surface-2 ${isNew ? 'cc-enter' : ''}`}
      style={style}
    >
      <span className="num text-xs text-fg-3" title={f.dateTime(r.ts)}>
        {f.time(r.ts)}
      </span>
      <SevLabel sev={r.sev} />
      <span className="truncate text-xs text-fg-3" title={src}>
        {src}
      </span>
      <span className="truncate" style={{ color: s.msg, fontWeight: r.sev === 'CRITICAL' ? 500 : 400 }} title={r.message.length > 80 ? r.message : undefined}>
        {msg}
      </span>
      {count}
    </div>
  );
});
