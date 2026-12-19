// Inner wrapper of a grid item. The grid library positions the outer element itself (transform: translate), so
// everything the editor needs sits on this wrapper: the measured element for the chrome layer (registerItemEl),
// the pointer-down hook for selection, and the drag lift (dashboard.css scales this wrapper, not the item).
import { memo, useCallback, type ReactNode } from 'react';
import type { ItemId, LayoutEntry } from '../model/types';
import type { RenderContextValue } from './context';

export interface ItemShellProps {
  id: ItemId;
  kind: 'widget' | 'group' | 'member';
  ctx: RenderContextValue;
  entry: LayoutEntry;
  locked?: boolean;
  /** skip the pointer-down hook (member of a group that is not entered: the group handles it) */
  inertPointer?: boolean;
  children: ReactNode;
}

export const ItemShell = memo(function ItemShell({ id, kind, ctx, entry, locked, inertPointer, children }: ItemShellProps) {
  const register = ctx.registerItemEl;
  const ref = useCallback((el: HTMLDivElement | null) => register?.(id, el), [register, id]);
  const onDown = ctx.mode === 'edit' && !inertPointer ? ctx.edit?.onItemPointerDown : undefined;
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onDown) return;
      // a member of an entered group handles its own pointer-down; the group must not select itself then
      if (kind === 'group' && e.target instanceof Element && e.target.closest('[data-cd-kind="member"]') && ctx.edit?.enteredGroup === id) return;
      onDown(id, e);
    },
    [onDown, kind, id, ctx.edit?.enteredGroup],
  );
  return (
    <div
      ref={ref}
      className="cd-item-inner"
      data-cd-id={id}
      data-cd-kind={kind}
      data-cd-locked={locked ? '1' : undefined}
      data-cd-new={entry.isNew ? '1' : undefined}
      onPointerDown={onDown ? onPointerDown : undefined}
    >
      {children}
    </div>
  );
});
