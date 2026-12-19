// Line glyphs of the library tiles (spec §5.3): a 64 × 28 drawing of the widget's default variant, in the
// accent colour (currentColor). Deliberately a glyph and not live data, so 51 tiles open no subscriptions.

import { memo } from 'react';
import type { WidgetType } from '../../widgets/types';

export type GlyphKind = 'stat' | 'gauge' | 'line' | 'bars' | 'columns' | 'list' | 'matrix' | 'map' | 'text' | 'clock' | 'divider' | 'spacer' | 'status';

/** Glyph per catalogue type (the default variant of §7). */
const BY_TYPE: Record<string, GlyphKind> = {
  'sys.cpu': 'stat', 'sys.cores': 'matrix', 'sys.ram': 'bars', 'sys.load': 'line', 'sys.uptime': 'text', 'sys.temp': 'gauge',
  'gpu.usage': 'stat', 'gpu.temp': 'stat', 'gpu.vram': 'bars', 'gpu.power': 'stat', 'gpu.fan': 'stat',
  'sto.overview': 'bars', 'sto.usage': 'bars', 'sto.temps': 'list', 'sto.io': 'line', 'sto.smart': 'list', 'sto.array': 'status',
  'net.down': 'stat', 'net.up': 'stat', 'net.throughput': 'stat', 'net.history': 'line', 'net.conns': 'stat', 'net.ifaces': 'list', 'net.errors': 'stat', 'net.distribution': 'bars',
  'geo.map': 'map', 'geo.incoming': 'list', 'geo.countries': 'bars', 'geo.ips': 'list', 'sec.events': 'columns', 'sec.logins': 'columns',
  'dkr.overview': 'stat', 'dkr.running': 'list', 'dkr.cpu': 'line', 'dkr.ram': 'line', 'dkr.net': 'list', 'dkr.status': 'matrix',
  'log.stream': 'list', 'log.events': 'list', 'log.critical': 'list', 'log.warnings': 'bars', 'log.timeline': 'columns',
  'gen.text': 'text', 'gen.markdown': 'text', 'gen.clock': 'clock', 'gen.date': 'text', 'gen.header': 'text', 'gen.divider': 'divider', 'gen.spacer': 'spacer', 'gen.status': 'status', 'gen.info': 'stat',
};

/** Glyph of a widget type: the catalogue table, otherwise a guess from the default variant id. */
export function glyphKind(def: Pick<WidgetType, 'type' | 'variants'>): GlyphKind {
  const known = BY_TYPE[def.type];
  if (known) return known;
  const v = (def.variants[0]?.value ?? '').toLowerCase();
  if (/gauge|ring|donut/.test(v)) return 'gauge';
  if (/map/.test(v)) return 'map';
  if (/cell|matrix|heat|grid/.test(v)) return 'matrix';
  if (/column|stacked|timeline|per-hour/.test(v)) return 'columns';
  if (/bar/.test(v)) return 'bars';
  if (/line|chart|history|area|spark/.test(v)) return 'line';
  if (/list|table|rows|top|stream/.test(v)) return 'list';
  if (/text|markdown|title/.test(v)) return 'text';
  return 'stat';
}

/** SVG content per glyph (viewBox 0 0 64 28, stroke = currentColor). */
function GlyphPaths({ kind }: { kind: GlyphKind }) {
  switch (kind) {
    case 'stat':
      return (
        <>
          <path d="M4 20h14M4 9h8" />
          <path d="M34 22l6-8 6 4 6-10 8 6" opacity={0.7} />
        </>
      );
    case 'gauge':
      return (
        <>
          <path d="M20 24a13 13 0 1 1 24 0" opacity={0.35} />
          <path d="M20 24a13 13 0 0 1 17.6-12.2" />
          <path d="M32 21l5-6" opacity={0.7} />
        </>
      );
    case 'line':
      return <path d="M2 20l8-6 6 3 8-10 8 7 8-9 8 6 8-4 6 3" />;
    case 'bars':
      return (
        <>
          <path d="M4 8h56" opacity={0.3} />
          <path d="M4 8h36" />
          <path d="M4 15h56" opacity={0.3} />
          <path d="M4 15h48" />
          <path d="M4 22h56" opacity={0.3} />
          <path d="M4 22h22" />
        </>
      );
    case 'columns':
      return <path d="M8 25v-7M16 25v-13M24 25v-5M32 25v-16M40 25v-9M48 25v-19M56 25v-11" />;
    case 'list':
      return (
        <>
          <path d="M6 7h.01M6 14h.01M6 21h.01" strokeWidth={3} />
          <path d="M12 7h30M12 14h24M12 21h28" />
          <path d="M50 7h8M50 14h8M50 21h8" opacity={0.6} />
        </>
      );
    case 'matrix':
      return <path d="M6 5h6v6H6zM16 5h6v6h-6zM26 5h6v6h-6zM36 5h6v6h-6zM46 5h6v6h-6zM6 16h6v6H6zM16 16h6v6h-6zM26 16h6v6h-6zM36 16h6v6h-6zM46 16h6v6h-6z" />;
    case 'map':
      return (
        <>
          <path d="M5 14a27 10 0 1 0 54 0a27 10 0 1 0-54 0" opacity={0.35} />
          <path d="M32 4v20M10 9.5h44M10 18.5h44" opacity={0.2} />
          <path d="M18 17c6-9 18-11 28-6" />
          <path d="M18 17h.01M46 11h.01" strokeWidth={3.5} />
        </>
      );
    case 'text':
      return <path d="M10 8h44M10 14h30M10 20h36" />;
    case 'clock':
      return (
        <>
          <path d="M22 14a10 10 0 1 0 20 0a10 10 0 1 0-20 0" />
          <path d="M32 9v5l3.5 2.5" />
        </>
      );
    case 'divider':
      return (
        <>
          <path d="M6 14h52" />
          <path d="M6 7h20M6 21h28" opacity={0.25} />
        </>
      );
    case 'spacer':
      return <path d="M8 6h48v16H8z" strokeDasharray="3 3" opacity={0.7} />;
    case 'status':
      return (
        <>
          <path d="M12 14h.01" strokeWidth={6} />
          <path d="M22 11h26M22 18h16" />
        </>
      );
  }
}

/** The tile glyph (decorative). */
export const WidgetGlyph = memo(function WidgetGlyph({ kind, className }: { kind: GlyphKind; className?: string }) {
  return (
    <svg viewBox="0 0 64 28" className={className} aria-hidden focusable="false">
      <GlyphPaths kind={kind} />
    </svg>
  );
});
