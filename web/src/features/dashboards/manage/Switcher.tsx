// Dashboard switcher of the view-mode header (spec §4): the dashboard name with a chevron opens a 320 px popover
// with a search field, the list of dashboards (48 × 27 px blueprint, name, default star) and the footer actions
// "All dashboards" and "New dashboard". Listbox pattern: arrows move, Enter opens, typing filters, Esc closes.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, LayoutGrid, Plus, Search, Star } from 'lucide-react';
import { Popover } from '@/components/ui';
import { t } from '@/i18n';
import type { SummaryItem } from '../summary';
import { Blueprint } from './Blueprint';
import { useDashboardList } from './store';

export interface SwitcherProps {
  current: { id: string; name: string };
  items: SummaryItem[];
  onPick: (id: string) => void;
  onAll: () => void;
  onNew: () => void;
}

export function Switcher({ current, items, onPick, onAll, onNew }: SwitcherProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const btnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  // saved documents for the blueprints come from the list store (loaded on first open)
  const list = useDashboardList((s) => s.items);
  const docs = useMemo(() => new Map((list ?? []).map((i) => [i.id, i.saved])), [list]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    if (!useDashboardList.getState().items) void useDashboardList.getState().load();
  }, [open]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const sorted = [...items].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
    return s ? sorted.filter((i) => i.name.toLowerCase().includes(s)) : sorted;
  }, [items, q]);

  useEffect(() => {
    const i = shown.findIndex((x) => x.id === current.id);
    setActive(i >= 0 ? i : 0);
  }, [shown, current.id]);

  const pick = (id: string) => {
    setOpen(false);
    if (id !== current.id) onPick(id);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="cd-v-title"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('{name}, switch dashboard', { name: current.name })}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{current.name}</span>
        <ChevronDown className="size-4 flex-none text-fg-3" aria-hidden />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={btnRef} placement="bottom-start" width="20rem" role="dialog" label={t('Switch dashboard')} initialFocus={inputRef}>
        <div className="flex h-10 items-center gap-2 border-b border-line-1 px-3">
          <Search className="size-3.5 text-fg-3" aria-hidden />
          <input
            ref={inputRef}
            className="cd-sw-search h-full min-w-0 flex-1 bg-transparent text-sm text-fg-1 outline-none placeholder:text-fg-3"
            placeholder={t('Search dashboards …')}
            value={q}
            role="combobox"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${shown[active].id}` : undefined}
            aria-label={t('Search dashboards …')}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(shown.length - 1, a + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === 'Home' && !q) {
                e.preventDefault();
                setActive(0);
              } else if (e.key === 'End' && !q) {
                e.preventDefault();
                setActive(shown.length - 1);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const it = shown[active];
                if (it) pick(it.id);
              }
            }}
          />
        </div>
        <div id={listId} role="listbox" aria-label={t('Dashboards')} className="cd-sw-list">
          {shown.map((it, i) => (
            <div
              key={it.id}
              id={`${listId}-${it.id}`}
              role="option"
              aria-selected={it.id === current.id}
              data-active={i === active ? '1' : undefined}
              className="cd-sw-row"
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(it.id)}
            >
              {docs.get(it.id) ? <Blueprint doc={docs.get(it.id)!} size="mini" /> : <span className="cc-skel h-[1.6875rem] w-12 flex-none rounded-[0.1875rem]" aria-hidden />}
              <span className="cd-sw-name">{it.name}</span>
              {it.isDefault && <Star className="size-3.5 flex-none text-accent-fg" aria-label={t('Default')} />}
            </div>
          ))}
          {!shown.length && <div className="px-3 py-5 text-center text-sm text-fg-3">{t('No dashboard named ‘{query}’', { query: q.trim() })}</div>}
        </div>
        <div className="cd-sw-foot">
          <button
            type="button"
            className="cc-btn"
            data-variant="tertiary"
            data-size="sm"
            onClick={() => {
              setOpen(false);
              onAll();
            }}
          >
            <LayoutGrid className="size-3.5" aria-hidden />
            {t('All dashboards')}
          </button>
          <button
            type="button"
            className="cc-btn"
            data-variant="tertiary"
            data-size="sm"
            onClick={() => {
              setOpen(false);
              onNew();
            }}
          >
            <Plus className="size-3.5" aria-hidden />
            {t('New dashboard')}
          </button>
        </div>
      </Popover>
    </>
  );
}
