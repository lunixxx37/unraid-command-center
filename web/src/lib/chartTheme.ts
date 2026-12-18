// Chart colours from the CSS variables (DESIGN §9.3 item 7). Refreshes on theme changes.
import { useEffect, useState } from 'react';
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
}

function read(): ChartTheme {
  const cs = getComputedStyle(document.documentElement);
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
  };
}

let cached: ChartTheme | null = null;
export function chartTheme(): ChartTheme {
  if (!cached) cached = read();
  return cached;
}
onThemeChange(() => {
  cached = null;
});

export function useChartTheme(): ChartTheme {
  const [t, setT] = useState<ChartTheme>(() => chartTheme());
  useEffect(() => onThemeChange(() => requestAnimationFrame(() => setT(chartTheme()))), []);
  return t;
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
