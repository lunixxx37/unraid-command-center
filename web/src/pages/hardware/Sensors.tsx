// Sensor overview: all hwmon sensors grouped (CPU as a cell matrix, motherboard, ACPI, NVMe, disks), fans hatched when unavailable.
import { useMemo, type ReactNode } from 'react';
import { t } from '@/i18n';
import { ChevronDown, Info } from 'lucide-react';
import { Panel, Skeleton, Sparkline, Unavailable, Tip, SourceState } from '@/components/ui';
import { tempLevel } from '@/lib/chartTheme';
import { useIsStale } from '@/lib/live';
import { useMedia } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { Sensor, StorageData } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { Bracket, useRawHistory, minMax, downsample, type RawPt } from './shared';

interface Row { id: string; key: string; name: string; value: number | null; kind: string; title?: string }

const boundKind = (s: Sensor) => (s.kind === 'cpu' || s.kind === 'core' ? 'cpu' : s.kind === 'nvme' ? 'nvme' : 'board');

export function SensorsPanel({ sensors, fans, ts, storage, className }: { sensors: Sensor[] | undefined; fans: SourceQ | undefined; ts: number | null; storage: StorageData | undefined; className?: string }) {
  const stale = useIsStale(ts, 3000);
  const mobile = useMedia('(max-width: 639px)');
  const groups = useMemo(() => {
    if (!sensors) return null;
    const pkg = sensors.filter((s) => s.kind === 'cpu');
    const cores = sensors.filter((s) => s.kind === 'core');
    const board = sensors.filter((s) => s.kind === 'board');
    const acpi = sensors.filter((s) => s.kind === 'acpi');
    const other = sensors.filter((s) => s.kind === 'other');
    const nvme = new Map<string, Sensor[]>();
    for (const s of sensors.filter((x) => x.kind === 'nvme')) {
      const k = s.device || s.chip;
      nvme.set(k, [...(nvme.get(k) ?? []), s]);
    }
    const disks = (storage?.disks ?? []).filter((d) => d.kind !== 'nvme' && d.kind !== 'flash');
    const flash = (storage?.disks ?? []).filter((d) => d.kind === 'flash');
    return { pkg, cores, board, acpi, other, nvme, disks, flash };
  }, [sensors, storage]);

  const keys = useMemo(() => {
    if (!groups || !sensors) return [];
    return [...sensors.map((s) => `temp.${s.id}`), ...groups.disks.map((d) => `disk.${d.name}.temp`)].slice(0, 64);
  }, [groups, sensors]);
  const hist = useRawHistory(keys, '24h');

  if (!sensors || !groups)
    return (
      <Panel title={t('Sensors')} live className={className}>
        <Skeleton lines={8} />
      </Panel>
    );

  const toRow = (s: Sensor, name?: string): Row => ({ id: s.id, key: `temp.${s.id}`, name: name ?? s.label, value: s.value, kind: boundKind(s), title: `${s.chip} · ${s.id}` });
  const nvmeName = (serial: string) => storage?.disks.find((d) => d.serial === serial)?.name;

  return (
    <Panel title={t('Sensors')} meta={t('{n} hwmon sensors · min/max 24 h', { n: sensors.length })} live stale={stale} staleTs={ts} className={className}>
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        <Group title="CPU" count={groups.pkg.length + groups.cores.length} mobile={mobile}>
          {groups.pkg.map((s) => (
            <SensorRow key={s.id} r={toRow(s, 'Package')} hist={hist.data?.[`temp.${s.id}`]} />
          ))}
          {groups.cores.length > 0 && (
            <div className="mt-2 grid grid-cols-7 gap-[3px]">
              {groups.cores.map((s) => {
                const lvl = tempLevel(s.value, 'cpu');
                const mm = minMax(hist.data?.[`temp.${s.id}`]);
                return (
                  <Tip key={s.id} content={`${s.label} · ${f.temp(s.value)}${hist.data ? ` · 24 h ${f.temp(mm.min)}–${f.temp(mm.max)}` : ''}`}>
                    <div className="relative flex h-9 flex-col items-center justify-center rounded-[3px] bg-bg-2" style={{ boxShadow: lvl >= 0 ? `inset 0 -2px 0 var(--cc-temp-${lvl})` : undefined }}>
                      <span className="num absolute left-1 top-0.5 text-[0.5rem] leading-none text-fg-3">{s.label.replace(/^Core\s*/, '')}</span>
                      <span className="num text-xs text-fg-1">{s.value === null ? '–' : Math.round(s.value)}</span>
                    </div>
                  </Tip>
                );
              })}
            </div>
          )}
        </Group>

        {groups.board.length > 0 && (
          <Group title={t('Motherboard')} count={groups.board.length} mobile={mobile} note={t('The motherboard does not report sensor names. The numbers follow the driver order. Assign names in Settings.')}>
            {groups.board.map((s) => (
              <SensorRow key={s.id} r={toRow(s, s.label.replace(/^Mainboard\s*/, 'Sensor '))} hist={hist.data?.[`temp.${s.id}`]} />
            ))}
          </Group>
        )}

        {[...groups.nvme.entries()].map(([serial, list]) => (
          <Group key={serial} title={`NVMe · ${nvmeName(serial) ?? serial}`} count={list.length} mobile={mobile}>
            {list.map((s) => (
              <SensorRow key={s.id} r={toRow(s)} hist={hist.data?.[`temp.${s.id}`]} />
            ))}
          </Group>
        ))}

        {(groups.disks.length > 0 || groups.flash.length > 0) && (
          <Group title={t('Disks')} count={groups.disks.length} mobile={mobile}>
            {groups.disks.map((d) => (
              <SensorRow key={d.name} r={{ id: d.name, key: `disk.${d.name}.temp`, name: `${d.name} · ${d.kind === 'hdd' ? 'HDD' : 'SSD'}`, value: d.temp, kind: d.kind === 'hdd' ? 'hdd' : 'ssd', title: d.spundown ? t('disk spun down') : d.model }} hist={hist.data?.[`disk.${d.name}.temp`]} na={d.temp === null ? (d.spundown ? t('disk spun down') : t('no value')) : undefined} />
            ))}
            {groups.flash.map((d) => (
              <SensorRow key={d.name} r={{ id: d.name, key: '', name: `${d.name} · Flash`, value: null, kind: 'ssd' }} na={t('no temperature sensor')} />
            ))}
          </Group>
        )}

        {groups.acpi.length > 0 && (
          <Group title="ACPI" count={groups.acpi.length} mobile={mobile}>
            {groups.acpi.map((s) => (
              <SensorRow key={s.id} r={toRow(s)} hist={hist.data?.[`temp.${s.id}`]} />
            ))}
          </Group>
        )}

        {groups.other.length > 0 && (
          <Group title={t('Other')} count={groups.other.length} mobile={mobile}>
            {groups.other.map((s) => (
              <SensorRow key={s.id} r={toRow(s, `${s.chip} · ${s.label}`)} hist={hist.data?.[`temp.${s.id}`]} />
            ))}
          </Group>
        )}

        <Group title={t('Fans')} mobile={mobile}>
          {fans && fans.state === 'error' ? (
            <SourceState q={fans} />
          ) : (
            <Unavailable compact title={t('No fan data')} reason={fans?.reason ?? t('No fan sensors were found.')} />
          )}
        </Group>
      </div>
      {hist.error && <p className="mt-3 text-xs text-fg-3">{t('Min/max could not be loaded: {error}', { error: hist.error })}</p>}
    </Panel>
  );
}

function Group({ title, count, note, children, mobile }: { title: string; count?: number; note?: string; children: ReactNode; mobile: boolean }) {
  const head = <Bracket label={title} right={count !== undefined ? <span className="num">{count}</span> : undefined} />;
  const foot = note ? (
    <p className="mt-2 flex gap-1.5 text-2xs text-fg-3">
      <Info className="mt-px size-3 flex-none" />
      {note}
    </p>
  ) : null;
  if (mobile)
    return (
      <details className="group" open={title === 'CPU'}>
        <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 flex-1">{head}</div>
          <ChevronDown className="size-4 text-fg-3 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-2">
          {children}
          {foot}
        </div>
      </details>
    );
  return (
    <div className="min-w-0">
      {head}
      <div className="mt-2">{children}</div>
      {foot}
    </div>
  );
}

function SensorRow({ r, hist, na }: { r: Row; hist?: RawPt[]; na?: string }) {
  const lvl = tempLevel(r.value, r.kind);
  const mm = minMax(hist);
  const spark = useMemo(() => downsample(hist, 40), [hist]);
  return (
    <div className="grid h-8 grid-cols-[minmax(0,1fr)_3rem_4.75rem_3.5rem] items-center gap-2 pl-2 text-sm" style={{ boxShadow: `inset 2px 0 0 ${lvl >= 0 ? `var(--cc-temp-${lvl})` : 'var(--cc-line-2)'}` }}>
      <span className="truncate text-fg-2" title={r.title}>
        {r.name}
      </span>
      {na ? (
        <Tip content={na}>
          <span className="num text-right" style={{ color: 'var(--cc-text-4)' }}>
            –
          </span>
        </Tip>
      ) : (
        <span className="num text-right text-fg-1">{f.temp(r.value)}</span>
      )}
      <span className="num truncate text-right text-2xs text-fg-3">{hist ? `${mm.min === null ? '–' : Math.round(mm.min)}–${f.temp(mm.max)}` : '–'}</span>
      <span>{spark.length > 1 ? <Sparkline data={spark} color={1} height={1.25} live={false} ariaLabel={t('{name} last 24 h', { name: r.name })} /> : null}</span>
    </div>
  );
}
