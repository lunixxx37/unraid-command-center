// The dashboard editor (spec §5, §11; mockup editor.html). Mounted by the Custom Dashboard page for
// `/dashboards?d=<id>&mode=edit`; it reads the dashboard id from the URL.
//
// ┌ toolbar 48 ─────────────────────────────────────────────────────────────────────────┐
// │ library 288 │ conflict / version bars · canvas (ruler, stage, footer) │ properties 320 │
// └─────────────┴──────────────────────────────────────────────────────────┴───────────────┘
//
// - Frame: fills the area below the status bar and right of the (forced collapsed) app sidebar. The sidebar
//   override is non-persistent and locked (Ctrl+B does nothing in the editor) and is removed on leaving (§5.1).
// - Panels: docked ≥ 1440 px, non-modal overlay panels 1024–1439 px (the last used one stays open, a pin keeps
//   both), tablet sheets 640–1023 px, the phone Arrange view below 640 px (layout/panels.ts).
// - Keys: the editor key table of §5.7 through useDashboardKeys('editor'); the canvas helpers of
//   editor/canvas/keyboard.ts do the spatial work. Esc: popover → overlay panel → canvas (keyboard drag →
//   entered group → version preview → selection); in Preview it returns to editing.
// - Store: opens the dashboard on mount and when `d` changes; never closes it on unmount (a remount keeps
//   draft, selection and undo stack). An explicit exit goes through the leave guard (LeaveDialog).

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { Button, ErrorState, Skeleton } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useMedia } from '@/lib/hooks';
import { useShell } from '@/shell/shellStore';
import { itemName, useEditor } from './store';
import { LeaveDialog } from './LeaveDialog';
import { useDashboardKeys, useEscapeLayer, runEscapeLayers, ESC_PRIORITY, type DashboardKeyHandlers } from './keyboard';
import { EditorToolbar, type ToolbarLevel } from './toolbar/EditorToolbar';
import { ConflictBars, VersionPreviewBar } from './toolbar/ConflictBars';
import { PreviewPill } from './toolbar/PreviewPill';
import { saveDashboard, useEditorNav, useToolbarState } from './toolbar/actions';
import { ShortcutsDialog } from './toolbar/ShortcutsDialog';
import { LiveRegion } from './library/LiveRegion';
import { EditorPanel } from './layout/EditorPanel';
import { ArrangeView } from './layout/ArrangeView';
import { cycleRegion, focusRegion, usePanelMode, type PanelMode } from './layout/panels';
import { LibraryPanel, focusLibrarySearch } from './library';
import { Canvas } from './canvas';
import { PropertiesPanel, focusPropertiesPanel } from './properties';
import {
  canvasEscape,
  canvasTab,
  cutSelection,
  enterSelection,
  focusAfterRegroup,
  focusCanvas,
  focusSelection,
  moveSelection,
  openSelectionMenu,
  removeSelection,
  resizeSelection,
  toggleGrab,
} from './canvas/keyboard';
import { findItem } from '../model/traverse';
import { allUrl } from '../manage/actions';

const PIN_KEY = 'ucc.cd.editor.pinned';

function readPinned(): boolean {
  try {
    return localStorage.getItem(PIN_KEY) === '1';
  } catch {
    return false;
  }
}

const LEVEL: Record<PanelMode, ToolbarLevel> = { docked: 'full', overlay: 'medium', sheet: 'compact', phone: 'phone' };

type PanelKey = 'libraryOpen' | 'propertiesOpen';

/** True when the user has a text selection on the page (Ctrl+C then copies text, not widgets). */
function hasTextSelection(): boolean {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  return !!sel && !sel.isCollapsed && sel.toString().trim().length > 0;
}

export function EditorPage() {
  const [params, setParams] = useSearchParams();
  const d = params.get('d');
  const presenting = params.get('present') === '1';
  const id = useEditor((s) => s.id);
  const doc = useEditor((s) => s.doc);
  const loading = useEditor((s) => s.loading);
  const loadError = useEditor((s) => s.loadError);
  const preview = useEditor((s) => s.preview);
  const libraryOpen = useEditor((s) => s.libraryOpen);
  const propertiesOpen = useEditor((s) => s.propertiesOpen);
  const editorMode = useEditor((s) => s.mode);
  const mode = usePanelMode();
  const desktop = useMedia('(min-width: 1024px)');
  const { present, back } = useEditorNav();
  const nav = useNavigate();
  const conflictRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(readPinned);
  const lastUsed = useRef<PanelKey>('propertiesOpen');

  // ---- open the dashboard of the URL; follow the store when it switched itself ("Save mine as a copy")
  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!d) return;
    if (d !== requested.current) {
      requested.current = d;
      void useEditor.getState().open(d);
    }
  }, [d]);
  useEffect(() => {
    // live values: the effect above may just have opened the URL's dashboard in this same commit
    const live = useEditor.getState();
    if (!live.id || !d || live.id === d || live.loading || requested.current !== d) return;
    // the store moved to another dashboard on its own: mirror it in the URL (no history entry)
    const next = live.id;
    requested.current = next;
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set('d', next);
        return p;
      },
      { replace: true },
    );
  }, [id, d, loading, setParams]);

  // ---- app sidebar: collapsed while the editor is open, not persistent, Ctrl+B swallowed (§5.1, §5.7 rule 7)
  useEffect(() => {
    if (presenting) return;
    useShell.getState().setSidebarOverride('collapsed', { locked: true });
    return () => useShell.getState().setSidebarOverride(null);
  }, [presenting]);

  // ---- panels
  const setPanel = useCallback(
    (key: PanelKey, open: boolean) => {
      const s = useEditor.getState();
      if (s[key] !== open) s.toggle(key);
      if (!open) return;
      lastUsed.current = key;
      // overlay panels and sheets: only the last used one stays open unless pinned
      const other: PanelKey = key === 'libraryOpen' ? 'propertiesOpen' : 'libraryOpen';
      if ((mode === 'sheet' || (mode === 'overlay' && !pinned)) && useEditor.getState()[other]) useEditor.getState().toggle(other);
    },
    [mode, pinned],
  );
  const togglePanel = useCallback((key: PanelKey) => setPanel(key, !useEditor.getState()[key]), [setPanel]);

  // entering a narrower mode with both panels open: keep the last used one
  useEffect(() => {
    if (mode !== 'sheet' && !(mode === 'overlay' && !pinned)) return;
    const s = useEditor.getState();
    if (s.libraryOpen && s.propertiesOpen) s.toggle(lastUsed.current === 'libraryOpen' ? 'propertiesOpen' : 'libraryOpen');
  }, [mode, pinned]);

  const onPinned = (p: boolean) => {
    setPinned(p);
    try {
      localStorage.setItem(PIN_KEY, p ? '1' : '0');
    } catch {
      /* private mode */
    }
  };

  const floatingPanels = mode === 'overlay' || mode === 'sheet';
  useEscapeLayer(!!preview, ESC_PRIORITY.preview, () => useEditor.getState().setPreview(false));
  useEscapeLayer(!preview && floatingPanels && (libraryOpen || propertiesOpen), ESC_PRIORITY.panel, () => {
    const s = useEditor.getState();
    const key: PanelKey = s[lastUsed.current] ? lastUsed.current : s.libraryOpen ? 'libraryOpen' : 'propertiesOpen';
    s.toggle(key);
    focusCanvas();
  });

  // ---- keys (§5.7 editor table)
  const editable = () => {
    const s = useEditor.getState();
    return !!s.doc && !s.preview && !s.versionPreview;
  };
  const sel = () => useEditor.getState().selection.items;
  const handlers: DashboardKeyHandlers<'editor'> = {
    save: () => saveDashboard(),
    undo: () => (editable() ? useEditor.getState().undo() : false),
    redo: () => (editable() ? useEditor.getState().redo() : false),
    preview: () => {
      const s = useEditor.getState();
      if (!s.doc || mode === 'phone') return false;
      s.setPreview(!s.preview);
    },
    present: () => {
      if (!useEditor.getState().doc) return false;
      present();
    },
    grid: () => (useEditor.getState().preview ? false : useEditor.getState().toggle('gridOverlay')),
    library: () => (preview || mode === 'phone' ? false : togglePanel('libraryOpen')),
    properties: () => (preview || mode === 'phone' ? false : togglePanel('propertiesOpen')),
    zoomToggle: () => {
      const s = useEditor.getState();
      s.setZoom(s.zoom === 'fit' ? 1 : 'fit');
    },
    deviceDesktop: () => (mode === 'phone' ? false : useEditor.getState().setDevice('desktop')),
    deviceTablet: () => (mode === 'phone' ? false : useEditor.getState().setDevice('tablet')),
    deviceMobile: () => useEditor.getState().setDevice('mobile'),
    search: () => {
      if (preview || mode === 'phone') return false;
      if (mode !== 'docked') setPanel('libraryOpen', true);
      focusLibrarySearch();
    },
    regionNext: () => cycleRegion(1),
    regionPrev: () => cycleRegion(-1),
    nextWidget: () => (preview ? false : canvasTab(1)),
    prevWidget: () => (preview ? false : canvasTab(-1)),
    moveLeft: () => editable() && moveSelection(-1, 0),
    moveRight: () => editable() && moveSelection(1, 0),
    moveUp: () => editable() && moveSelection(0, -1),
    moveDown: () => editable() && moveSelection(0, 1),
    resizeLeft: () => editable() && resizeSelection(-1, 0),
    resizeRight: () => editable() && resizeSelection(1, 0),
    resizeUp: () => editable() && resizeSelection(0, -1),
    resizeDown: () => editable() && resizeSelection(0, 1),
    grab: () => editable() && toggleGrab(),
    activate: () => {
      if (!editable()) return false;
      const r = enterSelection();
      if (r === 'properties') {
        setPanel('propertiesOpen', true);
        // the panel may have to mount first (collapsed or overlay)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (focusPropertiesPanel()) return;
            const region = document.querySelector<HTMLElement>('[data-cd-region="properties"]');
            if (region) focusRegion(region);
          }),
        );
        return true;
      }
      return r !== null;
    },
    remove: () => editable() && removeSelection(),
    menu: () => editable() && openSelectionMenu(),
    duplicate: () => {
      if (!editable() || !sel().length) return false;
      useEditor.getState().duplicateItems(sel());
    },
    copy: () => {
      if (!editable() || !sel().length || hasTextSelection()) return false;
      useEditor.getState().copy(sel());
    },
    cut: () => {
      if (!editable() || !sel().length || hasTextSelection()) return false;
      // like Remove: focus the next widget and announce (A11Y-13)
      if (!cutSelection()) useEditor.getState().cut(sel());
    },
    paste: () => {
      const s = useEditor.getState();
      if (!editable() || !s.clipboard) return false;
      s.paste(s.selection.section ?? undefined);
    },
    copyStyle: () => {
      if (!editable() || sel().length !== 1) return false;
      useEditor.getState().copyStyle(sel()[0]);
    },
    pasteStyle: () => {
      const s = useEditor.getState();
      if (!editable() || !s.styleClipboard || !sel().length) return false;
      s.pasteStyle(sel());
    },
    selectAll: () => {
      const s = useEditor.getState();
      if (!editable() || s.mode !== 'build') return false;
      s.selectAll(s.selection.section);
    },
    group: () => {
      if (!editable() || sel().length < 2) return false;
      const n = sel().length;
      const before = useEditor.getState().doc;
      useEditor.getState().group(sel());
      if (useEditor.getState().doc !== before) focusAfterRegroup(tn(n, 'Grouped {n} widget.', 'Grouped {n} widgets.'));
    },
    ungroup: () => {
      const s = useEditor.getState();
      if (!editable() || !s.doc) return false;
      const target = s.selection.items.find((x) => findItem(s.doc!, x)?.item.kind === 'group') ?? s.selection.enteredGroup;
      if (!target) return false;
      const name = itemName(findItem(s.doc, target)?.item);
      s.ungroup(target);
      if (useEditor.getState().doc !== s.doc) focusAfterRegroup(t('Ungrouped ‘{name}’.', { name }));
    },
    help: () => useToolbarState.getState().set({ shortcutsOpen: true }),
    escape: () => {
      if (runEscapeLayers()) return true;
      // Esc on a docked panel control returns to the widget (§5.4.4); fields handle their own Esc
      const active = document.activeElement;
      if (active?.closest('[data-cd-region="properties"], [data-cd-region="library"]') && (focusSelection() || focusCanvas())) return true;
      return canvasEscape();
    },
  };
  useDashboardKeys('editor', handlers, { enabled: !presenting && !!d });

  // ---- render
  // presentation of the draft runs on top (PRESENT); the guard stays mounted so leaving from there still asks
  if (presenting) return <LeaveDialog />;
  const level = LEVEL[mode];
  // a different id for a moment is the store following "Save mine as a copy" (the URL catches up)
  const ready = !!doc && !loading;

  if (loadError && id === d) {
    return (
      <EditorFrame desktop={desktop}>
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="flex max-w-md flex-col items-center gap-4">
            <ErrorState title={t('The dashboard could not be opened.')} reason={loadError} onRetry={() => d && void useEditor.getState().open(d)} />
            <Button variant="tertiary" icon={<ChevronLeft />} onClick={back}>
              {t('All dashboards')}
            </Button>
          </div>
        </div>
        <LeaveDialog />
      </EditorFrame>
    );
  }

  if (!ready) {
    return (
      <EditorFrame desktop={desktop}>
        <EditorSkeleton mode={mode} />
        <LeaveDialog />
      </EditorFrame>
    );
  }

  const resolve = () => conflictRef.current?.querySelector<HTMLElement>('[role="region"]')?.focus();

  return (
    <EditorFrame desktop={desktop}>
      {!preview && <EditorToolbar level={level} onResolve={resolve} />}
      <div className="relative flex min-h-0 flex-1">
        {mode === 'phone' ? (
          <ArrangeView />
        ) : (
          <>
            {!preview && (
              <EditorPanel
                side="left"
                mode={mode}
                open={libraryOpen}
                onToggle={() => togglePanel('libraryOpen')}
                label={editorMode === 'design' ? t('Theme presets') : t('Widget library')}
                keyHint="L"
                pinned={pinned}
                onPinnedChange={onPinned}
                region="library"
              >
                <LibraryPanel />
              </EditorPanel>
            )}
            <div className="relative flex min-w-0 flex-1 flex-col" style={{ minWidth: mode === 'docked' ? '30rem' : undefined }} data-cd-region="canvas">
              <Canvas
                notices={
                  preview ? undefined : (
                    <>
                      <ConflictBars ref={conflictRef} />
                      <VersionPreviewBar />
                    </>
                  )
                }
                versionBanner={false}
                onOpenLibrary={() => {
                  if (mode !== 'docked') setPanel('libraryOpen', true);
                  focusLibrarySearch();
                }}
                onStartFromTemplate={() => nav(allUrl(), { state: { focusTemplates: true } })}
              />
            </div>
            {!preview && (
              <EditorPanel side="right" mode={mode} open={propertiesOpen} onToggle={() => togglePanel('propertiesOpen')} label={t('Properties')} keyHint="I" pinned={pinned} onPinnedChange={onPinned} region="properties">
                <PropertiesPanel />
              </EditorPanel>
            )}
            {preview && <PreviewPill />}
          </>
        )}
      </div>
      <LeaveDialog />
      <EditorShortcuts />
      <LiveRegion />
    </EditorFrame>
  );
}

/**
 * The editor fills the content area edge to edge: below the status bar, right of the collapsed sidebar
 * (≥ 1024 px) and above the bottom bar (< 1024 px). Fixed, so the page padding and the page scroll of the
 * shell's <main> do not apply.
 */
function EditorFrame({ desktop, children }: { desktop: boolean; children: React.ReactNode }) {
  return (
    <div
      className="fixed right-0 flex flex-col overflow-hidden bg-bg-0"
      data-cd-editor=""
      style={{
        top: 'var(--cc-statusbar-h)',
        left: desktop ? 'var(--cc-sidebar-w-collapsed)' : 0,
        bottom: desktop ? 0 : 'var(--cc-bottombar-h)',
      }}
    >
      {children}
    </div>
  );
}

function EditorSkeleton({ mode }: { mode: PanelMode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true" aria-label={t('Loading the editor …')}>
      <div className="flex h-12 flex-none items-center gap-3 border-b border-line-1 bg-surface-1 px-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-7 w-36" />
        <span className="flex-1" />
        <Skeleton className="h-7 w-52" />
        <span className="flex-1" />
        <Skeleton className="h-7 w-44" />
      </div>
      <div className="flex min-h-0 flex-1">
        {mode === 'docked' && (
          <div className="flex w-[18rem] flex-none flex-col gap-2 border-r border-line-1 bg-surface-1 p-3">
            <Skeleton className="h-8" />
            <Skeleton className="h-6 w-3/4" />
            <div className="grid grid-cols-2 gap-2">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-1 items-start justify-center p-6">
          <Skeleton className="aspect-[16/10] w-full max-w-5xl rounded-[0.75rem]" />
        </div>
        {mode === 'docked' && (
          <div className="flex w-[20rem] flex-none flex-col gap-2 border-l border-line-1 bg-surface-1 p-4">
            <Skeleton className="h-10" />
            <Skeleton lines={6} />
          </div>
        )}
      </div>
    </div>
  );
}

export default EditorPage;

/** The editor's own help ('?' and ⋯ → Keyboard shortcuts, §5.7 rule 3 / A11Y-4). */
function EditorShortcuts() {
  const open = useToolbarState((s) => s.shortcutsOpen);
  return <ShortcutsDialog open={open} onClose={() => useToolbarState.getState().set({ shortcutsOpen: false })} />;
}
