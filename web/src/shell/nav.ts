import { LayoutDashboard, LayoutTemplate, Cpu, Network, Activity, Globe, Box, Monitor, HardDrive, ScrollText, Shield, Bell, CircleCheckBig, SlidersHorizontal, type LucideIcon } from 'lucide-react';

/** Navigation entry. Dynamic badges (e.g. the unsaved-draft dot) come from shellStore.navBadges[path]. */
export interface NavItem { path: string; label: string; icon: LucideIcon; key: string; group: number }

/** Order and shortcut keys as in DESIGN §5.3 / §10.3. */
export const NAV: NavItem[] = [
  { path: '/', label: 'Overview', icon: LayoutDashboard, key: '1', group: 0 },
  { path: '/dashboards', label: 'Custom Dashboard', icon: LayoutTemplate, key: 'd', group: 0 },
  { path: '/hardware', label: 'Hardware', icon: Cpu, key: '2', group: 1 },
  { path: '/network', label: 'Network', icon: Network, key: '3', group: 1 },
  { path: '/traffic', label: 'Traffic', icon: Activity, key: '4', group: 1 },
  { path: '/geo', label: 'Geo Map', icon: Globe, key: '5', group: 1 },
  { path: '/docker', label: 'Docker', icon: Box, key: '6', group: 2 },
  { path: '/vms', label: 'VMs', icon: Monitor, key: '7', group: 2 },
  { path: '/storage', label: 'Storage', icon: HardDrive, key: '8', group: 2 },
  { path: '/logs', label: 'Logs', icon: ScrollText, key: '9', group: 3 },
  { path: '/security', label: 'Security', icon: Shield, key: '0', group: 3 },
  { path: '/alerts', label: 'Alerts', icon: Bell, key: 'a', group: 3 },
  { path: '/services', label: 'Services', icon: CircleCheckBig, key: 's', group: 3 },
];
export const SETTINGS_NAV: NavItem = { path: '/settings', label: 'Settings', icon: SlidersHorizontal, key: ',', group: 9 };
export const ALL_NAV = [...NAV, SETTINGS_NAV];
