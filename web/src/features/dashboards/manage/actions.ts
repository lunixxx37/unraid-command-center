// Dashboard actions shared by the management screen, view mode and the command palette (spec §3.3, §4, §10.1).
// Every mutation goes through the summary.ts helpers (summary refresh + BroadcastChannel) and reloads the list.
// The helpers show their own toasts.
import type { NavigateFunction } from 'react-router';
import { toast } from '@/components/ui';
import { t } from '@/i18n';
import { dashboardsClient, errorMessage } from '../client';
import { LIMITS, type DashboardMeta } from '../model/types';
import {
  createDashboard,
  deleteDashboard,
  discardDashboardDraft,
  duplicateDashboard,
  notifyDashboardChanged,
  restoreDashboard,
  setDefaultDashboard,
  useSummaryStore,
} from '../summary';
import { requestPresentationFullscreen } from '../present/fullscreen';
import { buildFromTemplate, templateCreatedName, templateDisplayName, type TemplateId } from '../templates';
import { reloadDashboardList, useDashboardDocs, useDashboardList } from './store';

// ---------------------------------------------------------------------------------------------------------------
// URLs (§2.2: dashboard and mode are query parameters, so switching never remounts the page)

const enc = encodeURIComponent;
export const BASE = '/dashboards';
export const allUrl = () => `${BASE}?view=all`;
export const viewUrl = (id: string, range?: string | null) => `${BASE}?d=${enc(id)}${range ? `&range=${enc(range)}` : ''}`;
export const editUrl = (id: string) => `${BASE}?d=${enc(id)}&mode=edit`;
export const presentUrl = (id: string, opts?: { rotate?: boolean; range?: string | null }) =>
  `${BASE}?d=${enc(id)}&present=1${opts?.rotate ? '&rotate=1' : ''}${opts?.range ? `&range=${enc(opts.range)}` : ''}`;

/** Location state that asks the management screen to scroll to and focus the template row ("New dashboard"). */
export interface ManageLocationState {
  focusTemplates?: boolean;
}

/** Location state of the editor URL after "create": the toolbar selects the name for editing (§3.3). */
export interface EditorLocationState {
  editName?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// Presentation start (§10.1): fullscreen is requested synchronously inside the user gesture, on the root element,
// before the URL changes (PRESENT's requestPresentationFullscreen records that the presentation owns it, so
// leaving fullscreen ends the presentation). Refused fullscreen is no error: the mode runs in the window.

/** Fullscreen request on the root element (alias of PRESENT's requestPresentationFullscreen, kept for callers). */
export function requestRootFullscreen(): void {
  requestPresentationFullscreen();
}

/**
 * Call from a click or keydown handler only. `returnTo` is where Exit leads (default: view mode of the dashboard,
 * or the editor when started from it).
 */
export function startPresentation(nav: NavigateFunction, id: string, opts?: { rotate?: boolean; range?: string | null; returnTo?: string }): void {
  requestPresentationFullscreen();
  nav(presentUrl(id, opts), opts?.returnTo ? { state: { returnTo: opts.returnTo } } : undefined);
}

// ---------------------------------------------------------------------------------------------------------------
// Create

function dashboardCount(): number {
  return useDashboardList.getState().items?.length ?? useSummaryStore.getState().items?.length ?? 0;
}

export function atDashboardLimit(): boolean {
  return dashboardCount() >= LIMITS.dashboardsPerUser;
}

/**
 * Create a dashboard from a template (or Blank) immediately and open the editor (§3.3: no naming dialog).
 * Returns the new meta or null on failure.
 */
export async function createFromTemplate(nav: NavigateFunction, id: TemplateId): Promise<DashboardMeta | null> {
  if (atDashboardLimit()) {
    toast({ tone: 'warn', title: t('A user can keep up to {n} dashboards.', { n: LIMITS.dashboardsPerUser }), detail: t('Delete a dashboard to create a new one.') });
    return null;
  }
  try {
    const meta = await createDashboard(templateCreatedName(id), buildFromTemplate(id), id === 'blank' ? 'new' : 'template', id);
    void reloadDashboardList();
    nav(editUrl(meta.id), { state: { editName: true } satisfies EditorLocationState });
    return meta;
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not create ‘{name}’', { name: templateDisplayName(id) }), detail: errorMessage(e) });
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Card / view-mode actions

export async function duplicateWithToast(nav: NavigateFunction, id: string): Promise<DashboardMeta | null> {
  if (atDashboardLimit()) {
    toast({ tone: 'warn', title: t('A user can keep up to {n} dashboards.', { n: LIMITS.dashboardsPerUser }), detail: t('Delete a dashboard to create a new one.') });
    return null;
  }
  try {
    const meta = await duplicateDashboard(id);
    await reloadDashboardList();
    useDashboardList.getState().setFlash(meta.id, true);
    toast({ tone: 'ok', title: t('Duplicated as ‘{name}’', { name: meta.name }), action: { label: t('Open'), onClick: () => nav(viewUrl(meta.id)) } });
    return meta;
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not duplicate the dashboard'), detail: errorMessage(e) });
    return null;
  }
}

export async function setDefaultWithToast(id: string, name: string): Promise<void> {
  const list = useDashboardList.getState();
  // optimistic: exactly one default
  if (list.items) useDashboardList.setState({ items: list.items.map((x) => ({ ...x, isDefault: x.id === id })) });
  try {
    await setDefaultDashboard(id);
    toast({ tone: 'ok', title: t('‘{name}’ is now the default', { name }) });
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not change the default dashboard'), detail: errorMessage(e) });
  } finally {
    void reloadDashboardList();
  }
}

/** Soft delete (server) with a 10 s Undo toast that restores it (§3.3). Call after the ConfirmDialog. */
export async function deleteWithUndo(id: string, name: string): Promise<boolean> {
  try {
    await deleteDashboard(id);
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not delete ‘{name}’', { name }), detail: errorMessage(e) });
    return false;
  }
  const list = useDashboardList.getState();
  if (list.items) useDashboardList.setState({ items: list.items.filter((x) => x.id !== id) });
  void reloadDashboardList();
  toast({
    tone: 'info',
    title: t('Deleted ‘{name}’', { name }),
    duration: 10_000,
    action: {
      label: t('Undo'),
      onClick: () => void restoreWithToast(id, name, { quiet: true }),
    },
  });
  return true;
}

/**
 * Restore a soft-deleted dashboard (Undo toast, "Recently deleted"). The server renames it when the name was taken
 * meanwhile and refuses it at the dashboard limit. Returns the restored meta or null on failure.
 */
export async function restoreWithToast(id: string, name: string, opts?: { quiet?: boolean }): Promise<DashboardMeta | null> {
  try {
    const meta = await restoreDashboard(id);
    await reloadDashboardList();
    useDashboardList.getState().setFlash(meta.id);
    if (!opts?.quiet) toast({ tone: 'ok', title: t('Restored ‘{name}’', { name: meta.name }) });
    return meta;
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not restore ‘{name}’', { name }), detail: errorMessage(e) });
    void reloadDashboardList();
    return null;
  }
}

/** Discard the server draft outside the editor (view-mode notice), with an Undo that stores the draft again. */
export async function discardDraftWithUndo(id: string, name: string): Promise<void> {
  try {
    const r = await discardDashboardDraft(id);
    void useDashboardDocs.getState().fetch(id);
    void reloadDashboardList();
    const draft = r.draft;
    toast({
      tone: 'info',
      title: t('Discarded the draft of ‘{name}’', { name }),
      duration: 10_000,
      action: draft
        ? {
            label: t('Undo'),
            onClick: () => {
              dashboardsClient
                .storeDraft(id, { doc: draft, baseSavedRev: r.meta.savedRev, baseDraftRev: 0 })
                .then((res) => {
                  notifyDashboardChanged(id, res.meta);
                  void useDashboardDocs.getState().fetch(id);
                  void reloadDashboardList();
                })
                .catch((e) => toast({ tone: 'crit', title: t('Could not restore the draft'), detail: errorMessage(e) }));
            },
          }
        : undefined,
    });
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not discard the draft'), detail: errorMessage(e) });
  }
}

/**
 * Reset to template (§3.3): opens the dashboard in the editor and replaces the working document with a fresh copy
 * of its template as ONE undo step. It becomes the draft (autosave); the saved version stays until Save, so the
 * previous state is kept.
 */
export async function resetToTemplate(nav: NavigateFunction, id: string, template: TemplateId): Promise<void> {
  try {
    const { useEditor } = await import('../editor/store');
    await useEditor.getState().open(id);
    const s = useEditor.getState();
    if (s.id !== id || !s.doc) throw new Error(s.loadError ?? t('The dashboard could not be opened.'));
    const fresh = buildFromTemplate(template);
    s.apply(t('Reset to template'), () => fresh);
    // the next Save labels the replaced saved version "Before reset to template" (R11)
    if (useEditor.getState().doc === fresh) useEditor.setState({ pendingCause: 'before-reset-template' });
    nav(editUrl(id));
    toast({ tone: 'info', title: t('Template ‘{name}’ restored as a draft', { name: templateDisplayName(template) }), detail: t('The saved version stays as it is until Save.') });
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not reset to the template'), detail: errorMessage(e) });
  }
}
