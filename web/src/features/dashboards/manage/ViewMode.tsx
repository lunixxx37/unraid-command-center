// View mode (spec §4): the saved version of a dashboard at real size inside the normal shell.
// Header: the name is the switcher; sub-line "Custom Dashboard · 12 widgets · saved 16:02"; right: time-range
// switch (only when a widget follows the dashboard range; writes ?range=), Edit (E), Present split button with
// rotation (F), ⋯ (Duplicate, Set as default, Export JSON, All dashboards). A stored draft is not shown; a slim
// notice offers to continue or discard it. Newer saved versions are picked up from the 30 s summary poll and the
// BroadcastChannel and swapped with a short cross-fade. The dashboard's sidebar setting is applied as a
// non-persistent shell override while it is viewed.
import { docFollowsDashboardRange } from '../widgets/rangeFollow';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ChevronDown, Copy, Download, Ellipsis, LayoutGrid, LayoutTemplate, Pencil, Play, Presentation, Repeat, Star } from 'lucide-react';
import { Button, ConfirmDialog, ErrorState, Kbd, Menu, MenuButton, PageHeader, Segmented, Skeleton, type MenuEntry } from '@/components/ui';
import { RANGE_OPTIONS, type Range } from '@/lib/series';
import { useShell } from '@/shell/shellStore';
import { t, tn } from '@/i18n';
import { dashboardsClient } from '../client';
import { useDashboardKeys } from '../editor/keyboard';
import { RotationPopover } from '../editor/toolbar/RotationPopover';
import { countWidgets } from '../model/traverse';
import type { DashboardDoc } from '../model/types';
import { DashboardRenderer } from '../render';
import { useSummaryStore } from '../summary';
import { allUrl, discardDraftWithUndo, duplicateWithToast, editUrl, setDefaultWithToast, startPresentation, viewUrl, type ManageLocationState } from './actions';
import { exportDashboard } from './export';
import { clockOrDate } from './format';
import { useCachedDashboard, useDashboardDocs, useDashboardList } from './store';
import { Switcher } from './Switcher';
import './manage.css';

const RANGES: readonly Range[] = ['1h', '6h', '24h', '7d', '30d'];
export const parseRange = (v: string | null): Range | null => (v && (RANGES as readonly string[]).includes(v) ? (v as Range) : null);

/** At least one widget follows the dashboard range (shared rule with the editor's Range select, R2). */
export function followsDashboardRange(doc: DashboardDoc): boolean {
  return docFollowsDashboardRange(doc);
}

export interface ViewModeProps {
  id: string;
}

export function ViewMode({ id }: ViewModeProps) {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const cached = useCachedDashboard(id);
  const summaryItems = useSummaryStore((s) => s.items);
  const summary = summaryItems?.find((x) => x.id === id);
  const data = cached.data && cached.data.meta.id === id ? cached.data : null;
  const doc = data?.saved ?? null;
  const meta = data?.meta ?? null;
  const urlRange = parseRange(sp.get('range'));
  const range: Range = urlRange ?? doc?.range ?? '24h';
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [rotationOpen, setRotationOpen] = useState(false);
  const [presentMenu, setPresentMenu] = useState(false);
  const splitRef = useRef<HTMLDivElement>(null);
  const chevronRef = useRef<HTMLButtonElement>(null);
  const [swap, setSwap] = useState(false);

  // load on open / switch
  useEffect(() => {
    void useDashboardDocs.getState().fetch(id);
  }, [id]);

  // revision pickup (§4): the summary poll (30 s) and other tabs tell us about a newer saved version or draft
  useEffect(() => {
    if (!summary || !meta) return;
    if (summary.savedRev !== meta.savedRev || summary.draftRev !== meta.draftRev || summary.name !== meta.name || summary.isDefault !== meta.isDefault) {
      void useDashboardDocs.getState().fetch(id);
    }
  }, [id, summary?.savedRev, summary?.draftRev, summary?.name, summary?.isDefault]); // eslint-disable-line react-hooks/exhaustive-deps

  // the dashboard disappeared from the summary (deleted elsewhere): reload to show "not found"
  useEffect(() => {
    if (summaryItems && meta && !summary) void useDashboardDocs.getState().fetch(id);
  }, [summaryItems, summary, meta, id]);

  // cross-fade when a newer saved version replaced the shown one
  const swaps = cached.swaps;
  const firstSwaps = useRef(swaps);
  useEffect(() => {
    if (swaps === firstSwaps.current) return;
    setSwap(true);
    const tm = setTimeout(() => setSwap(false), 420);
    return () => clearTimeout(tm);
  }, [swaps]);

  // sidebar setting of the dashboard: non-persistent override while it is viewed (§4)
  const sidebar = doc?.design.sidebar ?? null;
  useEffect(() => {
    if (sidebar) useShell.getState().setSidebarOverride(sidebar);
  }, [sidebar]);
  useEffect(() => () => useShell.getState().setSidebarOverride(null), []);

  const present = (rotate = false, startId = id) => startPresentation(nav, startId, { rotate, range: urlRange });

  // keys of scope 'view' (§4): E edits, F presents (and never reaches the shell's kiosk toggle)
  useDashboardKeys(
    'view',
    {
      edit: () => {
        if (!meta) return false;
        nav(editUrl(id));
      },
      present: () => {
        if (!meta) return false;
        present();
      },
    },
    { enabled: !!meta },
  );

  const setRange = (r: Range) => {
    setSp(
      (p) => {
        const n = new URLSearchParams(p);
        if (doc && r === doc.range) n.delete('range');
        else n.set('range', r);
        return n;
      },
      { replace: true },
    );
  };

  const showRange = useMemo(() => (doc ? followsDashboardRange(doc) : false), [doc]);
  const widgets = doc ? countWidgets(doc) : 0;
  const rotationCount = useDashboardList((s) => s.prefs?.rotation.ids.length ?? 0);
  // rotation membership for "Start rotation" (prefs are small; the list itself is not needed here)
  useEffect(() => {
    if (useDashboardList.getState().prefs) return;
    dashboardsClient
      .getPrefs()
      .then((p) => useDashboardList.getState().setPrefs(p))
      .catch(() => undefined);
  }, []);

  // ------------------------------------------------------------------ states without a document
  if (!data) {
    if (cached.notFound) {
      return (
        <div className="cd-v">
          <PageHeader title="Custom Dashboard" />
          <div className="cc-panel mx-auto mt-8 w-full max-w-[32rem] p-5">
            <ErrorState title={t('Dashboard not found')} reason={t('It was deleted or the address is wrong.')} />
            <div className="mt-4 flex gap-2">
              <Button variant="primary" icon={<LayoutGrid aria-hidden />} onClick={() => nav(allUrl())}>
                {t('All dashboards')}
              </Button>
            </div>
          </div>
        </div>
      );
    }
    if (cached.error && !cached.loading) {
      return (
        <div className="cd-v">
          <PageHeader title="Custom Dashboard" />
          <div className="cc-panel p-5">
            <ErrorState title={t('The dashboard could not be loaded')} reason={cached.error} onRetry={() => void useDashboardDocs.getState().fetch(id)} />
          </div>
        </div>
      );
    }
    return (
      <div className="cd-v" aria-busy aria-label={t('Loading')}>
        <div className="cd-v-head">
          <Skeleton className="h-7 w-64" />
          <div className="ml-auto flex gap-2">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-24" />
          </div>
        </div>
        <div className="grid grid-cols-12 gap-[var(--cc-gap)]">
          {[3, 3, 3, 3, 7, 5].map((w, i) => (
            <Skeleton key={i} className={i < 4 ? 'h-28' : 'h-64'} style={{ gridColumn: `span ${w}` }} />
          ))}
        </div>
      </div>
    );
  }

  const m = data.meta;
  const switcherItems = summaryItems ?? [{ ...m, widgets }];
  const moreItems: MenuEntry[] = [
    { id: 'dup', label: t('Duplicate'), icon: <Copy />, onSelect: () => void duplicateWithToast(nav, id) },
    { id: 'default', label: t('Set as default'), icon: <Star />, disabled: m.isDefault, onSelect: () => void setDefaultWithToast(id, m.name).then(() => useDashboardDocs.getState().fetch(id)) },
    { id: 'export', label: t('Export JSON'), icon: <Download />, onSelect: () => void exportDashboard(m, data.saved) },
    { kind: 'separator', id: 's' },
    { id: 'all', label: t('All dashboards'), icon: <LayoutGrid />, onSelect: () => nav(allUrl()) },
  ];
  const presentItems: MenuEntry[] = [
    { id: 'present', label: t('Present ‘{name}’', { name: m.name }), icon: <Presentation />, hint: 'F', onSelect: () => present() },
    { id: 'rotate', label: t('Start rotation'), icon: <Play />, disabled: rotationCount < 2, onSelect: () => present(true) },
    { kind: 'separator', id: 's' },
    { id: 'rotation', label: t('Rotation …'), icon: <Repeat />, onSelect: () => setRotationOpen(true) },
  ];

  const sub = [
    'Custom Dashboard',
    tn(widgets, '{n} widget', '{n} widgets'),
    t('saved {time}', { time: clockOrDate(m.savedAt) }),
  ].join(' · ');

  return (
    <div className="cd-v">
      <PageHeader
        title={
          <Switcher
            current={{ id, name: m.name }}
            items={switcherItems}
            onPick={(next) => nav(viewUrl(next, urlRange))}
            onAll={() => nav(allUrl())}
            onNew={() => nav(allUrl(), { state: { focusTemplates: true } satisfies ManageLocationState })}
          />
        }
        sub={sub}
      >
        {showRange && <Segmented<Range> label={t('Time range of the dashboard')} value={range} options={RANGE_OPTIONS} onChange={setRange} />}
        <Button icon={<Pencil aria-hidden />} onClick={() => nav(editUrl(id))} aria-keyshortcuts="E">
          {t('Edit')}
          <Kbd>E</Kbd>
        </Button>
        <div ref={splitRef} className="cd-v-split">
          <Button icon={<Presentation aria-hidden />} onClick={() => present()} aria-keyshortcuts="F">
            {t('Present')}
            <Kbd>F</Kbd>
          </Button>
          <button
            ref={chevronRef}
            type="button"
            className="cc-btn"
            aria-label={t('Presentation options')}
            aria-haspopup="menu"
            aria-expanded={presentMenu}
            data-active={presentMenu ? '1' : undefined}
            onClick={() => setPresentMenu((o) => !o)}
          >
            <ChevronDown className="size-3.5" aria-hidden />
          </button>
        </div>
        <Menu open={presentMenu} onClose={() => setPresentMenu(false)} anchor={chevronRef} items={presentItems} label={t('Presentation options')} placement="bottom-end" width="13rem" />
        <RotationPopover
          open={rotationOpen}
          onClose={() => {
            setRotationOpen(false);
            // the popover stores the rotation itself; refresh the membership count for "Start rotation"
            dashboardsClient
              .getPrefs()
              .then((p) => useDashboardList.getState().setPrefs(p))
              .catch(() => undefined);
          }}
          anchor={splitRef}
          onStart={(first) => present(true, first)}
        />
        <MenuButton items={moreItems} label={t('More actions')} width="12rem">
          <Ellipsis aria-hidden />
        </MenuButton>
      </PageHeader>

      {m.hasDraft && (
        <div className="cd-v-notice" role="status">
          <Pencil className="size-3.5 flex-none" aria-hidden />
          <span className="grow">{t('This dashboard has an unsaved draft from {time}', { time: clockOrDate(m.draftAt) })}</span>
          <Button size="sm" variant="tertiary" onClick={() => nav(editUrl(id))}>
            {t('Continue editing')}
          </Button>
          <Button size="sm" variant="tertiary" onClick={() => setConfirmDiscard(true)}>
            {t('Discard draft')}
          </Button>
        </div>
      )}

      <div className="cd-v-body" data-swap={swap ? '1' : undefined}>
        {widgets === 0 ? (
          <div className="cc-panel flex flex-col items-center gap-2 px-6 py-12 text-center">
            <LayoutTemplate className="size-5 text-fg-3" aria-hidden />
            <div className="text-base text-fg-1">{t('This dashboard has no widgets yet.')}</div>
            <div className="text-sm text-fg-3">{t('Add widgets in the editor.')}</div>
            <Button className="mt-2" variant="primary" icon={<Pencil aria-hidden />} onClick={() => nav(editUrl(id))}>
              {t('Edit')}
            </Button>
          </div>
        ) : (
          <DashboardRenderer doc={data.saved} mode="view" range={range} />
        )}
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          void discardDraftWithUndo(id, m.name);
        }}
        title={t('Discard unsaved changes?')}
        facts={[[t('Draft'), t('stored {time}', { time: clockOrDate(m.draftAt) })]]}
        actionLabel={t('Discard changes')}
      >
        {t('The saved version stays as it is.')}
      </ConfirmDialog>
    </div>
  );
}
