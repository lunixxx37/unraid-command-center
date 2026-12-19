// State blocks of dashboard widgets: unavailable / not collected (hatched, DS §6.20, spec §7.2), error,
// checking (skeleton), "Not found" subjects, positive empty states, and the matching header pills.
// Reason sentences are English source strings with {placeholders}, translated here; data inside them
// (VM names, subjects) is inserted as text, never as markup.
import type { ReactNode } from 'react';
import { CircleSlash } from 'lucide-react';
import { Dot, EmptyState, ErrorPill, ErrorState, InfoNote, Pill, Skeleton, Tip, Unavailable } from '@/components/ui';
import { t } from '@/i18n';
import type { Availability } from '../types';

/** Translated reason of an availability result (server sentences pass through unchanged). */
export function availabilityReason(a: Availability): string | undefined {
  return a.reason ? t(a.reason, a.reasonArgs) : undefined;
}

/** Micro label for unavailable widgets: "Not collected yet" or "No data source" (§5.3). */
export function unavailableLabel(a: Availability): string {
  return a.state === 'not-collected' ? t('Not collected yet') : t('No data source');
}

const isSmall = (size?: { w: number; h: number }) => !!size && size.w <= 2 && size.h <= 2;

export interface UnavailableBlockProps {
  availability: Availability;
  /** grid cells of the widget; ≤ 2 × 2 renders the compact form (full text in the tooltip) */
  size?: { w: number; h: number };
  /** translated name of the widget type named in `availability.instead` (the frame resolves it via the registry) */
  insteadName?: ReactNode;
  /** optional action under the text, e.g. a link to Settings for the Geo-IP database */
  action?: ReactNode;
  className?: string;
}

/**
 * Hatched block for 'unavailable' and 'not-collected' (§7.2): circle-slash, "Data source not provided",
 * the reason sentence and "Instead: …". Never an error look, never a value or empty axes.
 */
export function UnavailableBlock({ availability, size, insteadName, action, className = '' }: UnavailableBlockProps) {
  const reason = availabilityReason(availability);
  const title = t('Data source not provided');
  if (isSmall(size)) {
    const full = [title, reason, insteadName ? `${t('Instead')}: ` : null].filter(Boolean).join(' · ');
    return (
      <Tip content={insteadName ? <span>{full}{insteadName}</span> : full}>
        <div className={`hatch cc-na-block flex h-full min-h-0 w-full flex-col justify-center gap-0.5 overflow-hidden p-2.5 ${className}`} role="note" aria-label={full}>
          <span className="label-micro flex items-center gap-1.5 truncate">
            <CircleSlash className="size-3 flex-none" aria-hidden />
            {unavailableLabel(availability)}
          </span>
          <span className="truncate text-sm font-medium text-fg-1">{title}</span>
          {reason && <span className="truncate text-xs text-fg-2">{reason}</span>}
          {/* the way to fix it (e.g. Settings for the Geo-IP database) also in the compact form (§7.7, R6) */}
          {action && <span className="truncate text-xs">{action}</span>}
        </div>
      </Tip>
    );
  }
  return <Unavailable className={`h-full min-h-0 overflow-hidden ${className}`} title={title} reason={reason} instead={insteadName} action={action} />;
}

/** Error state of a source that should deliver but does not (DS §6.20 "Error"). */
export function SourceErrorBlock({ availability, onRetry, className = '' }: { availability: Availability; onRetry?: () => void; className?: string }) {
  return <ErrorState className={className} reason={availabilityReason(availability)} onRetry={onRetry} />;
}

export type SkeletonShape = 'value' | 'chart' | 'list' | 'block';

/** Loading skeleton in the shape of the later content (appears after 150 ms). */
export function WidgetSkeleton({ shape = 'block', rows = 4, className = '' }: { shape?: SkeletonShape; rows?: number; className?: string }) {
  switch (shape) {
    case 'value':
      return (
        <div className={`flex h-full flex-col justify-end gap-2 ${className}`}>
          <Skeleton className="h-8 w-2/5" />
          <Skeleton className="h-3 w-3/5" />
        </div>
      );
    case 'chart':
      return <Skeleton className={`h-full min-h-16 w-full ${className}`} />;
    case 'list':
      return <Skeleton className={className} lines={rows} />;
    default:
      return <Skeleton className={`h-full w-full ${className}`} />;
  }
}

export interface AvailabilityBlockProps extends UnavailableBlockProps {
  /** skeleton shape while 'checking' */
  shape?: SkeletonShape;
  onRetry?: () => void;
}

/**
 * Content replacement for every state where the widget cannot render (checking, unavailable, not collected,
 * error). Returns null for 'available' and 'limited': render the widget then.
 */
export function AvailabilityBlock({ availability, shape, onRetry, ...rest }: AvailabilityBlockProps) {
  switch (availability.state) {
    case 'checking':
      // No hatching and no counter while unresolved (§6.5).
      return <WidgetSkeleton shape={shape} />;
    case 'unavailable':
    case 'not-collected':
      return <UnavailableBlock availability={availability} {...rest} />;
    case 'error':
      return <SourceErrorBlock availability={availability} onRetry={onRetry} className={rest.className} />;
    default:
      return null;
  }
}

/**
 * Header pill of the frame for an availability state: hatched "No data source", crit "Source not responding",
 * the substitute pill ("= CPU package", tone off) or "limited" (info). Null when nothing is to be shown.
 */
export function AvailabilityPill({ availability }: { availability: Availability }) {
  const reason = availabilityReason(availability);
  switch (availability.state) {
    case 'unavailable':
    case 'not-collected':
      return (
        <Pill tone="na" tip={reason}>
          {t('No data source')}
        </Pill>
      );
    case 'error':
      return <ErrorPill tip={reason} />;
    case 'limited':
      if (availability.pill)
        return (
          <Pill tone="off" icon={false} tip={reason}>
            {t(availability.pill)}
          </Pill>
        );
      return reason ? (
        <Pill tone="info" tip={reason}>
          {t('limited')}
        </Pill>
      ) : null;
    default:
      return null;
  }
}

/** Footer sentence of a limited source (DS §6.20 "Limited source"). */
export function LimitedNote({ availability }: { availability: Availability }) {
  const reason = availability.state === 'limited' ? availabilityReason(availability) : undefined;
  return reason ? <InfoNote>{reason}</InfoNote> : null;
}

/** A chosen subject that does not exist (Status Indicator, Information Card): `off` dot and "Not found: <name>". */
export function NotFoundBlock({ name, compact, className = '' }: { name: string; compact?: boolean; className?: string }) {
  const text = t('Not found: {name}', { name });
  return (
    <div className={`flex min-w-0 items-center gap-2 ${compact ? 'text-sm' : 'text-base'} text-fg-3 ${className}`} role="status">
      <Dot tone="off" />
      <span className="truncate">{text}</span>
    </div>
  );
}

/** Positive empty state: green tick and a sentence ("All containers healthy", "No critical errors in the last 24 h"). */
export function EmptyOk({ title, condition, className = '' }: { title: ReactNode; condition?: ReactNode; className?: string }) {
  return <EmptyState ok title={title} condition={condition} className={`h-full !py-4 ${className}`} />;
}

/** Neutral empty state: the source delivers, nothing matches. */
export function EmptyNone({ title, condition, className = '' }: { title: ReactNode; condition?: ReactNode; className?: string }) {
  return <EmptyState title={title} condition={condition} className={`h-full !py-4 ${className}`} />;
}

/** Value-unavailable pill for chart variants of names without history (§6.6). */
export function NoHistoryPill() {
  return (
    <Pill tone="na" tip={t('History is only recorded for names made of plain letters, digits and . _ : - / characters.')}>
      {t('No history for this name')}
    </Pill>
  );
}
