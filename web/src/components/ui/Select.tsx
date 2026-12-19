// Custom select (never a native <select>) and multi-select (custom-dashboard spec §5.6.2).
// Trigger: 26 px (panel) or 32 px button with value and chevron. List: popover listbox, rows 30 px with a
// check at the selected row, at most 8 rows visible then scroll, type-ahead, arrows, Home/End, PageUp/PageDown.
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { Popover, isPrintableKey, useTypeahead } from './Popover';
import { t } from '@/i18n';

export interface SelectOption<T extends string = string> {
  value: T;
  /** translated label */
  label: string;
  /** secondary text at the right of the row (text-3) */
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** 'warn' renders the row in warn-text (e.g. "<name> · missing") */
  tone?: 'warn';
  /** style of the row label (FontSelect sets the font face here) */
  labelStyle?: CSSProperties;
}

const ROW_REM = 1.875; // 30 px rows
const MAX_ROWS = 8;
const LIST_MAX_H = `${ROW_REM * MAX_ROWS + 0.5}rem`;

/** Trigger look shared by Select, MultiSelect, FontSelect, ColorField and IconPicker. */
export function triggerClass(size: 'sm' | 'md', open: boolean, disabled?: boolean): string {
  return [
    'inline-flex min-w-0 items-center gap-1.5 border bg-bg-2 text-left text-fg-1 transition-colors dur-1',
    size === 'sm' ? 'h-[1.625rem] rounded-[var(--cc-radius-sm)] pl-2 pr-1.5 text-xs' : 'h-8 rounded-[var(--cc-radius-md)] pl-2.5 pr-2 text-sm',
    open ? 'border-accent' : 'border-line-2 hover:border-line-3',
    disabled ? 'cursor-not-allowed opacity-45' : '',
  ].join(' ');
}

// ---------- shared listbox ----------

interface ListboxProps<T extends string> {
  open: boolean;
  onClose: () => void;
  anchor: HTMLElement | null;
  id: string;
  label: string;
  options: SelectOption<T>[];
  isSelected: (v: T) => boolean;
  /** extra disabled rule (MultiSelect max) */
  isBlocked?: (v: T) => boolean;
  multiple?: boolean;
  onPick: (v: T) => void;
  /** index highlighted when the list opens */
  startIndex: number;
  width?: string;
}

function Listbox<T extends string>({ open, onClose, anchor, id, label, options, isSelected, isBlocked, multiple, onPick, startIndex, width }: ListboxProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(startIndex);
  const disabled = (i: number) => !!options[i]?.disabled || !!isBlocked?.(options[i].value);
  const typeahead = useTypeahead(
    options.map((o) => o.label),
    disabled,
  );

  // reset the highlight only when the list opens: startIndex follows the value, and toggling a row in a
  // multi-select must not move the highlight while the list stays open
  const startRef = useRef(startIndex);
  startRef.current = startIndex;
  useEffect(() => {
    if (open) setActive(startRef.current);
  }, [open]);

  // keep the highlighted row visible
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const step = (from: number, dir: 1 | -1, count = 1): number => {
    let i = from;
    let moved = 0;
    let last = from;
    while (moved < count) {
      i += dir;
      if (i < 0 || i >= options.length) break;
      if (!disabled(i)) {
        last = i;
        moved++;
      }
    }
    return last;
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    let next = -1;
    const n = options.length;
    if (e.key === 'ArrowDown') next = step(active, 1);
    else if (e.key === 'ArrowUp') next = step(active, -1);
    else if (e.key === 'Home') next = step(-1, 1);
    else if (e.key === 'End') next = step(n, -1);
    else if (e.key === 'PageDown') next = step(active, 1, MAX_ROWS - 1);
    else if (e.key === 'PageUp') next = step(active, -1, MAX_ROWS - 1);
    else if (e.key === 'Enter' || (e.key === ' ' && !typeahead.pending())) {
      e.preventDefault();
      e.stopPropagation();
      if (active >= 0 && !disabled(active)) onPick(options[active].value);
      return;
    } else if (isPrintableKey(e)) next = typeahead.handle(e.key, active);
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (next >= 0) setActive(next);
  };

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} placement="bottom-start" matchAnchorWidth width={width} initialFocus={listRef} style={{ padding: '0.25rem' }}>
      <div
        ref={listRef}
        id={id}
        role="listbox"
        aria-label={label}
        aria-multiselectable={multiple || undefined}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        tabIndex={-1}
        data-cc-keys=""
        className="overflow-y-auto outline-none"
        style={{ maxHeight: LIST_MAX_H }}
        onKeyDown={onKeyDown}
      >
        {options.map((o, i) => {
          const sel = isSelected(o.value);
          const off = disabled(i);
          return (
            <div
              key={o.value}
              id={`${id}-${i}`}
              data-idx={i}
              role="option"
              aria-selected={sel}
              aria-disabled={off || undefined}
              className={`flex h-[1.875rem] cursor-pointer items-center gap-2 rounded-[var(--cc-radius-sm)] px-2 text-xs ${i === active ? 'bg-surface-2' : ''} ${off ? 'cursor-not-allowed opacity-45' : ''} ${
                o.tone === 'warn' ? 'text-warn-fg' : sel ? 'text-fg-1' : 'text-fg-2'
              }`}
              onMouseEnter={() => !off && setActive(i)}
              // keep focus in the list (mouse-down would blur it)
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => !off && onPick(o.value)}
            >
              <span className="flex w-3.5 flex-none justify-center">{sel && <Check className="size-3.5 text-accent-fg" aria-hidden />}</span>
              {o.icon && (
                <span className="flex size-4 flex-none items-center justify-center text-fg-3 [&>svg]:size-3.5" aria-hidden>
                  {o.icon}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate" style={o.labelStyle}>
                {o.label}
              </span>
              {o.hint && <span className="ml-2 flex-none truncate text-2xs text-fg-3">{o.hint}</span>}
            </div>
          );
        })}
      </div>
    </Popover>
  );
}

/** Keys on a closed trigger that open the list (arrows, or typing a letter that also jumps to the match). */
function useTriggerKeys(open: boolean, setOpen: (o: boolean) => void) {
  return (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(true);
    }
  };
}

// ---------- Select ----------

export interface SelectProps<T extends string> {
  /** null = no value; shows `placeholder` (e.g. "Mixed" in a multi-selection) */
  value: T | null;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  /** accessible name (also used when no labelledBy is given) */
  label: string;
  labelledBy?: string;
  placeholder?: string;
  /** 'sm' = 26 px (properties panel, default), 'md' = 32 px */
  size?: 'sm' | 'md';
  disabled?: boolean;
  id?: string;
  className?: string;
  /** CSS width of the list (default: at least the trigger width) */
  listWidth?: string;
  /** custom trigger content for the selected option */
  renderValue?: (option: SelectOption<T>) => ReactNode;
}

export function Select<T extends string>({ value, options, onChange, label, labelledBy, placeholder, size = 'sm', disabled, id, className = '', listWidth, renderValue }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const listId = useId();
  const selIdx = options.findIndex((o) => o.value === value);
  const sel = selIdx >= 0 ? options[selIdx] : undefined;
  const triggerKeys = useTriggerKeys(open, setOpen);
  const firstEnabled = options.findIndex((o) => !o.disabled);

  return (
    <>
      <button
        ref={setBtn}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        disabled={disabled}
        data-cc-keys=""
        className={`${triggerClass(size, open, disabled)} ${className}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={triggerKeys}
      >
        <span className={`flex min-w-0 flex-1 items-center gap-1.5 truncate ${sel ? '' : 'text-fg-3'}`} style={sel?.labelStyle}>
          {sel ? (
            renderValue ? (
              renderValue(sel)
            ) : (
              <>
                {sel.icon && (
                  <span className="flex size-4 flex-none items-center justify-center text-fg-3 [&>svg]:size-3.5" aria-hidden>
                    {sel.icon}
                  </span>
                )}
                <span className={`truncate ${sel.tone === 'warn' ? 'text-warn-fg' : ''}`}>{sel.label}</span>
              </>
            )
          ) : (
            (placeholder ?? '')
          )}
        </span>
        <ChevronDown className="size-3.5 flex-none text-fg-3" aria-hidden />
      </button>
      <Listbox
        open={open}
        onClose={() => setOpen(false)}
        anchor={btn}
        id={listId}
        label={label}
        options={options}
        isSelected={(v) => v === value}
        onPick={(v) => {
          setOpen(false);
          if (v !== value) onChange(v);
        }}
        startIndex={selIdx >= 0 ? selIdx : firstEnabled}
        width={listWidth}
      />
    </>
  );
}

// ---------- MultiSelect ----------

/** 'auto' = the widget picks itself (only when `auto` is enabled). */
export type MultiValue<T extends string> = readonly T[] | 'auto';

export interface MultiSelectProps<T extends string> {
  value: MultiValue<T>;
  options: SelectOption<T>[];
  onChange: (value: T[] | 'auto') => void;
  label: string;
  labelledBy?: string;
  /** offer "Auto" as the first row */
  auto?: boolean;
  /** maximum number of selected values */
  max?: number;
  /** shown when nothing is selected (and auto is off), or for a mixed multi-selection */
  placeholder?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  id?: string;
  className?: string;
  listWidth?: string;
  /** chips for the selection under the trigger (default true) */
  chips?: boolean;
}

const AUTO = '\u0000auto';

export function MultiSelect<T extends string>({ value, options, onChange, label, labelledBy, auto, max, placeholder, size = 'sm', disabled, id, className = '', listWidth, chips = true }: MultiSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const listId = useId();
  const triggerKeys = useTriggerKeys(open, setOpen);
  const isAuto = value === 'auto';
  const selected: readonly T[] = isAuto ? [] : value;
  const full = max !== undefined && selected.length >= max;

  // "Auto" is a pseudo option with a value that cannot collide with real ones
  type Row = SelectOption<T | typeof AUTO>;
  const rows: Row[] = auto ? [{ value: AUTO, label: t('Auto') }, ...options] : options;

  const toggle = (v: T | typeof AUTO) => {
    if (v === AUTO) return onChange('auto');
    const has = selected.includes(v as T);
    const next = has ? selected.filter((x) => x !== v) : [...selected, v as T];
    onChange(next.length === 0 && auto ? 'auto' : next);
  };

  const summary = isAuto
    ? t('Auto')
    : selected.length === 0
      ? (placeholder ?? t('None'))
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : t('{n} selected', { n: selected.length });

  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <button
        ref={setBtn}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        disabled={disabled}
        data-cc-keys=""
        className={`${triggerClass(size, open, disabled)} w-full`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={triggerKeys}
      >
        <span className={`min-w-0 flex-1 truncate ${!isAuto && selected.length === 0 ? 'text-fg-3' : ''}`}>{summary}</span>
        <ChevronDown className="size-3.5 flex-none text-fg-3" aria-hidden />
      </button>
      {chips && !isAuto && selected.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((v) => {
            const o = options.find((x) => x.value === v);
            const name = o?.label ?? v;
            return (
              <span key={v} className={`inline-flex h-[1.375rem] max-w-full items-center gap-1 rounded-full border border-line-2 pl-2 pr-0.5 text-2xs ${o?.tone === 'warn' ? 'text-warn-fg' : 'text-fg-2'}`}>
                <span className="truncate">{name}</span>
                <button type="button" className="flex size-[1.125rem] flex-none items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg-1" aria-label={t('Remove {name}', { name })} disabled={disabled} onClick={() => toggle(v)}>
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            );
          })}
        </div>
      )}
      <Listbox<T | typeof AUTO>
        open={open}
        onClose={() => setOpen(false)}
        anchor={btn}
        id={listId}
        label={label}
        options={rows}
        multiple
        isSelected={(v) => (v === AUTO ? isAuto : selected.includes(v as T))}
        isBlocked={(v) => v !== AUTO && full && !selected.includes(v as T)}
        onPick={toggle}
        startIndex={0}
        width={listWidth}
      />
    </div>
  );
}
