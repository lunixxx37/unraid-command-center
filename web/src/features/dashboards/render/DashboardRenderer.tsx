// The one renderer of a dashboard (spec §6.1): editor canvas, Preview, view mode, presentation, version preview.
// Theme scope through ThemeRoot (§6.2). Size and zoom (§6.3, V1 fallback, binding since browser QA): CSS `zoom`
// broke ECharts pointer hit-testing (tooltips of the wrong point), so the sheet is never zoomed. The editor and
// Preview scale it with `transform: scale(z)` (z = editor zoom; react-grid-layout's createScaledStrategy and
// zrender both handle transformed ancestors), the root takes the visual size of the sheet. View mode renders at
// 100 %; the size scale takes effect in presentation only, through the root font size (`--cd-root-px`). The
// device layout comes from the width with 16 px hysteresis (§9.1) unless the caller fixes it; Tablet / Mobile
// Auto layouts are derived by layout/derive effectiveLayout (§9.2).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { effectiveLayout } from '../layout/derive';
import { PADDING_PX } from '../model/theme';
import type { Device } from '../model/types';
import { FrameDefaultsContext, RenderContext, registryLookup, type FrameDefaults, type RenderContextValue } from './context';
import { chooseDevice } from './device';
import { designPx, useRemMetrics } from './metrics';
import { SectionView } from './SectionView';
import { BG_SCALE_VAR } from './style';
import { ThemeRoot, useDesignRevision } from './ThemeRoot';
import { MODE_FLAGS, type DashboardRendererProps } from './types';

/** Measures the content width of an element (ResizeObserver, integer px). */
function useMeasuredWidth(active: boolean): [(el: HTMLDivElement | null) => void, number | null] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [w, setW] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!active || !el) return;
    setW(Math.floor(el.clientWidth));
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0]?.contentRect.width;
      if (cw !== undefined) setW(Math.floor(cw));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [active, el]);
  return [setEl, w];
}

/** Measures the border-box height of an element in its own (untransformed) CSS px. */
function useMeasuredHeight(active: boolean): [(el: HTMLDivElement | null) => void, number | null] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [h, setH] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!active || !el) return;
    setH(el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return;
    // offsetHeight is the layout height; a transform on the element does not change it
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [active, el]);
  return [setEl, h];
}

/**
 * Display factor of the sheet (§6.3 V1 fallback): the caller's zoom (editor zoom in the editor and Preview),
 * else 1. Presentation always renders at 1 (it scales through the root font size).
 */
export function sheetScale(mode: DashboardRendererProps['mode'], zoom: number | undefined): number {
  if (mode === 'present') return 1;
  return zoom !== undefined && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

export function DashboardRenderer(props: DashboardRendererProps) {
  const { doc, mode } = props;
  const design = doc.design;
  const flags = MODE_FLAGS[mode];
  const metrics = useRemMetrics();
  const designRev = useDesignRevision(design);

  // display factor of the sheet (transform in the editor / Preview); the size scale is presentation-only (§6.3)
  const z = sheetScale(mode, props.zoom);
  const scaled = z !== 1 && props.width !== undefined;

  const [measureRef, measured] = useMeasuredWidth(props.width === undefined);
  const width = props.width ?? measured;
  /** layout width of the sheet in its own (untransformed) CSS px */
  const sheetW = width ? width : null;
  const [sheetRef, sheetH] = useMeasuredHeight(scaled);

  // device: fixed by the caller or chosen from the logical width with hysteresis
  const prevDevice = useRef<Device | null>(null);
  const autoDevice: Device = sheetW ? chooseDevice(sheetW, prevDevice.current) : (prevDevice.current ?? 'desktop');
  prevDevice.current = props.device ? prevDevice.current : autoDevice;
  const device: Device = props.device ?? autoDevice;
  const onDevice = props.onDevice;
  useEffect(() => {
    if (sheetW) onDevice?.(device);
  }, [device, onDevice, sheetW !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const layout = useMemo(() => effectiveLayout(doc, device, registryLookup), [doc.sections, doc.cols, doc.layouts, device]); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = doc.cols[device];

  // grid metrics in sheet px (design px are written as rem by the theme, so they follow the root size)
  const gapPx = designPx(design.gap, metrics);
  const outerPx = designPx(design.outer, metrics);
  const panelPadPx = designPx(PADDING_PX[design.padding] ?? 16, metrics);
  const rowPx = metrics.rowRem * metrics.rem;
  const bracketPx = designPx(20, metrics);

  const maxW = design.width === 'constrained' ? design.maxWidth : Infinity;
  const contentW = sheetW ? Math.max(0, Math.min(sheetW - 2 * outerPx, maxW)) : 0;

  const ctx = useMemo<RenderContextValue>(
    () => ({
      mode,
      flags,
      device,
      range: props.range ?? doc.range,
      designRev,
      // the editor passes the same factor in its bindings; it is the one createScaledStrategy needs (§5.4.1)
      zoom: mode === 'edit' && props.edit?.scale && props.edit.scale > 0 ? props.edit.scale : z,
      autoArrange: doc.autoArrange,
      edit: props.edit,
      showHidden: !!props.showHidden,
      registerItemEl: props.registerItemEl,
      registerSectionEl: props.registerSectionEl,
      rowPx,
      gapPx,
      bracketPx,
    }),
    [mode, flags, device, props.range, doc.range, designRev, z, doc.autoArrange, props.edit, props.showHidden, props.registerItemEl, props.registerSectionEl, rowPx, gapPx, bracketPx],
  );

  const frameDefaults = useMemo<FrameDefaults>(() => ({ mode, device, range: ctx.range, designRev }), [mode, device, ctx.range, designRev]);

  const editing = mode === 'edit';
  const sections = useMemo(
    () =>
      doc.sections.filter((s) => {
        if (s.hiddenOn?.includes(device) && !(editing && props.showHidden)) return false;
        if (editing) return true;
        // View, Preview and Presentation do not render empty sections (§5.4.2)
        return s.items.some((it) => layout[it.id] && !layout[it.id].hidden);
      }),
    [doc.sections, device, editing, props.showHidden, layout],
  );

  // the root: fills its area in view / presentation; in the editor it has the visual size of the (transformed) sheet.
  // The root itself is not transformed, so the image background gets the display factor (tile size, fixed layer).
  const rootStyle = useMemo<CSSProperties | undefined>(() => {
    if (props.width === undefined || !sheetW) return undefined;
    const bgScale = scaled ? { [BG_SCALE_VAR]: String(z) } : null;
    return scaled && sheetH !== null ? { width: sheetW * z, height: sheetH * z, ...bgScale } : { width: sheetW * z, ...bgScale };
  }, [props.width, sheetW, z, scaled, sheetH]);
  const sheetStyle = useMemo<CSSProperties>(
    () => ({
      width: sheetW ?? '100%',
      transform: scaled ? `scale(${z})` : undefined,
      transformOrigin: scaled ? '0 0' : undefined,
      ['--cd-z' as string]: String(z),
    }),
    [z, sheetW, scaled],
  );
  const innerStyle = useMemo<CSSProperties>(
    () => (design.width === 'constrained' ? { maxWidth: design.maxWidth, marginLeft: design.align === 'left' ? 0 : 'auto', marginRight: 'auto' } : {}),
    [design.width, design.maxWidth, design.align],
  );

  const rootRef = useCallback((el: HTMLDivElement | null) => measureRef(el), [measureRef]);

  return (
    <ThemeRoot design={design} revision={designRev} mode={mode} className={props.className} style={rootStyle} rootRef={rootRef}>
      <div ref={sheetRef} className="cd-sheet" data-cd-device={device} data-cd-scaled={scaled ? '1' : undefined} style={sheetStyle}>
        <div className="cd-sheet-inner" style={innerStyle}>
          {sheetW !== null && (
            <RenderContext.Provider value={ctx}>
              <FrameDefaultsContext.Provider value={frameDefaults}>
              {sections.map((s) => (
                <SectionView
                  key={s.id}
                  ctx={ctx}
                  section={s}
                  layout={layout}
                  cols={cols}
                  width={contentW}
                  panelPadPx={panelPadPx}
                  hiddenOnDevice={!!s.hiddenOn?.includes(device)}
                />
              ))}
              {props.emptyState}
              </FrameDefaultsContext.Provider>
            </RenderContext.Provider>
          )}
        </div>
      </div>
    </ThemeRoot>
  );
}
