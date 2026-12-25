// Storage panels: read/write per device, temperature per disk, shares.
import { useMemo, useState } from 'react';
import { t, tn } from '@/i18n';
import { Panel, Segmented, TimeSeries, Legend, useHidden, Skeleton, ErrorState, DataTable, Dot, Unavailable, type TsSeries, type Column } from '@/components/ui';
import { tempKind } from '@/components/domain';
import { useHistory, type Range, RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import type { Disk, StorageData } from '@/shell/types';
import { gapStep } from '../hardware/shared';

const COLORS = [1, 2, 3, 4, 6, 8, 7, 9];
const TEMP_LIMITS: Record<string, [number, number]> = { hdd: [45, 55], nvme: [60, 70], ssd: [50, 60] };

export function IoChart({ disks, range, className }: { disks: Disk[]; range: Range; className?: string }) {
  const [mode, setMode] = useState<'read' | 'write'>('read');
  const devs = useMemo(() => disks.map((d) => ({ name: d.name, device: d.device })), [disks.map((d) => `${d.name}:${d.device}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => devs.map((d) => `io.${d.device}.${mode}`), [devs, mode]);
  const extract = useMemo(() => (x: Record<string, { read: number; write: number }>) => Object.fromEntries(devs.map((d) => [`io.${d.device}.${mode}`, x[d.device]?.[mode]])), [devs, mode]);
  const h = useHistory(keys, range, 'diskio', extract);
  const { hidden, toggle, isolate } = useHidden();
  // keyed by name: a device can appear in more than one section of disks.ini, and ECharts rejects duplicate series ids
  const series: TsSeries[] = devs.map((d, i) => ({ key: d.name, name: d.name, data: h.data[keys[i]] ?? [], color: COLORS[i % COLORS.length], main: i === 0, area: false, hidden: hidden.has(d.name) }));
  return (
    <Panel
      title={t('Read and write')}
      live={h.live}
      className={className}
      bodyClassName="flex flex-col gap-2"
      actions={
        <Segmented
          size="sm"
          label={t('Direction')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'read', label: t('Read') },
            { value: 'write', label: t('Write') },
          ]}
        />
      }
    >
      <Legend items={devs.map((d, i) => ({ key: d.name, name: d.name, color: COLORS[i % COLORS.length] }))} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, devs.map((d) => d.name))} />
      {h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : h.loading && !Object.keys(h.data).length ? (
        <Skeleton className="min-h-48 flex-1" />
      ) : (
        <div className="min-h-48 flex-1">
          <TimeSeries series={series} windowMs={RANGE_MS[range]} live={h.live} intervalMs={3000} format={(v) => f.io(v)} axisFormat={(v) => f.io(v)} stepMs={gapStep(h.step, range)} zoomStrip={range !== '1h'} group="storage" ariaLabel={mode === 'read' ? t('Disk read I/O per device') : t('Disk write I/O per device')} />
        </div>
      )}
    </Panel>
  );
}

export function TempChart({ disks, range, className }: { disks: Disk[]; range: Range; className?: string }) {
  const list = useMemo(() => disks.filter((d) => d.kind !== 'flash'), [disks.map((d) => d.name).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => list.map((d) => `disk.${d.name}.temp`), [list]);
  const extract = useMemo(() => (s: StorageData) => Object.fromEntries(s.disks.map((d) => [`disk.${d.name}.temp`, d.temp])), []);
  const h = useHistory(keys, range, 'storage', extract);
  const { hidden, toggle, isolate } = useHidden();
  const visibleKinds = [...new Set(list.filter((d) => !hidden.has(d.name)).map((d) => tempKind(d.kind)))];
  const lim = visibleKinds.length === 1 ? TEMP_LIMITS[visibleKinds[0]] : null;
  const series: TsSeries[] = list.map((d, i) => ({ key: d.name, name: d.name, data: h.data[keys[i]] ?? [], color: COLORS[i % COLORS.length], main: i === 0, area: false, hidden: hidden.has(d.name) }));
  return (
    <Panel title={t('Temperatures')} meta={lim ? t('Thresholds {kind} {warn} / {crit} °C', { kind: visibleKinds[0].toUpperCase(), warn: lim[0], crit: lim[1] }) : t('Thresholds shown when a single disk type is selected')} live={h.live} className={className} bodyClassName="flex flex-col gap-2">
      <Legend items={list.map((d, i) => ({ key: d.name, name: d.name, color: COLORS[i % COLORS.length] }))} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, list.map((d) => d.name))} />
      {h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : h.loading && !Object.keys(h.data).length ? (
        <Skeleton className="min-h-48 flex-1" />
      ) : (
        <div className="min-h-48 flex-1">
          <TimeSeries series={series} windowMs={RANGE_MS[range]} live={h.live} intervalMs={3000} format={(v) => f.temp(v)} axisFormat={(v) => `${Math.round(v)}`} thresholds={lim ? [{ value: lim[0], tone: 'warn' }, { value: lim[1], tone: 'crit' }] : undefined} stepMs={gapStep(h.step, range)} zoomStrip={range !== '1h'} group="storage" ariaLabel={t('Disk temperatures')} />
        </div>
      )}
    </Panel>
  );
}

/** Unraid sometimes stores comments double-encoded (UTF-8 read as Latin-1); convert them back here. */
function fixText(s: string): string {
  if (!/[ÃÂ][\u0080-ÿ]/.test(s)) return s;
  try {
    return decodeURIComponent(escape(s));
  } catch {
    return s;
  }
}

type Share = StorageData['shares'][0];
const MOVER: Record<string, string> = { no: 'Array only', only: 'Pool only', yes: 'Pool → array', prefer: 'Array → pool' };

export function SharesPanel({ s, className }: { s: StorageData | undefined; className?: string }) {
  const arrayDisks = s?.disks.filter((d) => d.role === 'Data').map((d) => d.name) ?? [];
  const where = (sh: Share): string[] => {
    const pool = sh.pool ?? 'cache';
    if (sh.useCache === 'no') return arrayDisks.length ? arrayDisks : ['Array'];
    if (sh.useCache === 'only') return [pool];
    return [pool, ...(arrayDisks.length ? arrayDisks : ['Array'])];
  };
  const cols: Column<Share>[] = [
    {
      key: 'name',
      header: 'Share',
      mobile: 'primary',
      sort: (r) => r.name.toLowerCase(),
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-fg-1">{r.name}</span>
          {r.comment && <span className="truncate text-2xs text-fg-3">{fixText(r.comment)}</span>}
        </span>
      ),
      title: (r) => (r.comment ? fixText(r.comment) : r.name),
    },
    {
      key: 'where',
      header: t('Located on'),
      width: '13rem',
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          {where(r).map((w) => (
            <span key={w} className="num rounded-full border border-line-2 px-2 text-2xs leading-5 text-fg-2">
              {w}
            </span>
          ))}
        </span>
      ),
    },
    { key: 'mover', header: t('Mover rule'), width: '8.5rem', sort: (r) => r.useCache, cell: (r) => <span className="text-fg-2">{MOVER[r.useCache] ? t(MOVER[r.useCache]) : (r.useCache ?? '–')}</span> },
    { key: 'used', header: t('Used'), unavailable: t('Unraid computes the size per share only on request (Shares › Compute). The status file only contains the usage of the target disks, so no per-share value is shown here.'), cell: () => null },
    { key: 'free', header: t('Free on target'), align: 'right', width: '7rem', mobile: 'primary', sort: (r) => r.free, cell: (r) => f.size(r.free) },
    {
      key: 'state',
      header: t('Protection'),
      width: '9rem',
      sort: (r) => r.color,
      cell: (r) =>
        r.color.startsWith('green') ? (
          <span className="inline-flex items-center gap-1.5"><Dot tone="ok" /> {t('protected')}</span>
        ) : r.color.startsWith('yellow') ? (
          <span className="inline-flex items-center gap-1.5"><Dot tone="warn" /> {t('partly unprotected')}</span>
        ) : r.color.startsWith('red') ? (
          <span className="inline-flex items-center gap-1.5"><Dot tone="crit" /> {t('unprotected')}</span>
        ) : (
          <span className="text-fg-3">{r.color || '–'}</span>
        ),
    },
    { key: 'smb', header: 'SMB', unavailable: t('The server does not report the SMB export per share.'), cell: () => null },
  ];
  return (
    <Panel title="Shares" meta={s ? tn(s.shares.length, '{n} share', '{n} shares') : undefined} className={className} flush>
      {!s ? (
        <div className="p-4">
          <Skeleton lines={8} />
        </div>
      ) : (
        <>
          <div className="border-b border-line-1 p-3">
            <Unavailable compact title={t('Which shares use each disk? · not tracked')} reason={t('Without a size per share, disk usage cannot be split across shares.')} />
          </div>
          <DataTable rows={s.shares} columns={cols} rowKey={(r) => r.name} initialSort={{ key: 'name', dir: 'asc' }} />
        </>
      )}
    </Panel>
  );
}

