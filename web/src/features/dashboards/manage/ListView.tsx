// List view of the management screen (spec §3.1): name · widgets · theme · devices with a custom layout ·
// last saved · state (Default, Unsaved draft, In rotation) · actions. Rename works inline here too.
import { useMemo } from 'react';
import { Link } from 'react-router';
import { Ellipsis, Pencil, Presentation, Star } from 'lucide-react';
import { DataTable, IconButton, MenuButton, Pill, type Column } from '@/components/ui';
import { t } from '@/i18n';
import { countWidgets } from '../model/traverse';
import type { DashboardPrefs } from '../model/types';
import type { DocAvailability } from './availability';
import { Blueprint } from './Blueprint';
import { dashboardMenuItems, RenameField, type CardActions } from './DashboardCard';
import { clockOrDate, customDevices, themeName } from './format';
import { viewUrl } from './actions';
import type { ListItem } from './store';

export interface ListViewProps {
  items: ListItem[];
  avail: Record<string, DocAvailability>;
  prefs: DashboardPrefs | null;
  rotation: ReadonlySet<string>;
  renaming: string | null;
  onRenameDone: () => void;
  onRenameSubmit: (item: ListItem, name: string) => Promise<string | null>;
  taken: (name: string, id: string) => boolean;
  actions: CardActions;
}

export function ListView({ items, avail, prefs, rotation, renaming, onRenameDone, onRenameSubmit, taken, actions }: ListViewProps) {
  const columns = useMemo<Column<ListItem>[]>(
    () => [
      {
        key: 'name',
        header: t('Name'),
        mobile: 'primary',
        sort: (r) => r.name.toLowerCase(),
        cell: (r) =>
          renaming === r.id ? (
            <RenameField initial={r.name} label={t('Name of the dashboard')} taken={(n) => taken(n, r.id)} onSubmit={(n) => onRenameSubmit(r, n)} onDone={onRenameDone} />
          ) : (
            <span className="flex min-w-0 items-center gap-2.5">
              <Blueprint doc={r.saved} unavailable={avail[r.id]?.unavailable} size="mini" />
              <Link to={viewUrl(r.id)} className="min-w-0 truncate text-fg-1 hover:underline" onDoubleClick={(e) => {
                  e.preventDefault();
                  actions.rename(r);
                }}>
                {r.name}
              </Link>
              {r.isDefault && <Star className="size-3.5 flex-none text-accent-fg" aria-label={t('Default')} />}
            </span>
          ),
      },
      { key: 'widgets', header: t('Widgets'), align: 'right', width: '6rem', sort: (r) => countWidgets(r.saved), cell: (r) => <span className="num">{countWidgets(r.saved)}</span> },
      { key: 'theme', header: t('Theme'), mobile: 'hide', width: '11rem', sort: (r) => themeName(r.saved, prefs), cell: (r) => themeName(r.saved, prefs) },
      {
        key: 'devices',
        header: t('Custom layouts'),
        mobile: 'hide',
        width: '9rem',
        cell: (r) => {
          const d = customDevices(r.saved);
          return d.length ? d.map((x) => (x === 'tablet' ? t('Tablet') : t('Mobile'))).join(', ') : <span className="text-fg-3">–</span>;
        },
      },
      { key: 'saved', header: t('Last saved'), mobile: 'secondary', width: '9rem', sort: (r) => r.savedAt, cell: (r) => <span className="num">{clockOrDate(r.savedAt)}</span> },
      {
        key: 'state',
        header: t('State'),
        mobile: 'hide',
        width: '20rem',
        cell: (r) => (
          <span className="flex items-center gap-1.5">
            {r.isDefault && (
              <Pill tone="accent" icon={<Star aria-hidden />}>
                {t('Default')}
              </Pill>
            )}
            {r.hasDraft && (
              <Pill tone="info" icon={<Pencil aria-hidden />}>
                {t('Unsaved draft')}
              </Pill>
            )}
            {rotation.has(r.id) && (
              <Pill tone="off" icon={<Presentation aria-hidden />}>
                {t('In rotation')}
              </Pill>
            )}
          </span>
        ),
      },
      {
        key: 'actions',
        header: <span className="sr-only">{t('Actions')}</span>,
        width: '7.5rem',
        align: 'right',
        cell: (r) => (
          <span className="flex items-center justify-end gap-0.5">
            <IconButton label={t('Edit ‘{name}’', { name: r.name })} onClick={() => actions.edit(r)}>
              <Pencil />
            </IconButton>
            <IconButton label={t('Present ‘{name}’', { name: r.name })} onClick={() => actions.present(r)}>
              <Presentation />
            </IconButton>
            <MenuButton items={dashboardMenuItems(r, actions)} label={t('More actions for ‘{name}’', { name: r.name })} width="13.5rem">
              <Ellipsis aria-hidden />
            </MenuButton>
          </span>
        ),
      },
    ],
    [avail, prefs, rotation, renaming, onRenameDone, onRenameSubmit, taken, actions],
  );
  return <DataTable rows={items} columns={columns} rowKey={(r) => r.id} />;
}
