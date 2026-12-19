// Editor additions of a section header on the chrome layer (spec §5.5): a grip at the left (drag or arrow keys
// to reorder; other sections shift), "n widgets", and on hover a ⋯ menu (Rename, Add section above / below,
// Duplicate section, Collapse by default, Delete section …). The title is edited in place (double click or
// Rename). A section with widgets asks inline in its header before it is deleted; no modal.
// Sections without a header get a small tab above their grid while hovered or selected.

import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CopyPlus, Ellipsis, GripVertical, PanelTopClose, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { t, tn } from '@/i18n';
import { Button } from '@/components/ui/controls';
import { Menu, type MenuEntry } from '@/components/ui/Menu';
import { toast } from '@/components/ui/overlay';
import { LIMITS, type DashboardDoc, type Section, type SectionId } from '../../model/types';
import { countWidgets } from '../../model/traverse';
import * as ops from '../ops';
import { registryLookup, useEditor } from '../store';
import { sectionInsertIndex, type R } from './geometry';
import type { SectionRects } from './measure';
import { announce, useCanvasView } from './view';

// ---------------------------------------------------------------------------------------------------------------
// Section operations that combine several transforms into one undo step

/** Add an empty section at a position (0 = above the first section). Returns its id or null at the limit. */
export function addSectionAt(index: number): SectionId | null {
  const s = useEditor.getState();
  if (!s.doc) return null;
  if (index > 0) return s.addSection(s.doc.sections[Math.min(index, s.doc.sections.length) - 1]?.id) || null;
  const r = ops.addSection(s.doc);
  if (!r) {
    toast({ tone: 'warn', title: t('A dashboard can hold up to {n} sections.', { n: LIMITS.sectionsPerDashboard }) });
    return null;
  }
  const next = ops.moveSection(r.doc, r.id, 0);
  s.apply(t('Add section'), () => next, { select: [] });
  useEditor.getState().select([], { section: r.id });
  return r.id;
}

/** Duplicate a section with its widgets (new ids, same arrangement), inserted below it. */
export function duplicateSection(id: SectionId): SectionId | null {
  const s = useEditor.getState();
  const doc = s.doc;
  const sec = doc?.sections.find((x) => x.id === id);
  if (!doc || !sec) return null;
  const r = ops.addSection(doc, id);
  if (!r) {
    toast({ tone: 'warn', title: t('A dashboard can hold up to {n} sections.', { n: LIMITS.sectionsPerDashboard }) });
    return null;
  }
  let next = ops.updateSection(r.doc, r.id, {
    title: sec.title,
    headerStyle: sec.headerStyle,
    collapsible: sec.collapsible,
    collapsedByDefault: sec.collapsedByDefault,
    background: sec.background,
    hiddenOn: sec.hiddenOn ? [...sec.hiddenOn] : undefined,
  });
  let ids: string[] = [];
  if (sec.items.length) {
    const clip = ops.copyItems(doc, sec.items.map((it) => it.id), registryLookup);
    const pasted = clip ? ops.pasteItems(next, clip, r.id, { lookup: registryLookup, device: s.device }) : null;
    if (!pasted) {
      toast({ tone: 'warn', title: t('A dashboard can hold up to 60 widgets.') });
      return null;
    }
    next = pasted.doc;
    ids = pasted.ids;
  }
  s.apply(t('Duplicate section'), () => next, { select: ids });
  if (ids.length) useCanvasView.setState({ localFlash: { ids, at: Date.now() } });
  else useEditor.getState().select([], { section: r.id });
  return r.id;
}

/** Add a widget of `type` in a new section after `after` (null = above the first one): one undo step. */
export function addWidgetInNewSection(type: string, after: SectionId | null): void {
  const s = useEditor.getState();
  const doc = s.doc;
  if (!doc) return;
  if (countWidgets(doc) >= LIMITS.widgetsPerDashboard) {
    toast({ tone: 'warn', title: t('A dashboard can hold up to 60 widgets.') });
    return;
  }
  const r = ops.addSection(doc, after ?? undefined);
  if (!r) {
    toast({ tone: 'warn', title: t('A dashboard can hold up to {n} sections.', { n: LIMITS.sectionsPerDashboard }) });
    return;
  }
  const placed = after ? r.doc : ops.moveSection(r.doc, r.id, 0);
  const a = ops.addWidget(placed, type, { section: r.id }, { lookup: registryLookup, device: s.device });
  if (!a) return;
  s.apply(t('Add widget in a new section'), () => a.doc, { select: [a.id] });
  useCanvasView.setState({ localFlash: { ids: [a.id], at: Date.now() } });
  if (countWidgets(doc) + 1 === LIMITS.widgetsNotice) toast({ tone: 'info', title: t('Many live widgets can slow down older devices.') });
}

// ---------------------------------------------------------------------------------------------------------------

function widgetCount(sec: Section): number {
  return sec.items.reduce((n, it) => n + (it.kind === 'group' ? it.members.length : 1), 0);
}

export interface SectionChromeProps {
  rects: SectionRects;
  all: readonly SectionRects[];
  section: Section;
  doc: DashboardDoc;
  index: number;
  hovered: boolean;
  selected: boolean;
  /** content element (pointer → content coordinates for the reorder drag) */
  contentEl: () => HTMLElement | null;
  /** insertion line while the section is dragged (content y), or null */
  onInsertion: (line: { y: number } | null) => void;
}

export function SectionChrome({ rects, all, section, doc, index, hovered, selected, contentEl, onInsertion }: SectionChromeProps) {
  const renaming = useCanvasView((s) => s.renaming === section.id);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [dragging, setDragging] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ startY: number; moved: boolean; pointer: number } | null>(null);
  const count = widgetCount(section);
  const total = doc.sections.length;
  const title = section.title?.trim() || '';
  const label = title || t('Section {n}', { n: index + 1 });

  useEffect(() => {
    if (confirm) cancelRef.current?.focus({ preventScroll: true });
  }, [confirm]);

  const items = useMemo<MenuEntry[]>(() => {
    const s = useEditor.getState();
    return [
      { id: 'rename', label: t('Rename'), icon: <Pencil />, hint: 'F2', onSelect: () => useCanvasView.setState({ renaming: section.id }) },
      { id: 'above', label: t('Add section above'), icon: <Plus />, onSelect: () => addSectionAt(index) },
      { id: 'below', label: t('Add section below'), icon: <Plus />, onSelect: () => s.addSection(section.id) },
      { id: 'dup', label: t('Duplicate section'), icon: <CopyPlus />, onSelect: () => duplicateSection(section.id) },
      {
        id: 'collapse',
        label: t('Collapse by default'),
        icon: <PanelTopClose />,
        checked: !!section.collapsedByDefault,
        disabled: section.headerStyle === 'hidden',
        onSelect: () => s.updateSection(section.id, section.collapsedByDefault ? { collapsedByDefault: false } : { collapsible: true, collapsedByDefault: true }),
      },
      { kind: 'separator', id: 'sep' },
      {
        id: 'delete',
        label: t('Delete section …'),
        icon: <Trash2 />,
        tone: 'danger',
        disabled: total <= 1,
        onSelect: () => {
          if (count === 0) {
            s.removeSection(section.id, false);
            announce(t('Section deleted.'));
          } else setConfirm(true);
        },
      },
    ];
  }, [section, index, total, count]);

  // ---- reorder by dragging the grip -------------------------------------------------------------------
  const toContentY = (clientY: number) => {
    const c = contentEl();
    return c ? clientY - c.getBoundingClientRect().top : clientY;
  };
  const lineFor = (idx: number): number => {
    const rs = all.map((x) => x.section);
    if (!rs.length) return 0;
    if (idx <= 0) return rs[0].y - 6;
    if (idx >= rs.length) return rs[rs.length - 1].y + rs[rs.length - 1].h + 6;
    return (rs[idx - 1].y + rs[idx - 1].h + rs[idx].y) / 2;
  };
  const targetIndex = (clientY: number) => {
    const order = all.map((x) => x.id);
    const from = order.indexOf(section.id);
    const i = sectionInsertIndex(toContentY(clientY), all.map((x) => x.section));
    return { i, to: i > from ? i - 1 : i, from };
  };
  const onGripDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, moved: false, pointer: e.pointerId };
  };
  const onGripMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.moved && Math.abs(e.clientY - d.startY) < 4) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    const { i } = targetIndex(e.clientY);
    onInsertion({ y: lineFor(i) });
  };
  const onGripUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    onInsertion(null);
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.moved) {
      useEditor.getState().select([], { section: section.id });
      return;
    }
    const { to, from } = targetIndex(e.clientY);
    if (to !== from && from >= 0) {
      useEditor.getState().moveSection(section.id, to);
      announce(t('Moved section to position {n}.', { n: to + 1 }));
    }
  };
  const onGripKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    e.stopPropagation();
    const to = index + (e.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= total) return;
    useEditor.getState().moveSection(section.id, to);
    announce(t('Moved section to position {n}.', { n: to + 1 }));
    // the grip re-mounts at the new place; keep focus on it
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-cdc-sgrip="${section.id}"]`)?.focus({ preventScroll: true }));
  };

  const grip = (style?: React.CSSProperties) => (
    <button
      type="button"
      className="cdc-sgrip cdc-ui"
      style={style}
      data-cdc-ui=""
      data-cdc-sgrip={section.id}
      data-cdc-section={section.id}
      data-cc-keys=""
      data-on={dragging ? '1' : undefined}
      aria-label={t('Move section ‘{name}’. Arrow keys move it up or down.', { name: label })}
      title={t('Drag to reorder')}
      onPointerDown={onGripDown}
      onPointerMove={onGripMove}
      onPointerUp={onGripUp}
      onPointerCancel={onGripUp}
      onKeyDown={onGripKey}
    >
      <GripVertical aria-hidden />
    </button>
  );

  const showMore = hovered || selected || menuOpen || confirm;
  const head = rects.header;
  const anchorX = head ? head.x : rects.grid.x;
  const nodes: React.ReactNode[] = [];

  if (renaming) {
    const box: R = head
      ? { x: rects.title ? rects.title.x - 4 : head.x + 10, y: head.y + head.h / 2 - 13, w: Math.max(200, (rects.title?.w ?? 0) + 40), h: 26 }
      : { x: rects.grid.x, y: rects.grid.y - 32, w: 220, h: 26 };
    nodes.push(<RenameField key="rename" box={box} section={section} />);
  }

  if (head) {
    nodes.push(<Fragment key="grip">{grip({ left: head.x - 26, top: head.y + head.h / 2 - 11 })}</Fragment>);
    const countX = (rects.title && !renaming ? rects.title.x + rects.title.w : head.x + 6) + 8;
    if (!renaming)
      nodes.push(
        <span key="count" className="cdc-scount" style={{ left: countX, top: head.y + head.h / 2 - 9 }}>
          {tn(count, '{n} widget', '{n} widgets')}
        </span>,
      );
    if (showMore && !confirm)
      nodes.push(
        <button
          key="more"
          ref={moreRef}
          type="button"
          className="cdc-smore cdc-ui"
          data-cdc-ui=""
          data-cdc-section={section.id}
          style={{ left: head.x + head.w - 26 - (rects.chevron ? 24 : 0), top: head.y + head.h / 2 - 11 }}
          aria-label={t('Section actions for ‘{name}’', { name: label })}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <Ellipsis aria-hidden />
        </button>,
      );
  } else if (showMore || dragging) {
    nodes.push(
      <div key="tab" className="cdc-stab cdc-ui" data-cdc-ui="" data-cdc-section={section.id} style={{ left: rects.grid.x, top: rects.grid.y - 30 }}>
        {grip()}
        <span className="cdc-stab-label">{label}</span>
        <span aria-hidden>·</span>
        <span>{tn(count, '{n} widget', '{n} widgets')}</span>
        {!confirm && (
          <button ref={moreRef} type="button" className="cdc-smore" aria-label={t('Section actions for ‘{name}’', { name: label })} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
            <Ellipsis aria-hidden />
          </button>
        )}
      </div>,
    );
  }

  if (confirm) {
    const y = head ? head.y + head.h / 2 - 16 : rects.grid.y - 36;
    nodes.push(
      <div
        key="confirm"
        className="cdc-sdel cdc-ui"
        data-cdc-ui=""
        role="alertdialog"
        aria-label={t('Delete section')}
        style={{ left: anchorX, top: y }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setConfirm(false);
          }
        }}
      >
        <TriangleAlert aria-hidden />
        <span className="cdc-sdel-text">{tn(count, 'Delete section and its {n} widget?', 'Delete section and its {n} widgets?')}</span>
        <Button
          size="sm"
          variant="danger"
          onClick={() => {
            setConfirm(false);
            useEditor.getState().removeSection(section.id, false);
            announce(t('Section deleted.'));
          }}
        >
          {t('Delete')}
        </Button>
        <Button
          size="sm"
          onClick={() => {
            setConfirm(false);
            useEditor.getState().removeSection(section.id, true);
            announce(t('Section deleted. Its widgets moved up.'));
          }}
        >
          {t('Keep widgets')}
        </Button>
        <Button ref={cancelRef} size="sm" variant="tertiary" onClick={() => setConfirm(false)}>
          {t('Cancel')}
        </Button>
      </div>,
    );
  }

  return (
    <>
      {nodes}
      <Menu open={menuOpen} onClose={() => setMenuOpen(false)} anchor={moreRef} items={items} label={t('Section actions for ‘{name}’', { name: label })} placement="bottom-end" width="14rem" />
    </>
  );
}

function RenameField({ box, section }: { box: R; section: Section }) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(section.title ?? '');
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    useCanvasView.setState({ renaming: null });
    if (!commit) return;
    const v = value.trim().slice(0, LIMITS.titleChars);
    const next = v ? v : null;
    if (next !== (section.title ?? null)) useEditor.getState().updateSection(section.id, { title: next });
  };
  return (
    <input
      ref={ref}
      className="cdc-sname cdc-ui"
      data-cdc-ui=""
      style={{ left: box.x, top: box.y, width: box.w }}
      value={value}
      maxLength={LIMITS.titleChars}
      aria-label={t('Section title')}
      placeholder={t('Section title')}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}

/** "Add section" below the last section (§5.5). */
export function AddSectionButton({ x, y }: { x: number; y: number }) {
  return (
    <span className="cdc-ui" data-cdc-ui="" style={{ left: x, top: y, transform: 'translateX(-50%)' }}>
      <Button size="sm" variant="tertiary" icon={<Plus aria-hidden />} onClick={() => useEditor.getState().addSection()}>
        {t('Add section')}
      </Button>
    </span>
  );
}

