// Table (DESIGN §6.8): sticky header, sorting, virtualisation from 100 rows, card list below 640 px,
// columns without a data source are hatched.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, CircleSlash } from 'lucide-react';
import { useMedia } from '@/lib/hooks';
import { Tip } from './Tooltip';
import { t } from '@/i18n';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  sort?: (row: T) => number | string | null;
  align?: 'right' | 'left';
  width?: string;
  /** Column without a data source (hatched, reason as tooltip) */
  unavailable?: string;
  /** role on phones: primary / secondary column */
  mobile?: 'primary' | 'secondary' | 'hide';
  title?: (row: T) => string | undefined;
}

export function DataTable<T>({ rows, columns, rowKey, onRowClick, selectedKey, initialSort, maxHeight, empty, rowClassName, dense }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; selectedKey?: string | null; initialSort?: { key: string; dir: 'asc' | 'desc' }; maxHeight?: string; empty?: ReactNode; rowClassName?: (r: T) => string | undefined; dense?: boolean }) {
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(initialSort ?? null);
  const mobile = useMedia('(max-width: 639px)');
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const s = col.sort;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = s(a), vb = s(b);
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'de')) * dir;
    });
  }, [rows, sort, columns]);
  const scroll = useRef<HTMLDivElement>(null);
  const rowH = dense ? 30 : 36;
  const virtual = sorted.length > 100;
  const v = useVirtualizer({ count: sorted.length, getScrollElement: () => scroll.current, estimateSize: () => rowH, overscan: 10, enabled: virtual && !mobile });

  if (mobile) {
    const primary = columns.filter((c) => c.mobile === 'primary');
    const prim = primary.length ? primary : columns.slice(0, 2);
    const rest = columns.filter((c) => !prim.includes(c) && c.mobile !== 'hide' && !c.unavailable);
    return (
      <div className="flex flex-col gap-2 p-2" style={{ maxHeight, overflowY: maxHeight ? 'auto' : undefined }}>
        {sorted.length === 0 && empty}
        {sorted.slice(0, 300).map((r) => (
          <div key={rowKey(r)} className={`cc-panel-inset px-3 py-2.5 ${onRowClick ? 'cursor-pointer' : ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
            <div className="flex items-center justify-between gap-3 text-sm text-fg-1">
              {prim.map((c) => (
                <div key={c.key} className={c.align === 'right' ? 'text-right' : 'min-w-0 truncate'}>
                  {c.cell(r)}
                </div>
              ))}
            </div>
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
              {rest.map((c) => (
                <div key={c.key} className="contents">
                  <dt className="label-micro">{c.header}</dt>
                  <dd className="min-w-0 truncate text-fg-2">{c.cell(r)}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    );
  }

  const head = (
    <thead>
      <tr>
        {columns.map((c) => {
          const active = sort?.key === c.key;
          return (
            <th
              key={c.key}
              className={c.align === 'right' ? 'r' : ''}
              style={{ width: c.unavailable ? '4rem' : c.width }}
              data-sortable={c.sort ? '1' : undefined}
              data-sorted={active ? sort!.dir : undefined}
              aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
              scope="col"
              onClick={() => {
                if (!c.sort) return;
                setSort((s) => (s?.key !== c.key ? { key: c.key, dir: 'desc' } : s.dir === 'desc' ? { key: c.key, dir: 'asc' } : null));
              }}
            >
              <span className={`inline-flex items-center gap-1 ${c.align === 'right' ? 'flex-row-reverse' : ''}`}>
                {c.unavailable ? (
                  <Tip content={c.unavailable}>
                    <span className="inline-flex items-center gap-1">
                      <CircleSlash className="size-3" />
                      {c.header}
                    </span>
                  </Tip>
                ) : (
                  c.header
                )}
                {active && (sort!.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
              </span>
            </th>
          );
        })}
      </tr>
    </thead>
  );
  const renderRow = (r: T, style?: React.CSSProperties) => {
    const k = rowKey(r);
    return (
      <tr key={k} style={style} data-selected={selectedKey === k ? '1' : undefined} data-clickable={onRowClick ? '1' : undefined} onClick={onRowClick ? () => onRowClick(r) : undefined} className={rowClassName?.(r)}>
        {columns.map((c) =>
          c.unavailable ? (
            <td key={c.key} className="hatch" aria-label={t('not recorded')} />
          ) : (
            <td key={c.key} className={c.align === 'right' ? 'r num' : ''} title={c.title?.(r)} style={dense ? { height: '1.875rem' } : undefined}>
              {c.cell(r)}
            </td>
          ),
        )}
      </tr>
    );
  };
  return (
    <div ref={scroll} className="overflow-auto" style={{ maxHeight }}>
      <table className="cc-table" style={{ tableLayout: 'fixed' }}>
        {head}
        <tbody>
          {sorted.length === 0 && (
            <tr>
              <td colSpan={columns.length} style={{ maxWidth: 'none', height: 'auto' }}>
                {empty}
              </td>
            </tr>
          )}
          {virtual ? (
            <>
              {v.getVirtualItems().length > 0 && <tr style={{ height: v.getVirtualItems()[0].start }} aria-hidden />}
              {v.getVirtualItems().map((vi) => renderRow(sorted[vi.index]))}
              {v.getVirtualItems().length > 0 && <tr style={{ height: v.getTotalSize() - v.getVirtualItems()[v.getVirtualItems().length - 1].end }} aria-hidden />}
            </>
          ) : (
            sorted.map((r) => renderRow(r))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Copyable mono value (IP, port). */
export function Copyable({ value, children }: { value: string; children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <Tip content={copied ? t('Copied') : t('Click to copy')}>
      <button
        className="num max-w-full truncate text-left hover:text-fg-1"
        onClick={(e) => {
          e.stopPropagation();
          navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          });
        }}
      >
        {children ?? value}
      </button>
    </Tip>
  );
}
