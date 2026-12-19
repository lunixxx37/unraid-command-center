// "Recently deleted" on the management screen (§3.3 Delete): soft-deleted dashboards stay on the server for 7 days and
// can be restored from here after a reload, when the 10 s Undo toast is long gone. Collapsed by default; only shown
// while something can be restored. Rows: name · widgets · deleted when · removed in n days · Restore.
import { useId, useState } from 'react';
import { ChevronRight, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui';
import { t, tn } from '@/i18n';
import { atDashboardLimit, restoreWithToast } from './actions';
import { when, widgetsLabel } from './format';
import type { DeletedItem } from './store';

const DAY = 86_400_000;

/** "removed in 6 days" (whole days, rounded up; the last day reads "removed within a day"). */
export function purgeLabel(purgeAt: number, now = Date.now()): string {
  const days = Math.ceil((purgeAt - now) / DAY);
  return days <= 1 ? t('removed within a day') : tn(days, 'removed in {n} day', 'removed in {n} days');
}

function focusAfterRestore(restoredId: string, rowId: string, items: DeletedItem[]): void {
  const idx = items.findIndex((x) => x.id === rowId);
  const next = items[idx + 1] ?? items[idx - 1];
  let tries = 0;
  const attempt = () => {
    const card = document.querySelector<HTMLElement>(`[data-card-link="${CSS.escape(restoredId)}"]`);
    const row = next ? document.querySelector<HTMLElement>(`[data-cd-deleted-restore="${CSS.escape(next.id)}"]`) : null;
    const target = card ?? row ?? document.querySelector<HTMLElement>('.cd-m-deleted-toggle');
    if (target) target.focus();
    else if (++tries < 10) setTimeout(attempt, 50);
  };
  requestAnimationFrame(attempt);
}

export function RecentlyDeleted({ items, now = Date.now() }: { items: DeletedItem[]; now?: number }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const listId = useId();
  if (!items.length) return null;
  const full = atDashboardLimit();

  const restore = async (item: DeletedItem) => {
    if (busy || full) return;
    setBusy(item.id);
    const meta = await restoreWithToast(item.id, item.name);
    setBusy(null);
    // the row (and with the last one the whole section) disappears: focus the restored card, or the next row (A11Y-6)
    if (meta) focusAfterRestore(meta.id, item.id, items);
  };

  return (
    <section className="cd-m-deleted" aria-label={t('Recently deleted')}>
      <div className="cd-m-sect">
        <button type="button" className="cd-m-deleted-toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
          <ChevronRight className="cd-m-deleted-chev size-3.5" aria-hidden />
          <span className="label-micro">{t('Recently deleted')}</span>
          <span className="cd-m-deleted-count num">{items.length}</span>
        </button>
        <span className="cd-m-sect-note flex-1 truncate">{t('Deleted dashboards can be restored for 7 days.')}</span>
      </div>
      {open && (
        <ul id={listId} className="cd-m-deleted-list">
          {items.map((item) => (
            <li key={item.id} className="cd-m-deleted-row">
              <Trash2 className="size-3.5 flex-none text-fg-3" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-fg-1">{item.name}</span>
                <span className="block truncate text-xs text-fg-3">
                  {widgetsLabel(item.widgets)} · {t('deleted {time}', { time: when(item.deletedAt, now) })} · {purgeLabel(item.purgeAt, now)}
                </span>
              </span>
              <Button
                size="sm"
                icon={<RotateCcw aria-hidden />}
                aria-disabled={!!busy || full || undefined}
                title={full ? t('Delete a dashboard to create a new one.') : undefined}
                aria-label={t('Restore ‘{name}’', { name: item.name })}
                data-cd-deleted-restore={item.id}
                onClick={() => void restore(item)}
              >
                {t('Restore')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
