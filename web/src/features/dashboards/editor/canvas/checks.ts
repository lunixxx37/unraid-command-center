// Layout checks for the device switcher (spec §9.4). The warn diamond and the list live in the toolbar
// (SHELL-ED); the canvas exposes the checks bound to the registry, plus "Show" (select and scroll into view)
// and the unambiguous fixes. Each fix is one undo step.

import { useMemo } from 'react';
import { t } from '@/i18n';
import { layoutChecks, type LayoutIssue } from '../../layout/checks';
import { effectiveLayout, itemMinH, itemMinW } from '../../layout/derive';
import { findItem } from '../../model/traverse';
import { DEVICES, type DashboardDoc, type Device, type WidgetItem } from '../../model/types';
import { useRemMetrics } from '../../render/metrics';
import * as ops from '../ops';
import { itemName, registryLookup, useEditor } from '../store';
import { focusCanvasItem, scrollItemIntoView } from './keyboard';

export type { LayoutIssue } from '../../layout/checks';

const titleOf = (w: WidgetItem) => itemName(w);

/** All checks of one device for a document (pure; registry sizes and translated titles). */
export function layoutIssuesFor(doc: DashboardDoc, device: Device, rowPx = 56): LayoutIssue[] {
  return layoutChecks(doc, device, { lookup: registryLookup, titleOf, rowPx });
}

/** Issues per device of the working document, memoised on the document. */
export function useLayoutChecks(): { byDevice: Record<Device, LayoutIssue[]>; devices: Device[]; total: number } {
  const doc = useEditor((s) => s.doc);
  const m = useRemMetrics();
  const rowPx = Math.round(m.rowRem * 16);
  return useMemo(() => {
    const byDevice = { desktop: [], tablet: [], mobile: [] } as Record<Device, LayoutIssue[]>;
    if (doc) for (const d of DEVICES) byDevice[d] = layoutIssuesFor(doc, d, rowPx);
    const devices = DEVICES.filter((d) => byDevice[d].length > 0);
    return { byDevice, devices, total: devices.reduce((n, d) => n + byDevice[d].length, 0) };
  }, [doc, rowPx]);
}

/** Translated sentence of an issue. */
export function layoutIssueText(issue: LayoutIssue): string {
  return t(issue.message, issue.args);
}

/** Translated label of the fix button, or null when the issue has no fix. */
export function layoutFixLabel(issue: LayoutIssue): string | null {
  switch (issue.fix) {
    case 'show-desktop':
      return t('Show on Desktop');
    case 'resize-min':
      return t('Resize to minimum');
    case 'full-width':
      return t('Make full width');
    case 'open-layout':
      return t('Open Layout');
    default:
      return null;
  }
}

/** "Show": switch to the issue's device, select the item and bring it into view. */
export function showLayoutIssue(issue: LayoutIssue): void {
  const s = useEditor.getState();
  if (s.device !== issue.device) s.setDevice(issue.device);
  if (!issue.itemId) return;
  useEditor.getState().select([issue.itemId]);
  // after the canvas rendered the device
  requestAnimationFrame(() => requestAnimationFrame(() => {
    scrollItemIntoView(issue.itemId!);
    focusCanvasItem(issue.itemId);
  }));
}

/**
 * Apply the fix of an issue. Returns 'open-layout' when the caller has to open Design › Layout (fold guide),
 * 'done' after a change, null when nothing applies.
 */
export function fixLayoutIssue(issue: LayoutIssue): 'done' | 'open-layout' | null {
  const s = useEditor.getState();
  if (!s.doc || !issue.fix) return null;
  if (issue.fix === 'open-layout') return 'open-layout';
  const id = issue.itemId;
  if (!id) return null;
  if (issue.fix === 'show-desktop') {
    s.setVisibility([id], 'desktop', true);
    return 'done';
  }
  const f = findItem(s.doc, id);
  if (!f) return null;
  const device = issue.device;
  const layout = effectiveLayout(s.doc, device, registryLookup);
  const e = layout[id];
  if (!e) return null;
  const ctx = { lookup: registryLookup, device };
  const groupId = f.group?.id ?? null;
  const cols = groupId ? (layout[groupId]?.w ?? s.doc.cols[device]) : s.doc.cols[device];
  const name = itemName(f.item);
  if (issue.fix === 'resize-min') {
    // resizeBy clamps to the scaled minimum and lets neighbours give way (or refuses in free placement)
    const minW = Math.min(cols, itemMinW(f.item, s.doc.cols[device], registryLookup));
    const minH = itemMinH(f.item, registryLookup);
    const dw = Math.max(0, minW - e.w);
    const dh = Math.max(0, minH - e.h);
    if (!dw && !dh) return null;
    s.apply(t('Resize ‘{name}’ to minimum', { name }), (doc) => ops.resizeBy(ops.moveBy(doc, [id], -Math.max(0, e.x + minW - cols), 0, ctx), [id], dw, dh, ctx), { select: [id] });
    return 'done';
  }
  if (issue.fix === 'full-width') {
    s.apply(t('Make ‘{name}’ full width', { name }), (doc) => ops.resizeBy(ops.moveBy(doc, [id], -e.x, 0, ctx), [id], cols - e.w, 0, ctx), { select: [id] });
    return 'done';
  }
  return null;
}
