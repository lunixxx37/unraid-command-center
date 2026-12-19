// Presentation mode of Custom Dashboards (spec §10). Import from '@/features/dashboards/present'.
//
// Mounting (DashboardsPage / MANAGE, EditorPage / SHELL-ED):
//   1. In the click / keydown handler of Present (button, key F, palette, card menu) call
//      requestPresentationFullscreen() synchronously, THEN change the URL to `?d=<id>&present=1[&rotate=1]`.
//      A URL start (autostart, reload) has no gesture and runs chrome-free in the window with "Enter fullscreen".
//   2. While `present=1`, render only
//        <PresentationShell ids={rotation ids or [id]} startId={id} rotate={rotate=1}
//                           fromEditorDraft={editor draft or null} range={?range} onExit={() => navigate back} />
//      The shell owns the window (fixed, full size), sets the shell's `presenting` state and the root size on
//      <html>, and removes both on exit or unmount.
export { PresentationShell, type PresentationShellProps } from './PresentationShell';
export { requestPresentationFullscreen, exitPresentationFullscreen, fullscreenAvailable, isFullscreen, useIsFullscreen } from './fullscreen';
export { presentationRootPx, presentationDevice, baseRootPx, clampRootPx, fitRootPx, foldHeight, sizeScaleOf } from './rootSize';
export { INTERVALS_S, DEFAULT_INTERVAL_S, intervalOf, rotationOrder } from './rotation';
