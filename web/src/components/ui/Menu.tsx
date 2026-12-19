// Menu on the non-modal Popover (custom-dashboard spec §5.6.2, WAI-ARIA menu pattern).
// Arrow keys / Home / End move, type-ahead jumps, Enter or Space runs an item, Esc closes; focus returns to the trigger.
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Popover, isPrintableKey, useTypeahead, type PopoverAnchor, type PopoverPlacement } from './Popover';

export type MenuEntry =
  | {
      kind?: 'item';
      id: string;
      /** translated label */
      label: string;
      icon?: ReactNode;
      /** right-aligned hint, e.g. a shortcut */
      hint?: string;
      tone?: 'danger';
      disabled?: boolean;
      /** shows a check column (menuitemcheckbox) */
      checked?: boolean;
      onSelect: () => void;
    }
  | { kind: 'separator'; id: string }
  | { kind: 'heading'; id: string; label: string };

type ItemEntry = Extract<MenuEntry, { onSelect: () => void }>;
const isItem = (e: MenuEntry): e is ItemEntry => e.kind === undefined || e.kind === 'item';

export interface MenuProps {
  open: boolean;
  onClose: () => void;
  anchor: PopoverAnchor;
  items: MenuEntry[];
  /** accessible name of the menu */
  label: string;
  placement?: PopoverPlacement;
  /** CSS min-width (default 11rem) */
  width?: string;
}

export function Menu({ open, onClose, anchor, items, label, placement = 'bottom-start', width = '11rem' }: MenuProps) {
  const baseId = useId();
  const actionable = useMemo(() => items.filter(isItem), [items]);
  const [active, setActive] = useState(-1);
  const typeahead = useTypeahead(
    actionable.map((i) => i.label),
    (i) => !!actionable[i].disabled,
  );
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement | null>(null);

  // first enabled item gets focus when the menu opens
  const firstEnabled = actionable.findIndex((i) => !i.disabled);
  const current = active >= 0 && active < actionable.length ? active : firstEnabled;

  const move = (from: number, dir: 1 | -1) => {
    const n = actionable.length;
    for (let k = 1; k <= n; k++) {
      const i = (((from + dir * k) % n) + n) % n;
      if (!actionable[i].disabled) return i;
    }
    return from;
  };
  const focusItem = (i: number) => {
    setActive(i);
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${i}"]`)?.focus();
  };
  const close = () => {
    setActive(-1);
    onClose();
  };
  const run = (item: ItemEntry) => {
    if (item.disabled) return;
    close();
    item.onSelect();
  };

  return (
    <Popover
      open={open}
      onClose={close}
      anchor={anchor}
      placement={placement}
      role="menu"
      label={label}
      initialFocus={currentRef}
      style={{ minWidth: width, padding: '0.25rem' }}
      onKeyDown={(e) => {
        if (e.key === 'Tab') {
          // Tab leaves a menu: close it (focus returns to the trigger)
          e.preventDefault();
          close();
          return;
        }
        const n = actionable.length;
        if (!n) return;
        let next = -1;
        if (e.key === 'ArrowDown') next = move(current, 1);
        else if (e.key === 'ArrowUp') next = move(current, -1);
        else if (e.key === 'Home') next = move(-1, 1);
        else if (e.key === 'End') next = move(n, -1);
        else if (isPrintableKey(e) && !(e.key === ' ' && !typeahead.pending())) next = typeahead.handle(e.key, current);
        else return;
        e.preventDefault();
        e.stopPropagation();
        if (next >= 0) focusItem(next);
      }}
    >
      <div ref={listRef} className="flex flex-col">
        {items.map((entry) => {
          if (entry.kind === 'separator') return <div key={entry.id} role="separator" className="mx-1 my-1 h-px bg-line-1" />;
          if (entry.kind === 'heading')
            return (
              <div key={entry.id} role="presentation" className="label-micro px-2 pb-1 pt-1.5">
                {entry.label}
              </div>
            );
          const idx = actionable.indexOf(entry);
          const hasCheck = entry.checked !== undefined;
          return (
            <button
              key={entry.id}
              ref={idx === current ? currentRef : undefined}
              id={`${baseId}-${entry.id}`}
              type="button"
              role={hasCheck ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={hasCheck ? entry.checked : undefined}
              aria-disabled={entry.disabled || undefined}
              data-idx={idx}
              // roving tabindex: only the current item is in the tab order
              tabIndex={idx === current ? 0 : -1}
              className={`flex h-[1.875rem] w-full items-center gap-2 rounded-[var(--cc-radius-sm)] px-2 text-left text-sm outline-none ${
                entry.disabled ? 'cursor-not-allowed opacity-45' : entry.tone === 'danger' ? 'text-crit-fg hover:bg-crit-bg focus:bg-crit-bg' : 'text-fg-1 hover:bg-surface-2 focus:bg-surface-2'
              }`}
              onMouseEnter={() => !entry.disabled && focusItem(idx)}
              onClick={() => run(entry)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || (e.key === ' ' && !typeahead.pending())) {
                  e.preventDefault();
                  e.stopPropagation();
                  run(entry);
                }
              }}
            >
              {hasCheck && <span className="flex w-3.5 flex-none justify-center">{entry.checked && <Check className="size-3.5 text-accent-fg" aria-hidden />}</span>}
              {entry.icon && (
                <span className="flex size-4 flex-none items-center justify-center text-fg-3 [&>svg]:size-3.5" aria-hidden>
                  {entry.icon}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              {entry.hint && <span className="num ml-3 flex-none text-2xs text-fg-3">{entry.hint}</span>}
            </button>
          );
        })}
      </div>
    </Popover>
  );
}

/** A trigger button plus its Menu. `children` renders the trigger content (an icon or a label). */
export function MenuButton({
  items,
  label,
  children,
  placement = 'bottom-end',
  className = 'cc-iconbtn',
  width,
}: {
  items: MenuEntry[];
  /** accessible name of trigger and menu */
  label: string;
  children: ReactNode;
  placement?: PopoverPlacement;
  className?: string;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-active={open ? '1' : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {children}
      </button>
      <Menu open={open} onClose={() => setOpen(false)} anchor={ref} items={items} label={label} placement={placement} width={width} />
    </>
  );
}
