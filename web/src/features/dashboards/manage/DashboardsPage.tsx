// Route component of /dashboards (spec §2.2). Dashboard and mode are query parameters, so switching dashboards or
// modes never remounts the page (G4):
//   /dashboards                       default dashboard in view mode (management screen when none exists)
//   ?view=all                         management screen (§3)
//   ?d=<id>                           view mode (§4)
//   ?d=<id>&mode=edit                 editor (§5)
//   ?d=<id>&present=1[&rotate=1]      presentation (§10); with mode=edit it shows the editor's draft
//   …&range=<range>                   time-range override for view and presentation
//   …?kiosk=1                         redirected (history replace) to presentation of d or the default dashboard
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { LayoutTemplate } from 'lucide-react';
import { EmptyState, Skeleton } from '@/components/ui';
import { usePrefs } from '@/lib/prefs';
import { t, useLocale } from '@/i18n';
import { dashboardsClient } from '../client';
import { currentEditorDraft } from '../editorBridge';
import { PresentationShell } from '../present';
import { useDashboardSummary } from '../summary';
import { ManageScreen } from './ManageScreen';
import { useDashboardList } from './store';
import { parseRange, ViewMode } from './ViewMode';
import './manage.css';

// ---------------------------------------------------------------------------------------------------------------
// Editor (SHELL-ED: editor/EditorPage.tsx). Its own chunk, so view mode and the management screen do not load it.
// It reads `d` from the URL itself and stays mounted while the draft is presented (its leave guard keeps working).

const EditorPage = lazy(() => import('../editor/EditorPage'));

function EditorHost() {
  return (
    <Suspense fallback={<Skeleton className="h-[calc(100dvh-8rem)]" />}>
      <EditorPage />
    </Suspense>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Presentation host: resolves the rotation list, the editor draft and the way back (§10.1).

/** Location state of a presentation start: where Exit returns to (e.g. the management screen). */
export interface PresentLocationState {
  returnTo?: string;
}

function PresentHost({ id, fromEditor }: { id: string; fromEditor: boolean }) {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const loc = useLocation();
  const rotate = sp.get('rotate') === '1';
  const range = parseRange(sp.get('range')) ?? undefined;
  const prefs = useDashboardList((s) => s.prefs);
  const [ready, setReady] = useState(!rotate);

  // the rotation list is read fresh when a rotation starts (the popover may just have stored it)
  useEffect(() => {
    if (!rotate) return;
    let alive = true;
    dashboardsClient
      .getPrefs()
      .then((p) => useDashboardList.getState().setPrefs(p))
      .catch(() => undefined)
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [rotate]);

  const [draft] = useState(() => {
    if (!fromEditor) return null;
    const ed = currentEditorDraft();
    return ed?.id === id ? ed.doc : null;
  });

  const onExit = () => {
    const back = (loc.state as PresentLocationState | null)?.returnTo;
    if (back) {
      nav(back, { replace: true });
      return;
    }
    setSp(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete('present');
        n.delete('rotate');
        return n;
      },
      { replace: true },
    );
  };

  if (!ready) return <div className="fixed inset-0 bg-bg-0" aria-busy aria-label={t('Loading')} />;
  const ids = rotate && prefs?.rotation.ids.length ? prefs.rotation.ids : [id];
  return <PresentationShell ids={ids} startId={id} rotate={rotate} range={range} fromEditorDraft={draft} onExit={onExit} />;
}

// ---------------------------------------------------------------------------------------------------------------

function PageSkeleton() {
  return (
    <div aria-busy aria-label={t('Loading')}>
      <div className="flex min-h-[var(--cc-pagehead-h)] items-center gap-4 pb-3 pt-1">
        <Skeleton className="h-7 w-56" />
      </div>
      <Skeleton className="h-[60vh]" />
    </div>
  );
}

export function DashboardsPage() {
  useLocale();
  const [sp, setSp] = useSearchParams();
  const summary = useDashboardSummary();
  const d = sp.get('d');
  const mode = sp.get('mode');
  const present = sp.get('present') === '1';
  const viewAll = sp.get('view') === 'all';
  // kiosk mode switched on in the app (F elsewhere, settings) would hide the page header with switcher, Edit and
  // Present like `kiosk=1`: it is redirected to presentation as well (§2.1, §2.2, R3); the editor keeps working
  const appKiosk = usePrefs((s) => s.kiosk);
  const kiosk = sp.get('kiosk') === '1' || (appKiosk && !present && mode !== 'edit');
  const items = summary.items;
  const defaultId = items ? (items.find((i) => i.isDefault) ?? items[0])?.id ?? null : null;

  // kiosk=1 hides the page header with switcher, Edit and Present: redirect to presentation (§2.2)
  useLayoutEffect(() => {
    if (!kiosk) return;
    const target = d ?? defaultId;
    if (!target) return;
    const n = new URLSearchParams();
    n.set('d', target);
    n.set('present', '1');
    for (const k of ['rotate', 'range'] as const) {
      const v = sp.get(k);
      if (v) n.set(k, v);
    }
    // the presentation is the wall display now; the app's kiosk mode would shift <main> a second time
    if (usePrefs.getState().kiosk) usePrefs.getState().set({ kiosk: false });
    setSp(n, { replace: true });
  }, [kiosk, d, defaultId, sp, setSp]);

  if (kiosk) {
    if (items && !items.length) {
      return (
        <div className="flex min-h-[60vh] items-center justify-center">
          <div className="flex flex-col items-center gap-2 text-center">
            <LayoutTemplate className="size-5 text-fg-3" aria-hidden />
            <EmptyState title={t('No dashboards yet')} condition={t('The management screen is not available in kiosk mode. Create a dashboard first.')} />
          </div>
        </div>
      );
    }
    return <div className="fixed inset-0 bg-bg-0" aria-busy aria-label={t('Loading')} />;
  }

  if (viewAll) return <ManageScreen />;

  const target = d ?? (present ? defaultId : null);
  if (d && mode === 'edit' && present) {
    // presenting the editor's draft: the editor stays mounted underneath (it renders only its leave guard)
    return (
      <>
        <EditorHost />
        <PresentHost key={d} id={d} fromEditor />
      </>
    );
  }
  if (target && present) return <PresentHost key={target} id={target} fromEditor={false} />;
  if (d && mode === 'edit') return <EditorHost />;
  if (d) return <ViewMode id={d} />;
  if (present && items && !defaultId) return <ManageScreen />;

  // no dashboard addressed: the default one, or the management screen when none exists
  if (items === null) return summary.error ? <ManageScreen /> : <PageSkeleton />;
  if (!defaultId) return <ManageScreen />;
  return <ViewMode id={defaultId} />;
}

export default DashboardsPage;
