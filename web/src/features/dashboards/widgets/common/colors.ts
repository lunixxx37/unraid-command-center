// Resolves stored colour values (model ColorValue) to concrete colours for canvas drawing (ECharts, sparklines).
// References ('role:…', 'series:N') follow the theme the chart is rendered in (ChartTheme from context);
// fixed colours are normalised to a notation hexA()/ECharts understand.
import type { ChartTheme } from '@/lib/chartTheme';
import type { ColorRole, ColorValue } from '../../model/types';

/** Extra theme values ChartTheme does not carry, read from the chart's host element (optional). */
export interface HostColors {
  /** --cc-bg-1 */
  background?: string;
  /** --cd-highlight (Accent role) */
  highlight?: string;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[/,]\s*([\d.]+%?)\s*)?\)$/i;

/** Default reference for the n-th series (0-based): Primary, Secondary, then the base palette 3…10. */
export function defaultSeriesColor(index: number): ColorValue {
  if (index === 0) return 'role:primary';
  if (index === 1) return 'role:secondary';
  return `series:${3 + ((index - 2) % 8)}`;
}

/** '#rgb' → '#rrggbb'; 'rgb(r g b / a)' → 'rgba(r, g, b, a)'; anything else → null. */
export function normalizeFixedColor(v: string): string | null {
  const s = v.trim();
  if (HEX.test(s)) {
    const h = s.slice(1);
    return h.length === 3 ? `#${h.split('').map((c) => c + c).join('')}` : s.toLowerCase();
  }
  const m = RGB.exec(s);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => Math.max(0, Math.min(255, Math.round(Number(x)))));
  if (m[4] === undefined) return `rgb(${r}, ${g}, ${b})`;
  const a = m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
}

function roleColor(role: ColorRole, theme: ChartTheme, host?: HostColors): string {
  switch (role) {
    case 'background':
      return host?.background || theme.bg2;
    case 'panel':
      return theme.surface1;
    case 'border':
      return theme.line1;
    case 'text':
      return theme.text1;
    case 'primary':
      return theme.series[0];
    case 'secondary':
      return theme.series[1];
    case 'accent':
      return host?.highlight || theme.accent;
  }
}

const ROLES = new Set<string>(['background', 'panel', 'border', 'text', 'primary', 'secondary', 'accent']);

/**
 * Concrete colour for a stored value.
 * @param value stored ColorValue; null/undefined/invalid → the default of the series index
 * @param index series position (0-based) for the default
 */
export function resolveColor(value: ColorValue | null | undefined, theme: ChartTheme, index = 0, host?: HostColors): string {
  return resolveOne(value, theme, host) ?? resolveOne(defaultSeriesColor(index), theme, host) ?? theme.series[0];
}

function resolveOne(value: ColorValue | null | undefined, theme: ChartTheme, host?: HostColors): string | null {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return null;
  if (v.startsWith('role:')) {
    const role = v.slice(5);
    return ROLES.has(role) ? roleColor(role as ColorRole, theme, host) || null : null;
  }
  if (v.startsWith('series:')) {
    const n = Number(v.slice(7));
    return Number.isInteger(n) && n >= 1 && n <= 10 ? theme.series[n - 1] || null : null;
  }
  return normalizeFixedColor(v);
}

/** Reads the host-scoped values ChartTheme lacks (dashboard theme scope, spec §6.2). */
export function readHostColors(el: Element | null): HostColors {
  if (!el || typeof getComputedStyle === 'undefined') return {};
  const cs = getComputedStyle(el);
  return { background: cs.getPropertyValue('--cc-bg-1').trim() || undefined, highlight: cs.getPropertyValue('--cd-highlight').trim() || undefined };
}
