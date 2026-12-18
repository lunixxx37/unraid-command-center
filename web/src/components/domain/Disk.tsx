// Disk glyphs and row (DESIGN §6.10).
import { Tip, Bar, Pill } from '@/components/ui';
import { tempStatus } from '@/lib/chartTheme';
import * as f from '@/lib/format';
import type { Disk } from '@/shell/types';
import { t } from '@/i18n';

export function DiskGlyph({ kind, size = 1, activity }: { kind: Disk['kind']; size?: number; activity?: 'read' | 'write' | null }) {
  const w = 28 * size, h = 16 * size;
  const st = { fill: 'none', stroke: 'var(--cc-text-3)', strokeWidth: 1.2 };
  return (
    <svg viewBox="0 0 28 16" style={{ width: `${w / 16}rem`, height: `${h / 16}rem` }} className="flex-none" aria-label={kind}>
      {kind === 'hdd' && (
        <>
          <rect x="1" y="1" width="26" height="14" rx="2" {...st} />
          <circle cx="9" cy="8" r="4.2" {...st} />
          <circle cx="9" cy="8" r="1" fill="var(--cc-text-3)" />
          <path d="M20 4 L14 10" {...st} />
        </>
      )}
      {kind === 'nvme' && (
        <>
          <path d="M1 4 H25 L27 6 V12 H1 Z" {...st} />
          <path d="M5 8 H11 M13 8 H17" {...st} />
          <path d="M22 12 V10" {...st} />
        </>
      )}
      {kind === 'ssd' && (
        <>
          <rect x="4" y="1" width="20" height="14" rx="1.5" {...st} />
          <path d="M8 11 H14 M16 11 H18" {...st} />
        </>
      )}
      {kind === 'flash' && (
        <>
          <rect x="2" y="4" width="18" height="8" rx="1.5" {...st} />
          <rect x="20" y="5.5" width="6" height="5" {...st} />
        </>
      )}
      {activity && <circle cx={kind === 'hdd' ? 23 : 22} cy={kind === 'nvme' ? 8 : 4} r="1.6" fill={activity === 'read' ? 'var(--cc-series-1)' : 'var(--cc-series-2)'} />}
    </svg>
  );
}

export const diskKindLabel = (k: Disk['kind']) => (k === 'hdd' ? 'HDD' : k === 'nvme' ? 'NVMe' : k === 'ssd' ? 'SSD' : 'Flash');
export const tempKind = (k: Disk['kind']) => (k === 'hdd' ? 'hdd' : k === 'nvme' ? 'nvme' : 'ssd');

/** Row: glyph · name + size/type · temperature · fill bar (ticks at 80/90) · I/O. */
export function DiskRow({ d, onClick }: { d: Disk; onClick?: () => void }) {
  const pct = d.fsSize && d.fsUsed !== null ? (d.fsUsed / d.fsSize) * 100 : null;
  const io = d.io ? (Math.max(d.io.read ?? 0, d.io.write ?? 0) > 0 ? ((d.io.read ?? 0) >= (d.io.write ?? 0) ? `R ${f.io(d.io.read)}` : `W ${f.io(d.io.write)}`) : '–') : '–';
  const ts = tempStatus(d.temp, tempKind(d.kind));
  const parity = d.role === 'Parity';
  return (
    <div className={`grid grid-cols-[auto_minmax(0,1fr)_3rem_minmax(4rem,1.2fr)_5.5rem] items-center gap-3 py-1.5 text-sm ${onClick ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`} onClick={onClick}>
      <DiskGlyph kind={d.kind} activity={d.io && ((d.io.read ?? 0) > 0 || (d.io.write ?? 0) > 0) ? ((d.io.read ?? 0) >= (d.io.write ?? 0) ? 'read' : 'write') : null} />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 truncate text-fg-1">
          {d.name}
          {d.smart && d.smart.health !== 'ok' && d.smart.health !== 'unknown' && <Pill tone={d.smart.health === 'crit' ? 'crit' : 'warn'}>SMART</Pill>}
          {d.status !== 'DISK_OK' && <Pill tone="crit">{d.status}</Pill>}
        </div>
        <div className="num truncate text-2xs text-fg-3">{f.size(d.size)} · {diskKindLabel(d.kind)}{d.pool ? ` · ${d.pool}` : ''}</div>
      </div>
      <Tip content={d.temp === null ? (d.kind === 'flash' ? t('no temperature sensor') : d.spundown ? t('disk spun down') : t('no value')) : undefined}>
        <span className="num text-right" style={{ color: d.temp === null ? 'var(--cc-text-4)' : ts && ts !== 'ok' ? `var(--cc-${ts}-text)` : 'var(--cc-text-1)' }}>{f.temp(d.temp)}</span>
      </Tip>
      {parity ? (
        <span className="text-2xs text-fg-3">{t('no usage (parity)')}</span>
      ) : pct === null ? (
        <span className="text-2xs text-fg-4">–</span>
      ) : (
        <div className="flex items-center gap-2">
          <Bar value={pct} warn={80} crit={90} className="flex-1" />
          <span className="num w-9 text-right text-xs text-fg-2">{f.pct(pct)}</span>
        </div>
      )}
      <span className="num truncate text-right text-xs text-fg-2">{io}</span>
    </div>
  );
}
