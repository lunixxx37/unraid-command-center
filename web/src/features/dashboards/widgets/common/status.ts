// Widget status for the frame (spec §8.3): a widget with a clear critical state reports it, and the frame lights
// the critical glow on its panel in presentation mode. Only states the widget shows itself count (a crashed
// container, a disk that is not OK, a service that is down); thresholds of value widgets do not.
import { useEffect, useRef } from 'react';
import type { WidgetRenderProps } from '../types';

export type WidgetStatus = 'ok' | 'warn' | 'crit' | null;

/** Worst status of a list of tones ('crit' > 'warn' > 'ok'); other tones (off, info, na) count as ok. Empty = null. */
export function worstStatus(tones: Iterable<string | null | undefined>): WidgetStatus {
  let out: WidgetStatus = null;
  for (const tone of tones) {
    if (tone === 'crit') return 'crit';
    if (tone === 'warn') out = 'warn';
    else if (out === null) out = 'ok';
  }
  return out;
}

/**
 * Reports `status` to the frame whenever it changes, and null on unmount. The setter is read from a ref, so a frame
 * that passes a new function on every render cannot cause an update loop. Frames without the channel pass nothing.
 */
export function useReportStatus(setStatus: WidgetRenderProps['setStatus'], status: WidgetStatus) {
  const ref = useRef(setStatus);
  ref.current = setStatus;
  useEffect(() => {
    ref.current?.(status);
  }, [status]);
  useEffect(
    () => () => {
      ref.current?.(null);
    },
    [],
  );
}
