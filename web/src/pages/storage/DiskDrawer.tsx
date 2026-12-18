// Disk drawer (?disk=): overview (temperature and I/O history), SMART attributes (notable ones first), identity.
import { useMemo, useState } from 'react';
import { t } from '@/i18n';
import { Info } from 'lucide-react';
import { Drawer, Tabs, Segmented, TimeSeries, Skeleton, ErrorState, Pill, EmptyState } from '@/components/ui';
import { diskKindLabel, tempKind } from '@/components/domain';
import { useApi } from '@/lib/hooks';
import { useHistory, type Range, RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import type { Disk } from '@/shell/types';
import { gapStep } from '../hardware/shared';
import { SmartPill, TempValue, roleLabel, fillPct } from './DiskCard';

interface SmartAttr { id?: number; name: string; value?: number; worst?: number; thresh?: number; raw: string; failed?: string; flag?: 'warn' | 'crit' }
interface SmartDetail { kind: 'ata' | 'nvme' | 'none'; health: string; issues: string[]; attrs: SmartAttr[]; powerOnHours: number | null; wear: number | null }

const WATCH_ATA = new Set([5, 187, 188, 197, 198, 199]);
const WATCH_NVME = new Set(['Critical Warning', 'Percentage Used', 'Available Spare', 'Media and Data Integrity Errors']);
const TEMP_LIMITS: Record<string, [number, number]> = { hdd: [45, 55], nvme: [60, 70], ssd: [50, 60] };

const RANGES: { value: Range; label: string }[] = [
  { value: '1h', label: '1 h' },
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 d' },
  { value: '30d', label: '30 d' },
];

export function DiskDrawer({ d, onClose }: { d: Disk | null; onClose: () => void }) {
  const [tab, setTab] = useState<'overview' | 'smart' | 'id'>('overview');
  return (
    <Drawer
      open={!!d}
      onClose={onClose}
      title={d ? d.name : ''}
      status={d && <SmartPill d={d} />}
      tabs={
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'overview', label: t('Overview') },
            { value: 'smart', label: 'SMART' },
            { value: 'id', label: t('Identity') },
          ]}
        />
      }
    >
      {d && (tab === 'overview' ? <Overview d={d} /> : tab === 'smart' ? <Smart d={d} /> : <Identity d={d} />)}
    </Drawer>
  );
}

function Overview({ d }: { d: Disk }) {
  const [range, setRange] = useState<Range>('1h');
  const tKeys = useMemo(() => [`disk.${d.name}.temp`], [d.name]);
  const ioKeys = useMemo(() => [`io.${d.device}.read`, `io.${d.device}.write`], [d.device]);
  const ioEx = useMemo(() => (x: Record<string, { read: number; write: number }>) => ({ [`io.${d.device}.read`]: x[d.device]?.read, [`io.${d.device}.write`]: x[d.device]?.write }), [d.device]);
  const th = useHistory(tKeys, range);
  const ioh = useHistory(ioKeys, range, 'diskio', ioEx);
  const lim = TEMP_LIMITS[tempKind(d.kind)];
  const pct = fillPct(d);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-3">
        <div>
          <div className="label-micro">{t('Temperature')}</div>
          <TempValue d={d} />
        </div>
        <div>
          <div className="label-micro">{t('Usage')}</div>
          <div className="val text-xl tracking-tight text-fg-1">{d.role === 'Parity' ? <span className="text-sm text-fg-3">{t('Parity')}</span> : f.pct(pct)}</div>
        </div>
        <div>
          <div className="label-micro">{t('Errors')}</div>
          <div className="val text-xl tracking-tight" style={{ color: d.errors ? 'var(--cc-crit-text)' : 'var(--cc-text-1)' }}>{f.count(d.errors)}</div>
        </div>
      </div>
      <div className="flex items-center justify-between">
        <span className="label-micro">{t('History')}</span>
        <Segmented size="sm" label={t('Time range')} value={range} options={RANGES.map((x) => ({ ...x, label: t(x.label) }))} onChange={setRange} />
      </div>
      <div>
        <div className="mb-1 text-xs text-fg-3">{t('Temperature')}</div>
        {d.kind === 'flash' ? (
          <p className="text-sm text-fg-3">{t('no temperature sensor')}</p>
        ) : th.error ? (
          <ErrorState title={t('History could not be loaded')} reason={th.error} />
        ) : th.loading && !th.data[tKeys[0]] ? (
          <Skeleton className="h-40" />
        ) : (
          <TimeSeries series={[{ key: 't', name: t('Temperature'), data: th.data[tKeys[0]] ?? [], color: 1, main: true }]} windowMs={RANGE_MS[range]} format={(v) => f.temp(v)} axisFormat={(v) => `${Math.round(v)}`} thresholds={lim ? [{ value: lim[0], tone: 'warn' }, { value: lim[1], tone: 'crit' }] : undefined} yMax={lim ? lim[1] + 10 : undefined} stepMs={gapStep(th.step, range)} height="10rem" group="disk-drawer" ariaLabel={t('Temperature {name}', { name: d.name })} />
        )}
      </div>
      <div>
        <div className="mb-1 text-xs text-fg-3">{t('Read above, write below')}</div>
        {ioh.loading && !ioh.data[ioKeys[0]] ? (
          <Skeleton className="h-40" />
        ) : (
          <TimeSeries
            series={[
              { key: 'r', name: t('Read'), data: ioh.data[ioKeys[0]] ?? [], color: 1, main: true },
              { key: 'w', name: t('Write'), data: ioh.data[ioKeys[1]] ?? [], color: 2, negative: true, area: true },
            ]}
            mirrored
            windowMs={RANGE_MS[range]}
            live={ioh.live}
            intervalMs={3000}
            format={(v) => f.io(v)}
            axisFormat={(v) => f.io(v)}
            stepMs={gapStep(ioh.step, range)}
            height="10rem"
            group="disk-drawer"
            ariaLabel={t('Disk I/O {name}', { name: d.name })}
          />
        )}
      </div>
    </div>
  );
}

function Smart({ d }: { d: Disk }) {
  const s = useApi<SmartDetail>(d.smart && d.smart.kind !== 'none' ? `/storage/smart/${encodeURIComponent(d.name)}` : null);
  if (!d.smart || d.smart.kind === 'none') return <EmptyState title={t('No SMART data')} condition={d.kind === 'flash' ? t('USB flash drives do not report SMART.') : t('Unraid has not stored any SMART data for this disk.')} />;
  if (s.error) return <ErrorState title={t('SMART data could not be loaded')} reason={s.error.message} detail={`GET /api/storage/smart/${d.name} · ${s.error.status}`} onRetry={s.reload} />;
  if (!s.data) return <Skeleton lines={10} />;
  const watched = (a: SmartAttr) => (s.data!.kind === 'ata' ? a.id !== undefined && WATCH_ATA.has(a.id) : WATCH_NVME.has(a.name)) || !!a.flag;
  const top = s.data.attrs.filter(watched);
  const rest = s.data.attrs.filter((a) => !watched(a));
  const ata = s.data.kind === 'ata';
  const row = (a: SmartAttr, pinned: boolean) => (
    <tr key={`${a.id ?? ''}${a.name}`} style={pinned ? { background: 'var(--cc-surface-2)' } : undefined}>
      {ata && <td className="num">{a.id}</td>}
      <td className="text-fg-1" title={a.name} style={{ whiteSpace: 'normal', height: 'auto', paddingBlock: '0.375rem', lineHeight: 1.25 }}>{a.name.replace(/_/g, ' ')}</td>
      {ata && <td className="r num">{a.value ?? '–'}</td>}
      {ata && <td className="r num">{a.worst ?? '–'}</td>}
      {ata && <td className="r num">{a.thresh ?? '–'}</td>}
      <td className="num" title={a.raw}>{a.raw}</td>
      <td>{a.flag ? <Pill tone={a.flag}>{a.failed ?? (a.flag === 'crit' ? t('critical') : t('abnormal'))}</Pill> : pinned ? <Pill tone="ok">ok</Pill> : null}</td>
    </tr>
  );
  return (
    <div className="flex flex-col gap-3">
      {s.data.issues.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {s.data.issues.map((i) => (
            <Pill key={i} tone="warn">{i}</Pill>
          ))}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="cc-table text-sm" style={{ tableLayout: 'fixed', minWidth: ata ? '31rem' : '22rem' }}>
          <thead>
            <tr>
              {ata && <th scope="col" style={{ width: '2.75rem' }}>ID</th>}
              <th scope="col">{t('Attribute')}</th>
              {ata && <th scope="col" className="r" style={{ width: '3.25rem' }}>{t('Value')}</th>}
              {ata && <th scope="col" className="r" style={{ width: '4.5rem' }}>{t('Worst')}</th>}
              {ata && <th scope="col" className="r" style={{ width: '4rem' }}>{t('Threshold')}</th>}
              <th scope="col" style={{ width: ata ? '6rem' : '40%' }}>{t('Raw value')}</th>
              <th scope="col" style={{ width: '5.5rem' }}>{t('Assessment')}</th>
            </tr>
          </thead>
          <tbody>
            {top.map((a) => row(a, true))}
            {rest.map((a) => row(a, false))}
          </tbody>
        </table>
      </div>
      <p className="flex gap-1.5 text-xs text-fg-3">
        <Info className="mt-px size-3 flex-none" />
        {t('SMART values come from the last poll by Unraid. Disks are not woken up for this.')}
      </p>
    </div>
  );
}

function Identity({ d }: { d: Disk }) {
  const rows: [string, React.ReactNode][] = [
    [t('Role'), roleLabel(d)],
    [t('Type'), diskKindLabel(d.kind)],
    [t('Device'), `/dev/${d.device}`],
    [t('Model'), d.model],
    [t('Serial number'), d.serial],
    [t('Size'), f.size(d.size)],
    [t('File system'), d.fs ? `${d.fs}${d.fsProfile ? ` · ${d.fsProfile}` : ''}${d.fsStatus ? ` · ${d.fsStatus}` : ''}` : '–'],
    ['Pool', d.pool ?? '–'],
    ['Status', d.status],
    [t('Power-on hours'), d.smart?.powerOnHours != null ? `${f.count(d.smart.powerOnHours)} h` : '–'],
    [t('Reads'), f.count(d.reads)],
    [t('Writes'), f.count(d.writes)],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-fg-3">{k}</dt>
          <dd className="num break-all text-fg-1">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
