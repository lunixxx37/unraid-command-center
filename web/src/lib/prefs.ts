// Appearance preferences (stored in the browser): theme, density, motion, glass, sidebar, kiosk.
import { create } from 'zustand';

export type ThemePref = 'dark' | 'light' | 'system';
export type MotionPref = 'system' | 'full' | 'reduced';

interface Prefs {
  theme: ThemePref;
  density: 'comfortable' | 'compact';
  motion: MotionPref;
  glass: boolean;
  sidebarCollapsed: boolean | null; // null = automatic by width
  kiosk: boolean;
  kioskScale: 100 | 125 | 150;
  set: (p: Partial<Omit<Prefs, 'set'>>) => void;
}

const KEY = 'cc.prefs';
const stored = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
})();

export const usePrefs = create<Prefs>((set, get) => ({
  theme: 'dark',
  density: 'comfortable',
  motion: 'system',
  glass: true,
  sidebarCollapsed: null,
  kioskScale: 100,
  ...stored,
  kiosk: new URLSearchParams(location.search).get('kiosk') === '1',
  set: (p) => {
    set(p);
    const { set: _s, kiosk: _k, ...rest } = get();
    localStorage.setItem(KEY, JSON.stringify(rest));
    applyPrefs();
  },
}));

const mqDark = window.matchMedia('(prefers-color-scheme: dark)');
const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');

export function resolvedTheme(): 'dark' | 'light' {
  const t = usePrefs.getState().theme;
  return t === 'system' ? (mqDark.matches ? 'dark' : 'light') : t;
}
export function reducedMotion(): boolean {
  const m = usePrefs.getState().motion;
  return m === 'reduced' || (m === 'system' && mqReduced.matches);
}

const themeListeners = new Set<() => void>();
export function onThemeChange(fn: () => void) {
  themeListeners.add(fn);
  return () => {
    themeListeners.delete(fn);
  };
}

export function applyPrefs() {
  const s = usePrefs.getState();
  const el = document.documentElement;
  const theme = resolvedTheme();
  const changed = el.dataset.theme !== theme;
  el.dataset.theme = theme;
  el.dataset.density = s.density === 'compact' ? 'compact' : 'comfortable';
  el.dataset.motion = s.motion === 'system' ? '' : s.motion;
  if (s.motion === 'system') delete el.dataset.motion;
  el.dataset.glass = s.glass ? 'on' : 'off';
  el.dataset.kioskScale = String(s.kioskScale);
  if (s.kiosk) el.dataset.kiosk = '1';
  else delete el.dataset.kiosk;
  const bg = getComputedStyle(el).getPropertyValue('--cc-bg-1').trim();
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  if (changed) themeListeners.forEach((f) => f());
}

mqDark.addEventListener('change', applyPrefs);
mqReduced.addEventListener('change', applyPrefs);
