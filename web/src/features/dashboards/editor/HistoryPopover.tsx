// History popover of the editor toolbar (spec §5.2, §11.4): 320 px, two tabs.
// - This session: the undo steps, newest first (redo steps above them, dimmed); a click jumps there.
// - Saved versions: the last 10 saved versions, newest first: time, widget count, a 48 × 27 px blueprint and the
//   cause when it was automatic. A click previews the version read-only on the canvas (banner with Restore and
//   Close above the canvas); hovering does nothing (no data subscriptions per crossed row).

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { Popover, Skeleton, type PopoverAnchor } from '@/components/ui';
import { intlLocale, t, tn } from '@/i18n';
import { timeShort } from '@/lib/format';
import { useEditor, selectSteps } from './store';
import { dashboardsClient, errorMessage } from '../client';
import type { VersionsResp } from '../api-types';
import type { DashboardDoc } from '../model/types';
import { Blueprint } from '../manage/Blueprint';
import '../manage/manage.css';

type Tab = 'session' | 'versions';

export interface HistoryPopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: PopoverAnchor;
}

const DAY = 86_400_000;

/** "Today 16:02", "Yesterday 09:14", "12 Dec 09:14". */
export function versionTime(ts: number, now = Date.now()): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  if (ts >= today) return t('Today {time}', { time: timeShort(ts) });
  if (ts >= today - DAY) return t('Yesterday {time}', { time: timeShort(ts) });
  const day = new Intl.DateTimeFormat(intlLocale(), { day: 'numeric', month: 'short' }).format(ts);
  return `${day} ${timeShort(ts)}`;
}

/** Translated label of an automatic save cause (server codes, §11.4); null for manual saves. */
export function causeLabel(cause: string | null): string | null {
  switch (cause) {
    case 'before-import':
      return t('Before import');
    case 'before-reset':
    case 'before-reset-template':
    case 'before-template':
      return t('Before reset to template');
    case 'restore':
    case 'before-restore':
      return t('Before restore');
    default:
      return null;
  }
}

export function HistoryPopover({ open, onClose, anchor }: HistoryPopoverProps) {
  const [tab, setTab] = useState<Tab>('session');
  const baseId = useId();
  return (
    <Popover open={open} onClose={onClose} anchor={anchor} placement="bottom-start" width="20rem" maxHeight="32rem" role="dialog" label={t('Edit history')} initialFocus="first">
      <div role="tablist" aria-label={t('Edit history')} className="flex h-10 flex-none items-stretch gap-5 border-b border-line-1 px-4">
        {(['session', 'versions'] as Tab[]).map((v) => (
          <button
            key={v}
            id={`${baseId}-${v}`}
            role="tab"
            type="button"
            aria-selected={tab === v}
            aria-controls={`${baseId}-${v}-panel`}
            tabIndex={tab === v ? 0 : -1}
            className={`relative flex items-center text-sm transition-colors dur-1 ${tab === v ? 'text-fg-1 after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-accent' : 'text-fg-3 hover:text-fg-1'}`}
            onClick={() => setTab(v)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                const next: Tab = tab === 'session' ? 'versions' : 'session';
                setTab(next);
                requestAnimationFrame(() => document.getElementById(`${baseId}-${next}`)?.focus());
              }
            }}
          >
            {v === 'session' ? t('This session') : t('Saved versions')}
          </button>
        ))}
      </div>
      <div id={`${baseId}-${tab}-panel`} role="tabpanel" aria-labelledby={`${baseId}-${tab}`} className="flex min-h-0 flex-1 flex-col">
        {tab === 'session' ? <SessionList onDone={onClose} /> : <VersionList onDone={onClose} />}
      </div>
    </Popover>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// This session

function SessionList({ onDone }: { onDone: () => void }) {
  const past = useEditor((s) => s.past);
  const future = useEditor((s) => s.future);
  const steps = useMemo(() => selectSteps({ past }), [past]);
  const listRef = useRef<HTMLOListElement>(null);

  const undoTimes = (n: number) => {
    const ed = useEditor.getState();
    for (let i = 0; i < n; i++) ed.undo();
  };
  const redoTimes = (n: number) => {
    const ed = useEditor.getState();
    for (let i = 0; i < n; i++) ed.redo();
  };

  if (!steps.length && !future.length) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <History className="size-5 text-fg-4" aria-hidden />
        <p className="text-sm text-fg-2">{t('Nothing to undo')}</p>
        <p className="text-xs text-fg-3">{t('Every change of this session appears here and can be undone.')}</p>
      </div>
    );
  }

  const row = (key: string, label: string, opts: { current?: boolean; redo?: boolean; onClick?: () => void; hint?: string }) => (
    <li key={key}>
      <button
        type="button"
        data-hist-item=""
        disabled={opts.current}
        aria-current={opts.current ? 'step' : undefined}
        className={`group flex h-8 w-full items-center gap-2.5 rounded-[var(--cc-radius-sm)] px-2 text-left text-xs outline-none transition-colors dur-1 hover:bg-surface-2 focus-visible:bg-surface-2 disabled:cursor-default disabled:hover:bg-transparent ${
          opts.current ? 'text-fg-1' : opts.redo ? 'text-fg-3' : 'text-fg-2'
        }`}
        onClick={() => {
          opts.onClick?.();
        }}
      >
        <span className={`size-1.5 flex-none rounded-full ${opts.current ? 'bg-accent' : opts.redo ? 'shadow-[inset_0_0_0_1px_var(--cc-line-3)]' : 'bg-line-3'}`} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {opts.hint && <span className="flex-none text-2xs text-fg-3 opacity-0 transition-opacity dur-1 group-hover:opacity-100 group-focus-visible:opacity-100">{opts.hint}</span>}
        {opts.current && <span className="label-micro flex-none !text-accent-fg">{t('Now')}</span>}
      </button>
    </li>
  );

  return (
    <>
      <ol
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto p-1"
        aria-label={t('Undo steps, newest first')}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const els = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-hist-item]:not([disabled])') ?? [])];
          const i = els.indexOf(document.activeElement as HTMLElement);
          els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
        }}
      >
        {future.map((f, j) =>
          row(`f${j}`, f.name, {
            redo: true,
            hint: t('Redo'),
            onClick: () => {
              redoTimes(future.length - j);
              onDone();
            },
          }),
        )}
        {steps.map((s, i) =>
          row(`p${past.length - i}`, s.name, {
            current: i === 0,
            hint: t('Go back here'),
            onClick: () => {
              undoTimes(i);
              onDone();
            },
          }),
        )}
        {row('start', t('Opened for editing'), {
          current: steps.length === 0,
          hint: t('Go back here'),
          onClick: () => {
            undoTimes(steps.length);
            onDone();
          },
        })}
      </ol>
      <p className="flex-none border-t border-line-1 px-4 py-2 text-2xs text-fg-3">{tn(steps.length, '{n} step can be undone.', '{n} steps can be undone.')}</p>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Saved versions

type VersionItem = VersionsResp['items'][number];

/** Version documents for the blueprints, cached for the page's lifetime (versions never change). */
const versionDocs = new Map<string, Promise<DashboardDoc | null>>();

function loadVersionDoc(id: string, vid: number): Promise<DashboardDoc | null> {
  const key = `${id}:${vid}`;
  let p = versionDocs.get(key);
  if (!p) {
    p = dashboardsClient
      .version(id, vid)
      .then((r) => r.doc)
      .catch(() => {
        versionDocs.delete(key);
        return null;
      });
    versionDocs.set(key, p);
  }
  return p;
}

function VersionList({ onDone }: { onDone: () => void }) {
  const id = useEditor((s) => s.id);
  const savedRev = useEditor((s) => s.savedRev);
  const previewId = useEditor((s) => s.versionPreview?.id ?? null);
  const [items, setItems] = useState<VersionItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!id) return;
    const ac = new AbortController();
    setError(null);
    dashboardsClient
      .versions(id, ac.signal)
      .then((r) => setItems(r.items))
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setError(errorMessage(e));
      });
    return () => ac.abort();
  }, [id, savedRev, reload]);

  const open = async (v: VersionItem) => {
    setBusy(v.id);
    try {
      await useEditor.getState().previewVersion(v.id);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {error && (
          <div className="flex items-center gap-2 px-3 py-3 text-xs text-crit-fg" role="alert">
            <span className="min-w-0 flex-1">{error}</span>
            <button type="button" className="cc-btn" data-size="sm" onClick={() => setReload((n) => n + 1)}>
              <RotateCcw aria-hidden />
              {t('Try again')}
            </button>
          </div>
        )}
        {!items && !error && (
          <div className="flex flex-col gap-1.5 p-1.5" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        )}
        {items && !items.length && <p className="px-3 py-6 text-center text-xs text-fg-3">{t('No saved versions yet.')}</p>}
        {items && items.length > 0 && (
          <ul
            ref={listRef}
            aria-label={t('Saved versions')}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              e.preventDefault();
              const els = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-ver-item]') ?? [])];
              const i = els.indexOf(document.activeElement as HTMLElement);
              els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
            }}
          >
            {items.map((v) => (
              <VersionRow key={v.id} dashId={id ?? ''} v={v} current={v.rev === savedRev} previewing={v.id === previewId} busy={busy === v.id} onOpen={() => void open(v)} />
            ))}
          </ul>
        )}
      </div>
      <p className="flex-none border-t border-line-1 px-4 py-2 text-2xs text-fg-3">{t('The 10 most recent versions are kept.')}</p>
    </>
  );
}

function VersionRow({ dashId, v, current, previewing, busy, onOpen }: { dashId: string; v: VersionItem; current: boolean; previewing: boolean; busy: boolean; onOpen: () => void }) {
  const [doc, setDoc] = useState<DashboardDoc | null>(null);
  useEffect(() => {
    let live = true;
    if (dashId) void loadVersionDoc(dashId, v.id).then((d) => live && setDoc(d));
    return () => {
      live = false;
    };
  }, [dashId, v.id]);
  const cause = causeLabel(v.cause);
  const when = versionTime(v.savedAt);
  return (
    <li>
      <button
        type="button"
        data-ver-item=""
        className={`flex w-full items-center gap-3 rounded-[var(--cc-radius-sm)] px-2 py-1.5 text-left outline-none transition-colors dur-1 hover:bg-surface-2 focus-visible:bg-surface-2 ${previewing ? 'bg-accent-bg' : ''}`}
        aria-label={`${t('Preview of the version from {time}', { time: when })}, ${tn(v.widgets, '{n} widget', '{n} widgets')}${cause ? `, ${cause}` : ''}${current ? `, ${t('Current')}` : ''}`}
        aria-busy={busy || undefined}
        onClick={onOpen}
      >
        {doc ? <Blueprint doc={doc} size="mini" /> : <span className="block h-[1.6875rem] w-12 flex-none rounded-[0.1875rem] bg-bg-2" aria-hidden />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="num truncate text-xs text-fg-1">{when}</span>
          <span className="truncate text-2xs text-fg-3">
            {tn(v.widgets, '{n} widget', '{n} widgets')}
            {cause && ` · ${cause}`}
          </span>
        </span>
        {current && <span className="label-micro flex-none">{t('Current')}</span>}
      </button>
    </li>
  );
}
