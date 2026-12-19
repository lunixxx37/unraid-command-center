// Measured rectangles for the chrome layer (spec §5.4.3). Positions come from getBoundingClientRect() of the
// registered item wrappers and section grids relative to the canvas content element, which scrolls with the
// stage, so scrolling needs no re-measure. Re-measured on layout change, zoom change, stage / sheet resize
// (ResizeObserver) and on every animation frame while a drag, resize or settle animation is running.
// An external store (subscribe / getSnapshot) so only the chrome layer re-renders per frame.

import type { ItemId, SectionId } from '../../model/types';
import { relRect, sameRect, type R } from './geometry';

export interface SectionRects {
  id: SectionId;
  /** the section element (header + grid) */
  section: R;
  /** the section grid (.cd-grid-wrap) */
  grid: R;
  header: R | null;
  title: R | null;
  /** header has a collapse chevron at its right end */
  chevron: boolean;
}

export interface MeasureSnapshot {
  v: number;
  items: ReadonlyMap<ItemId, R>;
  sections: readonly SectionRects[];
  /** nested grids of groups (group id → grid rect) */
  groupGrids: ReadonlyMap<ItemId, R>;
  sheet: R | null;
  /** invisible grid-library placeholder (drop target), with the grid it belongs to (section or group id) */
  placeholder: { rect: R; grid: string } | null;
  /** grid item being dragged / resized right now (outer element, follows the pointer) */
  dragging: { rect: R; id: ItemId | null } | null;
  /** visible part of the stage in content coordinates */
  view: { left: number; top: number; width: number; height: number };
}

const EMPTY: MeasureSnapshot = {
  v: 0,
  items: new Map(),
  sections: [],
  groupGrids: new Map(),
  sheet: null,
  placeholder: null,
  dragging: null,
  view: { left: 0, top: 0, width: 0, height: 0 },
};

export class CanvasMeasure {
  private items = new Map<ItemId, HTMLElement>();
  private sections = new Map<SectionId, HTMLElement>();
  private listeners = new Set<() => void>();
  private snap: MeasureSnapshot = EMPTY;
  private frame = 0;
  private loopUntil = 0;
  private ro: ResizeObserver | null = null;
  content: HTMLElement | null = null;
  stage: HTMLElement | null = null;

  constructor() {
    if (typeof ResizeObserver !== 'undefined') this.ro = new ResizeObserver(() => this.schedule());
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = () => this.snap;

  setItem(id: ItemId, el: HTMLElement | null) {
    const prev = this.items.get(id);
    if (prev && prev !== el) this.ro?.unobserve(prev);
    if (el) {
      this.items.set(id, el);
      this.ro?.observe(el);
    } else this.items.delete(id);
    this.schedule();
  }

  setSection(id: SectionId, el: HTMLElement | null) {
    const prev = this.sections.get(id);
    if (prev && prev !== el) this.ro?.unobserve(prev);
    if (el) {
      this.sections.set(id, el);
      this.ro?.observe(el);
    } else this.sections.delete(id);
    this.schedule();
  }

  observe(el: Element | null) {
    if (el) this.ro?.observe(el);
  }

  item(id: ItemId): HTMLElement | null {
    return this.items.get(id) ?? null;
  }

  forEachItem(fn: (id: ItemId, el: HTMLElement) => void) {
    for (const [id, el] of this.items) if (el.isConnected) fn(id, el);
  }

  /** Measure on the next animation frame. */
  schedule() {
    if (this.frame || typeof requestAnimationFrame === 'undefined') return;
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Measure on every frame for `ms` (drag, resize, the grid library's 160 ms give-way transition). */
  run(ms: number) {
    this.loopUntil = Math.max(this.loopUntil, performance.now() + ms);
    this.schedule();
  }

  /** Measure now (synchronously). */
  flush() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.measure();
  }

  dispose() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.ro?.disconnect();
    this.listeners.clear();
  }

  private tick = () => {
    this.frame = 0;
    this.measure();
    if (performance.now() < this.loopUntil) this.frame = requestAnimationFrame(this.tick);
  };

  private measure() {
    const content = this.content;
    if (!content || !content.isConnected) return;
    const base = content.getBoundingClientRect();
    const items = new Map<ItemId, R>();
    for (const [id, el] of this.items) {
      if (!el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      items.set(id, relRect(r, base));
    }
    const sections: SectionRects[] = [];
    for (const [id, grid] of this.sections) {
      if (!grid.isConnected) continue;
      const sec = grid.closest<HTMLElement>('.cd-section');
      const header = sec?.querySelector<HTMLElement>(':scope > .cd-sec-head') ?? null;
      const title = header?.querySelector<HTMLElement>('.cd-sec-title') ?? null;
      sections.push({
        id,
        section: relRect((sec ?? grid).getBoundingClientRect(), base),
        grid: relRect(grid.getBoundingClientRect(), base),
        header: header ? relRect(header.getBoundingClientRect(), base) : null,
        title: title ? relRect(title.getBoundingClientRect(), base) : null,
        chevron: !!header?.querySelector('.cd-sec-toggle, .cd-sec-chevron'),
      });
    }
    sections.sort((a, b) => a.section.y - b.section.y);
    const groupGrids = new Map<ItemId, R>();
    content.querySelectorAll<HTMLElement>('.cd-grid-wrap.cd-group-grid[data-cd-grid]').forEach((el) => {
      const id = el.dataset.cdGrid;
      if (id) groupGrids.set(id, relRect(el.getBoundingClientRect(), base));
    });
    const root = content.querySelector<HTMLElement>('.cd-root');
    const sheet = root ? relRect(root.getBoundingClientRect(), base) : null;
    const ph = content.querySelector<HTMLElement>('.react-grid-placeholder[data-cd-placeholder]');
    const phRect = ph ? relRect(ph.getBoundingClientRect(), base) : null;
    const placeholder = ph && phRect && phRect.w > 0 ? { rect: phRect, grid: ph.dataset.cdPlaceholder ?? '' } : null;
    const dEl = content.querySelector<HTMLElement>('.react-grid-item.react-draggable-dragging, .react-grid-item.resizing');
    const dragging = dEl
      ? { rect: relRect(dEl.getBoundingClientRect(), base), id: dEl.querySelector<HTMLElement>(':scope > .cd-item-inner')?.dataset.cdId ?? null }
      : null;
    const st = this.stage;
    const view = st ? { left: st.scrollLeft, top: st.scrollTop, width: st.clientWidth, height: st.clientHeight } : EMPTY.view;

    const prev = this.snap;
    if (
      prev !== EMPTY &&
      sameItems(prev.items, items) &&
      sameSections(prev.sections, sections) &&
      sameItems(prev.groupGrids, groupGrids) &&
      sameRect(prev.sheet, sheet) &&
      sameRect(prev.placeholder?.rect, placeholder?.rect) &&
      prev.placeholder?.grid === placeholder?.grid &&
      sameRect(prev.dragging?.rect, dragging?.rect) &&
      prev.dragging?.id === dragging?.id &&
      prev.view.left === view.left &&
      prev.view.top === view.top &&
      prev.view.width === view.width &&
      prev.view.height === view.height
    )
      return;
    this.snap = { v: prev.v + 1, items, sections, groupGrids, sheet, placeholder, dragging, view };
    for (const l of this.listeners) l();
  }
}

function sameItems(a: ReadonlyMap<string, R>, b: ReadonlyMap<string, R>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, r] of a) if (!sameRect(r, b.get(k))) return false;
  return true;
}

function sameSections(a: readonly SectionRects[], b: readonly SectionRects[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((s, i) => {
    const o = b[i];
    return s.id === o.id && s.chevron === o.chevron && sameRect(s.section, o.section) && sameRect(s.grid, o.grid) && sameRect(s.header, o.header) && sameRect(s.title, o.title);
  });
}
