// Editor canvas (spec §5.4, §5.5, §9, §13). Import from '@/features/dashboards/editor/canvas'.
export { Canvas, type CanvasProps } from './Canvas';
export { ChromeLayer, type ChromeLayerProps } from './ChromeLayer';
export {
  announce,
  setDesktopPreviewWidth,
  useCanvasView,
  type CanvasViewState,
  type CanvasOp,
  type KeyboardGrab,
} from './view';
export {
  canvasDoc,
  canvasEscape,
  canvasTab,
  cancelGrab,
  dropGrab,
  enterSelection,
  focusCanvas,
  focusCanvasItem,
  focusInCanvas,
  focusSelection,
  grabSelection,
  isGrabbing,
  moveSelection,
  navigableIds,
  openSelectionMenu,
  removeSelection,
  resizeSelection,
  scrollItemIntoView,
  toggleGrab,
} from './keyboard';
export { useLayoutChecks, layoutIssuesFor, layoutIssueText, layoutFixLabel, showLayoutIssue, fixLayoutIssue, type LayoutIssue } from './checks';
export { addSectionAt, duplicateSection, addWidgetInNewSection } from './SectionChrome';
export { fitZoom, ZOOM_MIN, ZOOM_MAX } from './geometry';
