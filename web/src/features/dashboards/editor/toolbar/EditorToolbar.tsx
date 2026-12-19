// Editor toolbar (spec §5.2, mockup editor.html): 48 px, surface-1, bottom hairline, padding 0 / 10 px, gap 8 px,
// groups separated by 1 × 20 px line-2. role="toolbar" with roving tabindex (§13).
//
// ‹ Name ⌄ ★ │ Build|Design │ ↶ ↷ ⟲ │   Desktop · Tablet · Mobile ◆ │ Fit 69% ▾ │ ▦ │ Range ▾   │ SAVE STATE │ Discard │ Preview │ Present ▾ │ Save │ ⋯
//
// Width levels: 'full' (≥ 1440 px), 'medium' (1024–1439 px: Discard / Preview / Present collapse to icons),
// 'compact' (640–1023 px: icon-only segments, grid and discard move into ⋯, range in ⋯), 'phone' (< 640 px).
//
// On top of the level the toolbar measures itself (useToolbarFit) and collapses step by step until it fits
// (QA Q2: at 1600 px with the 64 px app sidebar the full form did not fit). SQUEEZE order, least important first:
//   1 Discard / Preview / Present → icons      5 name field 16 → 9 rem
//   2 Range select → value only                6 save state 176 → 136 px
//   3 Device switcher → icons (+ tags)         7 grid overlay and range move into ⋯
//   4 Build / Design → icons                   8 name field 7 rem, "Default" pill → star
// The right cluster (save state … ⋯) is sticky at the right edge, so Save is never clipped even if a window
// is narrower than anything the steps can reach.

import { useKeepFocusOnRemount } from './KeyedSegmented';
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronLeft, Eye, History, LayoutTemplate, Palette, Presentation, Redo2, Undo2, Grid3x3, Trash2 } from 'lucide-react';
import { ConfirmDialog, Segmented, type MenuEntry } from '@/components/ui';
import { t, tn } from '@/i18n';
import { timeShort } from '@/lib/format';
import { useEditor, selectRedoName, selectUndoName } from '../store';
import type { EditorMode } from '../store-types';
import { HistoryPopover } from '../HistoryPopover';
import { NameField, DefaultMark } from './NameField';
import { DeviceSwitcher, LayoutChecksButton } from './DeviceSwitcher';
import { GridToggle, RangeSelect, ZoomMenu, rangeMenuEntries } from './ViewControls';
import { SaveState } from './SaveState';
import { MoreMenu } from './MoreMenu';
import { RotationPopover } from './RotationPopover';
import { ToolbarIconButton, ToolbarSep, ToolbarTextButton, TipText } from './ToolbarButton';
import { saveDashboard, selectCanSave, useEditorNav, useToolbarState } from './actions';
import { useRovingToolbar } from './useRovingToolbar';
import { useToolbarFit } from './useToolbarFit';

export type ToolbarLevel = 'full' | 'medium' | 'compact' | 'phone';

/**
 * Controls that the sticky Save group covers when even the last squeeze step does not fit (A11Y-7): they leave the
 * roving tab order and become inert, so ←/→ never moves focus onto something the user cannot see, and a focus
 * that scrolled the clipped toolbar sideways is undone.
 */
function useCoveredControls(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const mark = () => {
      const sticky = root.querySelector<HTMLElement>(':scope > [data-tb-sticky]');
      const limit = sticky ? sticky.getBoundingClientRect().left : root.getBoundingClientRect().right;
      for (const c of Array.from(root.children) as HTMLElement[]) {
        if (c === sticky || c.dataset.tbFlex !== undefined) continue;
        const r = c.getBoundingClientRect();
        const covered = r.width > 0 && r.right > limit + 0.5;
        if (covered && !c.hasAttribute('data-tb-covered')) {
          c.setAttribute('data-tb-covered', '');
          c.setAttribute('data-roving-skip', '');
          c.setAttribute('inert', '');
        } else if (!covered && c.hasAttribute('data-tb-covered')) {
          c.removeAttribute('data-tb-covered');
          c.removeAttribute('data-roving-skip');
          c.removeAttribute('inert');
        }
      }
    };
    mark();
    const onFocus = () => {
      if (root.scrollLeft) root.scrollLeft = 0;
    };
    root.addEventListener('focusin', onFocus);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mark);
    ro?.observe(root);
    return () => {
      root.removeEventListener('focusin', onFocus);
      ro?.disconnect();
    };
  });
}

export interface EditorToolbarProps {
  level: ToolbarLevel;
  /** focus the conflict bar above the canvas (save state "resolve") */
  onResolve: () => void;
}

export function EditorToolbar({ level, onResolve }: EditorToolbarProps) {
  const ref = useRef<HTMLDivElement>(null);
  useRovingToolbar(ref);
  const mode = useEditor((s) => s.mode);
  const undoName = useEditor(selectUndoName);
  const redoName = useEditor(selectRedoName);
  const canSave = useEditor(selectCanSave);
  const dirty = useEditor((s) => s.dirty);
  const changes = useEditor((s) => s.changes);
  const savedAt = useEditor((s) => s.meta?.savedAt ?? 0);
  const gridOn = useEditor((s) => s.gridOverlay);
  const versionPreview = useEditor((s) => !!s.versionPreview);
  const lastAction = useToolbarState((s) => s.lastAction);
  const historyOpen = useToolbarState((s) => s.historyOpen);
  const discardOpen = useToolbarState((s) => s.discardOpen);
  const setTb = useToolbarState((s) => s.set);
  const { present, back } = useEditorNav();
  const historyRef = useRef<HTMLButtonElement>(null);
  const rotRef = useRef<HTMLButtonElement>(null);
  const [rotation, setRotation] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const phone = level === 'phone';
  const compact = level === 'compact' || phone;
  const squeeze = useToolbarFit(ref, !phone);
  const iconOnly = level !== 'full' || squeeze >= 1;
  const rangeShort = squeeze >= 2;
  const deviceIcons = compact || squeeze >= 3;
  const modeIcons = compact || squeeze >= 4;
  const nameMedium = compact || squeeze >= 5;
  const saveCompact = compact || squeeze >= 6;
  const viewInMenu = compact || squeeze >= 7;
  const nameNarrow = phone || squeeze >= 8;
  useKeepFocusOnRemount(modeIcons ? 'icons' : 'labels', t('Editor mode'));
  useCoveredControls(ref);
  const ed = () => useEditor.getState();
  const doc = useEditor((s) => s.doc);
  const rangeEntries = useMemo(() => (viewInMenu && !phone ? rangeMenuEntries(doc) : null), [viewInMenu, phone, doc]);

  const extra: MenuEntry[] = [];
  if (phone) extra.push({ id: 'redo', label: redoName ? t('Redo: {step}', { step: redoName }) : t('Nothing to redo'), icon: <Redo2 />, disabled: !redoName, onSelect: () => ed().redo() });
  if (viewInMenu && !phone) extra.push({ id: 'grid', label: t('Grid overlay'), icon: <Grid3x3 />, hint: 'G', checked: gridOn, onSelect: () => ed().toggle('gridOverlay') });
  if (compact) extra.push({ id: 'discard', label: t('Discard changes'), icon: <Trash2 />, disabled: !dirty, onSelect: () => setTb({ discardOpen: true }) });
  if (phone) extra.push({ id: 'present', label: t('Present'), icon: <Presentation />, hint: 'F', onSelect: () => present() });
  if (rangeEntries?.length) extra.push({ kind: 'separator', id: 'range-sep' }, ...rangeEntries);

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={t('Dashboard editor')}
      data-cd-region="toolbar"
      data-squeeze={squeeze || undefined}
      className="relative flex h-12 flex-none items-center gap-2 overflow-hidden whitespace-nowrap border-b border-line-1 bg-surface-1 px-2.5"
      style={{ animation: 'cc-panel-in var(--cc-dur-3) var(--cc-ease-out)' }}
    >
      <ToolbarIconButton label={t('All dashboards')} onClick={back}>
        <ChevronLeft aria-hidden />
      </ToolbarIconButton>
      <NameField compact={nameMedium} narrow={nameNarrow} />
      {!phone && <DefaultMark iconOnly={squeeze >= 8} />}
      {!phone && <ToolbarSep />}
      {!phone && (
        <Segmented<EditorMode>
          key={modeIcons ? 'icons' : 'labels'}
          value={mode}
          label={t('Editor mode')}
          onChange={(m) => ed().setMode(m)}
          options={[
            {
              value: 'build',
              title: t('Build: widgets and layout'),
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <LayoutTemplate className="size-3.5" aria-hidden />
                  <span className={modeIcons ? 'sr-only' : ''}>{t('Build')}</span>
                </span>
              ),
            },
            {
              value: 'design',
              title: t('Design: dashboard style'),
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Palette className="size-3.5" aria-hidden />
                  <span className={modeIcons ? 'sr-only' : ''}>{t('Design')}</span>
                </span>
              ),
            },
          ]}
        />
      )}
      <ToolbarSep />
      <ToolbarIconButton
        label={undoName ? t('Undo: {step}', { step: undoName }) : t('Undo')}
        tip={undoName ? t('Undo: {step}', { step: undoName }) : t('Nothing to undo')}
        keys="Ctrl Z"
        shortcut="Control+Z"
        disabled={!undoName || versionPreview}
        onClick={() => ed().undo()}
      >
        <Undo2 aria-hidden />
      </ToolbarIconButton>
      {!phone && (
        <ToolbarIconButton
          label={redoName ? t('Redo: {step}', { step: redoName }) : t('Redo')}
          tip={redoName ? t('Redo: {step}', { step: redoName }) : t('Nothing to redo')}
          keys="Ctrl Shift Z"
          shortcut="Control+Shift+Z Control+Y"
          disabled={!redoName || versionPreview}
          onClick={() => ed().redo()}
        >
          <Redo2 aria-hidden />
        </ToolbarIconButton>
      )}
      {!phone && (
        <>
          <ToolbarIconButton ref={historyRef} label={t('Edit history')} haspopup="dialog" expanded={historyOpen} active={historyOpen} onClick={() => setTb({ historyOpen: !historyOpen })}>
            <History aria-hidden />
          </ToolbarIconButton>
          <HistoryPopover open={historyOpen} onClose={() => setTb({ historyOpen: false })} anchor={historyRef} />
        </>
      )}

      <span className="min-w-2 flex-1" data-tb-flex="" aria-hidden />

      {!phone && (
        <>
          <DeviceSwitcher iconOnly={deviceIcons} />
          <LayoutChecksButton />
          <ZoomMenu />
          {!viewInMenu && <GridToggle />}
          {!viewInMenu && <RangeSelect short={rangeShort} />}
        </>
      )}

      <span className="min-w-2 flex-1" data-tb-flex="" aria-hidden />

      <div className="sticky right-0 z-[1] flex flex-none items-center gap-2 bg-surface-1" data-tb-sticky="">
      <SaveState compact={saveCompact} iconOnly={phone} lastAction={lastAction} onRetrySave={saveDashboard} onResolve={onResolve} />
      {!compact && (
        <ToolbarTextButton
          label={t('Discard')}
          tip={dirty ? t('Discard changes and return to the saved version') : t('No unsaved changes')}
          variant="tertiary"
          iconOnly={iconOnly}
          icon={iconOnly ? <Trash2 aria-hidden /> : undefined}
          disabled={!dirty}
          onClick={() => setTb({ discardOpen: true })}
        />
      )}
      {!phone && <ToolbarSep />}
      {!phone && (
        <ToolbarTextButton label={t('Preview')} icon={<Eye aria-hidden />} iconOnly={iconOnly} keys="V" shortcut="V" tip={t('Preview')} onClick={() => ed().setPreview(true)} />
      )}
      {!phone && (
        <span className="inline-flex flex-none">
          <ToolbarTextButton
            label={t('Present')}
            icon={<Presentation aria-hidden />}
            iconOnly={iconOnly}
            keys="F"
            shortcut="F"
            tip={t('Present the draft')}
            className="!rounded-r-none"
            onClick={() => present()}
          />
          <ToolbarIconButtonSplit refEl={rotRef} open={rotation} onClick={() => setRotation((o) => !o)} />
          <RotationPopover open={rotation} onClose={() => setRotation(false)} anchor={rotRef} onStart={() => present({ rotate: true })} />
        </span>
      )}
      <ToolbarTextButton label={t('Save')} variant="primary" keys="Ctrl S" shortcut="Control+S" tip={canSave ? t('Save') : t('Nothing to save')} disabled={!canSave} onClick={saveDashboard} />
      <MoreMenu extra={extra} />

      <ConfirmDialog
        open={discardOpen}
        onClose={() => !discarding && setTb({ discardOpen: false })}
        onConfirm={async () => {
          setDiscarding(true);
          try {
            await ed().discard();
          } finally {
            setDiscarding(false);
            setTb({ discardOpen: false });
          }
        }}
        title={t('Discard unsaved changes?')}
        actionLabel={t('Discard changes')}
        busy={discarding}
        // the body says once that the saved version stays (R10)
        facts={[[t('Changes'), tn(changes, '{n} change since {time}', '{n} changes since {time}', { time: savedAt ? timeShort(savedAt) : '–' })]]}
      >
        <p>{t('The saved version stays as it is.')}</p>
      </ConfirmDialog>
      </div>
    </div>
  );
}

/** Chevron half of the Present split button ("Rotation …"). */
function ToolbarIconButtonSplit({ refEl, open, onClick }: { refEl: React.RefObject<HTMLButtonElement | null>; open: boolean; onClick: () => void }) {
  return (
    <ToolbarTextButton
      ref={refEl}
      label={t('Rotation …')}
      tip={<TipText text={t('Rotation …')} />}
      iconOnly
      haspopup="dialog"
      expanded={open}
      icon={<ChevronDown aria-hidden />}
      className="-ml-px !w-[1.375rem] !rounded-l-none"
      onClick={onClick}
    />
  );
}
