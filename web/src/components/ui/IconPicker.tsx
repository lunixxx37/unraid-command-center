// Icon picker (custom-dashboard spec §5.6.2): a button with the current icon; popover 264 px with a search
// field and a 7-column grid of the curated lucide subset (iconset.ts). The first entry is "None".
// Keyboard: arrows move in the grid (↑ ↓ by a row), Home / End, Enter / Space choose; ↓ in the search enters the grid.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Ban, ChevronDown, Search } from 'lucide-react';
import { Popover } from './Popover';
import { ICON_NAMES, iconComponent } from './iconset';
import { triggerClass } from './Select';
import { t } from '@/i18n';

const COLS = 7;
const NONE = '';

export interface IconPickerProps {
  /** lucide name from ICON_NAMES, or null = no icon */
  value: string | null;
  onChange: (value: string | null) => void;
  label: string;
  labelledBy?: string;
  disabled?: boolean;
  /** a multi-selection with differing icons */
  mixed?: boolean;
  id?: string;
  className?: string;
}

export function IconPicker({ value, onChange, label, labelledBy, disabled, mixed, id, className = '' }: IconPickerProps) {
  const [open, setOpen] = useState(false);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const Current = mixed ? null : iconComponent(value);
  return (
    <>
      <button
        ref={setBtn}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={labelledBy ? undefined : `${label}: ${mixed ? t('Mixed') : value ?? t('None')}`}
        aria-labelledby={labelledBy}
        disabled={disabled}
        className={`${triggerClass('sm', open, disabled)} ${className}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="flex size-4 flex-none items-center justify-center">
          {Current ? <Current className="size-3.5 text-fg-1" aria-hidden /> : <Ban className="size-3.5 text-fg-4" aria-hidden />}
        </span>
        <span className={`min-w-0 flex-1 truncate ${Current ? 'text-fg-1' : 'text-fg-3'}`}>{mixed ? t('Mixed') : Current ? value : t('None')}</span>
        <ChevronDown className="size-3.5 flex-none text-fg-3" aria-hidden />
      </button>
      <IconGridPopover
        open={open}
        anchor={btn}
        label={label}
        value={mixed ? undefined : value}
        onClose={() => setOpen(false)}
        onPick={(v) => {
          setOpen(false);
          if (v !== value || mixed) onChange(v);
        }}
      />
    </>
  );
}

function IconGridPopover({ open, anchor, label, value, onClose, onPick }: { open: boolean; anchor: HTMLElement | null; label: string; value: string | null | undefined; onClose: () => void; onPick: (v: string | null) => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const baseId = useId();

  const items = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, '-');
    const hits = q ? ICON_NAMES.filter((n) => n.includes(q) || n.replace(/-/g, '').includes(q.replace(/-/g, ''))) : ICON_NAMES;
    // "None" stays first while not searching
    return q ? [...hits] : [NONE, ...hits];
  }, [query]);

  // reset on open: highlight the current icon
  useEffect(() => {
    if (!open) return;
    setQuery('');
    const i = value ? ICON_NAMES.indexOf(value) + 1 : 0;
    setActive(Math.max(0, i));
  }, [open, value]);

  useEffect(() => {
    if (active >= items.length) setActive(Math.max(0, items.length - 1));
  }, [items.length, active]);

  useEffect(() => {
    if (open) gridRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const pick = (i: number) => {
    const name = items[i];
    if (name === undefined) return;
    onPick(name === NONE ? null : name);
  };

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} role="dialog" label={label} width="16.5rem" initialFocus={searchRef} style={{ borderRadius: 'var(--cc-radius-lg)' }}>
      <div className="flex flex-col gap-2 p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
          <input
            ref={searchRef}
            className="h-[1.625rem] w-full rounded-[var(--cc-radius-sm)] border border-line-2 bg-bg-2 pl-7 pr-2 text-xs text-fg-1 outline-none placeholder:text-fg-3 focus:border-accent"
            style={{ boxShadow: 'none' }}
            value={query}
            placeholder={t('Search icons …')}
            aria-label={t('Search icons …')}
            aria-controls={`${baseId}-grid`}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation();
                gridRef.current?.focus();
              } else if (e.key === 'Enter' && items.length) {
                e.preventDefault();
                pick(active);
              }
            }}
          />
        </div>
        {items.length === 0 ? (
          <div className="px-1 py-3 text-center text-xs text-fg-3">{t('No icon matches ‘{query}’', { query })}</div>
        ) : (
          <div
            ref={gridRef}
            id={`${baseId}-grid`}
            role="listbox"
            aria-label={label}
            aria-activedescendant={`${baseId}-${active}`}
            aria-orientation="horizontal"
            tabIndex={0}
            data-cc-keys=""
            className="grid max-h-[13.25rem] grid-cols-7 gap-0.5 overflow-y-auto rounded-[var(--cc-radius-sm)] outline-none"
            onKeyDown={(e) => {
              const n = items.length;
              let next = -1;
              if (e.key === 'ArrowRight') next = Math.min(n - 1, active + 1);
              else if (e.key === 'ArrowLeft') next = Math.max(0, active - 1);
              else if (e.key === 'ArrowDown') next = Math.min(n - 1, active + COLS);
              else if (e.key === 'ArrowUp') {
                if (active < COLS) {
                  // from the first row back to the search field
                  e.preventDefault();
                  e.stopPropagation();
                  searchRef.current?.focus();
                  return;
                }
                next = active - COLS;
              } else if (e.key === 'Home') next = 0;
              else if (e.key === 'End') next = n - 1;
              else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                pick(active);
                return;
              } else return;
              e.preventDefault();
              e.stopPropagation();
              setActive(next);
            }}
          >
            {items.map((name, i) => {
              const Icon = name === NONE ? Ban : iconComponent(name);
              const selected = name === NONE ? value === null : name === value;
              const text = name === NONE ? t('None') : name;
              return (
                <div
                  key={name || '-none'}
                  id={`${baseId}-${i}`}
                  data-idx={i}
                  role="option"
                  aria-selected={selected}
                  aria-label={text}
                  title={text}
                  className={`flex aspect-square cursor-pointer items-center justify-center rounded-[var(--cc-radius-sm)] ${
                    selected ? 'bg-accent-bg text-accent-fg' : i === active ? 'bg-surface-2 text-fg-1' : 'text-fg-2 hover:bg-surface-2 hover:text-fg-1'
                  } ${i === active ? 'shadow-[inset_0_0_0_1px_var(--cc-line-3)]' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(i)}
                >
                  {Icon && <Icon className={`size-4 ${name === NONE ? 'text-fg-4' : ''}`} aria-hidden />}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Popover>
  );
}
