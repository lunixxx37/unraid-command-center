// Blueprint thumbnail (spec §1 identity, §3.2): one rounded block per widget at its desktop position, drawn with the
// dashboard's own background, panel, border, primary and secondary colours. Plain elements – no canvas capture, no
// live data. Chart widgets carry a faint gradient, unavailable widgets are hatched, header-like widgets have no
// title stroke, unknown widget types are a dashed outline, groups show their owner bracket.
import { memo, useMemo, type CSSProperties } from 'react';
import { LayoutTemplate } from 'lucide-react';
import { effectiveLayout } from '../layout/derive';
import { normalizeColor, resolveColorValue } from '../model/color';
import type { DashboardDoc, Design, ItemId, WidgetItem } from '../model/types';
import { registryLookup } from '../render/context';
import { assetUrl, imageFocus, imageLayerStyle, type ImageBg } from '../render/style';
import { getWidgetType } from '../widgets/registry';

export type BlueprintSize = 'card' | 'template' | 'mini';
type BlockKind = 'panel' | 'chart' | 'na' | 'bare' | 'rule' | 'unknown' | 'group' | 'section';

interface Block {
  key: string;
  kind: BlockKind;
  /** alternate accent (secondary colour) */
  alt?: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Rows that fit the 16 : 9 box at natural proportions (desktop sheet of about 1280 px, 56 px rows plus gap). */
const NATURAL_ROWS = 11;
/** Height of a visible section header in rows. */
const SECTION_HEAD_ROWS = 0.5;
/** Gap between sections in rows. */
const SECTION_GAP_ROWS = 0.35;

const CHART_WORDS = /(^|[-.])(line|lines|chart|area|stacked|mirrored|history|timeline|bars|bar|sparkline|map|heat|histogram)([-.]|$)/;

function isChartWidget(w: WidgetItem): boolean {
  const def = getWidgetType(w.type);
  const variant = w.variant ?? def?.variants[0]?.value ?? '';
  if (CHART_WORDS.test(variant)) return true;
  // widgets whose only variant is a time series (e.g. Traffic History) are named after it
  return !w.variant && !!def && def.variants.length <= 1 && CHART_WORDS.test(w.type.replace(/^[a-z]+\./, ''));
}

function isBareWidget(w: WidgetItem): boolean {
  const def = getWidgetType(w.type);
  if (!def) return false;
  const variant = w.variant ?? def.variants[0]?.value ?? '';
  return typeof def.bare === 'function' ? def.bare(variant) : !!def.bare;
}

function widgetKind(w: WidgetItem, unavailable: ReadonlySet<ItemId> | undefined): BlockKind | null {
  if (w.type === 'gen.spacer') return null;
  if (w.type === 'gen.divider') return 'rule';
  if (!getWidgetType(w.type)) return 'unknown';
  if (unavailable?.has(w.id)) return 'na';
  if (isBareWidget(w)) return 'bare';
  return isChartWidget(w) ? 'chart' : 'panel';
}

/** Desktop blocks of a document in rows, sections stacked as on the sheet. */
function layoutBlocks(doc: DashboardDoc, unavailable: ReadonlySet<ItemId> | undefined): { blocks: Block[]; rows: number; cols: number } {
  const cols = doc.cols.desktop;
  const layout = effectiveLayout(doc, 'desktop', registryLookup);
  const blocks: Block[] = [];
  let y0 = 0;
  let charts = 0;
  let first = true;
  for (const section of doc.sections) {
    if (section.hiddenOn?.includes('desktop')) continue;
    const visible = section.items.filter((it) => {
      const e = layout[it.id];
      return e && !e.hidden;
    });
    if (!visible.length) continue;
    if (!first) y0 += SECTION_GAP_ROWS;
    first = false;
    if (section.headerStyle !== 'hidden' && section.title !== '') {
      blocks.push({ key: `h:${section.id}`, kind: 'section', x: 0, y: y0, w: cols, h: SECTION_HEAD_ROWS });
      y0 += SECTION_HEAD_ROWS;
    }
    let bottom = 0;
    for (const item of visible) {
      const e = layout[item.id];
      bottom = Math.max(bottom, e.y + e.h);
      if (item.kind === 'group') {
        blocks.push({ key: item.id, kind: 'group', x: e.x, y: y0 + e.y, w: e.w, h: e.h });
        // members are relative to the group's nested grid (its own w columns); the bracket takes a little height
        const inner = layout;
        const top = 0.25;
        let mBottom = 1;
        for (const m of item.members) {
          const me = inner[m.id];
          if (me && !me.hidden) mBottom = Math.max(mBottom, me.y + me.h);
        }
        const fy = (e.h - top) / mBottom;
        for (const m of item.members) {
          const me = inner[m.id];
          if (!me || me.hidden) continue;
          const kind = widgetKind(m, unavailable);
          if (!kind) continue;
          const alt = kind === 'chart' ? charts++ % 2 === 1 : false;
          blocks.push({ key: m.id, kind, alt, x: e.x + me.x, y: y0 + e.y + top + me.y * fy, w: me.w, h: me.h * fy });
        }
        continue;
      }
      const kind = widgetKind(item, unavailable);
      if (!kind) continue;
      const alt = kind === 'chart' ? charts++ % 2 === 1 : false;
      blocks.push({ key: item.id, kind, alt, x: e.x, y: y0 + e.y, w: e.w, h: e.h });
    }
    y0 += bottom;
  }
  return { blocks, rows: y0, cols };
}

/** CSS custom properties with the dashboard's own colours (fixed colours only; never app tokens). */
function blueprintVars(design: Design): CSSProperties {
  const roles = design.roles;
  const c = (v: unknown, fb: string) => resolveColorValue(v, roles) ?? normalizeColor(v) ?? fb;
  const bgSolid = c(roles.background, 'transparent');
  const panel = c(roles.panel, bgSolid);
  const border = c(roles.border, panel);
  const primary = c(roles.primary, border);
  const secondary = c(roles.secondary, primary);
  const text = c(roles.text, border);
  let bg = bgSolid;
  const b = design.background;
  if (b.kind === 'gradient') {
    const from = c(b.from, bgSolid);
    const to = c(b.to, bgSolid);
    const angle = Number.isFinite(b.angle) ? Math.round(b.angle) : 180;
    bg = `linear-gradient(${angle}deg, ${from}, ${to})`;
  }
  return {
    '--bp-bg': bg,
    '--bp-bg-solid': bgSolid,
    '--bp-panel': panel,
    '--bp-line': border,
    '--bp-acc': primary,
    '--bp-acc2': secondary,
    '--bp-text': text,
    '--bp-bracket': c(roles.accent, primary),
  } as CSSProperties;
}

const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

/**
 * Image layer of the thumbnail: the renderer's own image style (focal point, cover / contain zoom), so the miniature
 * shows the same crop. A tile at natural pixel size would be far too large in a thumbnail, so tile is drawn as a
 * cover crop around the focal point. Null for an invalid asset.
 */
function thumbImageStyle(bg: ImageBg): CSSProperties | null {
  if (bg.fit === 'tile') {
    const url = assetUrl(bg.asset);
    if (!url) return null;
    const { x, y } = imageFocus(bg);
    return { backgroundImage: `url("${url}")`, backgroundPosition: `${x}% ${y}%` };
  }
  return imageLayerStyle(bg)?.image ?? null;
}

export interface BlueprintProps {
  doc: DashboardDoc;
  /** widget ids whose data source is unavailable on this server (drawn hatched) */
  unavailable?: ReadonlySet<ItemId>;
  size?: BlueprintSize;
  className?: string;
}

/** Decorative miniature; the surrounding control carries the accessible name. */
export const Blueprint = memo(function Blueprint({ doc, unavailable, size = 'card', className = '' }: BlueprintProps) {
  const { blocks, rows, cols } = useMemo(() => layoutBlocks(doc, unavailable), [doc, unavailable]);
  const vars = useMemo(() => blueprintVars(doc.design), [doc.design]);
  const bg = doc.design.background;
  const image = bg.kind === 'image' ? thumbImageStyle(bg) : null;
  const dim = bg.kind === 'image' ? Math.min(90, Math.max(0, Number(bg.dim) || 0)) / 100 : 0;
  // natural proportions while the content fits the 16 : 9 box; taller dashboards are compressed vertically
  const denom = Math.max(rows, NATURAL_ROWS);
  return (
    <div className={`cd-bp ${className}`} data-size={size} style={vars} aria-hidden>
      {image && (
        <>
          <div className="cd-bp-img" style={image} />
          <div className="cd-bp-dim" style={{ opacity: dim }} />
        </>
      )}
      <div className="cd-bp-sheet">
        {blocks.map((b) => (
          <div key={b.key} className="cd-bp-cell" style={{ left: pct(b.x / cols), width: pct(b.w / cols), top: pct(b.y / denom), height: pct(b.h / denom) }}>
            <div className="cd-bp-b" data-k={b.kind} data-alt={b.alt ? '1' : undefined} />
          </div>
        ))}
      </div>
      {!blocks.length && size !== 'mini' && (
        <div className="cd-bp-empty">
          <LayoutTemplate className="size-5" strokeWidth={1.4} />
        </div>
      )}
    </div>
  );
});
