// Lists of dashboard widgets, consistent with the existing domain components (DS §6.7 top list, 30 px rows):
// rows that do not fit the widget height are dropped from the bottom instead of scrolling (as the Overview),
// with an "n more" line and an optional "Others" aggregate.
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Dot, SplitBar, TopList } from '@/components/ui';
import { tn } from '@/i18n';
import * as f from '@/lib/format';

/** Row height of list rows in rem (DS §6.7: 30 px). */
export const ROW_REM = 1.875;

/**
 * How many rows of `rowRem` fit into the element (ResizeObserver). Infinity until measured when `enabled` is
 * false (stacked mobile layouts show everything).
 */
export function useFitRows(rowRem = ROW_REM, enabled = true): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [n, setN] = useState(enabled ? 0 : Infinity);
  useLayoutEffect(() => {
    if (!enabled) {
      setN(Infinity);
      return;
    }
    if (!el) return;
    const calc = () => {
      const rem = parseFloat(getComputedStyle(el).fontSize) || 16;
      setN(Math.max(0, Math.floor((el.clientHeight + 1) / (rowRem * rem))));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, rowRem, enabled]);
  return [setEl, n];
}

/**
 * The first `n` items; the rest is folded into one "Others" item when `others` is given (spec §7.6 entries
 * "plus Others"). `rest` is the number of items not shown individually.
 */
export function topN<T>(items: readonly T[], n: number, others?: (rest: T[]) => T): { shown: T[]; rest: number } {
  if (items.length <= n) return { shown: [...items], rest: 0 };
  if (others && n >= 1) {
    const head = items.slice(0, n - 1);
    const tail = items.slice(n - 1);
    return { shown: [...head, others(tail)], rest: tail.length };
  }
  return { shown: items.slice(0, n), rest: items.length - n };
}

/** "3 more" line under a cut list. */
export function MoreLine({ n, className = '' }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return <div className={`num flex-none pt-1 text-xs text-fg-3 ${className}`}>{tn(n, '{n} more', '{n} more')}</div>;
}

export interface FitTopListProps<T> {
  items: readonly T[];
  name: (t: T) => ReactNode;
  value: (t: T) => number;
  display: (t: T) => ReactNode;
  lead?: (t: T, i: number) => ReactNode;
  /** maximum entries (setting "Entries"); the height may show fewer */
  max?: number;
  color?: string | ((t: T) => string);
  /** fold the entries that do not fit into one "Others" row */
  others?: (rest: T[]) => T;
  onClick?: (t: T) => void;
  /** fit rows to the height (false in stacked layouts) */
  fit?: boolean;
}

/** Top list (rank · name · bar relative to the largest · value) that fits its height. */
export function FitTopList<T>({ items, name, value, display, lead, max = 8, color, others, onClick, fit = true }: FitTopListProps<T>) {
  const [ref, fits] = useFitRows(ROW_REM, fit);
  // Reserve one row for the "n more" line when the list is cut and not folded.
  const room = Math.min(max, fits);
  const cut = items.length > room;
  const n = cut && !others ? Math.max(0, room - 1) : room;
  const { shown, rest } = topN(items, n, others);
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col overflow-hidden">
      <TopList items={shown} name={name} value={value} display={display} lead={lead} max={shown.length} color={color} onClick={onClick} />
      {!others && <MoreLine n={rest} />}
    </div>
  );
}

export interface ListRowProps {
  /** dot, icon or rank on the left */
  lead?: ReactNode;
  name: ReactNode;
  /** secondary text after the name (text-3) */
  meta?: ReactNode;
  /** right-aligned value (num) */
  value?: ReactNode;
  /** pill or extra element right of the value */
  aside?: ReactNode;
  onClick?: () => void;
  title?: string;
}

/** One 30 px list row in the style of TopList / container rows. */
export function ListRow({ lead, name, meta, value, aside, onClick, title }: ListRowProps) {
  return (
    <li
      className={`grid h-[1.875rem] grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 text-sm ${onClick ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`}
      onClick={onClick}
      title={title}
    >
      <span className="flex w-4 justify-center">{lead}</span>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="truncate text-fg-1">{name}</span>
        {meta && <span className="truncate text-xs text-fg-3">{meta}</span>}
      </span>
      <span className="num text-right text-fg-1">{value}</span>
      {aside ? <span className="flex-none">{aside}</span> : <span />}
    </li>
  );
}

/** Rows that fit the height, then "n more". `rows` are rendered in order (use ListRow). */
export function FitRows<T>({ items, row, max = Infinity, fit = true, rowRem = ROW_REM }: { items: readonly T[]; row: (t: T, i: number) => ReactNode; max?: number; fit?: boolean; rowRem?: number }) {
  const [ref, fits] = useFitRows(rowRem, fit);
  const room = Math.min(max, fits);
  const n = items.length > room ? Math.max(0, room - 1) : room;
  const shown = items.slice(0, n);
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col overflow-hidden">
      <ul className="flex flex-col">{shown.map((t, i) => row(t, i))}</ul>
      <MoreLine n={items.length - shown.length} />
    </div>
  );
}

/** Status dot for list leads (shape per status, DS §6.9). */
export function StatusLead({ tone, label }: { tone: 'ok' | 'warn' | 'crit' | 'info' | 'off' | 'na'; label?: string }) {
  return <Dot tone={tone} label={label} />;
}

/** ↓ / ↑ split bar (download = series 1, upload = series 2); each segment names its rate in the tooltip. */
export function DirectionSplit({ rx, tx, rxLabel, txLabel, format = f.rate }: { rx: number | null; tx: number | null; rxLabel: string; txLabel: string; format?: (v: number | null) => string }) {
  const a = Math.max(0, rx ?? 0);
  const b = Math.max(0, tx ?? 0);
  return (
    <SplitBar
      parts={[
        { value: a, color: 'var(--cc-series-1)', label: `↓ ${rxLabel} ${format(rx)}` },
        { value: b, color: 'var(--cc-series-2)', label: `↑ ${txLabel} ${format(tx)}` },
      ]}
      total={a + b || 1}
    />
  );
}
