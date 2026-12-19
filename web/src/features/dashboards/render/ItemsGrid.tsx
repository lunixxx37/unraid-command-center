// One react-grid-layout grid: a section grid or the nested grid of a group (spec §5.4.1, §5.4.3, §5.5).
// View modes render a static grid; mode 'edit' wires drag, resize and library drop to the EditBindings with the
// scaled position strategy (factor z of §6.3). The library's placeholder stays in the DOM but is invisible (the
// canvas draws the drop target from its measured rectangle, `[data-cd-placeholder]`); the 8 resize handles are
// invisible hit areas of 24 px ÷ z (dashboard.css, class .cd-grid). With a coarse primary pointer the widget
// body never starts a drag (§5.1, §9.3): only the action-bar grip moves an item, so one-finger scrolling works.
import { memo, useCallback, useMemo, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { GridLayout, getCompactor, verticalCompactor, type Compactor, type EventCallback, type Layout, type LayoutItem } from 'react-grid-layout';
import { createScaledStrategy } from 'react-grid-layout/core';
import { EyeOff } from 'lucide-react';
import { tn } from '@/i18n';
import type { Device, ItemId, LayoutEntry, SectionId, SectionItem } from '../model/types';
import { defaultSize, itemMinH, itemMinW } from '../layout/derive';
import { getWidgetType } from '../widgets/registry';
import { registryLookup, type RenderContextValue } from './context';
import { colWidth, span } from './metrics';
import { frameTitle } from './WidgetFrame';

/** Free placement: no compaction, moves into occupied cells are rejected (verified in react-grid-layout 3.1: noCompactor + preventCollision). */
const FREE_COMPACTOR: Compactor = getCompactor(null, false, true);
const AUTO_COMPACTOR: Compactor = verticalCompactor;

const ALL_HANDLES = ['s', 'w', 'e', 'n', 'sw', 'nw', 'se', 'ne'] as const;
/** Mobile: height by the bottom handle, half width by the side handles (§9.3). */
const MOBILE_HANDLES = ['s', 'e', 'w'] as const;

/**
 * Attribute the editor's action-bar grip sets on the item's inner wrapper for the synthetic mousedown that starts
 * a grid drag. With a coarse primary pointer it is the only accepted drag handle.
 */
export const GRIP_DRAG_ATTR = 'data-cd-grip-drag';
const GRIP_HANDLE = `.cd-item-inner[${GRIP_DRAG_ATTR}]`;

const COARSE_QUERY = '(pointer: coarse)';
function subscribeCoarse(cb: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mq = window.matchMedia(COARSE_QUERY);
  mq.addEventListener?.('change', cb);
  return () => mq.removeEventListener?.('change', cb);
}
function coarseSnapshot(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(COARSE_QUERY).matches;
}
/** True while the primary pointer is coarse (touch screen). */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarse, coarseSnapshot, () => false);
}

const strategies = new Map<number, ReturnType<typeof createScaledStrategy>>();
function scaledStrategy(z: number) {
  const k = Math.round(z * 10000) / 10000 || 1;
  let s = strategies.get(k);
  if (!s) {
    s = createScaledStrategy(k);
    strategies.set(k, s);
  }
  return s;
}

export interface ItemsGridProps {
  ctx: RenderContextValue;
  sectionId: SectionId;
  /** group id for a nested group grid, else null */
  groupId: ItemId | null;
  /** items of this grid in document order (hidden ones included; they are filtered here) */
  items: readonly SectionItem[];
  /** effective layout of the device (entries of this grid's items are relative to this grid) */
  layout: Record<ItemId, LayoutEntry>;
  cols: number;
  /** grid width in CSS px of the sheet */
  width: number;
  rowHeight: number;
  /** drag / resize enabled (edit mode, and for a group grid: the group is entered) */
  editable: boolean;
  renderItem: (item: SectionItem, entry: LayoutEntry) => ReactNode;
  /** extra minimum height of items (group: its content) */
  minHeightOf?: (item: SectionItem) => number;
  className?: string;
  /** element of the grid wrapper (section grid registration) */
  wrapRef?: (el: HTMLDivElement | null) => void;
  /** content placeholder when the grid has no visible item (edit mode) */
  empty?: ReactNode;
}

function toEntries(layout: Layout): Record<ItemId, LayoutEntry> {
  const out: Record<ItemId, LayoutEntry> = {};
  for (const l of layout) out[l.i] = { x: l.x, y: l.y, w: l.w, h: l.h };
  return out;
}

function sameEntries(a: Record<ItemId, LayoutEntry>, b: Record<ItemId, LayoutEntry>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => {
    const x = a[k];
    const y = b[k];
    return !!y && x.x === y.x && x.y === y.y && x.w === y.w && x.h === y.h;
  });
}

export const ItemsGrid = memo(function ItemsGrid(p: ItemsGridProps) {
  const { ctx, sectionId, groupId, items, layout, cols, width, rowHeight, editable } = p;
  const edit = ctx.mode === 'edit' ? ctx.edit : undefined;
  const gap = ctx.gapPx;
  const device: Device = ctx.device;

  const visible = useMemo(() => items.filter((it) => layout[it.id] && !layout[it.id].hidden), [items, layout]);
  const hidden = useMemo(() => (ctx.showHidden && ctx.mode === 'edit' ? items.filter((it) => layout[it.id]?.hidden) : []), [items, layout, ctx.showHidden, ctx.mode]);

  const rglLayout = useMemo<Layout>(
    () =>
      visible.map((it) => {
        const e = layout[it.id];
        const locked = !!edit?.locked?.has(it.id) || (it.kind === 'widget' && !!it.locked);
        const entered = it.kind === 'group' && edit?.enteredGroup === it.id;
        const minW = Math.min(cols, itemMinW(it, cols, registryLookup));
        const minH = Math.max(itemMinH(it, registryLookup), p.minHeightOf?.(it) ?? 1);
        const l: LayoutItem = { i: it.id, x: e.x, y: e.y, w: Math.max(1, Math.min(cols, e.w)), h: Math.max(1, e.h), minW, minH, maxW: cols };
        if (editable && locked) l.static = true;
        if (editable && entered) {
          l.isDraggable = false;
          l.isResizable = false;
        }
        return l;
      }),
    [visible, layout, cols, edit?.locked, edit?.enteredGroup, editable, p.minHeightOf],
  );

  // latest values for the stable event handlers
  const latest = useRef({ edit, sectionId, groupId, rglLayout });
  latest.current = { edit, sectionId, groupId, rglLayout };

  const preview = useCallback<EventCallback>((l) => {
    const { edit: e, sectionId: s, groupId: g } = latest.current;
    e?.onLayoutPreview?.(s, g, toEntries(l));
  }, []);
  const commit = useCallback((l: Layout, cause: 'drag' | 'resize') => {
    const { edit: e, sectionId: s, groupId: g, rglLayout: before } = latest.current;
    if (!e) return;
    const next = toEntries(l);
    if (sameEntries(next, toEntries(before))) return;
    e.onLayoutCommit(s, g, next, cause);
  }, []);
  const onDragStop = useCallback<EventCallback>((l) => commit(l, 'drag'), [commit]);
  const onResizeStop = useCallback<EventCallback>((l) => commit(l, 'resize'), [commit]);

  const dropType = editable && groupId === null ? (edit?.droppingType ?? null) : null;
  const dropSize = useMemo(() => {
    if (!dropType) return null;
    const probe = { kind: 'widget' as const, id: '__drop', type: dropType, title: null, settings: {} };
    return defaultSize(probe, device, cols, registryLookup);
  }, [dropType, device, cols]);
  const dropConfig = useMemo(
    () =>
      dropSize
        ? {
            enabled: true,
            defaultItem: { w: dropSize.w, h: dropSize.h },
            onDragOver: () => (latest.current.edit?.droppingType ? { w: dropSize.w, h: dropSize.h } : false),
          }
        : { enabled: false, defaultItem: { w: 1, h: 1 } },
    [dropSize],
  );
  const onDrop = useCallback((_l: Layout, item: LayoutItem | undefined) => {
    const { edit: e, sectionId: s } = latest.current;
    const type = e?.droppingType;
    if (e?.onDropNew && type && item) e.onDropNew(s, type, { x: item.x, y: item.y });
  }, []);

  const gridConfig = useMemo(() => ({ cols, rowHeight, margin: [gap, gap] as const, containerPadding: [0, 0] as const, maxRows: Infinity }), [cols, rowHeight, gap]);
  const coarse = useCoarsePointer();
  const dragConfig = useMemo(
    () => ({ enabled: editable, bounded: false, threshold: 3, cancel: '.cd-nodrag', enableUserSelectHack: false, handle: coarse ? GRIP_HANDLE : undefined }),
    [editable, coarse],
  );
  const resizeConfig = useMemo(() => ({ enabled: editable, handles: device === 'mobile' ? MOBILE_HANDLES : ALL_HANDLES, enableUserSelectHack: false }), [editable, device]);
  const strategy = scaledStrategy(ctx.zoom);
  const placeholderProps = useMemo(() => ({ 'data-cd-placeholder': groupId ?? sectionId }), [groupId, sectionId]);

  const isEmpty = visible.length === 0;
  const minHeight = isEmpty && p.empty ? span(2, rowHeight, gap) : undefined;
  const gridStyle = useMemo<CSSProperties | undefined>(() => (minHeight ? { minHeight } : undefined), [minHeight]);

  const cw = colWidth(width, cols, gap);

  return (
    <div ref={p.wrapRef} className={`cd-grid-wrap ${p.className ?? ''}`} data-cd-grid={groupId ?? sectionId} data-cd-editable={editable ? '1' : undefined}>
      {isEmpty && p.empty && (
        <div className="cd-empty-zone" style={{ height: minHeight }}>
          {p.empty}
        </div>
      )}
      {hidden.map((it) => {
        const e = layout[it.id];
        return (
          <div
            key={`h-${it.id}`}
            className="cd-hidden-outline"
            style={{ left: e.x * (cw + gap), top: e.y * (rowHeight + gap), width: span(Math.min(e.w, cols), cw, gap), height: span(e.h, rowHeight, gap) }}
            aria-hidden
          >
            <EyeOff />
            <span>{it.kind === 'widget' ? frameTitle(it, getWidgetType(it.type)) || it.type : it.label || tn(it.members.length, 'Group of {n} widget', 'Group of {n} widgets')}</span>
          </div>
        );
      })}
      {width > 0 && (
        <GridLayout
          width={width}
          gridConfig={gridConfig}
          dragConfig={dragConfig}
          resizeConfig={resizeConfig}
          dropConfig={dropConfig}
          positionStrategy={strategy}
          compactor={ctx.autoArrange ? AUTO_COMPACTOR : FREE_COMPACTOR}
          layout={rglLayout}
          autoSize
          className="cd-grid"
          style={gridStyle}
          placeholderProps={placeholderProps}
          onDrag={editable ? preview : undefined}
          onResize={editable ? preview : undefined}
          onDragStop={editable ? onDragStop : undefined}
          onResizeStop={editable ? onResizeStop : undefined}
          onDrop={dropSize ? onDrop : undefined}
        >
          {visible.map((it) => (
            <div key={it.id} className="cd-item" data-cd-item={it.id}>
              {p.renderItem(it, layout[it.id])}
            </div>
          ))}
        </GridLayout>
      )}
    </div>
  );
});
