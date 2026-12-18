// Event stream entry, alert card, availability bar, log line (DESIGN §6.12–6.14, §6.19).
import type { ReactNode } from 'react';
import { CircleCheck, TriangleAlert, OctagonAlert, Info, Bell, ArrowRight } from 'lucide-react';
import { Tip, Pill, Button } from '@/components/ui';
import * as f from '@/lib/format';
import type { Alert, EventItem, LogRow } from '@/shell/types';
import { t } from '@/i18n';

const LEVEL_ICON = { info: Info, warn: TriangleAlert, crit: OctagonAlert, ok: CircleCheck } as const;

const SOURCE_LABEL: Record<string, string> = { docker: 'docker', log: 'log', security: 'security', alert: 'alert', 'alert-resolved': 'alert', anomaly: 'anomaly' };

export function EventLine({ e, onClick, isNew, count }: { e: EventItem; onClick?: () => void; isNew?: boolean; count?: number }) {
  const lvl = e.kind === 'alert-resolved' ? 'ok' : e.level;
  const I = LEVEL_ICON[lvl as keyof typeof LEVEL_ICON] ?? Info;
  return (
    <div className={`grid grid-cols-[3.75rem_auto_minmax(0,1fr)] items-start gap-2.5 border-b border-line-1 py-1.5 text-sm last:border-0 ${onClick ? 'cursor-pointer hover:bg-surface-2' : ''} ${isNew ? 'cc-enter' : ''}`} onClick={onClick}>
      <span className="num pt-px text-2xs text-fg-3">{f.time(e.ts)}</span>
      <I className="mt-0.5 size-3.5" style={{ color: `var(--cc-${lvl === 'ok' ? 'ok' : lvl}-text)` }} />
      <span className="min-w-0 text-fg-2">
        <span className="num mr-1.5 text-xs text-fg-3">{e.container ?? SOURCE_LABEL[e.kind] ?? e.kind}</span>
        <span className="text-fg-1">{e.title}</span>
        {count && count > 1 ? <span className="cc-count ml-1.5">×{count}</span> : null}
      </span>
    </div>
  );
}

export function AlertCard({ a, compact, onAck, onArchive, onCause, busy }: { a: Alert; compact?: boolean; onAck?: () => void; onArchive?: () => void; onCause?: () => void; busy?: boolean }) {
  const I = LEVEL_ICON[a.level] ?? Info;
  const acked = !!a.acked;
  const notified = (() => {
    try {
      const n = a.notified ? JSON.parse(a.notified) : null;
      const r = n?.opened?.result as Record<string, string> | undefined;
      return r ? Object.entries(r).filter(([, v]) => v === 'ok').map(([k]) => k) : [];
    } catch {
      return [];
    }
  })();
  const since = f.duration(((a.ended ?? Date.now()) - a.started) / 1000);
  if (compact)
    return (
      <div className="rounded-[var(--cc-radius-md)] bg-surface-2 px-3 py-2" style={{ boxShadow: `inset 2px 0 0 var(--cc-${a.level})`, opacity: acked ? 0.7 : 1 }}>
        <div className="flex items-center gap-2 text-sm text-fg-1">
          <I className="size-3.5 flex-none" style={{ color: `var(--cc-${a.level}-text)` }} />
          <span className="truncate">{a.title}</span>
        </div>
        <div className="num mt-0.5 truncate text-2xs text-fg-3">{t('since {time}', { time: f.timeShort(a.started) })} · {since}{a.ended ? ` · ${t('resolved')}` : ''}</div>
      </div>
    );
  return (
    <section className="cc-panel" data-status={a.ended ? undefined : a.level} style={{ opacity: acked || a.ended ? 0.7 : 1 }}>
      <div className="flex gap-3 px-4 py-3">
        <I className="mt-0.5 size-[1.125rem] flex-none" style={{ color: `var(--cc-${a.level}-text)`, fill: acked ? 'none' : undefined }} />
        <div className="min-w-0 flex-1">
          <div className="text-base font-medium text-fg-1">{a.title}</div>
          {a.detail && <p className="mt-0.5 text-sm text-fg-2">{a.detail}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-fg-3">
            <Pill tone={a.level}>{a.level === 'crit' ? t('Critical') : a.level === 'warn' ? t('Warning') : t('Notice')}</Pill>
            <span className="num">{a.rule_id}</span>
            <span className="num">{t('since {time}', { time: f.timeShort(a.started) })} · {since}</span>
            {a.ended && <span className="num text-ok-fg">{t('resolved {time}', { time: f.timeShort(a.ended) })}</span>}
            {acked && <span className="num">{t('acknowledged {time}', { time: f.timeShort(a.acked) })}</span>}
            {notified.length > 0 && <span className="inline-flex items-center gap-1"><Bell className="size-3" />→ {notified.join(', ')}</span>}
          </div>
        </div>
        <div className="flex flex-none flex-col items-end gap-1.5 sm:flex-row sm:items-start">
          {!acked && !a.ended && onAck && <Button size="sm" onClick={onAck} disabled={busy}>{t('Acknowledge')}</Button>}
          {onArchive && <Button size="sm" variant="tertiary" onClick={onArchive} disabled={busy}>{t('Archive')}</Button>}
          {onCause && <Button size="sm" variant="tertiary" onClick={onCause} icon={<ArrowRight />}>{t('Cause')}</Button>}
        </div>
      </div>
    </section>
  );
}

/** Availability bar: 90 segments (30 on phones). */
export function UptimeBar({ segments, bars, segMs, from, name, lead, availability, ms }: { segments: number; bars: { s: number; n: number; ok: number; ms: number | null }[]; segMs: number; from: number; name: ReactNode; lead?: ReactNode; availability: number | null; ms?: number | null }) {
  const map = new Map(bars.map((b) => [b.s, b]));
  return (
    <div className="grid h-10 grid-cols-[auto_minmax(6rem,12rem)_minmax(0,1fr)_4.5rem_4rem] items-center gap-3 text-sm">
      {lead ?? <span />}
      <span className="truncate text-fg-1">{name}</span>
      <div className="flex h-6 gap-px">
        {Array.from({ length: segments }, (_, i) => {
          const b = map.get(i);
          const tone = !b ? null : b.ok === b.n ? 'ok' : b.ok === 0 ? 'crit' : 'warn';
          return (
            <Tip key={i} content={`${f.dateTime(from + i * segMs)}–${f.timeShort(from + (i + 1) * segMs)} · ${b ? `${b.ok}/${b.n} ok${b.ms !== null ? ` · Ø ${f.ms(b.ms)}` : ''}` : t('no check')}`}>
              <span className="flex-1 rounded-[1.5px]" style={{ background: tone ? `var(--cc-${tone})` : 'transparent', boxShadow: tone ? undefined : 'inset 0 0 0 1px var(--cc-line-2)', opacity: tone === 'ok' ? 0.75 : 1 }} />
            </Tip>
          );
        })}
      </div>
      <span className="num text-right text-fg-1">{availability === null ? '–' : `${f.dec(availability, availability >= 99.95 ? 0 : 2)} %`}</span>
      <span className="num text-right text-xs text-fg-3">{f.ms(ms)}</span>
    </div>
  );
}

const SEV_STYLE: Record<string, { label: string; text: string; msg: string; edge?: string; bg?: string }> = {
  DEBUG: { label: 'var(--cc-text-4)', text: 'DEBUG', msg: 'var(--cc-text-3)' },
  INFO: { label: 'var(--cc-info-text)', text: 'INFO', msg: 'var(--cc-text-2)' },
  WARNING: { label: 'var(--cc-warn-text)', text: 'WARNING', msg: 'var(--cc-text-1)', edge: 'var(--cc-warn)' },
  ERROR: { label: 'var(--cc-crit-text)', text: 'ERROR', msg: 'var(--cc-text-1)', edge: 'var(--cc-crit)', bg: 'var(--cc-crit-bg)' },
  CRITICAL: { label: 'var(--cc-text-on-accent)', text: 'CRITICAL', msg: 'var(--cc-text-1)', edge: 'var(--cc-crit)', bg: 'var(--cc-crit-bg)' },
};

/** Log line 26 px, mono 13 px: time · severity · source · message · count. */
export function LogLine({ r, onClick, selected, highlight, isNew, style }: { r: LogRow; onClick?: () => void; selected?: boolean; highlight?: string; isNew?: boolean; style?: React.CSSProperties }) {
  const s = SEV_STYLE[r.sev] ?? SEV_STYLE.INFO;
  const msg = highlight ? hl(r.message, highlight) : r.message;
  return (
    <div
      role="row"
      className={`grid h-[1.625rem] cursor-pointer grid-cols-[5.25rem_4.75rem_7.5rem_minmax(0,1fr)_auto] items-center gap-2 px-3 font-mono text-sm ${isNew ? 'cc-enter' : ''} hover:bg-surface-2`}
      style={{ ...style, background: selected ? 'var(--cc-accent-bg)' : s.bg, boxShadow: s.edge ? `inset 2px 0 0 ${s.edge}${r.sev === 'CRITICAL' ? ', inset 0 0 0 1px var(--cc-crit-line)' : ''}` : selected ? 'inset 2px 0 0 var(--cc-accent)' : undefined }}
      onClick={onClick}
    >
      <span className="num text-xs text-fg-3">{f.time(r.ts)}</span>
      <span className="text-[0.6875rem] font-medium" style={{ color: s.label }}>
        {r.sev === 'CRITICAL' ? <span className="rounded-[3px] bg-crit px-1 py-px">{s.text}</span> : s.text}
      </span>
      <span className="truncate text-xs text-fg-3">{r.app ?? r.source}</span>
      <span className="truncate" style={{ color: s.msg, fontWeight: r.sev === 'CRITICAL' ? 500 : 400 }}>
        {r.anomaly ? <span className="mr-1.5 rounded-[3px] border px-1 text-[0.625rem] uppercase tracking-wider" style={{ borderColor: 'var(--cc-series-2)', color: 'var(--cc-series-2)' }} title={(r.meta?.anomaly ?? []).join(', ')}>{t('unusual')}</span> : null}
        {msg}
      </span>
      {r.count > 1 ? <span className="cc-count">×{r.count}</span> : <span />}
    </div>
  );
}

function hl(text: string, q: string): ReactNode {
  const terms = q.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return text;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return text.split(re).map((p, i) => (i % 2 ? <mark key={i} className="rounded-[2px] bg-accent-bg text-accent-fg">{p}</mark> : p));
}
