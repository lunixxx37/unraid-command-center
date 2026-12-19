// Dashboard theme scope (spec §6.2, §8.2, §8.3): the root element carries the base token set (data-theme), every
// derived token as inline custom property, the preset id (data-cd-preset, for the High Contrast status values in
// dashboard.css) and the style switches (numbers face, title style) as data attributes. It provides the scoped
// chart theme (keyed by the design revision), the value size default and the portal container for tooltips of
// dashboard content. The container is a direct child of the root and therefore outside the zoomed sheet: Tip
// positions itself with `position: fixed` in viewport coordinates. An image background (§8.7) is a separate
// decorative box (.cd-bg-img: image, scrim, raster dots) behind the sheet, inside the root or the fixed layer.
import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { TipPortalProvider } from '@/components/ui';
import { ChartThemeProvider } from '@/lib/chartTheme';
import { useDebounced } from '@/lib/hooks';
import type { Design } from '../model/types';
import { ValueSizeProvider } from '../widgets/common/values';
import { backgroundStyle, rootVars, type ImageLayerStyle } from './style';
import type { RenderMode } from './types';
import '../dashboard.css';

/**
 * Revision of a design for the scoped chart theme: changes once per committed change (300 ms without further
 * change), not on every slider tick (§6.2 item 4). DOM-rendered parts follow the inline tokens instantly.
 */
export function useDesignRevision(design: Design): string {
  return useOptionalDesignRevision(design, undefined);
}

/**
 * The given revision, or the design's own one when none is given. The stringify of the whole design (background
 * image data included) and the debounce timer are skipped while a caller supplies the revision (PERF-9).
 */
export function useOptionalDesignRevision(design: Design, revision: string | undefined): string {
  const key = useMemo(() => (revision === undefined ? JSON.stringify(design) : revision), [design, revision]);
  const debounced = useDebounced(key, 300);
  return revision ?? debounced;
}

export interface ThemeRootProps {
  design: Design;
  /** revision key for the scoped chart theme; default: useDesignRevision(design) */
  revision?: string;
  mode?: RenderMode;
  /** paint the dashboard background (off for single-widget previews) */
  background?: boolean;
  className?: string;
  style?: CSSProperties;
  /** receives the root element (measuring) */
  rootRef?: (el: HTMLDivElement | null) => void;
  children?: ReactNode;
}

/**
 * Image background (§8.7): a clipping box behind the content (z-index 0, below the sheet) holding the image, the
 * dim scrim and the raster dots, in that order from the bottom. Decorative: aria-hidden, no pointer events.
 */
function BgImage({ image, dots }: { image: ImageLayerStyle; dots: CSSProperties | null }) {
  return (
    <div className="cd-bg-img" style={image.box} aria-hidden>
      <div style={image.image} />
      {image.scrim && <div style={image.scrim} />}
      {dots && <div style={dots} />}
    </div>
  );
}

export function ThemeRoot({ design, revision, mode, background = true, className = '', style, rootRef, children }: ThemeRootProps) {
  const rev = useOptionalDesignRevision(design, revision);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [tips, setTips] = useState<HTMLDivElement | null>(null);
  const vars = useMemo(() => rootVars(design), [design]);
  const bg = useMemo(() => (background ? backgroundStyle(design) : null), [design, background]);
  const refCb = useCallback(
    (el: HTMLDivElement | null) => {
      setRoot(el);
      rootRef?.(el);
    },
    [rootRef],
  );
  const rootStyle = useMemo(() => ({ ...(vars as CSSProperties), ...(bg?.root ?? null), ...style }), [vars, bg, style]);
  return (
    <div
      ref={refCb}
      className={`cd-root ${className}`}
      data-theme={design.base === 'light' ? 'light' : 'dark'}
      data-cd-preset={design.preset}
      data-cd-numbers={design.numbers === 'sans' ? 'sans' : 'mono'}
      data-cd-titles={design.titleStyle === 'sentence' ? 'sentence' : 'micro'}
      data-cd-mode={mode}
      style={rootStyle}
    >
      {bg?.fixed ? (
        <div className="cd-bg-layer" style={bg.fixed} aria-hidden>
          {bg.image && <BgImage image={bg.image} dots={bg.dots} />}
        </div>
      ) : (
        bg?.image && <BgImage image={bg.image} dots={bg.dots} />
      )}
      <ChartThemeProvider host={root} revisionKey={rev}>
        <TipPortalProvider container={tips}>
          <ValueSizeProvider size={design.valueSize}>{children}</ValueSizeProvider>
        </TipPortalProvider>
      </ChartThemeProvider>
      <div ref={setTips} className="cd-tips" />
    </div>
  );
}
