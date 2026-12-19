// Sparkline drawn on its own canvas (DESIGN §6.4); all instances share one rAF loop.
// New values shift the curve smoothly to the left within the polling interval.
// The loop runs only while something has to be drawn (PERF-4): an instance asks for frames while it is dirty
// (new data, size, theme, visibility) or inside its slide window; afterwards the loop stops until the next change.
import { useEffect, useRef } from 'react';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';

interface Inst {
  draw: (now: number) => void;
  visible: boolean;
  /** something changed since the last draw */
  dirty: boolean;
  /** the last draw was not the end of the slide animation */
  sliding: boolean;
}
const instances = new Set<Inst>();
let rafId: number | null = null;
const needs = (i: Inst) => i.visible && (i.dirty || i.sliding);
function loop(now: number) {
  rafId = null;
  if (typeof document !== 'undefined' && document.hidden) return;
  let more = false;
  for (const i of instances) {
    if (!needs(i)) continue;
    i.dirty = false;
    i.draw(now);
    if (needs(i)) more = true;
  }
  if (more) rafId = requestAnimationFrame(loop);
}
function wake() {
  if (rafId === null && instances.size) rafId = requestAnimationFrame(loop);
}
function invalidate(i: Inst) {
  i.dirty = true;
  wake();
}
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    for (const i of instances) i.dirty = true;
    wake();
  });
function register(i: Inst) {
  instances.add(i);
  invalidate(i);
  return () => instances.delete(i);
}

export interface SparklineProps {
  data: (number | null)[];
  /** series colour as a CSS variable, e.g. 'var(--cc-series-1)', or index 1–10 */
  color?: number | string;
  height?: number; // in rem
  percent?: boolean; // feste Skala 0–100
  max?: number;
  live?: boolean;
  intervalMs?: number;
  points?: number;
  className?: string;
  ariaLabel?: string;
}

export function Sparkline({ data, color = 1, height = 2.75, percent, max, live = true, intervalMs = 2000, points = 60, className = '', ariaLabel }: SparklineProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // scoped chart theme (§6.2): read through a ref so a theme change needs no re-registration
  const theme = useChartTheme();
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const state = useRef({ data, changedAt: performance.now(), prevLen: data.length });
  if (state.current.data !== data) {
    state.current = { data, changedAt: performance.now(), prevLen: state.current.data.length };
  }
  const instRef = useRef<Inst | null>(null);
  /** resolved var() colour, read once per theme change instead of once per frame */
  const colCache = useRef<string | null>(null);
  // new data: draw (and slide) again
  useEffect(() => {
    if (instRef.current) invalidate(instRef.current);
  }, [data]);
  // theme change: resolve the colour again and redraw
  useEffect(() => {
    colCache.current = null;
    if (instRef.current) invalidate(instRef.current);
  }, [theme]);
  useEffect(() => {
    const c = canvas.current!;
    let w = 0, h = 0, dpr = 1;
    colCache.current = null;
    const ro = new ResizeObserver(() => {
      dpr = window.devicePixelRatio || 1;
      w = c.clientWidth;
      h = c.clientHeight;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      invalidate(inst);
    });
    ro.observe(c);
    const inst: Inst = {
      visible: true,
      dirty: true,
      sliding: false,
      draw: (now) => {
        inst.sliding = false;
        if (!w || !h) return;
        const ctx = c.getContext('2d')!;
        const t = themeRef.current;
        if (colCache.current === null)
          colCache.current = typeof color === 'number' ? t.series[color - 1] : color.startsWith('var(') ? getComputedStyle(c).getPropertyValue(color.slice(4, -1)).trim() : color;
        const col = colCache.current;
        const d = state.current.data.slice(-points);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const vals = d.filter((v): v is number => v !== null && Number.isFinite(v));
        if (vals.length < 2) return;
        let lo = 0, hi = 100;
        if (!percent) {
          lo = Math.min(...vals);
          hi = max ?? Math.max(...vals);
          const pad = (hi - lo) * 0.1 || Math.abs(hi) * 0.1 || 1;
          lo = Math.max(0, lo - pad);
          hi = hi + pad;
        }
        const step = w / (points - 1);
        // sliding offset: from one point width to 0 within the interval
        const k = live && !reducedMotion() ? Math.min(1, (now - state.current.changedAt) / intervalMs) : 1;
        const offset = d.length >= points ? step * (1 - k) : 0;
        // keep asking for frames until the slide has arrived
        inst.sliding = offset > 0;
        const x0 = w - (d.length - 1) * step + offset;
        const y = (v: number) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
        ctx.lineWidth = 1.25;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = col;
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, hexA(col, 0.2));
        grad.addColorStop(1, hexA(col, 0));
        // segments (gaps at null)
        let path: [number, number][] = [];
        const flush = () => {
          if (path.length > 1) {
            ctx.beginPath();
            path.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
            ctx.stroke();
            ctx.lineTo(path[path.length - 1][0], h);
            ctx.lineTo(path[0][0], h);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();
          }
          path = [];
        };
        d.forEach((v, i) => {
          if (v === null || !Number.isFinite(v)) return flush();
          path.push([x0 + i * step, y(v)]);
        });
        const last = path[path.length - 1];
        flush();
        if (live && last) {
          ctx.beginPath();
          ctx.arc(last[0], last[1], 2, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        }
      },
    };
    const io = new IntersectionObserver(([e]) => {
      inst.visible = e.isIntersecting;
      if (inst.visible) invalidate(inst);
    });
    io.observe(c);
    instRef.current = inst;
    const un = register(inst);
    return () => {
      un();
      if (instRef.current === inst) instRef.current = null;
      ro.disconnect();
      io.disconnect();
    };
  }, [color, percent, max, live, intervalMs, points]);
  return <canvas ref={canvas} className={`block w-full ${className}`} style={{ height: `${height}rem` }} role="img" aria-label={ariaLabel} />;
}

/** Hex/rgb colour with alpha. */
export function hexA(col: string, a: number): string {
  if (col.startsWith('#')) {
    let h = col.slice(1);
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  const m = /rgba?\(([^)]+)\)/.exec(col);
  if (m) {
    const parts = m[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).slice(0, 3);
    return `rgba(${parts.join(', ')}, ${a})`;
  }
  return col;
}
