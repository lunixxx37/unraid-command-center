// Design › Background › Placement: the interactive placement preview (spec §8.7 focal point). The image is drawn
// with the renderer's own layers (imageLayerStyle), in a box with the proportions of the canvas's image box (the
// whole sheet, or the viewport-sized layer when fixed), and tiles scaled by preview width / sheet width, so the crop
// and the tile density are the real ones. Without a canvas image box (not rendered yet) the box falls back to the
// ratio of a typical screen of the editor device (desktop 16 : 10, tablet 3 : 4, mobile 9 : 19.5). A 2D slider:
//   drag            the image follows the pointer (pointer capture; one drag = one undo step)
//   arrow keys      focal point ±1 %, Shift ±10 % (arrow right = X up, the crosshair moves right)
// The crosshair marks where the image's focal point sits in the box.
import { useEffect, useRef, useState, type CSSProperties, type RefObject, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '@/i18n';
import { BG_SCALE_VAR, effectiveZoom, imageFocus, imageLayerStyle } from '../../../render/style';
import type { Background, Design, Device } from '../../../model/types';
import { bgScaleOf, focusText, nextGesture, nudgeFocus, panFocus, type Focus, type PanGeometry } from '../../canvas/bgPosition';

type ImageBg = Extract<Background, { kind: 'image' }>;

/** Fallback box size of the preview per device (the ratio of a typical screen of that class). */
const BOX: Record<Device, CSSProperties> = {
  desktop: { width: '100%', aspectRatio: '16 / 10' },
  tablet: { width: '9rem', height: '12rem' },
  mobile: { width: `${Math.round(((14 * 9) / 19.5) * 100) / 100}rem`, height: '14rem' },
};

/** Height limit of the preview box: a tall sheet gets a narrow box rather than a very long one. */
const MAX_H_REM = 16;

interface Size {
  w: number;
  h: number;
}

const sameSize = (a: Size | null, b: Size | null) => a === b || (!!a && !!b && a.w === b.w && a.h === b.h);

/**
 * Size of the canvas's image box (.cd-bg-img in the editor sheet) in dashboard px at 100 % (CSS size divided by its
 * display factor, the editor zoom), or null when the canvas shows no image box. `key` re-queries the element when the
 * renderer may have replaced it (asset, fit, fixed).
 */
function useCanvasImageBox(key: string): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useEffect(() => {
    const el = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.cdc-device .cd-bg-img');
    if (!el) {
      setSize(null);
      return;
    }
    const update = () => {
      const k = bgScaleOf(el);
      const w = el.offsetWidth / k;
      const h = el.offsetHeight / k;
      const next = w > 0 && h > 0 ? { w, h } : null;
      setSize((p) => (sameSize(p, next) ? p : next));
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [key]);
  return size;
}

/** Rendered width of an element in CSS px (ResizeObserver; measured again when `sized` changes), 0 until measured. */
function useWidth(ref: RefObject<HTMLElement | null>, sized: unknown): number {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(el.offsetWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, sized]);
  return w;
}

export interface PlacementPreviewProps {
  bg: ImageBg;
  design: Design;
  device: Device;
  /** write a focal point; `coalesce` is one key per gesture (drag) or per input kind (keys) */
  onFocus: (f: Focus, coalesce: string) => void;
}

export function PlacementPreview({ bg, design, device, onFocus }: PlacementPreviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; start: Focus; geo: PanGeometry; key: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const focus = imageFocus(bg);
  const layer = imageLayerStyle(bg, design.roles.background);
  const v = focusText(focus);
  const sheet = useCanvasImageBox(`${device}|${bg.asset}|${bg.fit}|${bg.fixed ? 1 : 0}`);
  const width = useWidth(ref, sheet);
  // preview px per dashboard px: the tile size follows it (BG_SCALE_VAR), like the editor zoom on the canvas
  const scale = sheet && width > 0 ? width / sheet.w : 1;
  const boxStyle: CSSProperties = sheet
    ? { width: `min(100%, calc(${MAX_H_REM}rem * ${Math.round((sheet.w / sheet.h) * 10000) / 10000}))`, aspectRatio: `${Math.round(sheet.w)} / ${Math.round(sheet.h)}` }
    : BOX[device];

  const geometry = (el: HTMLElement): PanGeometry => {
    const r = el.getBoundingClientRect();
    const screen = el.offsetWidth > 0 && r.width > 0 ? r.width / el.offsetWidth : 1;
    return { box: { w: r.width, h: r.height }, image: { w: bg.width, h: bg.height }, fit: bg.fit, zoom: effectiveZoom(bg), scale: screen * scale };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events */
    }
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, start: focus, geo: geometry(e.currentTarget), key: `focus:${nextGesture()}` };
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const f = panFocus(d.start, e.clientX - d.x, e.clientY - d.y, d.geo);
    if (f.x !== focus.x || f.y !== focus.y) onFocus(f, d.key);
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const next = nudgeFocus(focus, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    if (next.x !== focus.x || next.y !== focus.y) onFocus(next, 'focus:keys');
  };

  return (
    <div className="flex justify-center rounded-[var(--cc-radius-md)] border border-line-1 bg-bg-2 p-2">
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        data-cc-keys=""
        aria-label={t('Focal point of the background image')}
        aria-roledescription={t('2D position')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(focus.x)}
        aria-valuetext={t('X {x} %, Y {y} %', v)}
        data-device={device}
        className={`relative touch-none select-none overflow-hidden rounded-[var(--cc-radius-sm)] outline-none focus-visible:ring-2 focus-visible:ring-accent ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        style={{ ...boxStyle, maxWidth: '100%', backgroundColor: design.roles.background, ...(scale !== 1 ? { [BG_SCALE_VAR]: String(scale) } : null) }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onKeyDown={onKeyDown}
      >
        {layer && (
          <div style={layer.box} aria-hidden>
            <div style={layer.image} />
            {layer.scrim && <div style={layer.scrim} />}
          </div>
        )}
        <span className="pointer-events-none absolute bottom-1.5 left-2 text-sm font-semibold" style={{ color: design.roles.text }} aria-hidden>
          Aa
        </span>
        <span className="pointer-events-none absolute -ml-2 -mt-2 size-4 rounded-full border-2 border-accent shadow-[0_0_0_1px_var(--cc-bg-0)]" style={{ left: `${focus.x}%`, top: `${focus.y}%` }} aria-hidden data-focus-mark="">
          <span className="absolute left-1/2 top-[-0.375rem] bottom-[-0.375rem] -ml-px w-0.5 bg-accent" />
          <span className="absolute top-1/2 left-[-0.375rem] right-[-0.375rem] -mt-px h-0.5 bg-accent" />
        </span>
      </div>
    </div>
  );
}
