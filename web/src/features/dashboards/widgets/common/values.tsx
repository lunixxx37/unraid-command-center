// Key figures of dashboard widgets: BigValue (value size S–XL from the widget's Appearance or the dashboard
// design), sub-lines and a content-only KPI layout (the frame already provides the panel and title).
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { NaValue, Value } from '@/components/ui';
import type { Parts } from '@/lib/format';
import type { Appearance } from '../../model/types';
import { formatParts, type FormatOpts, type Quantity } from './format';

export type ValueSize = NonNullable<Appearance['valueSize']>;

/** Value size → Value component size (DS §3.2: xl 24 px, 2xl 32 px, 3xl 44 px, 4xl 64 px). */
const VALUE_SIZE: Record<ValueSize, 'xl' | '2xl' | '3xl' | '4xl'> = { S: 'xl', M: '2xl', L: '3xl', XL: '4xl' };
/** One step smaller, for secondary values next to the key figure. */
const SECONDARY_SIZE: Record<ValueSize, 'lg' | 'xl' | '2xl' | '3xl'> = { S: 'lg', M: 'xl', L: '2xl', XL: '3xl' };

const ValueSizeContext = createContext<ValueSize>('M');

/**
 * Provides the effective value size to a widget's content: the widget's Appearance › Value size, else the
 * dashboard's design value size. Rendered by the widget frame.
 */
export function ValueSizeProvider({ size, children }: { size: ValueSize | undefined; children: ReactNode }) {
  const parent = useContext(ValueSizeContext);
  return <ValueSizeContext.Provider value={size ?? parent}>{children}</ValueSizeContext.Provider>;
}

export function useValueSize(): ValueSize {
  return useContext(ValueSizeContext);
}

export interface BigValueProps {
  /** raw value in the quantity's input unit; null/undefined = no value */
  value: number | null | undefined;
  quantity: Quantity;
  /** unit and decimals (from formatterFor / the widget settings) */
  format?: FormatOpts;
  /** explicit size; default from ValueSizeProvider */
  size?: ValueSize;
  /** secondary figure: one step smaller */
  secondary?: boolean;
  tone?: 'warn' | 'crit';
  /** minimum width in ch so the layout does not jump */
  minCh?: number;
  /** without a value: hatched pill with this word and tooltip (DS §6.20 "Value unavailable") */
  naLabel?: string;
  naReason?: ReactNode;
  className?: string;
}

/** Large figure with unit, count animation and threshold tone (DS §3.3, §3.4). */
export function BigValue({ value, quantity, format, size, secondary, tone, minCh, naLabel, naReason, className = '' }: BigValueProps) {
  const ctx = useValueSize();
  const s = size ?? ctx;
  const vs = secondary ? SECONDARY_SIZE[s] : VALUE_SIZE[s];
  const isValue = typeof value === 'number' && Number.isFinite(value);
  if (!isValue && (naLabel || naReason)) return <NaValue label={naLabel} reason={naReason} size={vs === 'lg' || vs === 'xl' ? 'xl' : '2xl'} />;
  const fmt = (n: number): Parts => formatParts(n, quantity, format);
  return <Value parts={formatParts(value, quantity, format)} raw={isValue ? value : null} fmt={fmt} size={vs} tone={tone} minCh={minCh} flash={!secondary} className={className} />;
}

/**
 * Label a StatLayout folds into its sub-line when the label row has no room (`foldLabel="sub"`). The first SubLine
 * inside the sub reads it and leads with it.
 */
const FoldedLabelContext = createContext<ReactNode>(null);

/** Sub-line under a key figure: parts joined with " · " (12 px, text-3). */
export function SubLine({ parts, className = '' }: { parts: ReactNode[]; className?: string }) {
  const folded = useContext(FoldedLabelContext);
  const items = (folded ? [folded, ...parts] : parts).filter((p) => p !== null && p !== undefined && p !== false && p !== '');
  if (!items.length) return null;
  const line = (
    <div className={`min-w-0 truncate text-xs text-fg-3 ${className}`}>
      {items.map((p, i) => (
        <span key={i}>
          {i > 0 && <span className="text-fg-4"> · </span>}
          {p}
        </span>
      ))}
    </div>
  );
  // nested sub-lines do not repeat the label
  return folded ? <FoldedLabelContext.Provider value={null}>{line}</FoldedLabelContext.Provider> : line;
}

/** Where a StatLayout's label goes when the label row does not fit. */
type LabelPlace = 'row' | 'sub' | 'value';

/**
 * Content-only KPI layout (DS §6.2 without the panel): optional label row (label, pill), value bottom-left,
 * optional sparkline or aside at 42 % on the right (dropped in narrow widgets), optional sub-line.
 *
 * The label row is only shown where it fits above the value and the sub-line (measured, px): the value row may
 * shrink and its figure then overflows upward, which is harmless into the panel padding but drew the value over the
 * label (QA: "ETH0" and the ↓ arrow on top of "18.3 kbit/s" in the NOC template). Without room the label moves into
 * the sub-line (`foldLabel="sub"`, read by the first SubLine of `sub`) or, by default and when there is no sub-line,
 * to the right end of the value row, where it truncates first; the pill is dropped with the row.
 */
export function StatLayout({ value, aside, sub, pill, label, wideValue, foldLabel = 'value' }: { value: ReactNode; aside?: ReactNode; sub?: ReactNode; pill?: ReactNode; label?: ReactNode; wideValue?: boolean; foldLabel?: 'sub' | 'value' }) {
  const hasAside = !!aside;
  const hasHead = !!(label || pill);
  const hasSub = sub !== null && sub !== undefined && sub !== false;
  const place = useLabelPlace(hasHead, !!pill, hasSub && foldLabel === 'sub' ? 'sub' : 'value');
  const { outer, head, val, subRef } = place.refs;
  const cols = !hasAside ? 'grid-cols-1' : wideValue ? 'grid-cols-[minmax(0,1fr)_42%] @max-[24rem]:grid-cols-1' : 'grid-cols-[minmax(0,1fr)_42%] @max-[12rem]:grid-cols-1';
  const inValue = place.at === 'value' && !!label;
  return (
    <div ref={outer} className="@container flex h-full min-h-0 w-full">
      <div className={`grid min-h-0 w-full grid-rows-[auto_minmax(0,1fr)_auto] gap-x-3 ${cols}`}>
        <div ref={head} className="col-span-full flex min-w-0 items-center gap-2">
          {place.at === 'row' && label && <span className="label-micro min-w-0 truncate">{label}</span>}
          {place.at === 'row' && pill && <span className="ml-auto flex-none">{pill}</span>}
        </div>
        <div ref={val} className={`flex min-w-0 self-end ${inValue ? 'items-baseline gap-2' : 'items-end'}`}>
          {inValue ? <span className="flex min-w-0 shrink items-end">{value}</span> : value}
          {inValue && <span className="label-micro ml-auto min-w-0 shrink-[1000] truncate text-right">{label}</span>}
        </div>
        {hasAside && <div className={`col-start-2 row-start-2 min-w-0 self-end ${wideValue ? '@max-[24rem]:hidden' : '@max-[12rem]:hidden'}`}>{aside}</div>}
        <div ref={subRef} className="col-span-full mt-1 min-w-0">
          {place.at === 'sub' && label ? <FoldedLabelContext.Provider value={label}>{sub}</FoldedLabelContext.Provider> : sub}
        </div>
      </div>
    </div>
  );
}

/**
 * Placement of a StatLayout label row: 'row' where the row, the value and the sub-line fit the content height,
 * otherwise `fallback`. Natural heights are remembered while shown (the hidden row is estimated from the root font
 * size: 16 px label line, 20 px with a pill), so the decision does not flip back and forth. Unmeasured (0 px, first
 * paint and jsdom) = 'row'.
 */
function useLabelPlace(hasHead: boolean, hasPill: boolean, fallback: Exclude<LabelPlace, 'row'>) {
  const outer = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const val = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const headH = useRef(0);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const el = outer.current;
    if (!el || !hasHead) return;
    const calc = () => {
      const h = el.clientHeight;
      if (h <= 0) return setFits(true);
      const hr = head.current;
      if (hr && hr.childElementCount > 0 && hr.offsetHeight > 0) headH.current = hr.offsetHeight;
      const rem = parseFloat(getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16;
      const headNeed = headH.current || (hasPill ? 1.25 : 1) * rem;
      const s = subRef.current;
      const subNeed = s ? s.offsetHeight + (parseFloat(getComputedStyle(s).marginTop) || 0) : 0;
      const v = val.current?.offsetHeight ?? 0;
      setFits(headNeed + v + subNeed <= h + 0.5);
    };
    calc();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(calc);
    for (const n of [el, val.current, subRef.current]) if (n) ro.observe(n);
    return () => ro.disconnect();
  }, [hasHead, hasPill]);
  return { at: (!hasHead || fits ? 'row' : fallback) as LabelPlace, refs: { outer, head, val, subRef } };
}
