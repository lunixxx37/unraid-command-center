// Fullscreen for presentation mode (spec §10.1). Browsers grant API fullscreen only during a user gesture, so
// callers (Present button, key F, palette, card menu) call requestPresentationFullscreen() synchronously inside
// their click / keydown handler BEFORE they change the URL. The request goes to <html>, never to the dashboard
// element: only the fullscreen element's subtree is displayed and tooltips, toasts, dialogs and popovers are
// portalled to document.body; a remount of the router would also destroy a fullscreen dashboard element.
import { useSyncExternalStore } from 'react';

/** true while a fullscreen that this module requested is active (so leaving it ends the presentation). */
let requested = false;
/** mounted presentation shells (a remount, e.g. after a language switch, must not leave fullscreen) */
let shells = 0;

/** Called by PresentationShell on mount; the returned release leaves fullscreen once no shell is mounted. */
export function holdPresentationFullscreen(): () => void {
  shells++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    shells--;
    // deferred: a remount (development double mount, router remount) re-acquires in the same task
    setTimeout(() => {
      if (shells === 0) exitPresentationFullscreen();
    }, 0);
  };
}

/** Whether the browser offers API fullscreen at all. */
export function fullscreenAvailable(): boolean {
  return typeof document !== 'undefined' && !!document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';
}

/** Whether the document is in API fullscreen (F11 browser fullscreen is not detectable and reads false). */
export function isFullscreen(): boolean {
  return typeof document !== 'undefined' && !!document.fullscreenElement;
}

/**
 * Request API fullscreen on the root element. Call it synchronously inside the user's click or keydown handler,
 * before navigating to the presentation. Never throws; a refusal is silent (the presentation then runs
 * chrome-free inside the window and offers "Enter fullscreen", §10.1). Returns false when it was not requested.
 */
export function requestPresentationFullscreen(): boolean {
  if (!fullscreenAvailable()) return false;
  if (isFullscreen()) {
    requested = true;
    return true;
  }
  try {
    requested = true;
    const p = document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (p && typeof p.catch === 'function')
      p.catch(() => {
        requested = false;
      });
    return true;
  } catch {
    requested = false;
    return false;
  }
}

/** Leave API fullscreen if this module entered it (Exit button, unmount). */
export function exitPresentationFullscreen(): void {
  const was = requested;
  requested = false;
  if (was && isFullscreen() && typeof document.exitFullscreen === 'function') {
    try {
      const p = document.exitFullscreen();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      /* already left */
    }
  }
}

/** true when the presentation requested the current (or a pending) fullscreen. */
export function presentationOwnsFullscreen(): boolean {
  return requested;
}

/** Forget the request without leaving fullscreen (the user left it through the browser). */
export function clearFullscreenRequest(): void {
  requested = false;
}

function subscribe(fn: () => void) {
  document.addEventListener('fullscreenchange', fn);
  return () => document.removeEventListener('fullscreenchange', fn);
}

/** Reactive API-fullscreen state. */
export function useIsFullscreen(): boolean {
  return useSyncExternalStore(subscribe, isFullscreen, () => false);
}
