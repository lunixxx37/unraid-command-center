// Preview mode (spec §5.2): every piece of editor chrome and both panels are hidden; the toolbar shrinks to a
// floating pill at the top centre: "Preview · Desktop ▾ · Range 24 h ▾ · Back to editing V". The range here is a
// preview-only override (store.previewRange), not a change of the document. Esc also returns (EditorPage).

import { useEffect, useRef } from 'react';
import { Eye } from 'lucide-react';
import { t } from '@/i18n';
import type { Range } from '@/lib/series';
import { useEditor } from '../store';
import { DeviceSwitcher } from './DeviceSwitcher';
import { RangeSelect } from './ViewControls';
import { ToolbarSep } from './ToolbarButton';
import { focusCanvas } from '../canvas/keyboard';

export function PreviewPill() {
  const range = useEditor((s) => s.previewRange ?? s.doc?.range);
  const back = useRef<HTMLButtonElement>(null);
  // keyboard users land on "Back to editing"; leaving preview returns focus to where it was before (A11Y-12)
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    back.current?.focus({ preventScroll: true });
    return () => {
      requestAnimationFrame(() => {
        const a = document.activeElement;
        // something else took focus meanwhile (a dialog, the user): leave it there
        if (a && a !== document.body) return;
        // the element itself, else the toolbar's Preview button (the toolbar remounted), else the canvas
        const target = before?.isConnected ? before : document.querySelector<HTMLElement>('[data-cd-region="toolbar"] button[aria-keyshortcuts="V"]');
        target?.focus({ preventScroll: true });
        if (!document.activeElement || document.activeElement === document.body) focusCanvas();
      });
    };
  }, []);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-drawer flex justify-center" style={{ animation: 'cc-fade-in var(--cc-dur-2) var(--cc-ease-out)' }}>
      <div role="toolbar" aria-label={t('Preview')} className="cc-float-strong pointer-events-auto flex h-11 items-center gap-2 rounded-[0.875rem] border border-line-2 px-2 shadow-dialog" data-cd-region="toolbar">
        <span className="flex items-center gap-1.5 pl-1.5 text-xs font-semibold text-fg-1">
          <Eye className="size-3.5 text-accent" aria-hidden />
          {t('Preview')}
        </span>
        <ToolbarSep />
        <DeviceSwitcher />
        <RangeSelect value={range as Range | undefined} onChange={(r) => useEditor.getState().setPreviewRange(r)} label={t('Time range of this preview. The dashboard keeps its own default.')} />
        <ToolbarSep />
        <button ref={back} type="button" className="cc-btn" data-size="sm" data-variant="primary" aria-keyshortcuts="V" onClick={() => useEditor.getState().setPreview(false)}>
          {t('Back to editing')}
          <span className="num rounded-[var(--cc-radius-xs)] bg-[color-mix(in_srgb,var(--cc-text-on-accent)_18%,transparent)] px-1 text-2xs">V</span>
        </button>
      </div>
    </div>
  );
}
