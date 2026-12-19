// Layout checks (spec §9.4). The device switcher shows a warn diamond on a device with problems; each issue
// names the item and, where unambiguous, a fix. Messages are English source strings with {placeholders}.

import { allWidgets, walkItems } from '../model/traverse';
import type { DashboardDoc, Device, ItemId, SectionItem, WidgetItem } from '../model/types';
import { effectiveLayout, itemMinH, itemMinW, type LayoutLookup } from './derive';

export type LayoutCheckKind = 'hidden-everywhere' | 'below-min' | 'narrow-chart' | 'long-scroll' | 'below-fold';
export type LayoutFix = 'show-desktop' | 'resize-min' | 'full-width' | 'open-layout';

export interface LayoutIssue {
  kind: LayoutCheckKind;
  device: Device;
  /** item to select with "Show" */
  itemId?: ItemId;
  /** English source sentence; translate with t(message, args) */
  message: string;
  args?: Record<string, string | number>;
  fix?: LayoutFix;
}

export interface LayoutCheckOptions {
  /** registry sizes (minimums, mobile heights) */
  lookup?: LayoutLookup;
  /** display title of a widget (translated type name when unset); default: the title or the type id */
  titleOf?: (w: WidgetItem) => string;
  /** chart variants (for "narrower than 4 columns on Tablet"); default: a heuristic on the variant id */
  isChart?: (w: WidgetItem) => boolean;
  /** widgets of high importance (for the long-scroll check); default: every widget outside "General" */
  isImportant?: (w: WidgetItem) => boolean;
  /** row height and gap in px, section header height in px (fold check) */
  rowPx?: number;
  headerPx?: number;
}

const CHART_WORDS = /(^|-)(line|lines|chart|area|stacked|mirrored|history|timeline|bars-per-hour)(-|$)/;

function defaultIsChart(w: WidgetItem): boolean {
  return !!w.variant && CHART_WORDS.test(w.variant);
}
const defaultImportant = (w: WidgetItem) => !w.type.startsWith('gen.');
const defaultTitle = (w: WidgetItem) => (w.title ? w.title : w.type);

const FOLD_RATIO: Record<Exclude<DashboardDoc['design']['foldGuide'], 'off'>, number> = { '16:9': 9 / 16, '16:10': 10 / 16, '21:9': 9 / 21 };
/** Logical Desktop sheet width in the editor (§9.1). */
const DESKTOP_SHEET = 1280;

/** All checks for one device. */
export function layoutChecks(doc: DashboardDoc, device: Device, opts: LayoutCheckOptions = {}): LayoutIssue[] {
  const lookup = opts.lookup;
  const titleOf = opts.titleOf ?? defaultTitle;
  const out: LayoutIssue[] = [];
  const layout = effectiveLayout(doc, device, lookup);
  const cols = doc.cols[device];

  // 1. hidden on every device (reported on Desktop, where the fix applies)
  if (device === 'desktop') {
    const t = effectiveLayout(doc, 'tablet', lookup);
    const m = effectiveLayout(doc, 'mobile', lookup);
    walkItems(doc, (item, ctx) => {
      if (ctx.group) return; // members follow their group's visibility
      const hiddenOn = (l: typeof layout) => !!l[item.id]?.hidden;
      if (hiddenOn(layout) && hiddenOn(t) && hiddenOn(m)) {
        out.push({
          kind: 'hidden-everywhere',
          device,
          itemId: item.id,
          message: '‘{title}’ is hidden on every device',
          args: { title: item.kind === 'widget' ? titleOf(item) : item.label || '' },
          fix: 'show-desktop',
        });
      }
    });
  }

  // 2. below the scaled minimum (members: within the section's columns, cells line up)
  walkItems(doc, (item: SectionItem, ctx) => {
    const e = layout[item.id];
    if (!e || e.hidden) return;
    const minW = itemMinW(item, cols, lookup);
    const minH = itemMinH(item, lookup);
    if (e.w < Math.min(minW, ctx.group ? layout[ctx.group.id]?.w ?? cols : cols) || e.h < minH) {
      out.push({
        kind: 'below-min',
        device,
        itemId: item.id,
        message: '‘{title}’ is smaller than its minimum {w} × {h}',
        args: { title: item.kind === 'widget' ? titleOf(item) : item.label || '', w: minW, h: minH },
        fix: 'resize-min',
      });
    }
  });

  // 3. charts narrower than 4 columns on Tablet
  if (device === 'tablet') {
    const isChart = opts.isChart ?? defaultIsChart;
    for (const w of allWidgets(doc)) {
      const e = layout[w.id];
      if (e && !e.hidden && isChart(w) && e.w < 4 && e.w < cols) {
        out.push({ kind: 'narrow-chart', device, itemId: w.id, message: 'Chart ‘{title}’ is narrower than 4 columns', args: { title: titleOf(w) }, fix: 'full-width' });
      }
    }
  }

  // 4. long scroll before the first important widget on Mobile (hint only)
  if (device === 'mobile') {
    const isImportant = opts.isImportant ?? defaultImportant;
    let offset = 0;
    let rowsBefore: number | null = null;
    let firstId: string | undefined;
    for (const s of doc.sections) {
      if (s.hiddenOn?.includes('mobile')) continue;
      // holder object: assignments inside the callback are invisible to control-flow narrowing
      const st: { rows: number; best: number | null } = { rows: 0, best: null };
      walkItems({ sections: [s] }, (item, ctx) => {
        const e = layout[item.id];
        if (!e || e.hidden) return;
        const top = ctx.group ? (layout[ctx.group.id]?.y ?? 0) + e.y : e.y;
        if (!ctx.group) st.rows = Math.max(st.rows, e.y + e.h);
        if (item.kind === 'widget' && isImportant(item) && (st.best === null || top < st.best)) {
          st.best = top;
          firstId = item.id;
        }
      });
      if (st.best !== null) {
        rowsBefore = offset + st.best;
        break;
      }
      offset += st.rows;
    }
    if (rowsBefore !== null && rowsBefore > 14) {
      out.push({ kind: 'long-scroll', device, itemId: firstId, message: '{n} rows before the first important widget on Mobile', args: { n: rowsBefore } });
    }
  }

  // 5. content below the fold guide (dashboards meant for presentation)
  if (device === 'desktop' && doc.design.foldGuide !== 'off') {
    const below = itemsBelowFold(doc, layout, opts);
    if (below.length) {
      out.push({ kind: 'below-fold', device, itemId: below[0], message: '{n} widgets start below the fold guide', args: { n: below.length }, fix: 'open-layout' });
    }
  }
  return out;
}

/**
 * Top-level items whose top edge lies below the fold guide. Geometry in logical px of the Desktop sheet:
 * fold = (1280 ÷ size scale) × aspect ratio; rows of `rowPx` with the dashboard gap; section headers and
 * section spacing included; the sheet's outer spacing on top.
 */
export function itemsBelowFold(doc: DashboardDoc, layout: ReturnType<typeof effectiveLayout>, opts: Pick<LayoutCheckOptions, 'rowPx' | 'headerPx'> = {}): ItemId[] {
  if (doc.design.foldGuide === 'off') return [];
  const rowPx = opts.rowPx ?? 56;
  const headerPx = opts.headerPx ?? 28;
  const gap = doc.design.gap;
  const scale = doc.design.sizeScale > 0 ? doc.design.sizeScale : 1;
  const fold = (DESKTOP_SHEET / scale) * FOLD_RATIO[doc.design.foldGuide];
  const out: ItemId[] = [];
  let top = doc.design.outer;
  doc.sections.forEach((s, i) => {
    if (s.hiddenOn?.includes('desktop')) return;
    if (i > 0) top += doc.design.sectionSpacing;
    if (s.headerStyle !== 'hidden') top += headerPx;
    let rows = 0;
    for (const it of s.items) {
      const e = layout[it.id];
      if (!e || e.hidden) continue;
      rows = Math.max(rows, e.y + e.h);
      const itemTop = top + e.y * (rowPx + gap);
      if (itemTop >= fold) out.push(it.id);
    }
    top += rows > 0 ? rows * rowPx + (rows - 1) * gap : 0;
  });
  return out;
}

/** Devices with at least one issue (for the warn diamond). */
export function devicesWithIssues(doc: DashboardDoc, opts: LayoutCheckOptions = {}): Device[] {
  return (['desktop', 'tablet', 'mobile'] as const).filter((d) => layoutChecks(doc, d, opts).length > 0);
}
