// Live preview popover of a library tile (spec §5.3 "Hover / focus"): opens 400 ms after hover or keyboard
// focus to the right of the library. The card is app chrome; the widget inside sits in its own themed root with
// the dashboard's design (§6.2), rendered at its default size with live data and scaled to fit. Unavailable types
// show the reason and "Instead" instead of a preview. Purely descriptive (role tooltip): it takes no focus and
// no pointer events, Esc closes it.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { CircleSlash } from 'lucide-react';
import { t } from '@/i18n';
import { registerPopover } from '@/components/ui/overlay';
import { useSources } from '../../data/sources';
import { newWidget } from '../../model/defaults';
import { DEVICE_EDITOR_WIDTH, type Design } from '../../model/types';
import { ThemeRoot, WidgetFrame, colWidth, designPx, useRemMetrics } from '../../render';
import { getWidgetType, widgetTypeDefaults } from '../../widgets/registry';
import type { Availability, WidgetType } from '../../widgets/types';
import { categoryLabel, intervalText, isUnavailableTile, reasonText, sourceStateText, tileState } from './catalog';

const CARD_W = 320; // px, spec §5.3
const STAGE_W = CARD_W - 2 * 12 - 2 * 10; // card padding and stage padding
const STAGE_MAX_H = 210;
const MARGIN = 8;

export interface WidgetPreviewProps {
  id: string;
  def: WidgetType;
  availability: Availability | undefined;
  /** the tile the preview describes */
  anchor: HTMLElement;
  /** the library panel: the card opens to its right */
  panel: HTMLElement | null;
  design: Design;
  size: { w: number; h: number };
  onClose: () => void;
}

export function WidgetPreview({ id, def, availability, anchor, panel, design, size, onClose }: WidgetPreviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // position next to the panel, aligned with the tile; above / below the tile when there is no room (bottom sheet)
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    const r = anchor.getBoundingClientRect();
    const p = (panel ?? anchor).getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const h = card.offsetHeight;
    let left: number;
    let top: number;
    if (p.right + MARGIN + CARD_W <= vw - MARGIN) {
      left = p.right + MARGIN;
      top = Math.min(Math.max(MARGIN, r.top - 8), Math.max(MARGIN, vh - h - MARGIN));
    } else {
      left = Math.min(Math.max(MARGIN, r.left), Math.max(MARGIN, vw - CARD_W - MARGIN));
      top = r.top - h - MARGIN >= MARGIN ? r.top - h - MARGIN : Math.min(r.bottom + MARGIN, Math.max(MARGIN, vh - h - MARGIN));
    }
    setPos({ left, top });
  }, [anchor, panel, def.type, availability?.state]);

  // Esc closes it first (it is the innermost overlay while open)
  useEffect(() => {
    const layer = registerPopover();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !layer.isTop()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      closeRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      layer.release();
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);

  const state = tileState(availability);
  const na = isUnavailableTile(state);
  const { byId } = useSources();
  const src = def.sources[0] ? byId.get(def.sources[0]) : undefined;
  const interval = state === 'available' || state === 'limited' ? intervalText(src?.intervalMs ?? def.intervalMs) : null;
  const Icon = def.icon;
  const insteadDef = availability?.instead ? getWidgetType(availability.instead) : undefined;
  const reason = reasonText(availability);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className="cc-popover cd-lib-preview"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', width: CARD_W }}
    >
      <div className="cd-lib-preview-head">
        <Icon className="size-3.5 flex-none text-fg-3" aria-hidden />
        <span className="cd-lib-preview-name">{t(def.name)}</span>
        <span className="label-micro ml-auto">{categoryLabel(def.category)}</span>
      </div>

      {na ? (
        <div className="cd-lib-preview-na hatch" role="note">
          <CircleSlash className="size-4 flex-none text-fg-3" aria-hidden />
          <div className="min-w-0">
            <div className="text-xs font-medium text-fg-1">{state === 'not-collected' ? t('Not collected yet') : t('Data source not provided')}</div>
            {reason && <p className="mt-0.5 text-xs text-fg-2">{reason}</p>}
            {insteadDef && (
              <p className="mt-1 text-xs text-fg-3">
                {t('Instead')}: <span className="text-fg-2">{t(insteadDef.name)}</span>
              </p>
            )}
          </div>
        </div>
      ) : (
        <PreviewStage def={def} design={design} />
      )}

      <p className="cd-lib-preview-desc">{t(def.description)}</p>

      <dl className="cd-lib-preview-facts">
        <dt>{t('Default size')}</dt>
        <dd className="num">
          {size.w} × {size.h}
        </dd>
        <dt>{t('Minimum')}</dt>
        <dd className="num">
          {def.size.minW} × {def.size.minH}
        </dd>
        {def.sources.length > 0 && (
          <>
            <dt>{t('Source')}</dt>
            <dd>
              {t(def.sourceLabel)}
              <span className="text-fg-3">
                {' · '}
                {sourceStateText(na ? 'unavailable' : src?.state)}
                {interval && ` · ${interval}`}
              </span>
            </dd>
          </>
        )}
        {state === 'limited' && (availability?.pill || reason) && (
          <>
            <dt>{t('Limited')}</dt>
            <dd>{availability?.pill ? t(availability.pill) : reason}</dd>
          </>
        )}
      </dl>

      {def.variants.length > 1 && (
        <div className="cd-lib-preview-variants" aria-label={t('Variants')}>
          {def.variants.map((v, i) => (
            <span key={v.value} className="cd-lib-variant" data-default={i === 0 ? '1' : undefined}>
              {t(v.label)}
            </span>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** The real widget at its default size in a themed root, scaled down to the card. */
function PreviewStage({ def, design }: { def: WidgetType; design: Design }) {
  const m = useRemMetrics();
  const size = def.size; // catalogue size in 12 columns
  // one probe item per type: settings = type defaults, first variant
  const item = useMemo(() => newWidget(def.type, { settings: widgetTypeDefaults(def.type)?.settings ?? {} }), [def.type]);
  const gap = designPx(design.gap, m);
  const outer = designPx(design.outer, m);
  // the editor sheet at 100 %: the canvas and view mode no longer apply the size scale (only presentation does),
  // so the preview shows the proportions the widget gets when it is dropped on the canvas (R5)
  const sheet = DEVICE_EDITOR_WIDTH.desktop - 2 * outer;
  const col = colWidth(sheet, 12, gap);
  const row = m.rowRem * m.rem;
  const w = Math.max(1, size.w * col + (size.w - 1) * gap);
  const h = Math.max(1, size.h * row + (size.h - 1) * gap);
  const z = Math.min(1, STAGE_W / w, STAGE_MAX_H / h);
  const box: CSSProperties = { width: w * z, height: h * z };
  const inner: CSSProperties = { width: w, height: h, transform: `scale(${z})` };
  const frameSize = useMemo(() => ({ w: size.w, h: size.h, cols: 12 }), [size.w, size.h]);
  return (
    <ThemeRoot design={design} background={false} mode="thumbnail" className="cd-lib-preview-stage">
      <div className="cd-lib-preview-box" style={box}>
        <div className="cd-lib-preview-inner" style={inner}>
          <WidgetFrame item={item} size={frameSize} mode="thumbnail" device="desktop" />
        </div>
      </div>
    </ThemeRoot>
  );
}
