import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { Tip } from './Tooltip';
import { t } from '@/i18n';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'tertiary' | 'danger'; size?: 'sm' | 'md'; icon?: ReactNode };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'secondary', size = 'md', icon, children, className = '', ...rest }, ref) {
  return (
    <button ref={ref} className={`cc-btn ${className}`} data-variant={variant === 'secondary' ? undefined : variant} data-size={size === 'sm' ? 'sm' : undefined} {...rest}>
      {icon}
      {children}
    </button>
  );
});

export function IconButton({ label, children, active, tone, onClick, disabled, className = '', tip = true }: { label: string; children: ReactNode; active?: boolean; tone?: 'danger'; onClick?: (e: React.MouseEvent) => void; disabled?: boolean; className?: string; tip?: boolean }) {
  const b = (
    <button className={`cc-iconbtn ${className}`} aria-label={label} data-active={active ? '1' : undefined} data-tone={tone} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
  return tip ? <Tip content={label}>{b}</Tip> : b;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="cc-kbd">{children}</kbd>;
}

/** Segmented control with a sliding active thumb; arrow keys switch. */
export function Segmented<T extends string>({ value, options, onChange, label, size }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label?: string; size?: 'sm' }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = wrap.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth });
  }, [value, options.length]);
  return (
    <div
      ref={wrap}
      className="cc-seg"
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        const i = options.findIndex((o) => o.value === value);
        if (e.key === 'ArrowRight' && i < options.length - 1) onChange(options[i + 1].value);
        if (e.key === 'ArrowLeft' && i > 0) onChange(options[i - 1].value);
      }}
    >
      {thumb && <span className="cc-seg-thumb" style={{ left: thumb.left, width: thumb.width }} />}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)} style={size === 'sm' ? { height: '1.375rem', padding: '0 0.5rem' } : undefined}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange, className = '' }: { value: T; tabs: { value: T; label: ReactNode }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={`cc-tabs ${className}`} role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={t.value === value} onClick={() => onChange(t.value)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, onClick, children, count, onRemove, title }: { active?: boolean; onClick?: () => void; children: ReactNode; count?: number | string; onRemove?: () => void; title?: string }) {
  return (
    <button type="button" className="cc-chip" data-active={active ? '1' : undefined} onClick={onClick} title={title} aria-pressed={active}>
      {children}
      {count !== undefined && <span className="cc-chip-n">{count}</span>}
      {onRemove && (
        <X
          className="size-3"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={t('Remove')}
        />
      )}
    </button>
  );
}

/** Search field ("/" focuses the page search when pageSearch is set). */
export function SearchInput({ value, onChange, placeholder, pageSearch, className = '', autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; pageSearch?: boolean; className?: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!pageSearch) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [pageSearch]);
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" />
      <input ref={ref} className="cc-input pl-8 pr-7" value={value} placeholder={placeholder ?? t('Search …')} onChange={(e) => onChange(e.target.value)} aria-label={placeholder ?? t('Search …')} autoFocus={autoFocus} onKeyDown={(e) => e.key === 'Escape' && onChange('')} />
      {value && (
        <button className="absolute right-1.5 top-1/2 -translate-y-1/2 text-fg-3 hover:text-fg-1" aria-label={t('Clear search')} onClick={() => onChange('')}>
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2.5 text-sm ${disabled ? 'opacity-45' : ''}`}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="relative h-5 w-9 flex-none rounded-full border transition-colors"
        style={{ background: checked ? 'var(--cc-accent)' : 'var(--cc-bg-2)', borderColor: checked ? 'transparent' : 'var(--cc-line-2)' }}
      >
        <span className="absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full transition-[left]" style={{ left: checked ? '1.125rem' : '0.1875rem', background: checked ? 'var(--cc-text-on-accent)' : 'var(--cc-text-3)', transitionDuration: 'var(--cc-dur-2)' }} />
      </button>
      {label && <span className="text-fg-2">{label}</span>}
    </label>
  );
}

/** Form field with label. */
export function Field({ label, hint, children, error }: { label: ReactNode; hint?: ReactNode; children: ReactNode; error?: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="label-micro">{label}</span>
      {children}
      {hint && !error && <span className="text-xs text-fg-3">{hint}</span>}
      {error && <span className="text-xs text-crit-fg">{error}</span>}
    </label>
  );
}
