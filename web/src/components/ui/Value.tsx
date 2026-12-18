// Value with unit (DESIGN §3.4): digits count smoothly to the new value, brief flash on large figures.
import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '@/lib/prefs';
import type { Parts } from '@/lib/format';

interface Props {
  /** formatted parts (from lib/format *Parts) */
  parts: Parts;
  /** raw value for the count animation (optional) */
  raw?: number | null;
  /** formatter for intermediate animation values */
  fmt?: (n: number) => Parts;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
  className?: string;
  /** unit at full size (for small values) */
  unitFull?: boolean;
  flash?: boolean;
  /** minimum width in ch so neighbours do not jump when the value changes */
  minCh?: number;
  tone?: 'warn' | 'crit';
}

const SIZES: Record<string, string> = {
  sm: 'text-sm num', md: 'text-base num', lg: 'text-lg val', xl: 'text-xl val tracking-tight', '2xl': 'text-2xl val tracking-tight', '3xl': 'text-3xl val tracking-tight', '4xl': 'text-4xl val tracking-tight',
};

export function Value({ parts, raw, fmt, size = 'md', className = '', unitFull, flash, minCh, tone }: Props) {
  const [shown, setShown] = useState<Parts>(parts);
  const [flashKey, setFlashKey] = useState(0);
  const prev = useRef<number | null | undefined>(raw);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    const from = prev.current;
    prev.current = raw;
    if (raf.current) cancelAnimationFrame(raf.current);
    if (raw === null || raw === undefined || from === null || from === undefined || !fmt || reducedMotion() || from === raw) {
      setShown(parts);
      return;
    }
    const range = Math.max(Math.abs(from), Math.abs(raw), 1);
    if (Math.abs(raw - from) / range < 0.005) {
      setShown(parts);
      return;
    }
    if (flash) setFlashKey((k) => k + 1);
    const t0 = performance.now();
    const D = 600;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / D);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      if (k < 1) {
        setShown(fmt(from + (raw - from) * e));
        raf.current = requestAnimationFrame(step);
      } else setShown(parts);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, parts.value, parts.unit]);
  const isDash = parts.value === '–';
  const color = isDash ? 'var(--cc-text-4)' : tone === 'crit' ? 'var(--cc-crit-text)' : tone === 'warn' ? 'var(--cc-warn-text)' : undefined;
  return (
    <span className={`${SIZES[size]} ${className} whitespace-nowrap`} style={{ color, minWidth: minCh ? `${minCh}ch` : undefined, display: minCh ? 'inline-block' : undefined }}>
      <span key={flashKey} className={flashKey ? 'cc-flash' : undefined}>
        {shown.value}
      </span>
      {shown.unit && !isDash && (
        <span className="cc-unit" data-full={unitFull || size === 'sm' || size === 'md' ? '1' : undefined}>
          {shown.unit}
        </span>
      )}
    </span>
  );
}
