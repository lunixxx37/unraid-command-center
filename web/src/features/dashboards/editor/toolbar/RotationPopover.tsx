// "Rotation …" popover of the Present split button (spec §10.2): ordered list of dashboards with checkboxes and
// drag handles, interval (15 s · 30 s · 1 min · 2 min · 5 min, default 30 s), "Start rotation". Stored per user
// in the dashboard preferences (GET/PUT /api/dashboards/prefs); every change is stored shortly after it is made,
// so the presentation reads the current list when it starts.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, GripVertical, Play } from 'lucide-react';
import { Button, Popover, Select, Skeleton, type PopoverAnchor } from '@/components/ui';
import { t, tn } from '@/i18n';
import { dashboardsClient, errorMessage } from '../../client';
import { useDashboardSummary } from '../../summary';
import type { DashboardPrefs } from '../../model/types';

type Interval = DashboardPrefs['rotation']['intervalS'];
const INTERVALS: Interval[] = [15, 30, 60, 120, 300];

function intervalLabel(s: Interval): string {
  return s < 60 ? t('{n} s', { n: s }) : t('{n} min', { n: s / 60 });
}

export interface RotationPopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: PopoverAnchor;
  /** start the rotation (called inside the click: fullscreen needs the user gesture) */
  onStart: (firstId: string) => void;
}

export function RotationPopover({ open, onClose, anchor, onStart }: RotationPopoverProps) {
  const { items } = useDashboardSummary();
  const [prefs, setPrefs] = useState<DashboardPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<DashboardPrefs | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    setError(null);
    dashboardsClient
      .getPrefs(ac.signal)
      .then(setPrefs)
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setError(errorMessage(e));
      });
    return () => ac.abort();
  }, [open]);

  const flush = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const p = pending.current;
    pending.current = null;
    if (p) dashboardsClient.putPrefs(p).then(setPrefs, (e) => setError(errorMessage(e)));
  };
  // store pending changes when the popover closes or unmounts
  useEffect(() => {
    if (!open) flush();
  }, [open]);
  useEffect(() => () => flush(), []);

  const update = (rotation: DashboardPrefs['rotation']) => {
    if (!prefs) return;
    const next = { ...prefs, rotation };
    setPrefs(next);
    pending.current = next;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 500);
  };

  /** rotation order first, then the remaining dashboards in list order */
  const rows = useMemo(() => {
    const all = items ?? [];
    const ids = prefs?.rotation.ids ?? [];
    const byId = new Map(all.map((d) => [d.id, d]));
    const inRot = ids.map((id) => byId.get(id)).filter((d): d is NonNullable<typeof d> => !!d);
    const rest = all.filter((d) => !ids.includes(d.id));
    return { inRot, rest };
  }, [items, prefs]);

  const ids = rows.inRot.map((d) => d.id);
  const setIds = (next: string[]) => prefs && update({ ...prefs.rotation, ids: next });
  const toggle = (id: string) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const move = (id: string, to: number) => {
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    const next = ids.slice();
    next.splice(from, 1);
    next.splice(to, 0, id);
    setIds(next);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-rot-grip="${CSS.escape(id)}"]`)?.focus());
  };

  const canStart = ids.length >= 2;

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} placement="bottom-end" width="20rem" maxHeight="34rem" role="dialog" label={t('Rotation')}>
      <div className="flex flex-none items-center gap-2 border-b border-line-1 px-4 py-3">
        <span className="text-sm font-medium text-fg-1">{t('Rotation')}</span>
        <span className="num ml-auto text-2xs text-fg-3">{tn(ids.length, '{n} dashboard', '{n} dashboards')}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <div className="label-micro px-2 pb-1.5">{t('Dashboards')}</div>
        {error && (
          <p className="px-2 py-1 text-xs text-crit-fg" role="alert">
            {error}
          </p>
        )}
        {!prefs && !error && (
          <div className="flex flex-col gap-1.5 px-2" aria-busy="true">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        )}
        {prefs && (
          <ol ref={listRef} className="flex flex-col gap-px" aria-label={t('Dashboards in the rotation, in order')}>
            {[...rows.inRot, ...rows.rest].map((d) => {
              const idx = ids.indexOf(d.id);
              const on = idx >= 0;
              return (
                <li
                  key={d.id}
                  className={`flex h-9 items-center gap-2 rounded-[var(--cc-radius-sm)] px-1.5 ${dragId === d.id ? 'bg-accent-bg' : 'hover:bg-surface-2'}`}
                  onDragOver={(e) => {
                    if (!dragId || !on) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragId !== d.id) move(dragId, idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragId(null);
                  }}
                >
                  <button
                    type="button"
                    data-rot-grip={d.id}
                    className={`flex size-6 flex-none items-center justify-center rounded-[var(--cc-radius-xs)] text-fg-3 ${on ? 'cursor-grab hover:text-fg-1' : 'invisible'}`}
                    draggable={on}
                    tabIndex={on ? 0 : -1}
                    aria-hidden={!on}
                    aria-label={t('Reorder ‘{name}’, position {n} of {total}. Use the arrow keys.', { name: d.name, n: idx + 1, total: ids.length })}
                    onDragStart={(e) => {
                      setDragId(d.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', d.id);
                    }}
                    onDragEnd={() => setDragId(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        e.stopPropagation();
                        move(d.id, idx + (e.key === 'ArrowUp' ? -1 : 1));
                      }
                    }}
                  >
                    <GripVertical className="size-3.5" aria-hidden />
                  </button>
                  <button type="button" role="checkbox" aria-checked={on} className="flex min-w-0 flex-1 items-center gap-2.5 text-left text-sm text-fg-1 outline-none focus-visible:underline" onClick={() => toggle(d.id)}>
                    <span className={`flex size-4 flex-none items-center justify-center rounded-[0.25rem] border transition-colors dur-1 ${on ? 'border-transparent bg-accent text-on-accent' : 'border-line-3 bg-bg-2'}`} aria-hidden>
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{d.name}</span>
                    {on && <span className="num flex-none text-2xs text-fg-3">{idx + 1}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <div className="flex flex-none flex-col gap-2.5 border-t border-line-1 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="text-xs text-fg-2" id="cd-rot-interval">
            {t('Interval')}
          </span>
          <span className="ml-auto w-28">
            <Select<string>
              value={String(prefs?.rotation.intervalS ?? 30)}
              options={INTERVALS.map((s) => ({ value: String(s), label: intervalLabel(s) }))}
              onChange={(v) => prefs && update({ ...prefs.rotation, intervalS: Number(v) as Interval })}
              label={t('Interval')}
              labelledBy="cd-rot-interval"
              disabled={!prefs}
              className="w-full"
            />
          </span>
        </div>
        <Button
          variant="primary"
          size="sm"
          className="w-full"
          disabled={!canStart}
          title={canStart ? undefined : t('Choose at least two dashboards.')}
          onClick={() => {
            if (!canStart) return;
            flush();
            onStart(ids[0]);
            onClose();
          }}
        >
          <Play aria-hidden />
          {t('Start rotation')}
        </Button>
        {!canStart && prefs && <p className="text-2xs text-fg-3">{t('Choose at least two dashboards.')}</p>}
      </div>
    </Popover>
  );
}
