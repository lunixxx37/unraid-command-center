// Ruler above the stage (spec §5.1, §5.4.1): column numbers in mono 10 px aligned with the section grid; the
// columns covered by the selection (or by the item being dragged / resized) are highlighted. It sits outside
// the scrolling stage, so it follows the stage's horizontal scroll through the measured view.

import { useSyncExternalStore } from 'react';
import { t } from '@/i18n';
import type { DeviceLayout, ItemId } from '../../model/types';
import { useEditor } from '../store';
import { columnBands, gridMetrics } from './geometry';
import { sectionColumns, type IndexEntry } from './items';
import type { CanvasMeasure } from './measure';
import { useCanvasView } from './view';

export interface RulerProps {
  measure: CanvasMeasure;
  index: ReadonlyMap<ItemId, IndexEntry>;
  layout: DeviceLayout;
  cols: number;
  rowPx: number;
  gapPx: number;
  /** sheet padding in sheet px (fallback grid area when no section grid is shown) */
  outerPx: number;
  z: number;
}

export function Ruler({ measure, index, layout, cols, rowPx, gapPx, outerPx, z }: RulerProps) {
  const snap = useSyncExternalStore(measure.subscribe, measure.getSnapshot, measure.getSnapshot);
  const selection = useEditor((s) => s.selection);
  const op = useCanvasView((s) => s.op);

  // the grid to align with: the section of the dragged / selected item, else the first section
  const lead = op?.id ?? selection.items[0] ?? null;
  const leadEntry = lead ? index.get(lead) : undefined;
  const secId = op?.section ?? leadEntry?.section.id ?? selection.section ?? snap.sections[0]?.id;
  const sec = snap.sections.find((s) => s.id === secId) ?? snap.sections[0];

  const on = new Set<number>();
  const mark = (from: number, to: number) => {
    for (let c = Math.max(0, from); c < Math.min(cols, to); c++) on.add(c);
  };
  if (op?.id && op.live?.[op.id]) {
    const e = op.live[op.id];
    const off = op.group ? (layout[op.group]?.x ?? 0) : 0;
    mark(off + e.x, off + e.x + e.w);
  } else
    for (const id of selection.items) {
      const e = index.get(id);
      if (!e || (sec && e.section.id !== sec.id)) continue;
      const c = sectionColumns(layout, e);
      if (c) mark(c.from, c.to);
    }

  // no visible section grid (new blank dashboard): the content area of the sheet
  const o = outerPx * z;
  const area = sec && sec.grid.w > 0 ? sec.grid : snap.sheet ? { x: snap.sheet.x + o, y: snap.sheet.y + o, w: snap.sheet.w - 2 * o, h: 0 } : null;
  if (!area || area.w <= 0) return <div className="cdc-ruler" aria-hidden />;
  const m = gridMetrics(area, cols, rowPx, gapPx, z);
  const left = area.x - snap.view.left;
  return (
    <div className="cdc-ruler" aria-hidden title={t('Columns')}>
      {columnBands(m).map((b, i) => (
        <span key={i} className="cdc-ruler-col" data-on={on.has(i) ? '1' : undefined} style={{ left: left + b.x - m.gap / 2, width: b.w + m.gap }}>
          {i + 1}
        </span>
      ))}
    </div>
  );
}
