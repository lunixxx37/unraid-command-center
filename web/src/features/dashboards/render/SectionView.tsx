// Section (spec §5.5): a full-width band with an optional header (Rule, Plain, Hidden), its own grid, an
// optional background (panel or colour, then it gets the panel padding and the dashboard radius) and
// collapsing per viewer. Collapsed state is per viewer (localStorage), never part of the design; "Collapse by
// default" sets the initial state. The editor renders sections expanded and adds its own header chrome.
import { memo, useCallback, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { t, tn } from '@/i18n';
import type { LayoutEntry, Section, SectionItem } from '../model/types';
import type { RenderContextValue } from './context';
import { GroupView } from './GroupView';
import { ItemShell } from './ItemShell';
import { ItemsGrid } from './ItemsGrid';
import { colWidth } from './metrics';
import { cssColor } from './style';
import { WidgetFrame } from './WidgetFrame';

const COLLAPSE_KEY = 'ucc.cd.collapsed.';

function readCollapsed(id: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(COLLAPSE_KEY + id);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function writeCollapsed(id: string, v: boolean, byDefault: boolean) {
  try {
    if (v === byDefault) localStorage.removeItem(COLLAPSE_KEY + id);
    else localStorage.setItem(COLLAPSE_KEY + id, v ? '1' : '0');
  } catch {
    /* storage unavailable: state lives for this visit only */
  }
}

/** Number of widgets in a list of section items (group members count). */
function widgetCount(items: readonly SectionItem[]): number {
  return items.reduce((n, it) => n + (it.kind === 'group' ? it.members.length : 1), 0);
}

export interface SectionViewProps {
  ctx: RenderContextValue;
  section: Section;
  layout: Record<string, LayoutEntry>;
  cols: number;
  /** content width of the sheet in px (the section subtracts its own padding) */
  width: number;
  /** px of --cc-panel-pad (sections with a background) */
  panelPadPx: number;
  /** section is hidden on this device and only shown because "Show hidden as outlines" is on (editor) */
  hiddenOnDevice?: boolean;
}

export const SectionView = memo(function SectionView({ ctx, section, layout, cols, width, panelPadPx, hiddenOnDevice }: SectionViewProps) {
  const editing = ctx.mode === 'edit';
  const byDefault = !!section.collapsible && !!section.collapsedByDefault;
  const [collapsedState, setCollapsedState] = useState(() => (section.collapsible ? readCollapsed(section.id, byDefault) : false));
  const canToggle = !!section.collapsible && section.headerStyle !== 'hidden' && ctx.flags.interactive && !editing;
  const collapsed = !!section.collapsible && section.headerStyle !== 'hidden' && !editing && collapsedState;
  const toggle = useCallback(() => {
    setCollapsedState((c) => {
      writeCollapsed(section.id, !c, byDefault);
      return !c;
    });
  }, [section.id, byDefault]);

  const bg = section.background && section.background !== 'none' ? (section.background === 'panel' ? 'var(--cc-surface-1)' : cssColor(section.background)) : null;
  const gridW = Math.max(0, width - (bg ? 2 * panelPadPx : 0));
  const colPx = colWidth(gridW, cols, ctx.gapPx);
  const style = useMemo(() => (bg ? ({ ['--cd-sec-bg' as string]: bg } as React.CSSProperties) : undefined), [bg]);
  const visibleCount = useMemo(() => widgetCount(section.items.filter((it) => layout[it.id] && !layout[it.id].hidden)), [section.items, layout]);

  /** a group cannot become lower than its content (§5.5) */
  const minHeightOf = useCallback(
    (it: SectionItem) => {
      if (it.kind !== 'group') return 1;
      let h = 1;
      for (const m of it.members) {
        const e = layout[m.id];
        if (e && !e.hidden) h = Math.max(h, e.y + e.h);
      }
      return h;
    },
    [layout],
  );

  const renderItem = useCallback(
    (it: SectionItem, e: LayoutEntry) =>
      it.kind === 'group' ? (
        <ItemShell id={it.id} kind="group" ctx={ctx} entry={e}>
          <GroupView ctx={ctx} sectionId={section.id} group={it} entry={e} layout={layout} colPx={colPx} />
        </ItemShell>
      ) : (
        <ItemShell id={it.id} kind="widget" ctx={ctx} entry={e} locked={it.locked}>
          <WidgetFrame item={it} size={{ w: e.w, h: e.h, cols }} mode={ctx.mode} device={ctx.device} range={ctx.range} />
        </ItemShell>
      ),
    [ctx, section.id, layout, colPx, cols],
  );

  const register = ctx.registerSectionEl;
  const wrapRef = useCallback((el: HTMLDivElement | null) => register?.(section.id, el), [register, section.id]);

  const title = section.title ? section.title : null;
  const showHeader = section.headerStyle !== 'hidden';

  return (
    <section className="cd-section" data-cd-section={section.id} data-cd-bg={bg ? '1' : undefined} data-cd-collapsed={collapsed ? '1' : undefined} data-cd-hidden={hiddenOnDevice ? '1' : undefined} style={style} aria-label={title ?? undefined}>
      {showHeader && (
        <header className="cd-sec-head" data-style={section.headerStyle}>
          <i className="cd-sec-marker" aria-hidden />
          {title && <h2 className="cd-sec-title">{title}</h2>}
          <span className="cd-sec-fill" aria-hidden>
            {section.headerStyle === 'rule' && <i className="cd-sec-rule" />}
          </span>
          {collapsed && <span className="cd-sec-count">{tn(visibleCount, '{n} widget hidden', '{n} widgets hidden')}</span>}
          {canToggle && (
            <button type="button" className="cc-iconbtn cd-sec-toggle cd-nodrag" aria-expanded={!collapsed} aria-label={collapsed ? t('Expand section') : t('Collapse section')} onClick={toggle}>
              <ChevronDown aria-hidden />
            </button>
          )}
          {section.collapsible && !canToggle && showHeader && editing && <ChevronDown className="cd-sec-chevron" aria-hidden />}
        </header>
      )}
      {!collapsed && (
        <ItemsGrid
          ctx={ctx}
          sectionId={section.id}
          groupId={null}
          items={section.items}
          layout={layout}
          cols={cols}
          width={gridW}
          rowHeight={ctx.rowPx}
          editable={editing && !!ctx.edit}
          renderItem={renderItem}
          minHeightOf={minHeightOf}
          wrapRef={wrapRef}
          empty={editing ? <span>{t('Empty section · drop a widget here')}</span> : undefined}
        />
      )}
    </section>
  );
});
