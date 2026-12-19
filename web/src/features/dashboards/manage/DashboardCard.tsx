// Dashboard card (spec §3.2) and the pieces it shares with the list view: inline rename (F2 / double click) and
// the card menu. The card itself is not a button: the name is a link whose hit area is stretched over the card;
// Open, Edit, Present and ⋯ are separate buttons above that area. No interactive control is nested in another.
import { forwardRef, memo, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router';
import { Copy, Download, Ellipsis, Monitor, Pencil, Presentation, RotateCcw, Smartphone, Star, Tablet, Trash2, Type } from 'lucide-react';
import { Button, Menu, Pill, type MenuEntry } from '@/components/ui';
import { t, tn } from '@/i18n';
import { countWidgets } from '../model/traverse';
import type { DashboardPrefs } from '../model/types';
import { isTemplateId } from '../templates';
import type { DocAvailability } from './availability';
import { Blueprint } from './Blueprint';
import { customDevices, lastEdit, themeName, when, widgetsLabel } from './format';
import { viewUrl } from './actions';
import type { ListItem } from './store';

// ---------------------------------------------------------------------------------------------------------------
// Actions a card (and a list row) can trigger; implemented by the management screen.

export interface CardActions {
  open: (item: ListItem) => void;
  edit: (item: ListItem) => void;
  present: (item: ListItem) => void;
  rename: (item: ListItem) => void;
  duplicate: (item: ListItem) => void;
  setDefault: (item: ListItem) => void;
  exportJson: (item: ListItem) => void;
  resetToTemplate: (item: ListItem) => void;
  remove: (item: ListItem) => void;
}

/** The card menu (§3.2): header repeats the name; Reset to template only for dashboards created from one. */
export function dashboardMenuItems(item: ListItem, a: CardActions): MenuEntry[] {
  const out: MenuEntry[] = [
    { kind: 'heading', id: 'h', label: item.name },
    { id: 'edit', label: t('Edit'), icon: <Pencil />, hint: 'E', onSelect: () => a.edit(item) },
    { id: 'rename', label: t('Rename'), icon: <Type />, hint: 'F2', onSelect: () => a.rename(item) },
    { id: 'dup', label: t('Duplicate'), icon: <Copy />, onSelect: () => a.duplicate(item) },
    { id: 'default', label: t('Set as default'), icon: <Star />, disabled: item.isDefault, onSelect: () => a.setDefault(item) },
    { id: 'export', label: t('Export JSON'), icon: <Download />, onSelect: () => a.exportJson(item) },
    { kind: 'separator', id: 's1' },
  ];
  if (isTemplateId(item.template)) out.push({ id: 'reset', label: t('Reset to template'), icon: <RotateCcw />, onSelect: () => a.resetToTemplate(item) });
  out.push({ id: 'delete', label: t('Delete …'), icon: <Trash2 />, hint: 'Del', tone: 'danger', onSelect: () => a.remove(item) });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Inline rename

export interface RenameFieldProps {
  initial: string;
  /** another dashboard already has this name (case-insensitive) */
  taken: (name: string) => boolean;
  /** stores the name; resolves to an error sentence or null */
  onSubmit: (name: string) => Promise<string | null>;
  onDone: () => void;
  label: string;
}

export function RenameField({ initial, taken, onSubmit, onDone, label }: RenameFieldProps) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const errId = useId();
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const validate = (v: string): string | null => {
    const name = v.trim();
    if (!name) return t('Enter a name.');
    if (name.toLowerCase() !== initial.trim().toLowerCase() && taken(name)) return t('A dashboard named ‘{name}’ already exists.', { name });
    return null;
  };

  const finish = () => {
    done.current = true;
    onDone();
  };

  const commit = async (fromBlur: boolean) => {
    if (busy || done.current) return;
    const name = value.trim();
    if (name === initial) return finish();
    const err = validate(value);
    if (err) {
      // leaving the field with an invalid name cancels; Enter keeps the field open with the reason
      if (fromBlur) return finish();
      setError(err);
      return;
    }
    setBusy(true);
    const res = await onSubmit(name);
    setBusy(false);
    if (res) {
      setError(res);
      if (!fromBlur) ref.current?.focus();
      else finish();
      return;
    }
    finish();
  };

  return (
    <div className="cd-m-rename">
      <input
        ref={ref}
        className="cc-input"
        value={value}
        maxLength={80}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errId : undefined}
        disabled={busy}
        spellCheck={false}
        onChange={(e) => {
          setValue(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            void commit(false);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            finish();
          }
        }}
        onBlur={() => void commit(true)}
      />
      {error && (
        <span id={errId} className="cd-m-rename-err" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Card

export interface DashboardCardProps {
  item: ListItem;
  avail: DocAvailability;
  prefs: DashboardPrefs | null;
  inRotation: boolean;
  /** roving tabindex: this card's link is the grid's tab stop */
  active: boolean;
  flash: boolean;
  renaming: boolean;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  onRenameDone: () => void;
  onRenameSubmit: (item: ListItem, name: string) => Promise<string | null>;
  taken: (name: string, id: string) => boolean;
  actions: CardActions;
  onFocusCard: (id: string) => void;
}

const DOUBLE_CLICK_MS = 240;

export const DashboardCard = memo(
  forwardRef<HTMLElement, DashboardCardProps>(function DashboardCard(p, ref) {
    const { item, avail, actions } = p;
    const nameId = useId();
    const moreRef = useRef<HTMLButtonElement>(null);
    const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => {
      if (clickTimer.current) clearTimeout(clickTimer.current);
    }, []);
    const widgets = countWidgets(item.saved);
    const devices = customDevices(item.saved);
    const tab = p.active ? 0 : -1;

    // a click on the name text waits briefly for a second click (double click renames); clicks elsewhere on the
    // card open at once
    const onNameClick = (e: ReactMouseEvent<HTMLAnchorElement>) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const onText = (e.target as HTMLElement).closest('[data-name-text]');
      if (!onText) return;
      e.preventDefault();
      if (e.detail >= 2) {
        if (clickTimer.current) clearTimeout(clickTimer.current);
        clickTimer.current = null;
        actions.rename(item);
        return;
      }
      if (clickTimer.current) clearTimeout(clickTimer.current);
      clickTimer.current = setTimeout(() => {
        clickTimer.current = null;
        actions.open(item);
      }, DOUBLE_CLICK_MS);
    };

    const onKeyDown = (e: ReactKeyboardEvent) => {
      if (e.key === 'ContextMenu' && !p.renaming) {
        e.preventDefault();
        p.setMenuOpen(true);
      }
    };

    return (
      <article
        ref={ref}
        className="cd-m-card"
        data-card-id={item.id}
        data-flash={p.flash ? '1' : undefined}
        aria-labelledby={nameId}
        onKeyDown={onKeyDown}
        onFocus={() => p.onFocusCard(item.id)}
        onContextMenu={(e) => {
          if (p.renaming) return;
          e.preventDefault();
          p.setMenuOpen(true);
        }}
      >
        {item.isDefault && <span className="cc-livemark" aria-hidden />}
        <div className="cd-m-card-thumb">
          <Blueprint doc={item.saved} unavailable={avail.unavailable} />
          <div className="cd-m-scrim">
            <Button size="sm" variant="primary" tabIndex={tab} onClick={() => actions.open(item)} aria-label={t('Open ‘{name}’', { name: item.name })}>
              {t('Open')}
            </Button>
            <Button size="sm" tabIndex={tab} icon={<Pencil aria-hidden />} onClick={() => actions.edit(item)} aria-label={t('Edit ‘{name}’', { name: item.name })}>
              {t('Edit')}
            </Button>
            <Button size="sm" tabIndex={tab} icon={<Presentation aria-hidden />} onClick={() => actions.present(item)} aria-label={t('Present ‘{name}’', { name: item.name })}>
              {t('Present')}
            </Button>
          </div>
        </div>
        <div className="cd-m-touch-actions">
          <Button size="sm" variant="primary" tabIndex={tab} onClick={() => actions.open(item)}>
            {t('Open')}
          </Button>
          <Button size="sm" tabIndex={tab} onClick={() => actions.edit(item)}>
            {t('Edit')}
          </Button>
          <Button size="sm" tabIndex={tab} onClick={() => actions.present(item)}>
            {t('Present')}
          </Button>
        </div>
        <div className="cd-m-card-body">
          <div className="cd-m-card-row">
            {p.renaming ? (
              <RenameField
                initial={item.name}
                label={t('Name of the dashboard')}
                taken={(n) => p.taken(n, item.id)}
                onSubmit={(n) => p.onRenameSubmit(item, n)}
                onDone={p.onRenameDone}
              />
            ) : (
              <Link id={nameId} to={viewUrl(item.id)} className="cd-m-card-name" tabIndex={tab} data-card-link={item.id} onClick={onNameClick} draggable={false}>
                <span data-name-text="">{item.name}</span>
              </Link>
            )}
            {item.isDefault && !p.renaming && (
              <span className="cd-m-above">
                <Pill tone="accent" icon={<Star aria-hidden />}>
                  {t('Default')}
                </Pill>
              </span>
            )}
            <button
              ref={moreRef}
              type="button"
              className="cc-iconbtn cd-m-above cd-m-card-more"
              tabIndex={tab}
              aria-label={t('More actions for ‘{name}’', { name: item.name })}
              aria-haspopup="menu"
              aria-expanded={p.menuOpen}
              data-active={p.menuOpen ? '1' : undefined}
              onClick={() => p.setMenuOpen(!p.menuOpen)}
            >
              <Ellipsis aria-hidden />
            </button>
          </div>
          <div className="cd-m-card-meta">
            <span className="num">{widgetsLabel(widgets)}</span> · {themeName(item.saved, p.prefs)} · {t('edited {when}', { when: when(lastEdit(item)) })}
          </div>
          <div className="cd-m-card-pills cd-m-above">
            {item.hasDraft && (
              <Pill tone="info" icon={<Pencil aria-hidden />}>
                {t('Unsaved draft')}
              </Pill>
            )}
            {p.inRotation && (
              <Pill tone="off" icon={<Presentation aria-hidden />}>
                {t('In rotation')}
              </Pill>
            )}
            {avail.sources > 0 && <Pill tone="na" tip={avail.names.join(', ')}>{tn(avail.sources, '{n} unavailable source', '{n} unavailable sources')}</Pill>}
            {devices.length > 0 && (
              <Pill tone="off" icon={<Monitor aria-hidden />}>
                {t('Desktop')}
              </Pill>
            )}
            {devices.includes('tablet') && (
              <Pill tone="off" icon={<Tablet aria-hidden />}>
                {t('Tablet custom')}
              </Pill>
            )}
            {devices.includes('mobile') && (
              <Pill tone="off" icon={<Smartphone aria-hidden />}>
                {t('Mobile custom')}
              </Pill>
            )}
          </div>
        </div>
        <Menu open={p.menuOpen} onClose={() => p.setMenuOpen(false)} anchor={moreRef} items={dashboardMenuItems(item, actions)} label={t('Actions for ‘{name}’', { name: item.name })} placement="bottom-end" width="13.5rem" />
      </article>
    );
  }),
);

/** Skeleton in the shape of a card (loading, after 150 ms). */
export function CardSkeleton() {
  return (
    <div className="cd-m-skel" aria-hidden>
      <div className="cc-skel cd-m-skel-thumb" />
      <div className="cc-skel h-3.5 w-3/5" />
      <div className="cc-skel h-3 w-4/5" />
    </div>
  );
}
