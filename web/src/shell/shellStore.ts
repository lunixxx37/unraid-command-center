// Transient shell state (never persisted): presentation mode, per-dashboard sidebar override, nav badges.
// Custom Dashboard spec §2.1 (badge slot), §4 (sidebar override), §10.1 (presenting).
import { create } from 'zustand';

/**
 * Sidebar override requested by the current page (a dashboard's "App sidebar when viewing" setting).
 * 'normal' = the user's stored preference applies (same rendering as no override).
 * null = no override (the shell behaves as before).
 */
export type SidebarOverride = 'normal' | 'collapsed' | 'hidden' | null;

/** Badge shown at the right of a navigation entry; 'dot' = 6 px accent dot. */
export type NavBadge = 'dot' | null;

export interface ShellState {
  /** set by PresentationShell; while true Layout renders no status bar, sidebar, bottom bar, banner or page padding */
  presenting: boolean;
  sidebarOverride: SidebarOverride;
  /** Ctrl+B switched the override off for the current visit (reset whenever the override is set again) */
  sidebarOverrideSuspended: boolean;
  /** Ctrl+B is consumed and does nothing while the override is set (editor, §5.2) */
  sidebarOverrideLocked: boolean;
  /** per nav path, e.g. { '/dashboards': 'dot' } */
  navBadges: Record<string, NavBadge>;
  /** optional tooltip / accessible text per badged path */
  navBadgeTips: Record<string, string>;
  setPresenting: (on: boolean) => void;
  /** Set or clear (null) the override. Clear it on leaving the page. */
  setSidebarOverride: (value: SidebarOverride, opts?: { locked?: boolean }) => void;
  /**
   * Ctrl+B handling (§5.7 rule 7). Returns true when the key was consumed: a locked override swallows it,
   * a 'collapsed' / 'hidden' override is toggled off and on for this visit. Returns false without an
   * effective override (none or 'normal'); the shell then toggles the stored preference as before.
   */
  toggleSidebarOverride: () => boolean;
  setNavBadge: (path: string, badge: NavBadge, tip?: string) => void;
}

export const useShell = create<ShellState>((set, get) => ({
  presenting: false,
  sidebarOverride: null,
  sidebarOverrideSuspended: false,
  sidebarOverrideLocked: false,
  navBadges: {},
  navBadgeTips: {},
  setPresenting: (on) => {
    if (get().presenting !== on) set({ presenting: on });
  },
  setSidebarOverride: (value, opts) => set({ sidebarOverride: value, sidebarOverrideSuspended: false, sidebarOverrideLocked: value !== null && !!opts?.locked }),
  toggleSidebarOverride: () => {
    const s = get();
    if (s.sidebarOverride === null) return false;
    if (s.sidebarOverrideLocked) return true;
    if (s.sidebarOverride === 'normal') return false;
    set({ sidebarOverrideSuspended: !s.sidebarOverrideSuspended });
    return true;
  },
  setNavBadge: (path, badge, tip) => {
    const s = get();
    if (s.navBadges[path] === badge && (s.navBadgeTips[path] ?? '') === (tip ?? '')) return;
    const navBadgeTips = { ...s.navBadgeTips };
    if (badge && tip) navBadgeTips[path] = tip;
    else delete navBadgeTips[path];
    set({ navBadges: { ...s.navBadges, [path]: badge }, navBadgeTips });
  },
}));

/** Effective sidebar mode for the shell, or null when the stored preference applies. */
export function effectiveSidebarOverride(s: Pick<ShellState, 'sidebarOverride' | 'sidebarOverrideSuspended'>): 'collapsed' | 'hidden' | null {
  if (s.sidebarOverrideSuspended) return null;
  return s.sidebarOverride === 'collapsed' || s.sidebarOverride === 'hidden' ? s.sidebarOverride : null;
}
