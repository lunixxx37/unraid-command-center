// Dashboard renderer (spec §6). Import from '@/features/dashboards/render'.
export * from './types';
export { DashboardRenderer } from './DashboardRenderer';
export { WidgetFrame, linkHref, frameTitle, isBareWidget, actionRoute, type WidgetFrameProps } from './WidgetFrame';
export { ThemeRoot, useDesignRevision, type ThemeRootProps } from './ThemeRoot';
export { chooseDevice, DEVICE_HYSTERESIS, DEVICE_NAMES } from './device';
export {
  cssColor,
  assetUrl,
  rootVars,
  backgroundStyle,
  appearanceStyle,
  mergeAppearance,
  effectiveSurfaceOpacity,
  effectiveGlass,
  ANCHOR_FOCUS,
  imageFocus,
  nearestAnchor,
  effectiveZoom,
  imageLayerStyle,
  type AppearanceStyle,
  type BackgroundStyle,
  type ImageBg,
  type ImageLayerStyle,
} from './style';
export { useRemMetrics, designPx, colWidth, span, type RemMetrics } from './metrics';
export { useRenderContext, useFrameDefaults, FrameDefaultsContext, registryLookup, type RenderContextValue, type FrameDefaults } from './context';
