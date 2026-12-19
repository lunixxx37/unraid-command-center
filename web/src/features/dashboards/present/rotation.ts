// Rotation clock of presentation mode (spec §10.2 "Rotation", "Rotation controls", "Progress indicator").
// The interval is a pure function of three numbers so the switch, the pre-mount 2 s before it and the progress
// line all read the same clock: `startedAt` (ms epoch the current interval began, shifted forward by pauses),
// `pausedElapsed` (ms already elapsed while paused, null while running) and the interval length.
import type { DashboardPrefs } from '../model/types';

/** The next dashboard is mounted this long before the switch so its first data is there (§10.2). */
export const PREMOUNT_MS = 2000;
/** Duration of the cross-fade (--cc-dur-4); the leaving dashboard is unmounted after it. */
export const CROSSFADE_MS = 420;
export const INTERVALS_S: DashboardPrefs['rotation']['intervalS'][] = [15, 30, 60, 120, 300];
export const DEFAULT_INTERVAL_S: DashboardPrefs['rotation']['intervalS'] = 30;

export interface RotationClock {
  /** ms epoch when the current interval began (moved forward by the paused time on resume) */
  startedAt: number;
  /** elapsed ms frozen while paused; null while running */
  pausedElapsed: number | null;
}

export function startClock(now: number, paused: boolean): RotationClock {
  return { startedAt: now, pausedElapsed: paused ? 0 : null };
}

export function elapsed(c: RotationClock, now: number, intervalMs: number): number {
  const e = c.pausedElapsed ?? now - c.startedAt;
  return Math.min(Math.max(0, e), intervalMs);
}

export function pauseClock(c: RotationClock, now: number): RotationClock {
  return c.pausedElapsed !== null ? c : { startedAt: c.startedAt, pausedElapsed: Math.max(0, now - c.startedAt) };
}

export function resumeClock(c: RotationClock, now: number): RotationClock {
  return c.pausedElapsed === null ? c : { startedAt: now - c.pausedElapsed, pausedElapsed: null };
}

/** Whole seconds until the switch, for "Next: <name> in <n> s" (never below 0). */
export function secondsLeft(c: RotationClock, now: number, intervalMs: number): number {
  return Math.max(0, Math.ceil((intervalMs - elapsed(c, now, intervalMs)) / 1000));
}

/** Neighbour in a circular list; the start id when it is not in the list. */
export function step(order: readonly string[], current: string, dir: 1 | -1): string {
  if (!order.length) return current;
  const i = order.indexOf(current);
  if (i < 0) return order[0];
  return order[(i + dir + order.length) % order.length];
}

/** Valid rotation interval in seconds. */
export function intervalOf(v: unknown): DashboardPrefs['rotation']['intervalS'] {
  return INTERVALS_S.includes(v as DashboardPrefs['rotation']['intervalS']) ? (v as DashboardPrefs['rotation']['intervalS']) : DEFAULT_INTERVAL_S;
}

/** The rotation list as shown: unique ids, the start id included (first when missing). */
export function rotationOrder(ids: readonly string[], startId: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  if (startId && !seen.has(startId)) out.unshift(startId);
  return out;
}
