// Device choice from the logical sheet width (spec §4, §9.1): ≥ 1024 Desktop, 640–1023 Tablet, < 640 Mobile.
// A change of device needs the width to pass the threshold by 16 px when going down (hysteresis), so a
// scrollbar appearing or disappearing never flips the layout: Desktop → Tablet below 1008 px, Tablet → Desktop
// from 1024 px; the same at 640 px.
import { DEVICE_BREAKPOINTS, type Device } from '../model/types';

/** Hysteresis in logical px. */
export const DEVICE_HYSTERESIS = 16;

const RANK: Record<Device, number> = { mobile: 0, tablet: 1, desktop: 2 };
const BY_RANK: Device[] = ['mobile', 'tablet', 'desktop'];

function rankFor(width: number, shift: number): number {
  if (width >= DEVICE_BREAKPOINTS.desktop - shift) return 2;
  if (width >= DEVICE_BREAKPOINTS.tablet - shift) return 1;
  return 0;
}

/**
 * Device for a logical width (content width ÷ size scale). `prev` is the device currently shown (or null on the
 * first measurement): moving up happens at the breakpoint, moving down only 16 px below it.
 */
export function chooseDevice(width: number, prev?: Device | null): Device {
  if (!Number.isFinite(width) || width <= 0) return prev ?? 'desktop';
  const up = rankFor(width, 0);
  if (!prev) return BY_RANK[up];
  const p = RANK[prev];
  if (up > p) return BY_RANK[up];
  const down = rankFor(width, DEVICE_HYSTERESIS);
  if (down < p) return BY_RANK[down];
  return prev;
}

/** English device name (t() applied where shown). */
export const DEVICE_NAMES: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
