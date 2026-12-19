// Wall-display behaviour shared by kiosk mode and dashboard presentation (Custom Dashboard spec §10.1):
// hide the pointer after a rest, shift the root by 2 px every 10 min against burn-in, keep the screen awake.
import { useEffect, type RefObject } from 'react';

/** Burn-in cycle: four positions, one step every 10 min. */
const SHIFT_STEPS: [number, number][] = [[0, 0], [2, 0], [2, 2], [0, 2]];
const SHIFT_MS = 600000;

/** Minimal Screen Wake Lock typing (not in every DOM lib version). */
interface WakeLockSentinelLike { release?: () => Promise<void> }
interface WakeLockLike { request?: (type: 'screen') => Promise<WakeLockSentinelLike> }

export interface WallDisplayOptions {
  /** pointer rest before it is hidden; default 5000 ms (kiosk). Presentation uses 3000 ms. */
  idleMs?: number;
  /** called once when the wake lock is not available or refused (e.g. plain HTTP) */
  onWakeLockUnavailable?: () => void;
}

/**
 * While `active`: hides the pointer (on <body>) after `idleMs` without mouse movement, shifts `rootRef`
 * by 2 px in a four-step cycle every 10 minutes, and requests a screen wake lock. Everything is undone
 * when `active` turns false or the component unmounts.
 */
export function useWallDisplay(rootRef: RefObject<HTMLElement | null>, active: boolean, opts: WallDisplayOptions = {}) {
  const idleMs = opts.idleMs ?? 5000;
  const onUnavailable = opts.onWakeLockUnavailable;
  useEffect(() => {
    if (!active) return;
    let t: ReturnType<typeof setTimeout>;
    const move = () => {
      document.body.style.cursor = '';
      clearTimeout(t);
      t = setTimeout(() => (document.body.style.cursor = 'none'), idleMs);
    };
    window.addEventListener('mousemove', move);
    move();
    const shifted = rootRef.current;
    let step = 0;
    const shift = setInterval(() => {
      step = (step + 1) % SHIFT_STEPS.length;
      const [x, y] = SHIFT_STEPS[step];
      if (rootRef.current) rootRef.current.style.transform = `translate(${x}px, ${y}px)`;
    }, SHIFT_MS);
    let lock: WakeLockSentinelLike | null = null;
    let disposed = false;
    const wl = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    const req = wl?.request?.('screen');
    if (req)
      req
        .then((l) => {
          // released at once if the effect ended while the request was pending
          if (disposed) void l.release?.();
          else lock = l;
        })
        .catch(() => onUnavailable?.());
    else onUnavailable?.();
    return () => {
      disposed = true;
      window.removeEventListener('mousemove', move);
      clearTimeout(t);
      clearInterval(shift);
      document.body.style.cursor = '';
      // the burn-in offset must not outlive the mode
      const el = rootRef.current ?? shifted;
      if (el) el.style.transform = '';
      void lock?.release?.();
    };
    // onUnavailable is read once per activation on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, idleMs, rootRef]);
}
