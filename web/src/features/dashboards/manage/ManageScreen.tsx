// Management screen "All dashboards" (spec §3, mockup dashboards.html): page header with search, Cards | List,
// Import and New dashboard; the inline Import review; the dashboard cards (roving-tabindex grid, §3.2 keys through
// the capture handler of §5.7 in scope 'management'); the template row; empty, loading, error and drop states.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { CloudOff, LayoutGrid, LayoutTemplate, List, Plus, Upload } from 'lucide-react';
import { Button, ConfirmDialog, EmptyState, ErrorState, PageHeader, SearchInput, Segmented, Select, toast } from '@/components/ui';
import { useAuth } from '@/lib/api';
import { useDelayed } from '@/lib/hooks';
import { t, tn } from '@/i18n';
import * as f from '@/lib/format';
import { DashboardApiError, dashboardsClient, errorMessage } from '../client';
import { useSources } from '../data/sources';
import { useDashboardKeys } from '../editor/keyboard';
import { listMirrors } from '../editor/mirror';
import { countWidgets } from '../model/traverse';
import { LIMITS } from '../model/types';
import { sizeLabel } from '../model/validate';
import { renameDashboard, onDashboardsMessage } from '../summary';
import { isTemplateId, type TemplateId } from '../templates';
import {
  allUrl,
  atDashboardLimit,
  createFromTemplate,
  deleteWithUndo,
  duplicateWithToast,
  editUrl,
  resetToTemplate,
  setDefaultWithToast,
  startPresentation,
  viewUrl,
  type ManageLocationState,
} from './actions';
import { useDocsAvailability } from './availability';
import { CardSkeleton, DashboardCard, type CardActions } from './DashboardCard';
import { exportDashboard } from './export';
import { clockOrDate, lastEdit, when } from './format';
import { importCandidate, liveTopics, readImportFile, refreshLiveChecks, type ImportCandidate } from './import';
import { ImportLiveTopics, ImportReview } from './ImportReview';
import { ListView } from './ListView';
import { RecentlyDeleted } from './RecentlyDeleted';
import { useDashboardList, type ListItem } from './store';
import { TemplateGallery } from './TemplateGallery';
import './manage.css';

type ViewKind = 'cards' | 'list';
type SortKind = 'recent' | 'name' | 'created';

function useStoredChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s && (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
    } catch {
      return fallback;
    }
  });
  const set = useCallback(
    (x: T) => {
      setV(x);
      try {
        localStorage.setItem(key, x);
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [v, set];
}

const isFileDrag = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types ?? []).includes('Files');

/** Section label row (label-micro, 28 px). */
function SectionLabel({ id, children, note, right }: { id?: string; children: ReactNode; note?: ReactNode; right?: ReactNode }) {
  return (
    <div className="cd-m-sect">
      <h2 id={id} className="label-micro flex-none">
        {children}
      </h2>
      {note ? <span className="cd-m-sect-note flex-1 truncate">{note}</span> : <span className="flex-1" />}
      {right}
    </div>
  );
}

export function ManageScreen() {
  const nav = useNavigate();
  const loc = useLocation();
  const { items, loading, error, prefs, deleted, flash, pinned, load } = useDashboardList();
  const { sources } = useSources();
  const user = useAuth((s) => s.user);

  const [q, setQ] = useState('');
  const [view, setView] = useStoredChoice<ViewKind>('ucc.cd.manage.view', ['cards', 'list'], 'cards');
  const [sort, setSort] = useStoredChoice<SortKind>('ucc.cd.manage.sort', ['recent', 'name', 'created'], 'recent');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [del, setDel] = useState<{ item: ListItem; versions: number | null } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyTpl, setBusyTpl] = useState<TemplateId | null>(null);
  const [candidate, setCandidate] = useState<ImportCandidate | null>(null);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const tplRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // skeleton cards only after 150 ms (§3.4), so a fast answer does not flash them
  const showSkeleton = useDelayed(items === null && !error);

  // load now, after changes in other tabs, and keep the summary (nav dot, palette) in step
  useEffect(() => {
    void load();
    return onDashboardsMessage(() => void load());
  }, [load]);

  // ---------------------------------------------------------------- derived list
  const all = useMemo(() => items ?? [], [items]);
  const rotation = useMemo(() => new Set(prefs?.rotation.ids ?? []), [prefs]);
  const docs = useMemo(() => all.map((i) => ({ id: i.id, doc: i.saved })), [all]);
  const avail = useDocsAvailability(docs);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? all.filter((i) => i.name.toLowerCase().includes(s)) : [...all];
    const cmp: Record<SortKind, (a: ListItem, b: ListItem) => number> = {
      recent: (a, b) => lastEdit(b) - lastEdit(a),
      name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }),
      created: (a, b) => b.created - a.created,
    };
    list.sort(cmp[sort]);
    if (pinned.length) {
      const rank = (id: string) => {
        const i = pinned.indexOf(id);
        return i < 0 ? Infinity : i;
      };
      list.sort((a, b) => rank(a.id) - rank(b.id));
    }
    return list;
  }, [all, q, sort, pinned]);
  const rovingId = shown.some((i) => i.id === activeId) ? activeId : (shown[0]?.id ?? null);
  const defaultItem = all.find((i) => i.isDefault) ?? null;
  const lastChange = all.reduce((m, i) => Math.max(m, lastEdit(i)), 0);

  const taken = useCallback((name: string, id: string) => all.some((x) => x.id !== id && x.name.trim().toLowerCase() === name.trim().toLowerCase()), [all]);

  // ---------------------------------------------------------------- actions
  const focusCard = (id: string) => {
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (a && a !== document.body && rootRef.current && !rootRef.current.contains(a)) return;
      const el = gridRef.current?.querySelector<HTMLElement>(`[data-card-link="${CSS.escape(id)}"]`);
      el?.focus();
    });
  };

  const openDelete = useCallback((item: ListItem) => {
    setMenuFor(null);
    setDel({ item, versions: null });
    dashboardsClient
      .versions(item.id)
      .then((r) => setDel((d) => (d && d.item.id === item.id ? { ...d, versions: r.items.length } : d)))
      .catch(() => undefined);
  }, []);

  const actions = useMemo<CardActions>(
    () => ({
      open: (i) => nav(viewUrl(i.id)),
      edit: (i) => nav(editUrl(i.id)),
      present: (i) => startPresentation(nav, i.id, { returnTo: allUrl() }),
      rename: (i) => {
        setMenuFor(null);
        setRenaming(i.id);
      },
      duplicate: (i) => void duplicateWithToast(nav, i.id),
      setDefault: (i) => void setDefaultWithToast(i.id, i.name),
      exportJson: (i) => void exportDashboard(i, i.saved),
      resetToTemplate: (i) => {
        if (isTemplateId(i.template)) void resetToTemplate(nav, i.id, i.template);
      },
      remove: (i) => openDelete(i),
    }),
    [nav, openDelete],
  );

  const onRenameSubmit = useCallback(async (item: ListItem, name: string): Promise<string | null> => {
    try {
      await renameDashboard(item.id, name);
      useDashboardList.getState().patchItem(item.id, { name });
      void useDashboardList.getState().load();
      return null;
    } catch (e) {
      if (e instanceof DashboardApiError && e.body.error === 'name_taken') return t('A dashboard named ‘{name}’ already exists.', { name });
      return errorMessage(e);
    }
  }, []);

  const onRenameDone = useCallback(() => {
    const id = renaming;
    setRenaming(null);
    if (id) focusCard(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renaming]);

  const confirmDelete = async () => {
    if (!del) return;
    const ids = shown.map((i) => i.id);
    const idx = ids.indexOf(del.item.id);
    const next = ids[idx + 1] ?? ids[idx - 1] ?? null;
    setDeleting(true);
    const ok = await deleteWithUndo(del.item.id, del.item.name);
    setDeleting(false);
    setDel(null);
    if (ok && next) {
      setActiveId(next);
      setTimeout(() => focusCard(next), 40);
    }
  };

  const pickTemplate = async (id: TemplateId) => {
    if (busyTpl) return;
    setBusyTpl(id);
    const meta = await createFromTemplate(nav, id);
    if (!meta) setBusyTpl(null);
  };

  const focusTemplates = useCallback(() => {
    const el = tplRef.current;
    if (!el) return;
    const reduced = document.documentElement.dataset.motion === 'reduced' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, []);

  // "New dashboard" from the palette or the view-mode switcher lands here with a request to focus the templates
  useEffect(() => {
    const st = loc.state as ManageLocationState | null;
    if (!st?.focusTemplates || items === null) return;
    nav(allUrl(), { replace: true, state: null });
    requestAnimationFrame(focusTemplates);
  }, [loc.state, items, nav, focusTemplates]);

  // ---------------------------------------------------------------- import
  const handleFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      const ids = new Set(all.map((i) => i.id));
      const c = await readImportFile(file, { existingIds: (id) => ids.has(id), sources });
      setCandidate(c);
      rootRef.current?.scrollIntoView?.({ block: 'start' });
    },
    [all, sources],
  );

  const runImport = async () => {
    if (!candidate || importing) return;
    if (atDashboardLimit()) {
      toast({ tone: 'warn', title: t('A user can keep up to {n} dashboards.', { n: LIMITS.dashboardsPerUser }), detail: t('Delete a dashboard to create a new one.') });
      return;
    }
    setImporting(true);
    try {
      const meta = await importCandidate(candidate);
      await load();
      useDashboardList.getState().setFlash(meta.id, true);
      setCandidate(null);
      setActiveId(meta.id);
      toast({ tone: 'ok', title: t('Imported ‘{name}’', { name: meta.name }), action: { label: t('Edit'), onClick: () => nav(editUrl(meta.id)) } });
    } catch (e) {
      const server = e instanceof DashboardApiError ? (e.body.issues ?? []) : [];
      if (server.length) setCandidate((c) => (c ? { ...c, issues: [...c.issues, ...server.map((i) => ({ severity: 'error' as const, path: i.path, message: i.message }))] } : c));
      toast({ tone: 'crit', title: t('Could not import ‘{name}’', { name: candidate.name ?? candidate.fileName }), detail: errorMessage(e) });
    } finally {
      setImporting(false);
    }
  };

  // live checks of the open review (§12.2): repeat them when the source list or a needed payload arrives
  const candidateDoc = candidate?.doc ?? null;
  const reviewTopics = useMemo(() => (candidateDoc ? liveTopics(candidateDoc) : []), [candidateDoc]);
  const refreshReview = useCallback(() => setCandidate((c) => (c ? refreshLiveChecks(c, sources) : c)), [sources]);
  useEffect(() => refreshReview(), [refreshReview]);

  // drop a .json file anywhere on the management screen (§3.4, §12.2)
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      void handleFile(e.dataTransfer?.files?.[0]);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [handleFile]);

  // ---------------------------------------------------------------- keyboard (§3.2, §5.7 scope 'management')
  const focusedCard = (): { item: ListItem; onLink: boolean } | null => {
    const a = document.activeElement;
    if (!(a instanceof HTMLElement) || !gridRef.current?.contains(a)) return null;
    const card = a.closest<HTMLElement>('[data-card-id]');
    const item = card ? shown.find((i) => i.id === card.dataset.cardId) : undefined;
    return item ? { item, onLink: a.hasAttribute('data-card-link') } : null;
  };
  const moveFocus = (dir: 'prev' | 'next' | 'up' | 'down'): boolean => {
    const cur = focusedCard();
    const grid = gridRef.current;
    if (!cur || !grid) return false;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-card-id]'));
    const i = cards.findIndex((c) => c.dataset.cardId === cur.item.id);
    if (i < 0) return false;
    const top = cards[0].offsetTop;
    const perRow = Math.max(1, cards.filter((c) => c.offsetTop === top).length);
    const step = dir === 'prev' ? -1 : dir === 'next' ? 1 : dir === 'up' ? -perRow : perRow;
    const j = Math.min(cards.length - 1, Math.max(0, i + step));
    const id = cards[j].dataset.cardId;
    if (!id) return false;
    setActiveId(id);
    cards[j].querySelector<HTMLElement>('[data-card-link]')?.focus();
    return true;
  };
  useDashboardKeys(
    'management',
    {
      prev: () => moveFocus('prev'),
      next: () => moveFocus('next'),
      up: () => moveFocus('up'),
      down: () => moveFocus('down'),
      open: () => {
        const c = focusedCard();
        // Enter on a button inside the card activates that button
        if (!c || !c.onLink) return false;
        actions.open(c.item);
      },
      edit: () => {
        const c = focusedCard();
        if (!c) return false;
        actions.edit(c.item);
      },
      // F presents the focused card, else the default dashboard; it never reaches the shell's kiosk toggle (R3)
      present: () => {
        const c = focusedCard();
        const item = c?.item ?? defaultItem ?? all[0];
        if (!item) return;
        actions.present(item);
      },
      rename: () => {
        const c = focusedCard();
        if (!c) return false;
        actions.rename(c.item);
      },
      delete: () => {
        const c = focusedCard();
        if (!c) return false;
        actions.remove(c.item);
      },
      menu: () => {
        const c = focusedCard();
        if (!c) return false;
        setMenuFor(c.item.id);
      },
    },
    { enabled: view === 'cards' },
  );

  // ---------------------------------------------------------------- render
  const sub =
    items === null
      ? null
      : [
            tn(all.length, '{n} dashboard', '{n} dashboards'),
            defaultItem ? t('default ‘{name}’', { name: defaultItem.name }) : null,
            lastChange ? t('last change {time}', { time: clockOrDate(lastChange) }) : null,
          ]
            .filter(Boolean)
            .join(' · ');

  const noDashboards = items !== null && all.length === 0;
  const mirrors = error && !items ? listMirrors(user) : [];

  const dashboardsBlock = (() => {
    if (items === null && error) {
      return (
        <div className="cc-panel p-4">
          <ErrorState title={t('The dashboards could not be loaded')} reason={error} onRetry={() => void load()} />
          {mirrors.length > 0 && (
            <div className="mt-4 border-t border-line-1 pt-3">
              <div className="label-micro mb-2">{t('Drafts kept in this browser')}</div>
              <ul className="flex flex-col gap-1">
                {mirrors.map((m) => (
                  <li key={m.id} className="flex items-center gap-2.5 text-sm">
                    <CloudOff className="size-3.5 text-warn-fg" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-fg-1">{m.name}</span>
                    <span className="text-xs text-fg-3">
                      {t('kept locally')} · {when(m.at)}
                    </span>
                    <Button size="sm" onClick={() => nav(editUrl(m.id))}>
                      {t('Continue editing')}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    }
    if (items === null) {
      return (
        <div className="cd-m-cards" aria-busy aria-label={t('Loading')}>
          {showSkeleton && Array.from({ length: 5 }, (_, i) => <CardSkeleton key={i} />)}
        </div>
      );
    }
    if (noDashboards) {
      return (
        <div className="cd-m-none">
          <span className="cd-m-none-icon" aria-hidden>
            <LayoutTemplate className="size-[1.125rem]" />
          </span>
          <div>
            <div className="text-base text-fg-1">{t('No dashboards yet')}</div>
            <div className="text-sm text-fg-3">{t('Pick a template below or start blank.')}</div>
          </div>
        </div>
      );
    }
    if (!shown.length) {
      return (
        <div className="flex flex-col items-center">
          <EmptyState title={t('No dashboard named ‘{query}’', { query: q.trim() })} />
          <Button size="sm" onClick={() => setQ('')}>
            {t('Clear search')}
          </Button>
        </div>
      );
    }
    if (view === 'list') {
      return (
        <ListView
          items={shown}
          avail={avail}
          prefs={prefs}
          rotation={rotation}
          renaming={renaming}
          onRenameDone={onRenameDone}
          onRenameSubmit={onRenameSubmit}
          taken={taken}
          actions={actions}
        />
      );
    }
    return (
      <div ref={gridRef} className="cd-m-cards" role="list" aria-label={t('Dashboards')}>
        {shown.map((item) => (
          <div role="listitem" key={item.id} className="flex min-w-0 flex-col [&>*]:flex-1">
            <DashboardCard
              item={item}
              avail={avail[item.id]}
              prefs={prefs}
              inRotation={rotation.has(item.id)}
              active={item.id === rovingId}
              flash={flash === item.id}
              renaming={renaming === item.id}
              menuOpen={menuFor === item.id}
              setMenuOpen={(o) => setMenuFor(o ? item.id : null)}
              onRenameDone={onRenameDone}
              onRenameSubmit={onRenameSubmit}
              taken={taken}
              actions={actions}
              onFocusCard={setActiveId}
            />
          </div>
        ))}
      </div>
    );
  })();

  const delFacts: [ReactNode, ReactNode][] = [];
  if (del) {
    const next = all.find((x) => x.id !== del.item.id);
    delFacts.push([t('Widgets'), countWidgets(del.item.saved)]);
    delFacts.push([t('Last saved'), f.dateTime(del.item.savedAt)]);
    delFacts.push([t('Saved versions'), del.versions ?? '…']);
    if (del.item.hasDraft) delFacts.push([t('Draft'), t('Unsaved draft from {time}', { time: clockOrDate(del.item.draftAt) })]);
    if (del.item.isDefault && next) delFacts.push([t('Default'), t('Is the default dashboard: ‘{next}’ becomes the default', { next: next.name })]);
    if (rotation.has(del.item.id)) delFacts.push([t('Rotation'), t('Is part of the rotation')]);
  }

  const templateBlock = (
    <>
      <SectionLabel id="cd-templates-label" note={t('A template is a starting point. Every widget, colour and position can be changed afterwards.')}>
        {t('Start from a template')}
      </SectionLabel>
      <TemplateGallery ref={tplRef} large={noDashboards} busy={busyTpl} onPick={(id) => void pickTemplate(id)} />
    </>
  );

  return (
    <div ref={rootRef} className="cd-m" data-dragging={dragging ? '1' : undefined}>
      <div className="cd-m-content" aria-hidden={dragging || undefined}>
        <PageHeader title="Custom Dashboard" sub={sub ?? '\u00a0'}>
          <SearchInput value={q} onChange={setQ} placeholder={t('Search dashboards …')} pageSearch className="w-56 max-sm:flex-1" />
          <Segmented<ViewKind>
            label={t('Display')}
            value={view}
            onChange={setView}
            options={[
              {
                value: 'cards',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <LayoutGrid className="size-3.5" aria-hidden />
                    {t('Cards')}
                  </span>
                ),
              },
              {
                value: 'list',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <List className="size-3.5" aria-hidden />
                    {t('List')}
                  </span>
                ),
              },
            ]}
          />
          <Button icon={<Upload aria-hidden />} onClick={() => fileRef.current?.click()}>
            {t('Import')}
          </Button>
          <Button variant="primary" icon={<Plus aria-hidden />} onClick={focusTemplates}>
            {t('New dashboard')}
          </Button>
        </PageHeader>

        {candidate && <ImportReview candidate={candidate} prefs={prefs} busy={importing} onImport={() => void runImport()} onCancel={() => setCandidate(null)} />}
        {reviewTopics.length > 0 && <ImportLiveTopics topics={reviewTopics} onLoaded={refreshReview} />}

        {noDashboards ? (
          <>
            {dashboardsBlock}
            {templateBlock}
            <RecentlyDeleted items={deleted ?? []} />
          </>
        ) : (
          <>
            <SectionLabel
              right={
                items !== null && all.length > 1 ? (
                  <Select<SortKind>
                    label={t('Sort')}
                    value={sort}
                    onChange={setSort}
                    options={[
                      { value: 'recent', label: t('Recently edited') },
                      { value: 'name', label: t('Name') },
                      { value: 'created', label: t('Created') },
                    ]}
                    listWidth="11rem"
                  />
                ) : undefined
              }
            >
              {t('Dashboards')}
              {loading && items !== null ? <span className="sr-only">{t('Loading')}</span> : null}
            </SectionLabel>
            {dashboardsBlock}
            {templateBlock}
            <RecentlyDeleted items={deleted ?? []} />
          </>
        )}
      </div>

      {dragging && (
        <div className="cd-m-drop" role="status">
          <Upload className="size-6 text-accent-fg" aria-hidden />
          <div className="text-md font-medium">{t('Drop a dashboard file to import')}</div>
          <div className="text-sm text-fg-3">{t('.json, up to {max}', { max: sizeLabel(LIMITS.fileBytes) })}</div>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          void handleFile(file);
        }}
      />

      <ConfirmDialog
        open={!!del}
        onClose={() => !deleting && setDel(null)}
        onConfirm={() => void confirmDelete()}
        title={del ? t('Delete dashboard ‘{name}’?', { name: del.item.name }) : ''}
        actionLabel={t('Delete')}
        facts={delFacts}
        busy={deleting}
      >
        {del?.versions !== null && del?.versions !== undefined
          ? tn(del.versions, 'The dashboard, its draft and its {n} saved version are removed.', 'The dashboard, its draft and its {n} saved versions are removed.')
          : t('The dashboard, its draft and its saved versions are removed.')}{' '}
        {t('It can be restored under ‘Recently deleted’ for 7 days.')}
      </ConfirmDialog>
    </div>
  );
}
