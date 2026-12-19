// Chart colours from the CSS variables (DESIGN §9.3 item 7). Refreshes on theme changes.
//
// Scoping (Custom Dashboard spec §6.2 item 4): canvas-drawn charts cannot inherit CSS custom properties,
// so they read concrete colour strings from a ChartTheme. By default the theme is resolved against <html>
// (the app theme). A `ChartThemeProvider` resolves it against its own host element instead (for example a
// dashboard root that carries `data-theme` and inline token values) and provides it to every chart below.
import { createContext, createElement, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { onThemeChange } from './prefs';

export interface ChartTheme {
  series: string[];
  text1: string; text2: string; text3: string; text4: string;
  line1: string; line2: string; line3: string; grid: string;
  surface1: string; surface2: string; surface3: string; bg2: string;
  accent: string; accentBg: string; lineAccent: string;
  ok: string; warn: string; crit: string; info: string; off: string;
  heat: string[]; temp: string[];
  naHatch: string;
  mapLand: string; mapLandHover: string; mapBorder: string; mapDot: string; mapHttp: string; mapDirect: string; mapApprox: string; mapOutbound: string; mapServer: string;
  fontMono: string; fontSans: string;
  /** Resolves any custom property (e.g. '--cc-series-3') against the element this theme was read from. */
  resolveVar: (name: string) => string;
}

function read(el: Element): ChartTheme {
  const cs = getComputedStyle(el);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    series: Array.from({ length: 10 }, (_, i) => v(`--cc-series-${i + 1}`)),
    text1: v('--cc-text-1'), text2: v('--cc-text-2'), text3: v('--cc-text-3'), text4: v('--cc-text-4'),
    line1: v('--cc-line-1'), line2: v('--cc-line-2'), line3: v('--cc-line-3'), grid: v('--cc-grid'),
    surface1: v('--cc-surface-1'), surface2: v('--cc-surface-2'), surface3: v('--cc-surface-3'), bg2: v('--cc-bg-2'),
    accent: v('--cc-accent'), accentBg: v('--cc-accent-bg'), lineAccent: v('--cc-line-accent'),
    ok: v('--cc-ok'), warn: v('--cc-warn'), crit: v('--cc-crit'), info: v('--cc-info'), off: v('--cc-off'),
    heat: Array.from({ length: 7 }, (_, i) => v(`--cc-heat-${i}`)),
    temp: Array.from({ length: 5 }, (_, i) => v(`--cc-temp-${i}`)),
    naHatch: v('--cc-na-hatch-strong'),
    mapLand: v('--cc-map-land'), mapLandHover: v('--cc-map-land-hover'), mapBorder: v('--cc-map-border'), mapDot: v('--cc-map-dot'),
    mapHttp: v('--cc-series-1'), mapDirect: v('--cc-series-2'), mapApprox: v('--cc-map-approx'), mapOutbound: v('--cc-series-5'), mapServer: v('--cc-map-server'),
    fontMono: v('--cc-font-mono'), fontSans: v('--cc-font-sans'),
    // `cs` is live, so this reads the current value like the former direct getComputedStyle() calls did
    resolveVar: v,
  };
}

// ---------- app theme (host <html>) ----------

let cached: ChartTheme | null = null;
const appListeners = new Set<() => void>();

/** The app theme, resolved against <html> and cached until the app theme changes. */
export function chartTheme(): ChartTheme {
  if (!cached) cached = read(document.documentElement);
  return cached;
}
onThemeChange(() => {
  cached = null;
  // as before: subscribers re-read on the next frame
  requestAnimationFrame(() => appListeners.forEach((f) => f()));
});
function subscribeApp(fn: () => void) {
  appListeners.add(fn);
  return () => {
    appListeners.delete(fn);
  };
}

/** Theme of the nearest provider; null = no scoped provider above (the app theme applies). */
const ChartThemeContext = createContext<ChartTheme | null>(null);

/**
 * The chart theme for the calling component: the nearest `ChartThemeProvider`, else the app theme.
 * Re-renders when the provider re-resolves or the app theme changes.
 */
export function useChartTheme(): ChartTheme {
  const scoped = useContext(ChartThemeContext);
  const app = useSyncExternalStore(subscribeApp, chartTheme);
  return scoped ?? app;
}

/**
 * Default provider at the app root (host <html>, keyed by the app's `data-theme`). Behaviour is identical
 * to having no provider; it makes the default explicit and resets any scoped theme for its subtree.
 */
export function AppChartThemeProvider({ children }: { children?: ReactNode }) {
  const app = useSyncExternalStore(subscribeApp, chartTheme);
  return createElement(ChartThemeContext.Provider, { value: app }, children);
}

export interface ChartThemeProviderProps {
  /** element whose computed style supplies the tokens (use this or `hostRef`) */
  host?: Element | null;
  /** ref to the host element; read after commit */
  hostRef?: RefObject<Element | null>;
  /**
   * Re-resolve key. Change it once per committed design change (design revision, plus the widget revision
   * for a per-widget provider); not on every slider tick (§6.2 item 4).
   */
  revisionKey: string | number;
  children?: ReactNode;
}

/**
 * Scoped chart theme (§6.2 item 4). Resolves the theme from `getComputedStyle(host)` after commit and on
 * every change of `revisionKey` or of the app theme. Until the host has been read, the theme of the
 * enclosing provider (or the app theme) is passed through, so children never get an empty theme.
 * Two providers with different hosts can be mounted at the same time.
 */
export function ChartThemeProvider({ host, hostRef, revisionKey, children }: ChartThemeProviderProps) {
  const outer = useChartTheme();
  const [own, setOwn] = useState<ChartTheme | null>(null);
  const [appTick, setAppTick] = useState(0);
  // the app theme can still shine through tokens the host does not override
  useEffect(() => subscribeApp(() => setAppTick((n) => n + 1)), []);
  // layout effect: the host's inline tokens are committed, and the re-render happens before paint
  useLayoutEffect(() => {
    const el = host ?? hostRef?.current ?? null;
    setOwn(el ? read(el) : null);
  }, [host, hostRef, revisionKey, appTick]);
  return createElement(ChartThemeContext.Provider, { value: own ?? outer }, children);
}

/** Utilisation 0–100 → heatmap level (bounds 5/20/35/50/70/90). */
export function heatLevel(pct: number | null | undefined): number {
  if (pct === null || pct === undefined) return -1;
  const b = [5, 20, 35, 50, 70, 90];
  let i = 0;
  while (i < b.length && pct >= b[i]) i++;
  return i;
}

/** Temperature level per sensor type (DESIGN §2.5). */
const TEMP_BOUNDS: Record<string, number[]> = {
  cpu: [45, 60, 80, 95], board: [35, 45, 60, 75], hdd: [30, 38, 45, 55], nvme: [40, 50, 60, 70], ssd: [35, 42, 50, 60],
};
export function tempLevel(v: number | null | undefined, kind: keyof typeof TEMP_BOUNDS | string = 'cpu'): number {
  if (v === null || v === undefined) return -1;
  const b = TEMP_BOUNDS[kind] ?? TEMP_BOUNDS.cpu;
  let i = 0;
  while (i < b.length && v >= b[i]) i++;
  return i;
}
export function tempStatus(v: number | null | undefined, kind = 'cpu'): 'ok' | 'warn' | 'crit' | null {
  const l = tempLevel(v, kind);
  return l < 0 ? null : l >= 4 ? 'crit' : l >= 3 ? 'warn' : 'ok';
}
