// Phone editor (< 640 px, spec §5.1): the "Arrange view" instead of the free canvas. The mobile layout as an
// ordered list, section by section: per row move up / down, name, height preset S · M · L, visibility on Mobile,
// and a ⋯ menu (Properties in a full-screen sheet, Remove). "Add widget" opens the library as a full-screen
// sheet. Desktop and tablet layouts cannot be changed from here (every change goes to the mobile layout).

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Ellipsis, EyeOff, Plus, SlidersHorizontal, Trash2, Info } from 'lucide-react';
import { Drawer, Menu, Segmented, Toggle, Tip } from '@/components/ui';
import { t } from '@/i18n';
import { useEditor, itemName, registryLookup } from '../store';
import { effectiveLayout, itemMinH } from '../../layout/derive';
import { countWidgets, readingOrder } from '../../model/traverse';
import { getWidgetType } from '../../widgets/registry';
import type { ItemId, Section, SectionItem } from '../../model/types';
import { HEIGHT_PRESETS, flowLayout, moveInOrder, presetOf, type HeightPreset } from './arrange';
import { WidgetLibrary } from '../library';
import { PropertiesPanel } from '../properties';
import { announce } from '../announcer';

/**
 * Focus a control of a row after the list re-rendered (A11Y-5): the moved row's arrow in the same direction, the
 * other arrow when that one is now disabled, or (after Remove) the row that took its place.
 */
function focusArrangeControl(id: ItemId, control: 'up' | 'down' | 'more'): void {
  requestAnimationFrame(() => {
    const q = (c: string) => document.querySelector<HTMLElement>(`[data-cd-arrange="${CSS.escape(id)}"] [data-cd-arrange-ctl="${c}"]`);
    let el = q(control);
    if (el?.getAttribute('aria-disabled') === 'true') el = q(control === 'up' ? 'down' : 'up');
    el?.focus();
  });
}

export function ArrangeView() {
  const doc = useEditor((s) => s.doc);
  const device = useEditor((s) => s.device);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [propsFor, setPropsFor] = useState<ItemId | null>(null);

  // the phone edits the mobile layout only
  useEffect(() => {
    if (useEditor.getState().device !== 'mobile') useEditor.getState().setDevice('mobile');
  }, [device]);

  // a widget added from the library sheet closes it (tap to add)
  const count = doc ? countWidgets(doc) : 0;
  const lastCount = useRef(count);
  useEffect(() => {
    if (count > lastCount.current && libraryOpen) setLibraryOpen(false);
    lastCount.current = count;
  }, [count, libraryOpen]);

  const layout = useMemo(() => (doc ? effectiveLayout(doc, 'mobile', registryLookup) : {}), [doc]);
  if (!doc) return null;
  const cols = doc.cols.mobile;
  const propsItem = propsFor ? doc.sections.flatMap((s) => s.items).find((i) => i.id === propsFor) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-bg-0" data-cd-region="canvas">
      <div className="flex items-start gap-2 border-b border-line-1 bg-info-bg px-4 py-2.5 text-xs text-info-fg" role="note">
        <Info className="mt-px size-3.5 flex-none" aria-hidden />
        <span>{t('Free placement needs a larger screen. Order, height and visibility can be edited here.')}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-24 pt-2">
        {doc.sections.map((section) => (
          <SectionList key={section.id} section={section} layout={layout} cols={cols} untitled={doc.sections.length > 1} onProperties={setPropsFor} />
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
        <button type="button" className="cc-btn pointer-events-auto shadow-popover" data-variant="primary" onClick={() => setLibraryOpen(true)}>
          <Plus aria-hidden />
          {t('Add widget')}
        </button>
      </div>
      <Drawer open={libraryOpen} onClose={() => setLibraryOpen(false)} title={t('Widget library')}>
        <div className="-m-4 flex h-[calc(100%+2rem)] min-h-0 flex-col">
          <WidgetLibrary />
        </div>
      </Drawer>
      <Drawer open={!!propsItem} onClose={() => setPropsFor(null)} title={propsItem ? itemName(propsItem) : t('Properties')}>
        <div className="-m-4 flex h-[calc(100%+2rem)] min-h-0 flex-col">
          <PropertiesPanel />
        </div>
      </Drawer>
    </div>
  );
}

function SectionList({ section, layout, cols, untitled, onProperties }: { section: Section; layout: Record<ItemId, { x: number; y: number; w: number; h: number; hidden?: boolean }>; cols: number; untitled: boolean; onProperties: (id: ItemId) => void }) {
  const items = readingOrder(
    section.items.filter((i) => layout[i.id]),
    layout,
  );
  const order = items.map((i) => i.id);
  const hiddenSection = section.hiddenOn?.includes('mobile');
  const title = section.title === null ? (untitled ? t('Untitled section') : '') : section.title;

  const commit = (nextOrder: readonly ItemId[], patch?: { id: ItemId; h: number }) => {
    const sizes: Record<ItemId, { w: number; h: number; hidden?: boolean }> = {};
    for (const id of nextOrder) {
      const e = layout[id];
      sizes[id] = { w: e.w, h: patch && patch.id === id ? patch.h : e.h, hidden: e.hidden };
    }
    useEditor.getState().commitLayout(section.id, null, flowLayout(nextOrder, sizes, cols), patch ? 'resize' : 'drag');
    useEditor.getState().flushMirror();
  };

  return (
    <section className="mt-3" aria-label={title || t('Section')}>
      {title && (
        <h3 className="flex items-center gap-2 px-1 pb-1.5 text-xs font-semibold text-fg-2">
          <span className="truncate">{title}</span>
          {hiddenSection && <span className="label-micro">{t('Hidden on Mobile')}</span>}
          <span className="h-px flex-1 bg-line-2" aria-hidden />
        </h3>
      )}
      {!items.length ? (
        <p className="rounded-[var(--cc-radius-md)] border border-dashed border-line-2 px-3 py-3 text-xs text-fg-3">{t('Empty section')}</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {items.map((item, i) => (
            <ArrangeRow
              key={item.id}
              item={item}
              h={layout[item.id].h}
              hidden={!!layout[item.id].hidden}
              first={i === 0}
              last={i === items.length - 1}
              onMove={(dir) => {
                const next = moveInOrder(order, item.id, dir);
                if (next === order) return;
                commit(next);
                focusArrangeControl(item.id, dir < 0 ? 'up' : 'down');
                announce(t('Moved to position {n} of {total}.', { n: next.indexOf(item.id) + 1, total: next.length }));
              }}
              onRemove={() => {
                // focus the row that takes its place (or the previous one) once the list re-rendered
                const successor = order[i + 1] ?? order[i - 1];
                useEditor.getState().removeItems([item.id]);
                if (successor) focusArrangeControl(successor, 'more');
              }}
              onHeight={(p) => commit(order, { id: item.id, h: Math.max(itemMinH(item, registryLookup), HEIGHT_PRESETS[p]) })}
              onProperties={() => {
                useEditor.getState().select([item.id]);
                onProperties(item.id);
              }}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function ArrangeRow({ item, h, hidden, first, last, onMove, onRemove, onHeight, onProperties }: { item: SectionItem; h: number; hidden: boolean; first: boolean; last: boolean; onMove: (dir: -1 | 1) => void; onRemove: () => void; onHeight: (p: HeightPreset) => void; onProperties: () => void }) {
  const [menu, setMenu] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const name = itemName(item);
  const def = item.kind === 'widget' ? getWidgetType(item.type) : undefined;
  const Icon = def?.icon;
  const sub = item.kind === 'group' ? t('Group · {n} widgets', { n: item.members.length }) : def ? t(def.name) : item.type;
  const preset = presetOf(h);
  return (
    // a hidden row keeps its text contrast; the state shows as an icon and a label (A11Y-10)
    <li data-cd-arrange={item.id} className="flex flex-col gap-2 rounded-[var(--cc-radius-lg)] bg-surface-1 px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--cc-line-1)]">
      <div className="flex items-center gap-2">
        <div className="flex flex-none flex-col">
          <Tip content={t('Move up')}>
            {/* aria-disabled keeps the button focusable after a move to the first place (A11Y-5) */}
            <button type="button" className="cc-iconbtn" data-cd-arrange-ctl="up" aria-label={t('Move ‘{name}’ up', { name })} aria-disabled={first || undefined} onClick={() => !first && onMove(-1)}>
              <ArrowUp aria-hidden />
            </button>
          </Tip>
          <Tip content={t('Move down')}>
            <button type="button" className="cc-iconbtn" data-cd-arrange-ctl="down" aria-label={t('Move ‘{name}’ down', { name })} aria-disabled={last || undefined} onClick={() => !last && onMove(1)}>
              <ArrowDown aria-hidden />
            </button>
          </Tip>
        </div>
        <span className={`flex size-8 flex-none items-center justify-center rounded-[var(--cc-radius-md)] bg-accent-bg text-accent ${hidden ? 'opacity-60' : ''}`} aria-hidden>
          {Icon ? <Icon className="size-4" /> : <SlidersHorizontal className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-fg-1">{name}</div>
          {hidden ? (
            <div className="flex items-center gap-1 truncate text-xs text-fg-2">
              <EyeOff className="size-3 flex-none" aria-hidden />
              {t('Hidden on Mobile')}
            </div>
          ) : (
            <div className="truncate text-xs text-fg-3">{sub}</div>
          )}
        </div>
        <button ref={moreRef} type="button" className="cc-iconbtn" data-cd-arrange-ctl="more" aria-label={t('More for ‘{name}’', { name })} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <Ellipsis aria-hidden />
        </button>
        <Menu
          open={menu}
          onClose={() => setMenu(false)}
          anchor={moreRef}
          label={t('More for ‘{name}’', { name })}
          placement="bottom-end"
          items={[
            { id: 'props', label: t('Properties'), icon: <SlidersHorizontal className="size-3.5" />, onSelect: onProperties },
            { kind: 'separator', id: 'sep' },
            { id: 'remove', label: t('Remove'), tone: 'danger', icon: <Trash2 className="size-3.5" />, onSelect: onRemove },
          ]}
        />
      </div>
      <div className="flex items-center justify-between gap-3 pl-9">
        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-3" id={`cd-h-${item.id}`}>
            {t('Height')}
          </span>
          <Segmented<HeightPreset | 'custom'>
            size="sm"
            label={t('Height of ‘{name}’', { name })}
            value={preset ?? 'custom'}
            options={(['S', 'M', 'L'] as HeightPreset[]).map((p) => ({ value: p, label: p, title: t('{n} rows', { n: HEIGHT_PRESETS[p] }) }))}
            onChange={(v) => v !== 'custom' && onHeight(v)}
          />
        </div>
        <Toggle checked={!hidden} onChange={(v) => useEditor.getState().setVisibility([item.id], 'mobile', v)} label={t('Visible')} />
      </div>
    </li>
  );
}
