// Miniature of a theme preset (spec §8.1): three panels on the preset's background with a sample value, a bar
// and a curve, drawn in the preset's own colours. The colours are data (presets.json through model/presets.ts,
// or a user preset), never literals in this file.

import { memo, type CSSProperties } from 'react';
import { resolveColorValue } from '../../model/color';
import type { PresetStyle } from '../../model/presets';
import type { Background } from '../../model/types';

export interface MiniatureProps {
  style: PresetStyle;
  /** the preset's background (solid → Background role; gradient → its two stops) */
  background?: Background;
  className?: string;
}

function col(v: string | undefined, style: PresetStyle, fallback: string): string {
  return (v && resolveColorValue(v, style.roles)) || fallback;
}

export const PresetMiniature = memo(function PresetMiniature({ style, background, className = '' }: MiniatureProps) {
  const r = style.roles;
  const bg = col(r.background, style, 'transparent');
  const panel = col(r.panel, style, bg);
  const border = col(r.border, style, panel);
  const text = col(r.text, style, 'currentColor');
  const text3 = col(style.pins?.['--cc-text-3'], style, text);
  const primary = col(r.primary, style, text);
  const secondary = col(r.secondary, style, primary);
  const accent = col(r.accent, style, primary);
  const radius = Math.round(Math.min(24, style.radius) * 0.45);
  const bw = style.borderWidth === 0 ? 0 : style.borderWidth === 2 ? 1.5 : 1;

  let backgroundImage: string | undefined;
  if (background?.kind === 'gradient') backgroundImage = `linear-gradient(${background.angle}deg, ${col(background.from, style, bg)}, ${col(background.to, style, bg)})`;

  const root: CSSProperties = { backgroundColor: bg, backgroundImage, color: text };
  const box: CSSProperties = { background: panel, borderRadius: radius, boxShadow: bw ? `inset 0 0 0 ${bw}px ${border}` : undefined };

  return (
    <span className={`cd-mini ${className}`} style={root} aria-hidden>
      {style.rasterDots && <span className="cd-mini-dots" style={{ backgroundImage: `radial-gradient(${border} 0.6px, transparent 0.9px)` }} />}
      <span className="cd-mini-panel cd-mini-a" style={box}>
        <span className="cd-mini-mark" style={{ background: accent }} />
        <span className="cd-mini-label" style={{ background: text3 }} />
        <span className="cd-mini-value" style={{ color: text, fontFamily: style.numbers === 'mono' ? 'var(--cc-font-mono)' : undefined }}>
          42<span style={{ color: text3 }}>%</span>
        </span>
      </span>
      <span className="cd-mini-panel cd-mini-b" style={box}>
        <span className="cd-mini-label" style={{ background: text3 }} />
        <span className="cd-mini-track" style={{ background: border }}>
          <span style={{ background: primary }} />
        </span>
        <span className="cd-mini-track cd-mini-track-2" style={{ background: border }}>
          <span style={{ background: secondary }} />
        </span>
      </span>
      <span className="cd-mini-panel cd-mini-c" style={box}>
        <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="cd-mini-chart">
          <path d="M0 26 L12 20 L22 23 L34 12 L46 16 L58 7 L70 13 L82 9 L100 14" fill="none" style={{ stroke: primary }} strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          <path d="M0 30 L14 27 L26 29 L38 24 L50 26 L62 21 L74 24 L86 20 L100 23" fill="none" style={{ stroke: secondary }} strokeWidth={1.2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" opacity={0.85} />
        </svg>
      </span>
    </span>
  );
});
