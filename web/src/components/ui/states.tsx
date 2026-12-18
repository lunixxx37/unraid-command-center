// The six no-data states (DESIGN §6.20): loading, empty, unavailable, value unavailable, error, stale.
import type { ReactNode } from 'react';
import { CircleSlash, Unplug, SearchX, CircleCheck, RotateCw } from 'lucide-react';
import { useDelayed } from '@/lib/hooks';
import { Pill } from './status';
import { Tip } from './Tooltip';
import * as f from '@/lib/format';
import { t } from '@/i18n';

/** Skeleton block (appears after 150 ms at the earliest). */
export function Skeleton({ className = '', style, lines }: { className?: string; style?: React.CSSProperties; lines?: number }) {
  const show = useDelayed(true);
  if (!show) return <div className={className} style={style} aria-busy />;
  if (lines)
    return (
      <div className={`flex flex-col gap-2 ${className}`} aria-busy aria-label={t('Loading')}>
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className="cc-skel h-[0.875rem]" style={{ width: `${90 - ((i * 17) % 40)}%` }} />
        ))}
      </div>
    );
  return <div className={`cc-skel ${className}`} style={style} aria-busy aria-label={t('Loading')} />;
}

/** Hatched "unavailable" block with title, reason and optional alternative. */
export function Unavailable({ title, reason, instead, detail, icon, compact, className = '', action }: { title: ReactNode; reason?: ReactNode; instead?: ReactNode; detail?: ReactNode; icon?: ReactNode; compact?: boolean; className?: string; action?: ReactNode }) {
  return (
    <div className={`hatch cc-na-block flex ${compact ? 'items-center gap-3 p-3' : 'gap-4 p-4'} ${className}`} role="note">
      <div className="flex size-9 flex-none items-center justify-center rounded-[var(--cc-radius-md)] border border-line-2 bg-surface-1 text-fg-3">{icon ?? <CircleSlash className="size-[1.125rem]" />}</div>
      <div className="min-w-0 flex-1">
        <div className="text-base font-medium text-fg-1">{title}</div>
        {reason && <p className="mt-0.5 text-sm text-fg-2">{reason}</p>}
        {(instead || detail) && (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            {instead && (
              <>
                <dt className="text-fg-3">{t('Instead')}</dt>
                <dd className="text-fg-2">{instead}</dd>
              </>
            )}
            {detail && (
              <>
                <dt className="text-fg-3">{t('Technical')}</dt>
                <dd className="num text-fg-3">{detail}</dd>
              </>
            )}
          </dl>
        )}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

/** Single value unavailable: "–" plus a hatched pill with tooltip. */
export function NaValue({ label, reason, size = 'md' }: { label?: string; reason?: ReactNode; size?: 'sm' | 'md' | 'xl' | '2xl' }) {
  const cls = size === '2xl' ? 'text-2xl val' : size === 'xl' ? 'text-xl val' : size === 'sm' ? 'text-sm num' : 'text-base num';
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className={cls} style={{ color: 'var(--cc-text-4)' }}>
        –
      </span>
      <Pill tone="na" tip={reason}>
        {label ?? t('not measurable')}
      </Pill>
    </span>
  );
}

export function ErrorState({ title, reason, detail, onRetry, className = '' }: { title?: ReactNode; reason?: ReactNode; detail?: ReactNode; onRetry?: () => void; className?: string }) {
  return (
    <div className={`flex gap-3 p-1 ${className}`} role="alert">
      <Unplug className="mt-0.5 size-[1.125rem] flex-none text-crit-fg" />
      <div className="min-w-0">
        <div className="text-base font-medium text-crit-fg">{title ?? t('Source not responding')}</div>
        {reason && <p className="mt-0.5 text-sm text-fg-2">{reason}</p>}
        {detail && <p className="num mt-1 text-xs text-fg-3 break-all">{detail}</p>}
        {onRetry && (
          <button className="cc-btn mt-3" data-size="sm" onClick={onRetry}>
            <RotateCw /> {t('Retry')}
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ title, condition, onReset, ok, className = '' }: { title: ReactNode; condition?: ReactNode; onReset?: () => void; ok?: boolean; className?: string }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-1.5 px-4 py-8 text-center ${className}`}>
      {ok ? <CircleCheck className="size-[1.125rem] text-ok-fg" /> : <SearchX className="size-[1.125rem] text-fg-3" />}
      <div className="text-base text-fg-1">{title}</div>
      {condition && <div className="text-sm text-fg-3">{condition}</div>}
      {onReset && (
        <button className="cc-btn mt-2" data-size="sm" onClick={onReset}>
          {t('Reset filters')}
        </button>
      )}
    </div>
  );
}

/** Source state from the server (q object) → matching presentation, or null when ok. */
export interface SourceQ { state: 'ok' | 'degraded' | 'unavailable' | 'error' | 'stale' | 'pending'; reason?: string; reasonKey?: string; detail?: string; ts?: number | null }

export function SourceState({ q, title, instead, onRetry }: { q: SourceQ | undefined | null; title?: ReactNode; instead?: ReactNode; onRetry?: () => void }) {
  if (!q) return null;
  if (q.state === 'unavailable') return <Unavailable title={title ?? t('Unavailable')} reason={q.reason} instead={instead} detail={q.detail} />;
  if (q.state === 'error') return <ErrorState reason={q.reason} detail={[q.detail, q.ts ? t('last ok {time}', { time: f.time(q.ts) }) : null].filter(Boolean).join(' · ')} onRetry={onRetry} />;
  return null;
}

/** Panel-header pill matching the source state. */
export function SourcePill({ q }: { q: SourceQ | undefined | null }) {
  if (!q) return null;
  if (q.state === 'unavailable') return <Pill tone="na" tip={q.reason}>{t('unavailable')}</Pill>;
  if (q.state === 'error') return <Pill tone="crit" icon={<Unplug aria-hidden />} tip={q.reason}>{t('Source not responding')}</Pill>;
  if (q.state === 'stale') return <Pill tone="warn">{t('As of {time}', { time: f.time(q.ts) })}</Pill>;
  if (q.state === 'degraded') return <Pill tone="info" tip={q.reason}>{t('limited')}</Pill>;
  return null;
}

export function InfoNote({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 text-fg-3">ⓘ {children}</span>;
}

export { Tip };
