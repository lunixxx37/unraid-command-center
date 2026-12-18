import type { ReactNode } from 'react';
import { CircleCheck, TriangleAlert, OctagonAlert, Info, CircleSlash, Unplug } from 'lucide-react';
import { Tip } from './Tooltip';
import type { Tone } from './Panel';
import { t } from '@/i18n';

const ICONS = { ok: CircleCheck, warn: TriangleAlert, crit: OctagonAlert, info: Info, na: CircleSlash } as const;

/** Status pill (DESIGN §6.9). Never a status colour without icon or word. */
export function Pill({ tone = 'off', icon, children, tip, className = '' }: { tone?: Tone; icon?: ReactNode | false; children: ReactNode; tip?: ReactNode; className?: string }) {
  const I = icon === undefined ? (ICONS as any)[tone] : null;
  const el = (
    <span className={`cc-pill ${className}`} data-tone={tone}>
      {icon !== false && (icon ?? (I ? <I aria-hidden /> : null))}
      {children}
    </span>
  );
  return tip ? <Tip content={tip}>{el}</Tip> : el;
}

/** Error pill "Source not responding". */
export function ErrorPill({ children, tip }: { children?: ReactNode; tip?: ReactNode }) {
  return (
    <Pill tone="crit" icon={<Unplug aria-hidden />} tip={tip}>
      {children ?? t('Source not responding')}
    </Pill>
  );
}

/** Status dot with a distinct shape per status. Word as tooltip plus hidden text. */
export function Dot({ tone, label }: { tone: 'ok' | 'warn' | 'crit' | 'info' | 'off' | 'na'; label?: string }) {
  const d = <span className="cc-dot" data-tone={tone} aria-hidden />;
  return label ? (
    <Tip content={label}>
      <span className="inline-flex items-center">
        {d}
        <span className="sr-only">{label}</span>
      </span>
    </Tip>
  ) : (
    d
  );
}

export function Count({ n, tone }: { n: number | string; tone?: 'crit' | 'warn' | 'info' }) {
  return (
    <span className="cc-count" data-tone={tone}>
      {n}
    </span>
  );
}

/** Status matrix (containers): running filled green, stopped hollow, error red. */
export function StatusMatrix({ items }: { items: { name: string; tone: 'ok' | 'off' | 'crit' | 'warn' }[] }) {
  const order = { ok: 0, warn: 1, off: 2, crit: 3 };
  const sorted = [...items].sort((a, b) => order[a.tone] - order[b.tone]);
  return (
    <div className="flex flex-wrap gap-[3px]" role="list">
      {sorted.map((i) => (
        <Tip key={i.name} content={`${i.name} · ${i.tone === 'ok' ? t('running') : i.tone === 'crit' ? t('crashed') : i.tone === 'warn' ? t('unhealthy') : t('stopped')}`}>
          <span
            role="listitem"
            aria-label={i.name}
            className="block size-[0.625rem] rounded-[2px]"
            style={{
              background: i.tone === 'ok' ? 'var(--cc-ok)' : i.tone === 'crit' ? 'var(--cc-crit)' : i.tone === 'warn' ? 'var(--cc-warn)' : 'transparent',
              boxShadow: i.tone === 'off' ? 'inset 0 0 0 1.5px var(--cc-off)' : undefined,
            }}
          />
        </Tip>
      ))}
    </div>
  );
}

export function toneOfLevel(level: string | null | undefined): 'ok' | 'warn' | 'crit' | 'info' | 'off' {
  return level === 'crit' ? 'crit' : level === 'warn' ? 'warn' : level === 'info' ? 'info' : level === 'ok' ? 'ok' : 'off';
}
