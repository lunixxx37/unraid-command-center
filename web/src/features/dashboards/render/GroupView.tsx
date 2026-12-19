// Group (spec §5.5): one item of the section grid that contains a nested grid with columns = the group's width,
// the same gap and row pitch, so member cells line up with the section's cells. An owner bracket (11 px label
// above a 1 px line in the dashboard highlight or the bracket colour) takes 20 px at the top; the nested rows are
// that much lower. The nested grid is editable only while the group is entered (double click / Enter).
import { memo, useCallback, useMemo } from 'react';
import type { GroupItem, LayoutEntry, SectionId, SectionItem } from '../model/types';
import type { RenderContextValue } from './context';
import { ItemShell } from './ItemShell';
import { ItemsGrid } from './ItemsGrid';
import { span } from './metrics';
import { cssColor } from './style';
import { WidgetFrame } from './WidgetFrame';

export interface GroupViewProps {
  ctx: RenderContextValue;
  sectionId: SectionId;
  group: GroupItem;
  /** the group's entry in the section grid */
  entry: LayoutEntry;
  /** effective layout of the device (member entries relative to the group) */
  layout: Record<string, LayoutEntry>;
  /** column width of the section grid in px */
  colPx: number;
}

export const GroupView = memo(function GroupView({ ctx, sectionId, group, entry, layout, colPx }: GroupViewProps) {
  const gap = ctx.gapPx;
  const bracket = group.bracket !== false;
  const bracketPx = bracket ? ctx.bracketPx : 0;
  const widthPx = span(entry.w, colPx, gap);
  const heightPx = span(entry.h, ctx.rowPx, gap);
  // nested rows share the group height minus the bracket (§5.5)
  const rowPx = Math.max(4, (heightPx - bracketPx - gap * Math.max(0, entry.h - 1)) / Math.max(1, entry.h));
  const entered = ctx.mode === 'edit' && ctx.edit?.enteredGroup === group.id;
  const bracketStyle = useMemo(() => {
    const c = group.bracketColor ? cssColor(group.bracketColor) : null;
    return c ? ({ ['--cd-bracket' as string]: c } as React.CSSProperties) : undefined;
  }, [group.bracketColor]);

  const renderMember = useCallback(
    (m: SectionItem, e: LayoutEntry) =>
      m.kind === 'widget' ? (
        <ItemShell id={m.id} kind="member" ctx={ctx} entry={e} locked={m.locked} inertPointer={!entered}>
          <WidgetFrame item={m} size={{ w: e.w, h: e.h, cols: entry.w }} mode={ctx.mode} device={ctx.device} range={ctx.range} baseAppearance={group.appearance} />
        </ItemShell>
      ) : null,
    [ctx, entered, entry.w, group.appearance],
  );

  return (
    <div className="cd-group" data-cd-group={group.id} data-cd-entered={entered ? '1' : undefined} data-cd-bracket={bracket ? '1' : undefined}>
      {bracket && (
        <div className="cd-bracket" style={bracketStyle}>
          {group.label ? <span className="cd-bracket-label">{group.label}</span> : null}
          <i className="cd-bracket-line" aria-hidden />
        </div>
      )}
      <ItemsGrid
        ctx={ctx}
        sectionId={sectionId}
        groupId={group.id}
        items={group.members}
        layout={layout}
        cols={entry.w}
        width={widthPx}
        rowHeight={rowPx}
        editable={entered}
        renderItem={renderMember}
        className="cd-group-grid"
      />
    </div>
  );
});
