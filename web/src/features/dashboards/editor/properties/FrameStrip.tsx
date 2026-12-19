// Frame strip (spec §5.6.1, §5.6.6, §9.3): X, Y, W, H of the selection on the device being edited and the
// per-device visibility. Values are cells of the item's own grid (group members: relative to their group).
// Typing sets every selected item; differing values read "–". Moves and resizes go through the editor's
// layout operations, so minimums, the grid edge, collisions and auto-arrange apply exactly as on the canvas.
import { useMemo } from 'react';
import { Lock } from 'lucide-react';
import { Stepper, Tip } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useEditor } from '../store';
import * as ops from '../ops';
import { effectiveLayout, itemMinH, itemMinW } from '../../layout/derive';
import { findItem } from '../../model/traverse';
import type { DashboardDoc, Device, ItemId, LayoutEntry } from '../../model/types';
import { registryLookup } from '../store';
import { DeviceToggles, LinkButton, Note, useFlash } from './controls';
import { DEVICE_LABEL, deviceName, opsCtx } from './shared';

type Axis = 'x' | 'y' | 'w' | 'h';

interface Entry {
  id: ItemId;
  e: LayoutEntry;
  cols: number;
  minW: number;
  minH: number;
  locked: boolean;
}

function entriesOf(doc: DashboardDoc, ids: readonly ItemId[], device: Device): Entry[] {
  const layout = effectiveLayout(doc, device, registryLookup);
  const out: Entry[] = [];
  for (const id of ids) {
    const f = findItem(doc, id);
    const e = layout[id];
    if (!f || !e) continue;
    const cols = f.group ? Math.max(1, layout[f.group.id]?.w ?? doc.cols[device]) : doc.cols[device];
    out.push({ id, e, cols, minW: Math.min(cols, itemMinW(f.item, doc.cols[device], registryLookup)), minH: itemMinH(f.item, registryLookup), locked: f.item.kind === 'widget' && !!f.item.locked });
  }
  return out;
}

/** @param name display name of a single item (for the "hidden on every device" notice) */
export function FrameStrip({ ids, name }: { ids: ItemId[]; name?: string }) {
  const doc = useEditor((s) => s.doc);
  const device = useEditor((s) => s.device);
  const [flash, setFlash] = useFlash();
  const entries = useMemo(() => (doc ? entriesOf(doc, ids, device) : []), [doc, ids, device]);
  const visibility = useMemo(() => {
    const out = { desktop: null, tablet: null, mobile: null } as Record<Device, boolean | null>;
    if (!doc) return out;
    for (const d of ['desktop', 'tablet', 'mobile'] as Device[]) {
      const l = effectiveLayout(doc, d, registryLookup);
      const vals = ids.map((id) => !l[id]?.hidden);
      out[d] = vals.length && vals.every((v) => v === vals[0]) ? vals[0] : null;
    }
    return out;
  }, [doc, ids]);
  if (!doc || !entries.length) return null;

  const allLocked = entries.every((x) => x.locked);
  const val = (a: Axis): number | null => {
    const v = entries[0].e[a];
    return entries.every((x) => x.e[a] === v) ? v : null;
  };
  const one = entries.length === 1 ? entries[0] : null;
  const bounds: Record<Axis, { min: number; max: number }> = {
    x: { min: 0, max: one ? one.cols - one.e.w : Math.max(0, ...entries.map((x) => x.cols - 1)) },
    y: { min: 0, max: 999 },
    w: { min: one ? one.minW : 1, max: one ? one.cols : Math.max(...entries.map((x) => x.cols)) },
    h: { min: one ? one.minH : 1, max: 99 },
  };

  const set = (axis: Axis, v: number) => {
    const st = useEditor.getState();
    const before = st.doc;
    if (!before) return;
    const live = entriesOf(before, ids, st.device).filter((x) => !x.locked);
    if (!live.length) return;
    if (live.length === 1) {
      const x = live[0];
      const d = v - x.e[axis];
      if (!d) return;
      if (axis === 'x') st.moveBy([x.id], d, 0);
      else if (axis === 'y') st.moveBy([x.id], 0, d);
      else if (axis === 'w') st.resizeBy([x.id], d, 0);
      else st.resizeBy([x.id], 0, d);
    } else {
      const ctx = opsCtx(st.device);
      const move = axis === 'x' || axis === 'y';
      st.apply(
        move ? tn(live.length, 'Move {n} item', 'Move {n} items') : tn(live.length, 'Resize {n} item', 'Resize {n} items'),
        (doc0) => {
          let next = doc0;
          for (const x of live) {
            const cur = entriesOf(next, [x.id], ctx.device)[0];
            if (!cur) continue;
            const d = v - cur.e[axis];
            if (!d) continue;
            next = axis === 'x' ? ops.moveBy(next, [x.id], d, 0, ctx) : axis === 'y' ? ops.moveBy(next, [x.id], 0, d, ctx) : axis === 'w' ? ops.resizeBy(next, [x.id], d, 0, ctx) : ops.resizeBy(next, [x.id], 0, d, ctx);
          }
          return next;
        },
        { coalesceKey: `frame:${ctx.device}:${axis}:${ids.join(',')}` },
      );
    }
    if (useEditor.getState().doc === before) setFlash(axis === 'w' || axis === 'h' ? t('This size does not fit here') : t('No room here'));
  };

  const shift = (a: Axis) => (a === 'x' || a === 'y' ? 1 : 0);
  const shown = (a: Axis) => {
    const v = val(a);
    return v === null ? null : v + shift(a);
  };
  const hiddenEverywhere = visibility.desktop === false && visibility.tablet === false && visibility.mobile === false;
  const AX: { a: Axis; letter: string; name: string }[] = [
    { a: 'x', letter: 'X', name: t('Column') },
    { a: 'y', letter: 'Y', name: t('Row') },
    { a: 'w', letter: 'W', name: t('Width in columns') },
    { a: 'h', letter: 'H', name: t('Height in rows') },
  ];

  return (
    <div className="flex flex-none flex-col gap-2 border-b border-line-1 px-4 pb-3 pt-2.5">
      <div className="flex items-center justify-between gap-2 text-2xs text-fg-3">
        <span className="label-micro">{t('Frame on {device}', { device: deviceName(device) })}</span>
        {allLocked ? (
          <Tip content={t('The position is locked. Unlock it in General.')}>
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3" aria-hidden />
              {t('Locked')}
            </span>
          </Tip>
        ) : (
          <span className="num">{t('{n} columns', { n: one ? one.cols : doc.cols[device] })}</span>
        )}
      </div>
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label={t('Position and size on {device}', { device: deviceName(device) })}>
        {AX.map(({ a, letter, name }) => (
          <Stepper
            key={a}
            letter={letter}
            label={`${name} (${t(DEVICE_LABEL[device])})`}
            // positions are shown 1-based like the ruler (column 1 = x 0)
            value={shown(a)}
            placeholder="–"
            min={bounds[a].min + shift(a)}
            max={bounds[a].max + shift(a)}
            width="100%"
            disabled={allLocked}
            onChange={(v) => set(a, v - shift(a))}
          />
        ))}
      </div>
      {flash && (
        <div role="status" className="text-2xs text-warn-fg">
          {flash}
        </div>
      )}
      <div className="flex items-center gap-2">
        <span id={`frame-vis-${ids[0]}`} className="flex-1 text-xs text-fg-2">
          {t('Visible on')}
        </span>
        <DeviceToggles visible={visibility} current={device} labelledBy={`frame-vis-${ids[0]}`} onChange={(d, v) => useEditor.getState().setVisibility(ids, d, v)} />
      </div>
      {hiddenEverywhere && (
        <Note tone="warn" action={<LinkButton onClick={() => useEditor.getState().setVisibility(ids, 'desktop', true)}>{t('Show on Desktop')}</LinkButton>}>
          {ids.length === 1 && name ? t('‘{title}’ is hidden on every device', { title: name }) : tn(ids.length, '{n} item is hidden on every device', '{n} items are hidden on every device')}
        </Note>
      )}
    </div>
  );
}
