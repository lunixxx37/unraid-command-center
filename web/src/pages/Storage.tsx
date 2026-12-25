// Storage (DESIGN §7.8): key figures, parity check, array/pools/flash as disk cards, I/O, temperatures, shares. ?disk= opens the drawer.
import { useMemo } from 'react';
import { t, tn } from '@/i18n';
import { Info } from 'lucide-react';
import { PageHeader, PageGrid, Panel, Segmented, Skeleton, ErrorState, Pill, Bar, Tip, SourcePill, SourceState } from '@/components/ui';
import { useApi, useMedia } from '@/lib/hooks';
import { useTopic, useIsStale } from '@/lib/live';
import { useHistory, type Range } from '@/lib/series';
import * as f from '@/lib/format';
import type { Disk, StorageData } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { Stat, StatRow, Bracket, useParam, useRangeParam } from './hardware/shared';
import { DiskCard, DiskLine, fillPct } from './storage/DiskCard';
import { DiskDrawer } from './storage/DiskDrawer';
import { IoChart, TempChart, SharesPanel } from './storage/Panels';
import { nextCron } from './storage/cron';

type StorageResp = StorageData & { q?: SourceQ };
interface Schedules { entries: { file: string; schedule: string; command: string }[] }

const RANGES: { value: Range; label: string }[] = [
  { value: '1h', label: '1 h' },
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 d' },
  { value: '30d', label: '30 d' },
];

const exitText = (e: number | null) => (e === null ? '–' : e === 0 ? t('completed') : t('not completed (exit {code})', { code: e }));

export default function Storage() {
  const rest = useApi<StorageResp>('/storage');
  const topic = useTopic<StorageData>('storage');
  const sched = useApi<Schedules>('/schedules', { refreshMs: 600_000 });
  const [range, setRange] = useRangeParam(RANGES);
  const [diskParam, setDisk] = useParam('disk');
  const mobile = useMedia('(max-width: 639px)');
  const s: StorageResp | undefined = topic.data ?? rest.data;
  const q = rest.data?.q;
  const stale = useIsStale(topic.ts, 3000);

  const disks = s?.disks ?? [];
  const devKey = disks.map((d) => d.device).join('|');
  const sparkKeys = useMemo(() => disks.flatMap((d) => [`io.${d.device}.read`, `io.${d.device}.write`]), [devKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const sparkEx = useMemo(() => (x: Record<string, { read: number; write: number }>) => Object.fromEntries(Object.entries(x).flatMap(([dev, v]) => [[`io.${dev}.read`, v.read], [`io.${dev}.write`, v.write]])), []);
  const sp = useHistory(sparkKeys, '1h', 'diskio', sparkEx);
  const spark = (d: Disk) => ({ r: (sp.data[`io.${d.device}.read`] ?? []).slice(-60).map((p) => p[1]), w: (sp.data[`io.${d.device}.write`] ?? []).slice(-60).map((p) => p[1]) });

  const groups = useMemo(() => {
    const array = disks.filter((d) => d.role === 'Parity' || d.role === 'Data').sort((a, b) => (a.role === 'Parity' ? -1 : b.role === 'Parity' ? 1 : a.name.localeCompare(b.name)));
    const poolMap = new Map<string, Disk[]>();
    for (const d of disks.filter((x) => x.pool && x.role !== 'Parity' && x.role !== 'Data' && x.role !== 'Flash')) poolMap.set(d.pool!, [...(poolMap.get(d.pool!) ?? []), d]);
    const multi = [...poolMap.entries()].filter(([, l]) => l.length > 1);
    const single = [...poolMap.entries()].filter(([, l]) => l.length === 1);
    const flash = disks.filter((d) => d.role === 'Flash');
    const other = disks.filter((d) => !array.includes(d) && !flash.includes(d) && !(d.pool && poolMap.has(d.pool)));
    return { array, multi, single, flash, other };
  }, [s?.disks]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = disks.find((d) => d.name === diskParam) ?? null;
  const header = (
    <PageHeader title="Storage" sub={s ? `${tn(disks.length, '{n} disk', '{n} disks')} · ${tn(s.shares.length, '{n} share', '{n} shares')}` : undefined}>
      <Segmented label={t('Time range')} value={range} options={RANGES.map((x) => ({ ...x, label: t(x.label) }))} onChange={setRange} />
    </PageHeader>
  );

  if (!s && rest.error)
    return (
      <>
        {header}
        <Panel title="Storage">
          <ErrorState reason={rest.error.message} detail={`GET /api/storage · ${rest.error.status || t('no response')}`} onRetry={rest.reload} />
        </Panel>
      </>
    );
  if (q && (q.state === 'unavailable' || q.state === 'error') && !s?.disks)
    return (
      <>
        {header}
        <Panel title="Storage" actions={<SourcePill q={q} />}>
          <SourceState q={q} title={t('Disk status not available')} onRetry={rest.reload} />
        </Panel>
      </>
    );

  // Key figures
  const data = groups.array.filter((d) => d.role === 'Data');
  const used = data.reduce((a, d) => a + (d.fsUsed ?? 0), 0);
  const size = data.reduce((a, d) => a + (d.fsSize ?? 0), 0);
  const hottest = [...disks].filter((d) => d.temp !== null).sort((a, b) => (b.temp ?? 0) - (a.temp ?? 0))[0];
  const smart = { ok: disks.filter((d) => d.smart?.health === 'ok').length, warn: disks.filter((d) => d.smart?.health === 'warn').length, crit: disks.filter((d) => d.smart?.health === 'crit').length, none: disks.filter((d) => !d.smart || d.smart.kind === 'none').length };
  const parityEntry = sched.data?.entries.find((e) => /parity/i.test(e.file) && /mdcmd check/.test(e.command));
  const nextParity = parityEntry ? nextCron(parityEntry.schedule, parityEntry.command) : null;
  const p = s?.parity;
  const arr = s?.array;
  const poolFillOf = (l: Disk[]) => {
    const m = l.find((d) => fillPct(d) !== null);
    return m ? fillPct(m) : null;
  };
  const scrubOf = (pool: string) => {
    const e = sched.data?.entries.find((x) => /scrub/i.test(x.file) && x.command.includes(pool));
    return e ? nextCron(e.schedule, e.command) : null;
  };
  const card = (d: Disk, poolFill?: number | null) => (mobile ? <DiskLine key={d.name} d={d} onOpen={() => setDisk(d.name)} poolFill={poolFill} /> : <DiskCard key={d.name} d={d} spark={spark(d)} onOpen={() => setDisk(d.name)} poolFill={poolFill} />);

  return (
    <>
      {header}
      <PageGrid>
        <Panel headless live stale={stale} staleTs={topic.ts} className="col-span-full" bodyClassName="!py-3">
          {!s ? (
            <Skeleton className="h-12" />
          ) : (
            <StatRow>
              <Stat
                label="Array"
                sub={
                  arr && (arr.disabled > 0 || arr.invalid > 0 || arr.missing > 0) ? (
                    <Tip content={t('var.ini reports mdNumDisabled {disabled}, mdNumInvalid {invalid}, mdNumMissing {missing}. Assigned disks report {state}.', { disabled: arr.disabled, invalid: arr.invalid, missing: arr.missing, state: disks.every((d) => d.status === 'DISK_OK') ? 'DISK_OK' : t('mixed states') })}>
                      <span className="inline-flex items-center gap-1">
                        <Info className="size-3" />
                        {t('{disabled} disabled · {invalid} invalid', { disabled: arr.disabled, invalid: arr.invalid })}
                        {arr.missing ? ` · ${t('{n} missing', { n: arr.missing })}` : ''} (var.ini)
                      </span>
                    </Tip>
                  ) : arr?.moverActive ? (
                    t('Mover running')
                  ) : undefined
                }
              >
                <span className="text-xl tracking-tight text-fg-1">{arr?.state === 'STARTED' ? t('started') : arr?.state === 'STOPPED' ? t('stopped') : (arr?.state ?? '–')}</span>
                {arr && arr.state !== 'STARTED' && <Pill tone="warn">{arr.fsState ?? arr.state}</Pill>}
              </Stat>
              <Stat label={t('Used (array)')} sub={`${tn(data.length, '{n} data disk', '{n} data disks')} · ${f.pct(size ? (used / size) * 100 : null)}`}>
                <span className="val text-xl tracking-tight text-fg-1">{f.size(used)}</span>
                <span className="num text-sm text-fg-3">/ {f.size(size)}</span>
              </Stat>
              <Stat label={t('Hottest disk')} sub={hottest?.name}>
                <span className="val text-xl tracking-tight text-fg-1">{f.temp(hottest?.temp)}</span>
              </Stat>
              <Stat label="SMART" sub={smart.none ? t('{n} without SMART', { n: smart.none }) : undefined}>
                <span className="val text-xl tracking-tight text-fg-1">{smart.ok}</span>
                <span className="text-sm text-fg-3">ok</span>
                {smart.warn > 0 && <Pill tone="warn">{tn(smart.warn, '{n} warning', '{n} warnings')}</Pill>}
                {smart.crit > 0 && <Pill tone="crit">{t('{n} critical', { n: smart.crit })}</Pill>}
              </Stat>
              <Stat label={t('Last parity check')} sub={p ? `${exitText(p.lastExit)} · ${tn(p.errors, '{n} error', '{n} errors', { n: f.count(p.errors) })}${nextParity ? ` · ${t('next {date}', { date: f.date(nextParity) })}` : ''}` : undefined}>
                <span className="val text-xl tracking-tight text-fg-1">{p?.lastStart ? f.date(p.lastStart) : '–'}</span>
                {p?.lastStart && p.lastEnd && <span className="num text-sm text-fg-3">{f.duration((p.lastEnd - p.lastStart) / 1000)}</span>}
              </Stat>
            </StatRow>
          )}
        </Panel>

        {p?.running && (
          <Panel status={p.errors > 0 ? 'warn' : 'info'} live className="col-span-full" headless bodyClassName="!py-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Pill tone={p.errors > 0 ? 'warn' : 'info'}>{t('Parity check running')}</Pill>
              <span className="text-sm text-fg-2">{p.correcting ? t('correcting') : t('check only')}</span>
              <Bar value={p.progressPct} className="min-w-40 flex-1" />
              <span className="val text-xl tracking-tight text-fg-1">{f.pct(p.progressPct)}</span>
              <span className="num text-sm text-fg-2">{f.io(p.rate)}</span>
              <span className="num text-sm text-fg-2">{t('remaining ≈ {d}', { d: f.duration(p.etaSec) })}</span>
              <span className="num text-sm" style={{ color: p.errors > 0 ? 'var(--cc-warn-text)' : 'var(--cc-text-2)' }}>{tn(p.errors, '{n} error', '{n} errors', { n: f.count(p.errors) })}</span>
            </div>
          </Panel>
        )}

        {!s ? (
          <Panel title={t('Disks')} className="col-span-full">
            <Skeleton lines={6} />
          </Panel>
        ) : (
          <>
            {groups.array.length > 0 && (
              <Panel title="Array" meta={arr?.fsState ?? undefined} live stale={stale} staleTs={topic.ts} className="col-span-full md:col-span-6 xl:col-span-7 2xl:col-span-10" bodyClassName="flex flex-col gap-3">
                <Bracket label={t('Array · {parity} parity · {data} data', { parity: groups.array.filter((d) => d.role === 'Parity').length, data: data.length })} color="var(--cc-line-3)" />
                <div className={mobile ? 'flex flex-col' : 'grid gap-3 sm:grid-cols-2'}>{groups.array.map((d) => card(d))}</div>
              </Panel>
            )}
            {groups.multi.map(([pool, list]) => {
              const state = s.pools[pool];
              const fill = poolFillOf(list);
              const member = list.find((d) => d.fsSize);
              const scrub = scrubOf(pool);
              return (
                <Panel key={pool} title={`Pool ${pool}`} meta={member?.fs ? `${member.fs}${member.fsProfile ? ` · ${member.fsProfile}` : ''}` : undefined} live stale={stale} staleTs={topic.ts} className="col-span-full md:col-span-6 xl:col-span-6 2xl:col-span-9" bodyClassName="flex flex-col gap-3">
                  <Bracket label={`${member?.fsProfile === 'mirror' ? t('ZFS mirror') : (member?.fs ?? 'Pool').toUpperCase()} · ${pool} · ${state ?? t('state unknown')}`} color="var(--cc-series-6)" right={state && state !== 'ONLINE' ? <Pill tone="crit">{state}</Pill> : undefined} />
                  <div className={mobile ? 'flex flex-col' : 'grid gap-3 sm:grid-cols-2'}>{list.map((d) => card(d, fill))}</div>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="label-micro">{t('Pool fill level')}</span>
                      <span className="num text-fg-2">
                        {f.size(member?.fsUsed)} / {f.size(member?.fsSize)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Bar value={fill} warn={80} crit={90} ticks={[80, 90]} className="flex-1" />
                      <span className="num w-10 text-right text-xs text-fg-1">{f.pct(fill)}</span>
                    </div>
                    {scrub && <span className="num text-2xs text-fg-3">{t('next scrub {date} {time}', { date: f.dateShort(scrub), time: f.timeShort(scrub) })}</span>}
                  </div>
                </Panel>
              );
            })}
            {(groups.single.length > 0 || groups.flash.length > 0 || groups.other.length > 0) && (
              <Panel title={[...groups.single.map(([n]) => n), ...(groups.flash.length ? ['Flash'] : []), ...new Set(groups.other.map((d) => d.role || t('Other')))].join(' · ')} live stale={stale} staleTs={topic.ts} className="col-span-full xl:col-span-3 2xl:col-span-5" bodyClassName="flex flex-col gap-4">
                <div className={mobile ? 'flex flex-col gap-3' : 'grid gap-3 sm:grid-cols-2 xl:grid-cols-1'}>
                  {groups.single.map(([pool, [d]]) => (
                    <div key={pool} className="flex flex-col gap-2">
                      <Bracket label={`${pool} · ${d.fs ?? ''}`} color="var(--cc-series-6)" right={<Pill tone="off" icon={false} tip={t('Single drive, no mirror, no parity')}>{t('no redundancy')}</Pill>} />
                      {card(d)}
                    </div>
                  ))}
                  {groups.flash.map((d) => (
                    <div key={d.name} className="flex flex-col gap-2">
                      <Bracket label="Flash · Boot" />
                      {card(d)}
                    </div>
                  ))}
                  {groups.other.map((d) => (
                    <div key={d.name} className="flex flex-col gap-2">
                      <Bracket label={d.role || t('Other')} />
                      {card(d)}
                    </div>
                  ))}
                </div>
              </Panel>
            )}
          </>
        )}

        <IoChart disks={disks} range={range} className="col-span-full md:col-span-7 md:min-h-[20.5rem] xl:col-span-10 2xl:col-span-15" />
        <TempChart disks={disks} range={range} className="col-span-full md:col-span-5 md:min-h-[20.5rem] xl:col-span-6 2xl:col-span-9" />
        <SharesPanel s={s} className="col-span-full" />
      </PageGrid>
      <DiskDrawer d={open} onClose={() => setDisk(null)} />
    </>
  );
}
