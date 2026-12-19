// Dashboard name in the editor toolbar (spec §5.2): 14 px 600; a click turns it into a field (max 60 characters,
// Enter or leaving the field renames, Esc cancels). A chevron that appears on hover and focus opens the switcher
// (popover 320 px: search, the user's dashboards, "All dashboards"). Next to it the accent pill "Default" or a
// hollow star "Set as default".

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ChevronDown, LayoutTemplate, Search, Star } from 'lucide-react';
import { Pill, Popover, Tip, toast } from '@/components/ui';
import { t } from '@/i18n';
import { useEditor } from '../store';
import { toDashboardError, errorMessage } from '../../client';
import { setDefaultDashboard, useDashboardSummary } from '../../summary';
import { allUrl, editUrl, type EditorLocationState } from '../../manage/actions';
import { ToolbarIconButton } from './ToolbarButton';

/** Toolbar field limit (§5.2); the server accepts up to LIMITS.nameChars. */
export const NAME_FIELD_MAX = 60;

/** history entries whose "edit the name" request (EditorLocationState) was already honoured */
const editNameHandled = new Set<string>();

export function NameField({ compact, narrow }: { compact?: boolean; narrow?: boolean }) {
  const name = useEditor((s) => s.meta?.name ?? '');
  const id = useEditor((s) => s.id);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLButtonElement>(null);
  const chevRef = useRef<HTMLButtonElement>(null);
  const errId = useId();

  useEffect(() => {
    if (!editing) setValue(name);
  }, [name, editing]);

  // a dashboard just created from a template or Blank opens with its name selected for editing (§3.3);
  // once per history entry, so Back / Forward or a remount does not reopen the field
  const loc = useLocation();
  const askEdit = !!(loc.state as EditorLocationState | null)?.editName && new URLSearchParams(loc.search).get('d') === id;
  useEffect(() => {
    if (!askEdit || !id || !name || editNameHandled.has(loc.key)) return;
    editNameHandled.add(loc.key);
    setEditing(true);
  }, [askEdit, id, name, loc.key]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const stop = (focusName = true) => {
    setEditing(false);
    setError(null);
    if (focusName) requestAnimationFrame(() => nameRef.current?.focus());
  };

  const commit = async (fromBlur: boolean) => {
    const next = value.replace(/\s+/g, ' ').trim();
    if (next === name) return stop(!fromBlur);
    if (!next) {
      if (fromBlur) return stop(false);
      setError(t('Enter a name.'));
      return;
    }
    setBusy(true);
    try {
      await useEditor.getState().rename(next);
      stop(!fromBlur);
    } catch (e) {
      const err = toDashboardError(e);
      const msg = err.body.error === 'name_taken' ? t('A dashboard named ‘{name}’ already exists.', { name: next }) : errorMessage(e);
      if (fromBlur) {
        // leaving the field with an invalid name keeps the old one; say why
        toast({ tone: 'warn', title: msg });
        stop(false);
      } else setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="group relative flex flex-none items-center">
      {editing ? (
        <div className="relative min-w-0">
          <input
            ref={inputRef}
            className="cc-input !h-7 w-[14rem] max-w-[40vw] !px-2 text-md font-semibold"
            value={value}
            maxLength={NAME_FIELD_MAX}
            disabled={busy}
            aria-label={t('Dashboard name')}
            aria-invalid={!!error}
            aria-describedby={error ? errId : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void commit(false);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setValue(name);
                stop();
              }
            }}
            onBlur={() => {
              if (!busy) void commit(true);
            }}
          />
          <Popover open={!!error} onClose={() => setError(null)} anchor={inputRef} placement="bottom-start" initialFocus="none" returnFocus={false} role="group" label={t('Rename')}>
            <div id={errId} role="alert" className="whitespace-nowrap px-2.5 py-1.5 text-xs text-crit-fg">
              {error}
            </div>
          </Popover>
        </div>
      ) : (
        <button
          ref={nameRef}
          type="button"
          className={`min-w-0 truncate rounded-[var(--cc-radius-sm)] px-2 py-1 text-md font-semibold text-fg-1 shadow-[inset_0_0_0_1px_transparent] transition-[box-shadow,background-color] dur-1 hover:bg-bg-2 hover:shadow-[inset_0_0_0_1px_var(--cc-line-2)] ${narrow ? 'max-w-[7rem]' : compact ? 'max-w-[9rem]' : 'max-w-[16rem]'}`}
          aria-label={t('Rename ‘{name}’', { name })}
          title={name}
          onClick={() => setEditing(true)}
        >
          {name || '…'}
        </button>
      )}
      {!editing && (
        <button
          ref={chevRef}
          type="button"
          className="cc-iconbtn !size-6 opacity-0 transition-opacity dur-1 focus-visible:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100"
          aria-label={t('Switch dashboard')}
          aria-haspopup="dialog"
          aria-expanded={switcher}
          onClick={() => setSwitcher((o) => !o)}
        >
          <ChevronDown aria-hidden />
        </button>
      )}
      <Switcher open={switcher} onClose={() => setSwitcher(false)} anchor={chevRef} currentId={id} />
    </div>
  );
}

/** Accent pill "Default" or the hollow star "Set as default". `iconOnly`: the pill shrinks to its star (narrow toolbar). */
export function DefaultMark({ iconOnly }: { iconOnly?: boolean } = {}) {
  const meta = useEditor((s) => s.meta);
  const [busy, setBusy] = useState(false);
  // "Set as default" turns into a non-interactive mark: focus moves onto that mark instead of the body (A11Y-6)
  const markRef = useRef<HTMLSpanElement>(null);
  const focusMark = useRef(false);
  useEffect(() => {
    if (meta?.isDefault && focusMark.current) {
      focusMark.current = false;
      markRef.current?.focus();
    }
  }, [meta?.isDefault]);
  if (!meta) return null;
  if (meta.isDefault && iconOnly) {
    return (
      <Tip content={t('This dashboard opens first under Custom Dashboard.')} placement="bottom">
        <span ref={markRef} tabIndex={-1} className="inline-flex size-6 flex-none items-center justify-center text-accent-fg outline-none focus-visible:ring-2 focus-visible:ring-accent" role="img" aria-label={t('Default')}>
          <Star className="size-3.5 fill-current" aria-hidden />
        </span>
      </Tip>
    );
  }
  if (meta.isDefault) {
    return (
      <span ref={markRef} tabIndex={-1} className="inline-flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <Pill tone="accent" icon={<Star aria-hidden className="fill-current" />} tip={t('This dashboard opens first under Custom Dashboard.')}>
          {t('Default')}
        </Pill>
      </span>
    );
  }
  return (
    <ToolbarIconButton
      label={t('Set as default')}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await setDefaultDashboard(meta.id);
          focusMark.current = true;
          if (useEditor.getState().id === meta.id) useEditor.setState({ meta: { ...(useEditor.getState().meta ?? r), isDefault: true } });
          toast({ tone: 'ok', title: t('‘{name}’ is now the default', { name: meta.name }) });
        } catch (e) {
          toast({ tone: 'crit', title: t('Could not change the default dashboard'), detail: errorMessage(e) });
        } finally {
          setBusy(false);
        }
      }}
    >
      <Star aria-hidden />
    </ToolbarIconButton>
  );
}

function Switcher({ open, onClose, anchor, currentId }: { open: boolean; onClose: () => void; anchor: React.RefObject<HTMLButtonElement | null>; currentId: string | null }) {
  const { items } = useDashboardSummary();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (open) setQ('');
  }, [open]);
  const shown = useMemo(() => {
    const all = items ?? [];
    const s = q.trim().toLowerCase();
    return s ? all.filter((x) => x.name.toLowerCase().includes(s)) : all;
  }, [items, q]);

  const go = (url: string) => {
    onClose();
    nav(url);
  };
  const focusItem = (dir: 1 | -1) => {
    const els = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-sw-item]') ?? [])];
    if (!els.length) return;
    const i = els.indexOf(document.activeElement as HTMLElement);
    const next = i < 0 ? (dir === 1 ? 0 : els.length - 1) : (i + dir + els.length) % els.length;
    els[next]?.focus();
  };

  return (
    <Popover
      open={open}
      onClose={onClose}
      anchor={anchor}
      placement="bottom-start"
      width="20rem"
      role="dialog"
      label={t('Switch dashboard')}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          focusItem(e.key === 'ArrowDown' ? 1 : -1);
        }
      }}
    >
      <div className="border-b border-line-1 p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
          <input className="cc-input !h-8 pl-8" value={q} placeholder={t('Search dashboards …')} aria-label={t('Search dashboards …')} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ul ref={listRef} className="max-h-[18rem] overflow-y-auto p-1" aria-label={t('Dashboards')}>
        {items === null && <li className="px-3 py-2 text-xs text-fg-3">{t('Loading …')}</li>}
        {items !== null && !shown.length && <li className="px-3 py-2 text-xs text-fg-3">{t('No dashboard matches ‘{query}’', { query: q.trim() })}</li>}
        {shown.map((d) => {
          const current = d.id === currentId;
          return (
            <li key={d.id}>
              <button
                type="button"
                data-sw-item=""
                className={`flex h-9 w-full items-center gap-2.5 rounded-[var(--cc-radius-sm)] px-2 text-left text-sm outline-none transition-colors dur-1 hover:bg-surface-2 focus-visible:bg-surface-2 ${current ? 'text-fg-1' : 'text-fg-2'}`}
                aria-current={current ? 'page' : undefined}
                onClick={() => (current ? onClose() : go(editUrl(d.id)))}
              >
                <LayoutTemplate className={`size-4 flex-none ${current ? 'text-accent' : 'text-fg-3'}`} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                {d.hasDraft && (
                  <span className="size-1.5 flex-none rounded-full bg-accent" role="img" aria-label={t('Unsaved draft')} />
                )}
                {d.isDefault && <Star className="size-3.5 flex-none fill-current text-accent-fg" aria-label={t('Default')} />}
                <span className="num w-6 flex-none text-right text-2xs text-fg-3">{d.widgets}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-1 border-t border-line-1 p-1.5">
        <button type="button" className="cc-btn flex-1" data-variant="tertiary" data-size="sm" onClick={() => go(allUrl())}>
          {t('All dashboards')}
        </button>
        <button type="button" className="cc-btn flex-1" data-variant="tertiary" data-size="sm" onClick={() => {
          onClose();
          nav(allUrl(), { state: { focusTemplates: true } });
        }}>
          {t('New dashboard')}
        </button>
      </div>
    </Popover>
  );
}
