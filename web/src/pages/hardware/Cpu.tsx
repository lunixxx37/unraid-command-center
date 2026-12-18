// CPU section: header strip, CPU history by owner, thread snapshot, temperature and power.
import { useMemo } from 'react';
import { t, tn } from '@/i18n';
import { useNavigate } from 'react-router';
import { Panel, Ring, Value, NaValue, Pill, Legend, useHidden, TimeSeries, Skeleton, ErrorState, Tip, hexA, SourcePill, type TsSeries } from '@/components/ui';
import { useChartTheme, heatLevel, tempStatus } from '@/lib/chartTheme';
import { useHistory, type Range, RANGE_MS } from '@/lib/series';
import { useIsStale } from '@/lib/live';
import { useMedia } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { CpuData, CpuThread, Sensor } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { Stat, StatRow, Bracket, cpuList, gapStep } from './shared';
import { type Owner, ownerLine, ownerSeriesColor, ownerTarget, ownerOfThread } from './owners';

export interface PowerTopic { pkgW: number | null; coreW: number | null; q?: SourceQ }

/** Header strip: CPU ring · load · clock · package · power · governor. */
export function CpuHead({ cpu, ts, power }: { cpu: CpuData | undefined; ts: number | null; power: PowerTopic | undefined }) {
  const stale = useIsStale(ts, 2000);
  const mobile = useMedia('(max-width: 639px)');
  if (!cpu)
    return (
      <Panel headless className="col-span-full" live>
        <Skeleton className="h-[5.5rem]" />
      </Panel>
    );
  const pkg = cpu.temp.package;
  const ts_ = tempStatus(pkg, 'cpu');
  const pw = power ?? (cpu.power ? { ...cpu.power, q: cpu.powerQ } : undefined);
  const pq = pw?.q ?? cpu.powerQ;
  return (
    <Panel headless live stale={stale} staleTs={ts} className="col-span-full" bodyClassName="!py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
        <div className="flex items-center gap-4">
          <Ring value={cpu.total} warn={80} crit={95} size={mobile ? 4.75 : 5.5} label="CPU" center={<Value parts={f.pctParts(cpu.total)} raw={cpu.total} fmt={(n) => f.pctParts(n)} size="xl" />} />
          <div className="sm:hidden">
            <div className="text-sm text-fg-1">{cpu.model}</div>
            <div className="num text-xs text-fg-3">{tn(cpu.threads, '{n} thread', '{n} threads')}</div>
          </div>
        </div>
        <StatRow className="min-w-0 flex-1">
          <Stat label="Load 1 · 5 · 15" sub={`${tn(cpu.threads, '{n} thread', '{n} threads')} · iowait ${f.pct(cpu.iowait)}`}>
            <span className="val text-xl tracking-tight text-fg-1">{cpu.load ? f.dec(cpu.load[0], 2) : '–'}</span>
            {cpu.load && <span className="num text-sm text-fg-3">{f.dec(cpu.load[1], 2)} · {f.dec(cpu.load[2], 2)}</span>}
          </Stat>
          <Stat label={t('Avg clock')} sub={t('highest {v}', { v: f.ghz(cpu.freq.max) })}>
            <Value parts={f.ghzParts(cpu.freq.avg)} raw={cpu.freq.avg} fmt={(n) => f.ghzParts(n)} size="xl" minCh={6} />
          </Stat>
          <Stat label="Package" sub={cpu.temp.max !== null ? t('hottest core {v}', { v: f.temp(cpu.temp.max) }) : undefined}>
            <Value parts={f.tempParts(pkg)} size="xl" />
            {ts_ && ts_ !== 'ok' && <Pill tone={ts_}>{ts_ === 'crit' ? t('critical') : t('warning')}</Pill>}
          </Stat>
          <Stat label={t('Power')} sub={pw && pw.coreW !== null ? t('cores {v} · RAPL', { v: f.watt(pw.coreW) }) : undefined}>
            {pq && pq.state !== 'ok' && pq.state !== 'pending' ? <NaValue size="xl" reason={pq.reason} label={t('not measurable')} /> : <Value parts={f.wattParts(pw?.pkgW)} raw={pw?.pkgW} fmt={(n) => f.wattParts(n)} size="xl" minCh={4} />}
          </Stat>
          <Stat label="Governor" sub={cpu.model}>
            <span className="text-xl tracking-tight text-fg-1">{cpu.governor ?? '–'}</span>
          </Stat>
        </StatRow>
      </div>
    </Panel>
  );
}

/** Stacked CPU history per owner (share of all host threads), threshold 90 %. */
export function CpuHistory({ owners, threads, range, className }: { owners: Owner[]; threads: number; range: Range; className?: string }) {
  const theme = useChartTheme();
  const keys = useMemo(() => owners.map((o) => `cpu.owner.${o.label}`), [owners]);
  const scale = useMemo(() => Object.fromEntries(owners.map((o) => [`cpu.owner.${o.label}`, o.cpus.length / (threads || 20)])), [owners, threads]);
  const extract = useMemo(() => (d: CpuData) => Object.fromEntries(d.owners.map((o) => [`cpu.owner.${o.label}`, o.usage])), []);
  const h = useHistory(keys, range, 'cpu', extract, scale);
  const { hidden, toggle, isolate } = useHidden();
  const series: TsSeries[] = owners.map((o, i) => ({ key: keys[i], name: o.label, data: h.data[keys[i]] ?? [], color: ownerSeriesColor(o, theme.series, hexA), stack: 'cpu', area: true, main: i === 0, hidden: hidden.has(keys[i]) }));
  const last = series.reduce((a, s) => a + (s.hidden ? 0 : (s.data[s.data.length - 1]?.[1] ?? 0)), 0);
  return (
    <Panel
      title={t('CPU history')}
      meta={t('Share of all threads per owner')}
      live={h.live}
      className={className}
      bodyClassName="flex flex-col"
      actions={<Legend items={owners.map((o, i) => ({ key: keys[i], name: o.label, color: ownerSeriesColor(o, theme.series, hexA) }))} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, keys)} />}
    >
      {h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : h.loading && !Object.keys(h.data).length ? (
        <Skeleton className="h-full min-h-48" />
      ) : (
        <div className="min-h-48 flex-1">
          <TimeSeries series={series} windowMs={RANGE_MS[range]} live={h.live} intervalMs={2000} yMode="percent" format={(v) => f.pct(v, true)} axisFormat={(v) => `${v}`} thresholds={[{ value: 90, tone: 'warn' }]} stepMs={gapStep(h.step, range)} zoomStrip={range !== '1h' && range !== '6h'} group="hardware" ariaLabel={t('CPU usage by owner, currently {pct}', { pct: f.pct(last) })} />
        </div>
      )}
    </Panel>
  );
}

/** Large snapshot: 48 px cells with usage and clock, grouped by owner. Owner table below. */
export function ThreadGrid({ cpu, ts, owners, selected, onSelect, className }: { cpu: CpuData | undefined; ts: number | null; owners: Owner[]; selected: number | null; onSelect: (id: number | null) => void; className?: string }) {
  const stale = useIsStale(ts, 2000);
  const nav = useNavigate();
  if (!cpu)
    return (
      <Panel title="Threads" live className={className}>
        <Skeleton className="h-56" />
      </Panel>
    );
  const rows = (['P', 'E'] as const).map((type) => {
    const list = cpu.perThread.filter((x) => x.type === type);
    const groups: { owner: Owner | undefined; label: string; threads: CpuThread[] }[] = [];
    for (const th of list) {
      const o = ownerOfThread(owners, th.id);
      const label = o?.label ?? (th.owner || t('unknown'));
      const g = groups[groups.length - 1];
      if (g && g.label === label) g.threads.push(th);
      else groups.push({ owner: o, label, threads: [th] });
    }
    return { type, groups };
  });
  return (
    <Panel title="Threads" meta={t('{n} · by owner', { n: cpu.threads })} live stale={stale} staleTs={ts} className={className} bodyClassName="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        {rows.map((r) => (
          <div key={r.type} className="flex items-end gap-2">
            <Tip content={r.type === 'P' ? t('Performance cores (2 threads each)') : t('Efficiency cores')}>
              <span className="num w-3 pb-4 text-xs text-fg-3">{r.type}</span>
            </Tip>
            <div className="flex min-w-0 flex-1 gap-2">
              {r.groups.map((g, gi) => (
                <div key={gi} className="flex min-w-0 flex-col gap-1.5" style={{ flex: g.threads.length }}>
                  <Bracket label={g.owner?.exclusive ? `${g.label} · ${t('exclusive')}` : g.label} lock={g.owner?.exclusive} color={g.owner ? ownerLine(g.owner) : 'var(--cc-line-3)'} onClick={g.owner ? () => nav(ownerTarget(g.owner!)) : undefined} title={g.owner ? t('Threads {list}', { list: cpuList(g.owner.cpus) }) : undefined} />
                  <div className="flex gap-[3px]">
                    {g.threads.map((th) => (
                      <BigCell key={th.id} thread={th} owner={g.owner} dim={selected !== null && selected !== th.id} active={selected === th.id} onClick={() => onSelect(selected === th.id ? null : th.id)} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-5 text-2xs text-fg-3">
          <span className="inline-flex items-center gap-1.5">
            0 %
            <span className="flex">{[0, 1, 2, 3, 4, 5, 6].map((i) => <span key={i} className="h-2 w-3" style={{ background: `var(--cc-heat-${i})` }} />)}</span>
            100 %
          </span>
          <span>{t('Click a cell to highlight the thread in the history')}</span>
        </div>
      </div>
      <table className="cc-table text-sm" style={{ tableLayout: 'fixed' }}>
        <thead>
          <tr>
            <th scope="col">{t('Owner')}</th>
            <th scope="col" style={{ width: '5.5rem' }}>Threads</th>
            <th scope="col" className="r" style={{ width: '4.5rem' }}>{t('Avg load')}</th>
            <th scope="col" style={{ width: '5.5rem' }}>{t('Exclusive')}</th>
          </tr>
        </thead>
        <tbody>
          {owners.map((o) => (
            <tr key={o.label} data-clickable="1" onClick={() => nav(ownerTarget(o))}>
              <td>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-3 w-0.5 flex-none" style={{ background: ownerLine(o) }} />
                  <span className="truncate text-fg-1">{o.label}</span>
                </span>
              </td>
              <td className="num">{cpuList(o.cpus)}</td>
              <td className="r num">{f.pct(o.usage, true)}</td>
              <td className="text-fg-2">{o.exclusive ? t('yes') : o.kind === 'host' ? t('no (host)') : t('no')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function BigCell({ thread: c, owner, dim, active, onClick }: { thread: CpuThread; owner: Owner | undefined; dim: boolean; active: boolean; onClick: () => void }) {
  const lvl = heatLevel(c.usage);
  const dark = lvl >= 5;
  const fg = dark ? 'var(--cc-text-on-accent)' : 'var(--cc-text-2)';
  return (
    <Tip content={`${t('Thread {id} · {type} core {core}', { id: c.id, type: c.type, core: c.core })} · ${f.pct(c.usage)} · ${f.ghz(c.freqMhz)}${c.temp !== null ? ` · ${f.temp(c.temp)}` : ''} · ${t('owned by {owner}', { owner: owner?.label ?? c.owner })}${owner?.exclusive ? ` (${t('exclusive')})` : ''}`}>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-label={t('Thread {id}', { id: c.id })}
        className="relative flex h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-[3px] transition-[background-color,opacity]"
        style={{ background: lvl < 0 ? 'var(--cc-bg-2)' : `var(--cc-heat-${lvl})`, opacity: dim ? 0.35 : 1, transitionDuration: 'var(--cc-dur-value)', boxShadow: active ? 'inset 0 0 0 1.5px var(--cc-accent)' : undefined }}
      >
        <span className="num absolute left-1 top-0.5 text-[0.5625rem] leading-none" style={{ color: dark ? 'var(--cc-text-on-accent)' : 'var(--cc-text-3)' }}>{c.id}</span>
        <span className="num text-xs leading-none" style={{ color: fg }}>{c.usage === null ? '–' : Math.round(c.usage)}</span>
        <span className="num mt-1 text-[0.5625rem] leading-none max-sm:hidden" style={{ color: dark ? 'var(--cc-text-on-accent)' : 'var(--cc-text-3)' }}>{c.freqMhz === null ? '–' : f.dec(c.freqMhz / 1000, 1)}</span>
      </button>
    </Tip>
  );
}

/** Temperature (package) and power (RAPL): two linked charts sharing one time axis. */
export function TempPower({ range, powerQ, className }: { range: Range; powerQ: SourceQ | undefined; className?: string }) {
  const tKeys = useMemo(() => ['cpu.temp'], []);
  const pKeys = useMemo(() => ['power.pkg', 'power.core'], []);
  const tEx = useMemo(() => (d: { sensors: Sensor[] }) => ({ 'cpu.temp': d.sensors?.find((s) => s.kind === 'cpu')?.value ?? null }), []);
  const pEx = useMemo(() => (d: PowerTopic) => ({ 'power.pkg': d.pkgW, 'power.core': d.coreW }), []);
  const th = useHistory(tKeys, range, 'sensors', tEx);
  const ph = useHistory(pKeys, range, 'power', pEx);
  const { hidden, toggle } = useHidden();
  const powerNa = powerQ && powerQ.state === 'unavailable';
  return (
    <Panel
      title={t('Temperature and power')}
      live={th.live}
      className={className}
      bodyClassName="flex flex-col gap-2"
      actions={
        <>
          {powerNa && <SourcePill q={powerQ} />}
          <Legend items={[{ key: 'cpu.temp', name: 'Package °C', color: 1 }, { key: 'power.pkg', name: 'Package W', color: 3 }, { key: 'power.core', name: t('Cores W'), color: 10 }]} hidden={hidden} onToggle={toggle} />
        </>
      }
    >
      {th.loading && !th.data['cpu.temp'] ? (
        <Skeleton className="h-full min-h-40" />
      ) : (
        <>
          <div className="min-h-24 flex-1">
            <TimeSeries series={[{ key: 'cpu.temp', name: 'Package', data: th.data['cpu.temp'] ?? [], color: 1, main: true, hidden: hidden.has('cpu.temp') }]} windowMs={RANGE_MS[range]} live={th.live} intervalMs={3000} format={(v) => f.temp(v)} axisFormat={(v) => `${Math.round(v)}`} yMax={100} thresholds={[{ value: 80, tone: 'warn' }, { value: 95, tone: 'crit' }]} stepMs={gapStep(th.step, range)} group="hardware" ariaLabel={t('CPU package temperature')} />
          </div>
          <div className="min-h-24 flex-1">
            {powerNa ? (
              <NaValue reason={powerQ?.reason} />
            ) : (
              <TimeSeries
                series={[
                  { key: 'power.pkg', name: 'Package', data: ph.data['power.pkg'] ?? [], color: 3, area: true, main: true, hidden: hidden.has('power.pkg') },
                  { key: 'power.core', name: t('Cores'), data: ph.data['power.core'] ?? [], color: 10, area: false, hidden: hidden.has('power.core') },
                ]}
                windowMs={RANGE_MS[range]}
                live={ph.live}
                intervalMs={3000}
                format={(v) => f.watt(v)}
                axisFormat={(v) => `${Math.round(v)} W`}
                stepMs={gapStep(ph.step, range)}
                group="hardware"
                ariaLabel={t('CPU power draw (RAPL)')}
              />
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
