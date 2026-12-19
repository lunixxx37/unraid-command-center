// Zoom, grid overlay and dashboard range of the editor toolbar (spec §5.2, §6.3, §6.4).
// - Zoom: "Fit · 69%" ▾ with Fit width, 50–125 %; on Desktop also the large-screen preview widths
//   1280 · 1440 · 1920 · 2560 px. `Z` toggles Fit ↔ 100 % (EditorPage), Ctrl + wheel is the canvas's.
// - Grid overlay toggle (`G`).
// - Range: the dashboard's default time range (a saved property, one undo step), shown only while at least
//   one widget follows the dashboard range.

import { docFollowsDashboardRange, widgetFollowsDashboardRange } from '../../widgets/rangeFollow';
import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Grid3x3 } from 'lucide-react';
import { Menu, Select, Tip, type MenuEntry } from '@/components/ui';
import { t } from '@/i18n';
import type { Range } from '@/lib/series';
import { useEditor } from '../store';
import { useCanvasView, setDesktopPreviewWidth } from '../canvas/view';
import { RANGES } from '../../model/defaults';
import { rangeLabel } from '../../data/range';
import type { DashboardDoc } from '../../model/types';
import { ZOOM_STEPS } from '../layout/panels';
import { TipText, ToolbarIconButton } from './ToolbarButton';

const PREVIEW_WIDTHS = [1280, 1440, 1920, 2560] as const;

const pct = (z: number) => `${Math.round(z * 100)}%`;

/** "Fit · 69%" / "125%" (+ " · 1920" for a large-screen preview). */
export function zoomLabel(zoom: 'fit' | number, fit: number, previewWidth: number | null): string {
  const base = zoom === 'fit' ? t('Fit · {pct}', { pct: pct(fit) }) : pct(zoom);
  return previewWidth ? `${base} · ${previewWidth}` : base;
}

export function ZoomMenu() {
  const zoom = useEditor((s) => s.zoom);
  const device = useEditor((s) => s.device);
  const fit = useCanvasView((s) => s.fitZoom);
  const previewWidth = useCanvasView((s) => s.previewWidth);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const items: MenuEntry[] = [
    { id: 'fit', label: t('Fit width'), hint: 'Z', checked: zoom === 'fit', onSelect: () => useEditor.getState().setZoom('fit') },
    { kind: 'separator', id: 's1' },
    ...ZOOM_STEPS.map<MenuEntry>((z) => ({ id: `z${z}`, label: pct(z), hint: z === 1 ? 'Z' : undefined, checked: zoom === z, onSelect: () => useEditor.getState().setZoom(z) })),
  ];
  if (device === 'desktop') {
    items.push({ kind: 'separator', id: 's2' }, { kind: 'heading', id: 'h', label: t('Large screen preview') });
    for (const w of PREVIEW_WIDTHS) {
      const cur = (previewWidth ?? 1280) === w;
      items.push({ id: `w${w}`, label: t('{w} px wide', { w }), checked: cur, onSelect: () => setDesktopPreviewWidth(w === 1280 ? null : w) });
    }
  }
  const label = zoomLabel(zoom, fit, device === 'desktop' ? previewWidth : null);
  return (
    <>
      <Tip content={<TipText text={t('Zoom')} keys="Z · Ctrl + wheel" />} placement="bottom">
        <button ref={ref} type="button" className="cc-btn gap-1" data-size="sm" data-variant="tertiary" aria-haspopup="menu" aria-expanded={open} aria-label={t('Zoom: {value}', { value: label })} onClick={() => setOpen((o) => !o)}>
          <span className="num">{label}</span>
          <ChevronDown className="!size-3 text-fg-3" aria-hidden />
        </button>
      </Tip>
      <Menu open={open} onClose={() => setOpen(false)} anchor={ref} items={items} label={t('Zoom')} placement="bottom" width="12rem" />
    </>
  );
}

export function GridToggle() {
  const on = useEditor((s) => s.gridOverlay);
  return (
    <ToolbarIconButton label={t('Grid overlay')} tip={on ? t('Grid overlay: always visible') : t('Grid overlay: only while dragging')} keys="G" shortcut="G" pressed={on} onClick={() => useEditor.getState().toggle('gridOverlay')}>
      <Grid3x3 aria-hidden />
    </ToolbarIconButton>
  );
}

/** True when the widget's range setting applies to its variant and is "Dashboard" (shared rule, R2). */
export const followsDashboardRange = widgetFollowsDashboardRange;

export function usesDashboardRange(doc: DashboardDoc | null): boolean {
  return docFollowsDashboardRange(doc);
}

/** Apply the dashboard's default range as one undo step. */
function setDashboardRange(r: Range): void {
  useEditor.getState().apply(t('Set the time range to {range}', { range: rangeLabel(r) }), (d) => (d.range === r ? d : { ...d, range: r }));
}

/** The range choice as ⋯ menu entries (narrow toolbars); null when no widget follows the dashboard range. */
export function rangeMenuEntries(doc: DashboardDoc | null): MenuEntry[] | null {
  if (!doc || !usesDashboardRange(doc)) return null;
  return [
    { kind: 'heading', id: 'range-h', label: t('Range') },
    ...RANGES.map<MenuEntry>((r) => ({ id: `range-${r}`, label: rangeLabel(r), checked: doc.range === r, onSelect: () => setDashboardRange(r) })),
  ];
}

export function RangeSelect({ value, onChange, label, short }: { value?: Range; onChange?: (r: Range) => void; label?: string; /** value only, without the "Range" prefix (narrow toolbar) */ short?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const shown = useMemo(() => usesDashboardRange(doc), [doc]);
  if (!doc || !shown) return null;
  const current = value ?? doc.range;
  const options = RANGES.map((r) => ({ value: r, label: rangeLabel(r) }));
  const set = onChange ?? setDashboardRange;
  return (
    <Tip content={label ?? t('Default time range of this dashboard. Widgets set to “Dashboard” use it.')} placement="bottom">
      <span className="inline-flex">
        <Select<Range>
          value={current}
          options={options}
          onChange={set}
          label={t('Range')}
          className="!border-transparent !bg-transparent hover:!bg-surface-2"
          renderValue={(o) => (
            <span className="inline-flex items-center gap-1">
              {!short && <span className="text-fg-3">{t('Range')}</span>}
              <span className="num text-fg-1">{o.label}</span>
            </span>
          )}
        />
      </span>
    </Tip>
  );
}
