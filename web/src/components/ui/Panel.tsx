import { type ReactNode, useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Pill } from './status';
import * as f from '@/lib/format';
import { t } from '@/i18n';

export type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'off' | 'na' | 'accent';

export interface PanelProps {
  title?: ReactNode;
  meta?: ReactNode;
  /** live mark + live dot (WebSocket data) */
  live?: boolean;
  /** timestamp of the last value → "stale" (DESIGN §6.20) */
  stale?: boolean;
  staleTs?: number | null;
  /** right side of the header: legend, pills, icon buttons */
  actions?: ReactNode;
  /** drill-down target (arrow in the header) */
  to?: string;
  footer?: ReactNode;
  flush?: boolean;
  status?: 'ok' | 'warn' | 'crit' | 'info';
  glow?: 'crit';
  onClick?: () => void;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
  /** no header (KPI) */
  headless?: boolean;
  style?: React.CSSProperties;
}

export function Panel({ title, meta, live, stale, staleTs, actions, to, footer, flush, status, glow, onClick, className = '', bodyClassName = '', children, headless, style }: PanelProps) {
  const id = useId();
  const nav = useNavigate();
  const showLive = live && !stale;
  return (
    <section
      className={`cc-panel ${className}`}
      aria-labelledby={title ? id : undefined}
      data-clickable={onClick ? '1' : undefined}
      data-stale={stale ? '1' : undefined}
      data-status={status}
      data-glow={glow}
      onClick={onClick}
      style={style}
    >
      {showLive && <span className="cc-livemark" aria-hidden />}
      {!headless && (title || actions || to) && (
        <header className="cc-panel-head">
          {title && (
            <h2 id={id} className="cc-panel-title">
              {title}
            </h2>
          )}
          {showLive && <span className="cc-live" aria-label="Live" />}
          {meta && <span className="cc-panel-meta">{meta}</span>}
          <div className="ml-auto flex items-center gap-1.5 min-w-0">
            {stale && staleTs ? <Pill tone="warn">{t('As of {time}', { time: f.time(staleTs) })}</Pill> : null}
            {actions}
            {to && (
              <button
                className="cc-iconbtn"
                aria-label={t('Open details')}
                onClick={(e) => {
                  e.stopPropagation();
                  nav(to);
                }}
              >
                <ChevronRight />
              </button>
            )}
          </div>
        </header>
      )}
      <div className={`cc-panel-body ${bodyClassName}`} data-flush={flush ? '1' : undefined}>
        {children}
      </div>
      {footer && <footer className="cc-panel-foot">{footer}</footer>}
    </section>
  );
}

/** Tile inside a panel (inset variant). */
export function Inset({ className = '', children, style }: { className?: string; children: ReactNode; style?: React.CSSProperties }) {
  return (
    <div className={`cc-panel-inset ${className}`} style={style}>
      {children}
    </div>
  );
}

/** Page grid: 4/8/12/16/24 columns with panel gap. */
export function PageGrid({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`cc-page-enter grid gap-[var(--cc-gap)] grid-cols-4 sm:grid-cols-8 md:grid-cols-12 xl:grid-cols-16 2xl:grid-cols-24 ${className}`}>{children}</div>;
}
